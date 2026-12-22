import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { points } from "./game.ts";
if (!process.argv[2])
  throw Error(
    "Provide a synthetic WAV fixture. This opt-in test sends audio to Gemini.",
  );
const password = randomUUID(),
  email = "admin@example.test";
const proc = spawn(process.execPath, ["server.ts"], {
  env: {
    ...process.env,
    PORT: "43160",
    HOST: "127.0.0.1",
    DB_PATH: ":memory:",
    MONGODB_URI: "",
    BACKGROUND_AI_LIMIT: "0",
    ADMIN_EMAIL: email,
    ADMIN_PASSWORD: password,
    REDIS_URL: "",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
let browser;
try {
  await once(proc.stdout, "data", { signal: AbortSignal.timeout(8000) });
  browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--use-file-for-fake-audio-capture=" + resolve(process.argv[2]),
    ],
  });
  const p = await browser.newPage({ viewport: { width: 390, height: 820 } });
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => console.log(e.message));
  const url = "http://127.0.0.1:43160",
    root = url + "/api/matches/demo";
  const admin = await (
    await p.request.post(url + "/api/auth/login", { data: { email, password } })
  ).json();
  const fan = await (
    await p.request.post(url + "/api/auth/signup", {
      data: { email: "test@example.test", name: "Fan", password },
    })
  ).json();
  await p.addInitScript(
    (auth) => localStorage.setItem("auth", JSON.stringify(auth)),
    fan,
  );
  await p.goto(url);
  await p.locator(".score").waitFor();
  await p.getByText("Predict", { exact: true }).click();
  const simulate = async () =>
    await (
      await p.request.post(root + "/simulate", {
        headers: { Authorization: "Bearer " + admin.token },
      })
    ).json();
  let b = await simulate();
  while (!b.closed) b = await simulate();
  await p.locator(".pick").nth(1).click();
  await p.getByText("Your prediction is locked").waitFor();
  assert.equal(await p.locator(".pick:disabled").count(), 3);

  b = await simulate();
  await p.getByText("In play", { exact: true }).waitFor();
  assert.equal(
    (
      await p.request.post(root + "/predictions", {
        headers: { Authorization: "Bearer " + fan.token },
        data: { innings: 1, over: 2, bucket: "11+" },
      })
    ).status(),
    409,
  );
  while (!b.closed) b = await simulate();
  const score = points("6-10", b.total);

  await p
    .getByText(score + " pts", { exact: true })
    .first()
    .waitFor();
  assert.equal(
    (await (await p.request.get(root + "/leaderboard")).json())[0].points,
    score,
  );
  console.log(
    "Prediction at end of over 1, locked after delivery, over 2 total",
    b.total,
    "points",
    score,
  );
  await p.getByText("Ask", { exact: true }).first().click();
  await p.getByText("Use microphone", { exact: true }).click();
  await p.getByText("Stop & ask", { exact: true }).waitFor();
  await p.waitForTimeout(4900);
  await p.getByText("Stop & ask", { exact: true }).click();
  await p.waitForFunction(
    () =>
      document.querySelector("textarea").value ||
      document.querySelector(".voice p").textContent.includes("could not"),
    null,
    { timeout: 22000 },
  );
  console.log("Heard:", await p.getByLabel("Question").inputValue());
  await p.getByText(/Ball #/).waitFor({ timeout: 12000 });
  console.log("Reply:", await p.getByText(/Ball #/).innerText());
} finally {
  await browser?.close();
  proc.kill();
}
