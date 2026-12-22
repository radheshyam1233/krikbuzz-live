import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import { deliver, fresh, points, next } from "./game.ts";
test("wide, strike rotation, over, wickets, innings rollover and points", () => {
  let s = fresh();
  for (const r of ["Wd", "1", "0", "0", "0", "0", "4"])
    s = deliver(s, r, 1).score;
  assert.deepEqual([s.runs, s.legal, s.strike, s.overRuns], [6, 6, 0, 0]);
  for (let i = 0; i < 10; i++) s = deliver(s, "W", i).score;
  assert.equal(s.ended, true);
  assert.equal(deliver(s, "0", 100).innings, 2);
  assert.deepEqual(
    [points("0-5", 5), points("6-10", 11), points("11+", 5), points("11+", 11)],
    [10, 3, 0, 10],
  );
});
test(
  "demo contract, live fan-out and ordered catch-up",
  { timeout: 30000 },
  async (t) => {
    const password = randomUUID(),
      email = "fan@example.test",
      admin = "admin@example.test";
    const proc = spawn(process.execPath, ["server.ts"], {
      env: {
        ...process.env,
        HOST: "127.0.0.1",
        DB_PATH: ":memory:",
        MONGODB_URI: "",
        PORT: "43128",
        LOCAL_TIMING_TEST: "1",
        REDIS_URL: "",
        ADMIN_EMAIL: admin,
        ADMIN_PASSWORD: password,
        GEMINI_API_KEY: "",
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
    const clients = [];
    t.after(() => {
      clients.forEach((c) => c.terminate());
      proc.kill();
    });
    await once(proc.stdout, "data");
    async function call(path, data, token, status = 200) {
      const r = await fetch(
        "http://127.0.0.1:43128/api/" +
          (path.startsWith("/") ? "matches/demo" + path : path),
        {
          method: data ? "POST" : "GET",
          body: JSON.stringify(data),
          headers: {
            "content-type": "application/json",
            authorization: "Bearer " + token,
          },
        },
      );
      assert.equal(r.status, status, path);
      return r.json();
    }
    assert.deepEqual(await call("health"), { status: "ok" });
    const fan = await call("auth/signup", {
      name: "Fan",
      email,
      password,
      role: "admin",
    });
    assert.equal(fan.user.role, "fan");
    const { token } = await call("auth/login", { email, password });
    const official = (await call("auth/login", { email: admin, password }))
      .token;
    await call("/simulate", {}, token, 403);
    await call("/simulate", {}, undefined, 401);
    const b = (await call("matches"))[0].latest;
    const pick = { ...next(b.score), bucket: "6-10" };
    await call("/predictions", pick, token);
    await call("/predictions", pick, token, 409);
    await call("/predictions", { ...pick, over: 1 }, token, 409);
    const connect = async (since) => {
      const c = new WebSocket(
        "ws://127.0.0.1:43128/ws?matchId=demo&since=" + since,
      );
      clients.push(c);
      c.frames = [];
      c.on("message", (raw) => {
        const m = JSON.parse(raw);
        c.frames.push({
          ...m,
          delay: m.startedNs
            ? Number(process.hrtime.bigint() - BigInt(m.startedNs)) / 1e6
            : undefined,
        });
      });
      await once(c, "open");
      return c;
    };
    const fans = await Promise.all(
      Array.from({ length: 50 }, () => connect(b.seq)),
    );
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    await wait(6400);
    const live = (await call("/balls?since=" + b.seq)).balls;
    assert.ok(live.length >= 2);
    const interval = live[1].at - live[0].at;
    console.log("Scheduled interval (ms)", interval);
    assert.ok(Math.abs(interval - 3000) < 150);
    const seqs = (arr) =>
      arr.filter((x) => x.type === "ball").map((x) => x.seq);
    await wait(50);
    for (const c of fans)
      assert.deepEqual(seqs(c.frames).slice(0, live.length), seqs(live));
    const times = fans.flatMap((c) =>
      c.frames.filter((x) => x.type === "ball").map((x) => x.delay),
    );
    assert.ok(times.every((n) => Number.isFinite(n) && n >= 0));
    const max = Math.max(...times);
    console.log(
      "50 clients x",
      live.length,
      "scheduled balls, maximum ms:",
      max,
    );
    assert.ok(max < 1000);
    fans[0].terminate();
    const cursor = live.at(-1).seq;
    const simulate = () => call("/simulate", {}, official);
    let ball = await simulate();
    while (ball.over < 2 || !ball.closed) ball = await simulate();
    await call("/predictions", pick, token, 409);
    assert.equal(
      (await call("/leaderboard"))[0].points,
      points(pick.bucket, ball.total),
    );
    const back = await connect(cursor);
    const final = await simulate();
    await wait(100);
    assert.deepEqual(
      seqs(back.frames),
      Array.from({ length: final.seq - cursor }, (_, i) => cursor + i + 1),
    );
    assert.deepEqual(
      seqs(back.frames),
      seqs((await call("/balls?since=" + cursor)).balls),
    );
    console.log("Replayed through live sequence", final.seq, "from", cursor);
    assert.match(
      (await call("/ask", { question: "Who is the top scorer?" }, token))
        .answer,
      /leads/,
    );
    assert.match(
      (await call("/ask", { question: "Tomorrow weather?" }, token)).answer,
      /only report/,
    );
    await call("/chat", { text: "you idiot" }, token, 422);
    for (let i = 0; i < 4; i++)
      await call("/chat", { text: "Great game" }, token);
    await call("/chat", { text: "More" }, token, 429);
    await wait(100);
    assert.equal(back.frames.filter((m) => m.type === "chat").length, 4);
    assert.equal((await call("/chat")).length, 4);
    while (!(await call("/summary"))) await simulate();
    assert.equal((await call("/summary")).highlights.length, 3);
  },
);

import express from "express";
import { DatabaseSync } from "node:sqlite";
import { allowed, installPush } from "./push.ts";
import { generateRequestDetails, generateVAPIDKeys } from "web-push";
import { randomBytes } from "node:crypto";
test("wicket only, signed push request and expired endpoint cleanup", async () => {
  const db = new DatabaseSync(":memory:");
  const sub = {
    endpoint: "https://fcm.googleapis.com/fcm/send/test",
    keys: {
      p256dh: generateVAPIDKeys().publicKey,
      auth: randomBytes(16).toString("base64url"),
    },
  };
  assert.ok(allowed(sub));
  assert.equal(allowed({ ...sub, endpoint: "https://localhost/test" }), false);
  let sent = 0,
    details,
    payload;
  const notify = installPush(express(), db, async (s, p, o) => {
    sent++;
    payload = JSON.parse(p);
    details = generateRequestDetails(s, p, o);
    throw { statusCode: 410 };
  });
  db.prepare("insert into alerts values(?,?,?)").run(
    sub.endpoint,
    1,
    JSON.stringify(sub),
  );
  await notify(deliver(fresh(), "4", 1));
  assert.equal(sent, 0);
  await notify(deliver(fresh(), "W", 2));
  assert.equal(sent, 1);
  assert.equal(payload.seq, 2);
  assert.match(payload.title, /Wicket/);
  assert.ok(details.headers.Authorization);
  assert.equal(db.prepare("select count(*) n from alerts").get().n, 0);
  db.close();
});

test("prediction stays open between overs, locks even on a wide and rolls at twenty", () => {
  let s = fresh();
  for (let i = 1; i <= 120; i++) {
    s = deliver(s, "0", i).score;
    if (i % 6 === 0 && i < 120) {
      assert.deepEqual(next(s), { innings: 1, over: i / 6 + 1 });
      const wide = deliver(s, "Wd", i + 1);
      assert.deepEqual(
        next(wide.score),
        i === 114 ? { innings: 2, over: 1 } : { innings: 1, over: i / 6 + 2 },
      );
    }
  }
  assert.deepEqual(next(s), { innings: 2, over: 1 });
});

test("all 88 batter and outcome pairs have grounded commentary", () => {
  const checks = { 0: /dot|no run|nothing|fails to score/, 1: /single|one/, 2: /two/, 3: /three/, 4: /four/, 6: /six/, W: /out|dismissed/, Wd: /One extra/ };
  const s = fresh();
  for (const [index, player] of s.bat.entries()) {
    for (const [result, expected] of Object.entries(checks)) {
      const line = deliver({ ...s, strike: index }, result, 1).commentary;
      assert.ok(line.includes(player.name));
      assert.match(line, expected);
    }
  }
});
