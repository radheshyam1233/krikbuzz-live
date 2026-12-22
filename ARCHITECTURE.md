# Architecture and solo walkthrough

    React + Tailwind ── REST + Bearer ──► Express ──► SQLite (memory on Render, WAL locally)
           ▲                              │           ▲
           │                              └──► Gemini │
           └── /ws ◄── ws hub ◄── commit ◄── 3 s simulator
                         ▲
                         └── delayed commentary, chat, standings, recap

    Render SQLite ──► compressed snapshots and blocks ──► MongoDB Atlas
    Ball facts ──► reviewed Gemini library ──► immediate commentary
    Optional Gemini request ──► asynchronous commentary update

## Data model

users holds unique email, display name, salted scrypt hash and server-assigned role. sessions maps a SHA-256 token digest to a user and expiry. The browser keeps the opaque bearer token locally. Sign out clears it locally. A copied token remains valid for up to seven days. Protect against XSS and add server-side revocation before wider use.

balls stores seq as the integer primary key plus the full delivery and post-ball score as JSON. The latest row restores the innings and next sequence after restart. Earlier deliveries retain their own snapshots. Denormalization trades disk for simple replay. picks uses a composite primary key (uid, innings, over). A null points value is pending. chat stores uid, text and time. summaries stores one recap per innings. All tables describe one match, demo. More matches would need match_id in keys and room-specific fan-out.

## Contract

GET /api/health returns {"status":"ok"}. POST /api/auth/signup takes email, password, name. POST /api/auth/login takes email, password. Both return token and user. GET /api/matches lists the demo snapshot. Connect to /ws?matchId=demo&since=0 or resume with the last processed sequence. Only type=ball advances the cursor. Other types are commentary, chat, leaderboard and summary.

Under /api/matches/demo the public reads are GET /balls?since=0 returning {balls}, GET /leaderboard, GET /chat and GET /summary. Send Authorization Bearer with the issued token for GET /predictions, POST /predictions {innings,over,bucket}, POST /chat {text}, POST /ask {question} and admin POST /simulate {}. The last route generates one extra delivery. A missing token returns 401, a fan attempting simulation gets 403, duplicate or closed picks get 409, abusive chat gets 422 and excess chat gets 429.

## Twenty-minute rehearsal

**0–4 minutes · game.ts** Start with fresh, deliver and next. Walk through a wide, single, wicket and sixth legal ball. A wide changes runs but leaves legal count and batter balls unchanged. Odd runs rotate strike and over closure swaps again. Run rate is six times runs divided by legal balls. An innings ends at 120 legal deliveries or ten wickets. Sequence never resets.

**4–8 minutes · server.ts** Trace tick. SQLite commits the new snapshot and settled picks together before broadcasting. A crash before commit leaves neither change. A crash after commit can be recovered by replay. The ball handler does not await Gemini. The synchronous connection callback reads strictly greater sequences in ascending order and queues them before a timer can run on the same event loop. The socket preserves order. Try closing a client at 41 and reconnecting after 44. Expect 42, 43 and 44 before 45. The UI initially requests a recent window, keeps 40 snapshots and displays 20. During the same page session it resumes at the last processed sequence. A full reload starts a fresh recent window.

**8–12 minutes · integrity** Explain why a submitted role is ignored. The session joins to the stored user on every protected request. A valid pick must target the next over calculated on the server. The check and insert have no asynchronous gap. The database key rejects duplicates. At over close compare ordered bucket indices with the actual total. Distance zero earns 10, one earns 3, two earns 0. Chat timestamps are reserved before awaiting moderation, preventing concurrent posts from skipping the limit.

**12–16 minutes · ai.ts** Ask who leads, then ask about tomorrow. The model chooses a permitted intent. The server returns a prebuilt fact from the committed snapshot or refuses. Free-form model numbers never become Q&A output. A wrong classification can still select the wrong fact. The last-ball answer uses raw delivery fields. Commentary is less constrained and can still be inaccurate. An instant template ships first. A later line updates the same sequence. Recap selection accepts three distinct existing sequence IDs only. Test both provider success and failure with a real key before presenting AI.

**16–20 minutes · failure and scale** Show test.mjs and browser.mjs. At 100,000 fans, serialization is shared but socket writes, outbound bandwidth, queues and reconnect storms grow. A full-history replay currently loads every requested row into memory and blocks the event loop. The live broadcast drops very slow sockets above 8 MB buffered. Plan paginated catch-up with a replay watermark and queued live tail, compact event payloads and periodic snapshots. Use a single elected simulator, PostgreSQL transactions with unique keys, a transactional outbox, Redis distribution to multiple hubs, shared rate limits and durable replay after pub/sub gaps. Add heartbeat monitoring, bounded AI queues, quota controls and load tests from other networks. SQLite, the in-memory limiter and one Node process are deliberate local constraints.

## Optional fan-out and alerts

The primary remains the only simulator, HTTP writer and notification sender. It publishes each event to krikbuzz:demo when Redis is ready. relay.ts subscribes before accepting sockets. It queues incoming events while fetching HTTP replay, skips duplicate ball sequences, then switches to live delivery. A sequence gap closes that socket so the client can reconnect. Pub/sub has no durable history. Publisher outages can stall relay clients until publishing resumes. The primary hub remains independent.

After committing a wicket, the primary schedules push work outside the delivery path. push.ts limits supported service origins, requires authentication, stores up to five device endpoints per account and removes 404/410 subscriptions. Browser permission and registration happen only after the user presses the button. The service worker receives a short-lived encrypted message, shows the score, and focuses or opens the match when tapped. Large audiences would need a durable worker queue, retries and bounded concurrency.

## Render and Atlas

With MONGODB_URI, SQLite runs in memory for queries. Atlas stores a compressed, versioned snapshot of the application tables and recent deliveries. Older deliveries move into blocks of 128. Restart loads the stored rows before serving matches. A transaction protects updates and version checks detect conflicting writers. Run one simulator. Redis fan-out does not coordinate independent writers.

Run node atlas-test.mjs after npm ci to test recovery using a temporary local MongoDB replica set. The first run downloads a MongoDB binary. This test does not use cloud credentials. The snapshot rewrites non-delivery tables on each save. Monitor transfer, storage and the 16 MiB BSON document limit. At larger scale, move those tables into separate collections with incremental writes.