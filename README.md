# Krikbuzz Live

**[Open Krikbuzz Live](https://krikbuzz-live-2hcu.onrender.com)**

A mobile-first cricket centre for the simulated T20 match **demo**. Mumbai Waves and Delhi Falcons alternate independent innings. The simulator runs every 3 seconds, while the server is awake. This is synthetic cricket, with no external sports feed.

## Run locally

To view the deployed match without installing anything, [Open Krikbuzz Live](https://krikbuzz-live-2hcu.onrender.com).

To run a separate copy on your computer, use Node 26 (tested with 26.13.1) and npm. From the repository run

    npm ci
    npm run build
    npm start

Once the local server starts, open `http://127.0.0.1:3000` on this computer. Keep the terminal running. Local scores and accounts are separate from the deployed match. One process serves the built React client, API and WebSockets. Rebuild after client edits. Restart after server edits. On Windows use npm.cmd if PowerShell blocks npm.ps1.

### Test logins

For a live test, create a fresh fan login with a unique address such as fan-<your-random-suffix>@example.test and a disposable password. Sign out and sign back in to verify login. A shared public admin login would let anyone advance the match. Use npm test for isolated admin and fan accounts with temporary credentials.

Anyone can read the feed and standings. Choose Sign in → Create a fan account. Use an address such as fan@example.test and a new password of at least eight characters. There is no shared password. To exercise admin access, copy .env.example to .env, set ADMIN_EMAIL to a fresh address and ADMIN_PASSWORD to a unique value of 12+ characters before starting. Log in with those values. The seed only inserts a new account and never promotes an existing fan or rotates its password. Do not publish .env or the SQLite database.

### Checks

- npm test launches an isolated in-memory server on port 43128 with temporary credentials and no external AI. It covers scoring, auth, role rejection, predictions, chat, Q&A, replay, highlights and 50 simultaneous sockets. The test compares monotonic timestamps from the start of each server tick to client receipt on the same computer.
- With the app running, node browser.mjs uses installed Google Chrome through Playwright. It checks all tabs at 320, 390 and 1280 px and reads the scorecard after an offline reload.
- Local verification on 22 Dec 2026 passed the TypeScript/Vite build and the Node test suite. In the clean local run, 50 clients received two scheduled deliveries each with maximum delay 7.21 ms (rounded up). A client resumed after sequence 3 through 14, matching HTTP replay. Chrome passed the checks above. Repeat these measurements on the eventual host. No public latency result is claimed.

### Feature status

- Persistent users, sessions, balls, predictions, leaderboard and chat use SQLite WAL. Every ball has a unique integer sequence. Wides add one extra without consuming a legal ball. The simplified simulator omits no-balls, byes, targets and bowling figures.
- Predictions use one-based innings and over numbers. Pick the next over during the current one. During over 20 pick over 1 of the next innings. The first ever over has no pre-match window. Picks for an over skipped by an early all-out are shown as cancelled. The window remains open through the interval between overs and locks on the first delivery, even a wide. Leaderboard points accumulate across innings.
- Chat allows five attempts per rolling ten seconds per account. Rejected messages consume slots. With no key, a limited English/Hinglish blocklist handles abuse and the reviewed Gemini library supplies commentary. Question matching covers a small set of supported phrasings.
- For Gemini set GEMINI_API_KEY and optionally GEMINI_MODEL in .env and restart. The server sends ball facts, user questions, chat text or highlight candidates to Google. Never put the key in the client. Test with a suitable model and quota before submission. At 3 seconds per ball, commentary alone can trigger 28,800 requests/day. Live Gemini 3.1 Flash-Lite sample calls passed commentary, top scorer, unsupported question refusal, safe chat and abusive chat checks. Set BACKGROUND_AI_LIMIT=5 for a limited local demo. This caps automated commentary and recap calls combined per process, then uses the reviewed commentary library and local highlight ranking. Interactive questions and moderation are separate. Omitting the limit enables continuous background calls. When enabled, unavailable moderation returns 503. Commentary keeps its instant line and Q&A falls back to local matching on provider failure.
- PWA offline scorecard after an initial online visit. Voice input appears when the browser exposes speech recognition and requires permission. A simulated transcript passed the authenticated Q&A flow. Physical microphone recognition still needs device testing. Three highlights per completed innings use local ranking or Gemini selection. Web Push and an optional Redis WebSocket relay are included.

### Deployment checklist

For a Docker host, run `docker compose up -d --build` from the project directory. The included Compose configuration starts the app, a private Redis broker and a relay. It binds the app and relay to loopback on ports 3000 and 3001 for a host HTTPS reverse proxy. Route HTTP to 3000 and balance WebSocket upgrades on /ws across both ports. The named volume keeps match data. Set the provider secrets in the host environment. The default five-call background limit is for testing. Confirm quota and cost before increasing it. Docker Compose has not been exercised locally.

Deploy the Dockerfile as one Render web service with health path /api/health. Set MONGODB_URI privately for an Atlas user with readWrite on krikbuzz. Allow the service outbound ranges in Atlas. Set GEMINI_API_KEY privately for AI and BACKGROUND_AI_LIMIT=5 to limit automated requests per process. Never commit credentials. The setup response means configuration is incomplete. Check for status ok and a changing score. Free hosting can sleep between visits, pausing simulation. Allow time for a cold start and check availability before the demo. Monitor provider quotas and database size. For local SQLite persistence without Atlas, mount /data and set DB_PATH=/data/match.sqlite.

### AI usage log

OpenAI Codex generated the implementation, tests, styling and documentation from the supplied contest brief, ran local checks and revised the code. Gemini also generated a library of 88 lines from the 11 simulated batter names and eight possible outcomes. Codex reviewed the lines and corrected wide attribution and ambiguous wording. Each delivery immediately selects its matching line from commentary.ts. With a key and remaining background budget, a live Gemini response can replace it asynchronously. Repeated identical deliveries can reuse text. This does not make a fresh model request for every delivery. Review the code, run the tests and make your own changes before attesting to authorship or understanding. Keep genuine dated commits. See ARCHITECTURE.md for a guided review.

## Alerts, voice and relay testing

Sign in and choose Enable alerts in the Wicket alerts card. Use a secure origin or localhost and grant browser permission. Turn off alerts on shared devices before leaving. The service worker handles push and notification clicks. VAPID keys are stored in SQLite. Set VAPID_SUBJECT to your real mailto: contact or HTTPS site for deployment. Push service availability and browser restrictions vary. Alerts continue while subscribed, even after closing the tab. The demo can generate frequent wickets.

Open Ask and press Use microphone. Allow microphone access and say “Who is the top scorer?” The transcript uses the same authenticated route as a typed question. When Gemini is configured, the microphone records a maximum of ten seconds. Press Stop & ask to send the recording to Gemini for transcription. Cancel discards an active recording. The server does not persist audio. Browser dictation is an alternative that may use the browser vendor’s speech service. The recording flow was tested with synthetic speech through Chrome and Gemini, not with a physical microphone.

Run node features.mjs for an isolated Chrome test with simulated speech and push APIs. npm test also builds a signed encrypted Web Push request without contacting a device and exercises expired subscription removal. For live push testing, run node push-test.mjs with Google Chrome and network access. It uses a temporary profile and an isolated in-memory match, registers a real push subscription, closes the match tab, simulates a wicket and checks the service worker notification for its sequence, batter and score before unsubscribing. This passed locally on 22 December 2026. Desktop notification visibility and phone permissions depend on the device.

To add a second socket hub, set REDIS_URL on both processes, start npm start once, then npm run relay in another terminal. Point ORIGIN_URL at the primary HTTP service. Route /ws to either the primary or relay (default 3001) and all other app requests to the primary. Keep Redis private. Run node relay-test.mjs with REDIS_URL exported in the shell pointing to an isolated test broker (default redis://127.0.0.1:46379). On 22 December 2026, real Redis 8.12.2 (Windows community build) passed the local two-hub test. All 25 origin and 25 relay clients received sequences 1, 2 and 3. A reconnected relay client received 4 and 5 in order. The temporary broker was stopped after testing. The everyday local app remains single-instance until Redis is configured. The live Render deployment uses one instance. Multi-instance hosting and failover remain unverified.
The scoreboard counts down to the next scheduled delivery. Scroll into commentary or select Pause feed to hold a reading position. Use the new-ball count to catch up. With the app running, node pace-test.mjs checks countdown, scoring effects, reduced motion and feed pause using deterministic browser events.
## Visual assets

The night stadium in public/stadium.png was generated with the built-in OpenAI image generation tool. Manrope and Space Grotesk are served locally through Fontsource. Interface icons use Lucide React.

Final image prompt

Photorealistic premium sports broadcast background, panoramic ultra wide 3:1 banner. Night cricket stadium in India. Dramatic cinematic view from high in the stands down onto a vivid emerald oval cricket field, central tan cricket pitch positioned at 72% across the frame and 62% down, tiny scattered players, crowd sparkling, luminous turquoise blue and white floodlights on high towers, thin violet haze, deep midnight navy sky. The left 40 percent fades naturally into dark navy shadow, detail focused on right. Stadium rim and floodlights near middle height to allow a wide crop. No foreground people, no words, logos, numbers, UI, graphics or watermark. Crisp atmospheric sports photography.
Optional end-to-end test with Gemini enabled and Chrome installed — run node voice-predict.mjs path-to-synthetic-speech.wav with a short spoken cricket question. It uses a temporary in-memory match, a synthetic microphone and live provider calls. Do not use private audio.
 
The live match banner uses public/batter.png, created with the built-in OpenAI image generation tool. The scoring pulse displays up to 12 deliveries in the current innings, including wides. Navigation moves to the bottom at widths of 900 px or less. Motion follows the device reduced-motion setting.

Final banner prompt

Original editorial sports illustration for a wide 2.3:1 cricket scoreboard banner. No text, no numbers, no logos. Flat bold screenprinted sports poster with crisp graphic cut shapes, kinetic diagonal ribbons, light halftone grain. Very dark ink midnight indigo background across the entire left half, empty negative space there for future text. On right half only, one athletic adult male cricket batsman, in a brilliant electric lime yellow uniform with purple accents, batting helmet with a face grille, padded gloves and leg guards. Powerful dynamic three-quarter waist-up follow-through with both hands holding one cricket bat high in the air, bat pointing toward upper right. Face in shadow, anonymous. Strong dramatic violet and lavender highlights. Bright saturated periwinkle purple arch behind the player, abstract dark indigo stadium silhouettes and sharp lavender speed lines bursting toward right. Small hot coral cricket ball trailing a thin white arc above him. Athlete's helmet centred at x=72% y=36%, keep bat tip and head in frame. Bottom edge fades to dark blue. Premium modern graphic novel athletic campaign. No signage or typography anywhere.



