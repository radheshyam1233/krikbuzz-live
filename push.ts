import * as webpush from "web-push";
import type { DatabaseSync } from "node:sqlite";
import type { Express } from "express";
import type { Ball } from "./game.ts";

export function allowed(sub: any) {
  try {
    const url = new URL(sub.endpoint);
    const host = url.hostname;
    return (
      typeof sub.endpoint === "string" &&
      sub.endpoint.length < 2048 &&
      url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      (host === "fcm.googleapis.com" ||
        host === "updates.push.services.mozilla.com" ||
        host === "web.push.apple.com" ||
        host.endsWith(".notify.windows.com")) &&
      /^[\w-]{87}$/.test(sub.keys.p256dh) &&
      /^[\w-]{22}$/.test(sub.keys.auth)
    );
  } catch {
    return false;
  }
}
export function installPush(
  app: Express,
  db: DatabaseSync,
  send = webpush.sendNotification,
  persist = async () => {},
) {
  db.exec(
    "create table if not exists vapid(id integer primary key,public text,private text); create table if not exists alerts(endpoint text primary key,uid integer,subscription text)",
  );
  if (!db.prepare("select id from vapid").get()) {
    const pair = webpush.generateVAPIDKeys();
    db.prepare("insert or ignore into vapid values(1,?,?)").run(
      pair.publicKey,
      pair.privateKey,
    );
  }
  const pair = db.prepare("select * from vapid where id=1").get()!;
  const vapidDetails = {
    subject: process.env.VAPID_SUBJECT || "https://example.org/krikbuzz",
    publicKey: String(pair.public),
    privateKey: String(pair.private),
  };
  const path = "/api/matches/demo/alerts";
  app.get(path, (_, res) => res.json({ publicKey: pair.public }));
  app.post(path, async (req, res) => {
    const sub = req.body?.subscription;
    if (!allowed(sub))
      return res
        .status(400)
        .json({ error: "Unsupported push service or invalid subscription." });
    const uid = res.locals.u.id;
    if (req.body.enabled === false)
      db.prepare("delete from alerts where endpoint=? and uid=?").run(
        sub.endpoint,
        uid,
      );
    else {
      if (
        (db
          .prepare("select count(*) n from alerts where uid=? and endpoint<>?")
          .get(uid, sub.endpoint)!.n as number) >= 5
      )
        return res
          .status(429)
          .json({ error: "Five devices already registered." });
      db.prepare("insert or replace into alerts values(?,?,?)").run(
        sub.endpoint,
        uid,
        JSON.stringify({ endpoint: sub.endpoint, keys: sub.keys }),
      );
    }
    await persist();
    res.json({ ok: true });
  });
  return async function notify(b: Ball) {
    if (b.result !== "W") return;
    const payload = JSON.stringify({
      title: "Wicket! " + b.batter + " is out",
      body:
        b.score.team +
        " · " +
        b.score.runs +
        "/" +
        b.score.wickets +
        " after " +
        b.overs +
        " overs",
      seq: b.seq,
    });
    for (const row of db.prepare("select * from alerts").all()) {
      try {
        await send(JSON.parse(String(row.subscription)), payload, {
          vapidDetails,
          TTL: 60,
          timeout: 5000,
        });
      } catch (e: any) {
        if ([404, 410].includes(e.statusCode))
          db.prepare("delete from alerts where endpoint=?").run(row.endpoint);
        else console.warn("Push delivery failed", e.statusCode || "network");
      }
    }
  };
}
