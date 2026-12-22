import { MongoClient } from "mongodb";
import { gzipSync, gunzipSync } from "node:zlib";
import type { DatabaseSync } from "node:sqlite";
import type { Ball } from "./game.ts";

const tables = [
  "users",
  "sessions",
  "picks",
  "chat",
  "summaries",
  "vapid",
  "alerts",
];
const pack = (value: unknown) => gzipSync(JSON.stringify(value), { level: 3 });
const unpack = (data: Buffer) => JSON.parse(gunzipSync(data).toString());
const size = 128;
// One writer. Keep the current and previous block hot for delayed commentary.
export async function openAtlas(db: DatabaseSync, uri: string) {
  const client = new MongoClient(uri, {
    promoteBuffers: true,
    serverSelectionTimeoutMS: 12000,
    maxPoolSize: 5,
  });
  await client.connect();
  const store = client
    .db("krikbuzz")
    .collection<{ _id: number; version: number; data: Buffer }>("match_blocks");
  const head = await store.findOne({ _id: 0 });
  let version = head?.version ?? 0,
    archived = 0;
  if (head) {
    const state = unpack(head.data);
    archived = state.archived;
    db.exec("begin");
    for (const table of tables) {
      for (const row of state.tables[table]) {
        const values = Object.values(row) as (number | string | null)[];
        db.prepare(
          "insert into " +
            table +
            " values(" +
            values.map(() => "?").join(",") +
            ")",
        ).run(...values);
      }
    }
    const insert = db.prepare("insert into balls values(?,?)");
    for (const b of state.balls) insert.run(b.seq, JSON.stringify(b));
    db.exec("commit");
  }
  let pending = Promise.resolve();
  function save() {
    pending = pending
      .then(async () => {
        const rows = db
          .prepare("select data from balls order by seq")
          .all()
          .map((r) => JSON.parse(String(r.data)) as Ball);
        const old = rows.length >= size * 2 ? rows.splice(0, size) : [];
        const through = old.at(-1)?.seq ?? archived;
        db.prepare("delete from sessions where expires<=?").run(Date.now());
        const snapshot = Object.fromEntries(
          tables.map((t) => [t, db.prepare("select * from " + t).all()]),
        );
        const data = pack({ archived: through, tables: snapshot, balls: rows });
        // Archive and head change together so a replaced Render process cannot overwrite newer state.
        await client.withSession(async (session) =>
          session.withTransaction(
            async () => {
              if (old.length)
                await store.insertOne(
                  { _id: through, data: pack(old), version: 1 },
                  { session },
                );
              const result = await store.replaceOne(
                { _id: 0, version },
                { version: version + 1, data },
                { upsert: version === 0, session },
              );
              if (!result.matchedCount && !result.upsertedCount)
                throw Error("Stale writer");
            },
            { writeConcern: { w: "majority" } },
          ),
        );
        version++;
        if (old.length) {
          archived = through;
          db.prepare("delete from balls where seq<=?").run(through);
        }
      })
      .catch(() => {
        console.error(
          "Atlas checkpoint failed. Restarting from last committed version.",
        );
        process.exit(1);
      });
    return pending;
  }
  async function* history(since: number, end: number) {
    const boundary = archived;
    const recent = db
      .prepare("select data from balls where seq>? and seq<=? order by seq")
      .all(since, end);
    if (since < boundary) {
      for await (const doc of store
        .find({ _id: { $gt: since, $lte: boundary } })
        .sort({ _id: 1 })) {
        for (const b of unpack(doc.data) as Ball[])
          if (b.seq > since && b.seq <= end) yield b;
      }
    }
    for (const row of recent) yield JSON.parse(String(row.data)) as Ball;
  }
  return { save, history };
}
