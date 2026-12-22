import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { WebSocket } from "ws";
import { next } from "./game.ts";
const mongo = await MongoMemoryReplSet.create({
  binary: { version: "8.0.12" },
  replSet: { count: 1 },
});
const email = "official@example.test",
  password = randomUUID();
let app, token;
async function start() {
  app = spawn(process.execPath, ["server.ts"], {
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: "43175",
      MONGODB_URI: mongo.getUri(),
      GEMINI_API_KEY: "",
      REDIS_URL: "",
      ADMIN_EMAIL: email,
      ADMIN_PASSWORD: password,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await once(app.stdout, "data", { signal: AbortSignal.timeout(15000) });
}
async function call(path, body) {
  const res = await fetch(
    "http://127.0.0.1:43175/api/" +
      (path.startsWith("/") ? "matches/demo" + path : path),
    {
      method: body ? "POST" : "GET",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + token,
      },
      body: JSON.stringify(body),
    },
  );
  assert.equal(res.status, 200, path);
  return res.json();
}
try {
  await start();
  token = (await call("auth/login", { email, password })).token;
  const b = (await call("matches"))[0].latest;
  await call("/predictions", { ...next(b.score), bucket: "6-10" });
  await call("/chat", { text: "Test match" });
  const key = (await call("/alerts")).publicKey;
  for (let i = 0; i < 260; i++) await call("/simulate", {});
  const before = (await call("/balls?since=0")).balls;
  assert.ok(before.length >= 261);
  app.kill();
  await once(app, "exit");
  await start();
  const restored = (await call("/balls?since=0")).balls;
  assert.deepEqual(restored.slice(0, before.length), before);
  assert.equal((await call("/alerts")).publicKey, key);
  assert.equal((await call("/chat"))[0].text, "Test match");
  assert.ok((await call("/predictions"))[0].points != null);
  const socket = new WebSocket(
    "ws://127.0.0.1:43175/ws?matchId=demo&since=120",
  );
  let cursor = 120;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Replay timed out")), 6000);
    socket.on("message", (raw) => {
      const b = JSON.parse(raw);
      if (b.type === "ball") {
        assert.equal(b.seq, ++cursor);
        if (cursor === before.length) {
          clearTimeout(timer);
          resolve();
        }
      }
    });
  });
  socket.terminate();
  console.log(
    "Restored",
    before.length,
    "balls, session, prediction points, chat, push key and WebSocket replay from 120",
  );
} finally {
  app?.kill();
  await mongo.stop();
}
