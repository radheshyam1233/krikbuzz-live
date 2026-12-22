import "dotenv/config";
import { createClient } from "redis";
import { WebSocketServer, WebSocket } from "ws";
import { createServer } from "node:http";
if (!process.env.REDIS_URL) throw Error("Set REDIS_URL for the relay");
const origin = process.env.ORIGIN_URL || "http://127.0.0.1:3000";
const redis = createClient({ RESP: 2, url: process.env.REDIS_URL });
const server = createServer((req, res) => {
  res.writeHead(req.url === "/api/health" && redis.isReady ? 200 : 503);
  res.end(JSON.stringify({ status: redis.isReady ? "ok" : "offline" }));
});
const hub = new WebSocketServer({ server, path: "/ws", maxPayload: 1024 });
const listeners = new Map<WebSocket, (raw: string) => void>();
redis.on("error", () => console.warn("Relay Redis connection unavailable"));
redis.on("reconnecting", () => {
  for (const c of hub.clients) c.terminate();
});
await redis.connect();
await redis.subscribe("krikbuzz:demo", (raw) => {
  for (const accept of listeners.values()) accept(raw);
});
hub.on("connection", async (c, req) => {
  const params = new URL(req.url!, "http://localhost").searchParams;
  const value = params.get("since") ?? "0";
  let cursor = Number(value);
  if (
    params.get("matchId") !== "demo" ||
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(cursor)
  )
    return c.close(1008, "Invalid cursor");
  if (!redis.isReady) return c.close(1013);
  let queue: string[] | null = [];
  function forward(raw: string) {
    if (c.readyState !== WebSocket.OPEN) return;
    const m = JSON.parse(raw);
    if (m.type === "ball") {
      if (m.seq <= cursor) return;
      if (m.seq !== cursor + 1) return c.close(1013, "Reconnect to replay gap");
      cursor = m.seq;
    }
    if (c.bufferedAmount > 8e6) return c.terminate();
    c.send(raw);
  }
  // Subscribe before reading history. Drop live duplicates already present in replay.
  listeners.set(c, (raw) => {
    if (queue) queue.push(raw);
    else forward(raw);
  });
  c.once("close", () => listeners.delete(c));
  try {
    const response = await fetch(
      origin + "/api/matches/demo/balls?since=" + cursor,
      { signal: AbortSignal.timeout(10000) },
    );
    if (!response.ok) throw Error();
    for (const b of (await response.json()).balls) forward(JSON.stringify(b));
    for (const raw of queue) forward(raw);
    queue = null;
  } catch {
    c.close(1013, "Replay unavailable");
  }
});
server.listen(
  Number(process.env.RELAY_PORT || 3001),
  process.env.HOST || "127.0.0.1",
  () => console.log("Relay ready"),
);
