import { chromium } from "playwright";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
const password = randomUUID(),
  email = "push@example.test";
const origin = "http://127.0.0.1:43163";
const server = spawn(process.execPath, ["server.ts"], {
  env: {
    ...process.env,
    DB_PATH: ":memory:",
    MONGODB_URI: "",
    ADMIN_EMAIL: email,
    ADMIN_PASSWORD: password,
    GEMINI_API_KEY: "",
    REDIS_URL: "",
    HOST: "127.0.0.1",
    PORT: "43163",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
let context;
try {
  await once(server.stdout, "data", { signal: AbortSignal.timeout(8000) });
  context = await chromium.launchPersistentContext("", {
    channel: "chrome",
    headless: true,
    ignoreDefaultArgs: ["--disable-background-networking"],
  });
  await context.grantPermissions(["notifications"], { origin });
  let p = await context.newPage();
  const auth = await (
    await p.request.post(origin + "/api/auth/login", {
      data: { email, password },
    })
  ).json();
  await p.addInitScript(
    (a) => localStorage.setItem("auth", JSON.stringify(a)),
    auth,
  );
  await p.goto(origin);
  await p.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const cdp = await context.newCDPSession(p);
  let registrationId;
  cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    for (const r of registrations)
      if (r.scopeURL === origin + "/") registrationId = r.registrationId;
  });
  await cdp.send("ServiceWorker.enable");
  const notifications = () =>
    p.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      return (await reg.getNotifications()).map((n) => ({
        title: n.title,
        tag: n.tag,
        body: n.body,
      }));
    });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(300);
  assert.ok(registrationId);
  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin,
    registrationId,
    data: JSON.stringify({
      title: "Wicket! Local test",
      body: "Test innings",
      seq: 0,
    }),
  });
  await wait(700);
  assert.ok((await notifications()).some((n) => n.tag === "wicket-0"));
  console.log(
    "Chrome service worker rendered a test notification from injected push",
  );
  await p.getByText("Enable alerts", { exact: true }).click({ timeout: 6000 });
  try {
    await p
      .getByText("Turn off alerts", { exact: true })
      .waitFor({ timeout: 18000 });
  } catch {
    console.log(
      "Subscription error:",
      await p.locator("[role=alert]:visible").allTextContents(),
    );
    throw Error("Chrome push subscription unavailable");
  }
  console.log("Live subscription registered");
  const worker = context.serviceWorkers()[0];
  await p.close();
  let ball;
  for (let i = 0; i < 160; i++) {
    ball = await (
      await context.request.post(origin + "/api/matches/demo/simulate", {
        headers: { Authorization: "Bearer " + auth.token },
      })
    ).json();
    if (ball.result === "W") break;
  }
  assert.equal(ball.result, "W");
  let found;
  for (let i = 0; i < 30 && !found; i++) {
    await wait(500);
    found = (
      await worker.evaluate(async () =>
        (await self.registration.getNotifications()).map((n) => ({
          tag: n.tag,
          title: n.title,
          body: n.body,
        })),
      )
    ).find((n) => n.tag === "wicket-" + ball.seq);
  }
  assert.ok(found, "Provider did not deliver the wicket in 15 seconds");
  assert.ok(found.title.includes(ball.batter));
  assert.ok(found.body.includes(ball.score.runs + "/" + ball.score.wickets));
  console.log(
    "Real Web Push delivered with match tab closed for wicket",
    ball.seq,
  );
  p = await context.newPage();
  await p.goto(origin);
  await p.getByText("Turn off alerts", { exact: true }).click();
  await p
    .getByText("Enable alerts", { exact: true })
    .waitFor({ timeout: 5000 });
} finally {
  await context?.close();
  server.kill();
}
