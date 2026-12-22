import { spawn } from "node:child_process";
import { once } from "node:events";
import { WebSocket } from "ws";
import assert from "node:assert/strict";
const env = {
  ...process.env,
  HOST: "127.0.0.1",
  REDIS_URL: process.env.REDIS_URL || "redis://127.0.0.1:46379",
  PORT: "43138",
  RELAY_PORT: "43139",
  ORIGIN_URL: "http://127.0.0.1:43138",
  DB_PATH: ":memory:",
  GEMINI_API_KEY: "",
  ADMIN_EMAIL: "",
  ADMIN_PASSWORD: "",
};
const children = [],
  clients = [];
async function start(file) {
  const p = spawn(process.execPath, [file], {
    env,
    stdio: ["ignore", "pipe", "inherit"],
  });
  children.push(p);
  await once(p.stdout, "data", { signal: AbortSignal.timeout(8000) });
}
try {
  await start("server.ts");
  await start("relay.ts");
  for (const port of [43138, 43139]) {
    const c = new WebSocket(
      "ws://127.0.0.1:" + port + "/ws?matchId=demo&since=0",
    );
    clients.push(c);
    c.seqs = [];
    c.on("message", (raw) => {
      const m = JSON.parse(raw);
      if (m.type === "ball") c.seqs.push(m.seq);
    });
    await once(c, "open");
  }
  await new Promise((r) => setTimeout(r, 5500));
  console.log(
    "Origin and relay",
    clients.map((c) => c.seqs),
  );
  assert.ok(clients[0].seqs.length >= 3);
  assert.deepEqual(clients[0].seqs, clients[1].seqs);
} finally {
  clients.forEach((c) => c.terminate());
  children.forEach((p) => p.kill());
}
