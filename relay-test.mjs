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
  MONGODB_URI: "",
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

  async function join(port, since = 0) {
    const c = new WebSocket(
      "ws://127.0.0.1:" + port + "/ws?matchId=demo&since=" + since,
    );
    clients.push(c);
    c.seqs = [];
    c.on("message", (raw) => {
      const m = JSON.parse(raw);
      if (m.type === "ball") c.seqs.push(m.seq);
    });
    await once(c, "open", { signal: AbortSignal.timeout(5000) });
    return c;
  }
  await Promise.all(
    Array.from({ length: 50 }, (_, i) => join(i % 2 ? 43139 : 43138)),
  );
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(6500);
  const expected = clients[0].seqs.slice();
  assert.ok(expected.length >= 3);
  for (const c of clients) assert.deepEqual(c.seqs, expected);
  console.log(
    "25 origin + 25 relay sockets received identical sequences:",
    expected,
  );
  const cursor = expected.at(-1);
  clients[1].terminate();
  await wait(3100);
  const back = await join(43139, cursor);
  await wait(3100);
  assert.ok(back.seqs.length >= 2);
  assert.deepEqual(
    back.seqs,
    clients[0].seqs.filter((n) => n > cursor),
  );
  console.log("Relay reconnect, replay and live:", back.seqs);
} finally {
  clients.forEach((c) => c.terminate());
  children.forEach((p) => p.kill());
}
