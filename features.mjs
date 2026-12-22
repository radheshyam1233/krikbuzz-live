import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
const proc = spawn(process.execPath, ["server.ts"], {
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: "43150",
    DB_PATH: ":memory:",
    MONGODB_URI: "",
    GEMINI_API_KEY: "",
    REDIS_URL: "",
    ADMIN_EMAIL: "",
    ADMIN_PASSWORD: "",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
let browser;
try {
  await once(proc.stdout, "data", { signal: AbortSignal.timeout(8000) });
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const p = await browser.newPage({ viewport: { width: 375, height: 790 } });
  p.setDefaultTimeout(5000);
  const url = "http://127.0.0.1:43150";
  const a = await p.request.post(url + "/api/auth/signup", {
    data: { email: "test@example.test", password: randomUUID(), name: "Test" },
  });
  assert.ok(a.ok());
  await p.addInitScript(
    (auth) => {
      localStorage.setItem("auth", JSON.stringify(auth));
      window.SpeechRecognition = class {
        start() {
          this.onstart();
          this.onresult({
            results: [[{ transcript: "Who is the top scorer?" }]],
          });
          this.onend();
        }
      };
      let sub = null;
      Notification.requestPermission = async () => "granted";
      PushManager.prototype.getSubscription = async () => sub;
      PushManager.prototype.subscribe = async () =>
        (sub = {
          endpoint: "https://fcm.googleapis.com/fcm/send/test",
          keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) },
          unsubscribe: async () => {
            sub = null;
          },
        });
    },
    await a.json(),
  );
  await p.goto(url);
  await p.locator(".score").waitFor();
  await p.getByText("Ask", { exact: true }).first().click();
  await p.getByText("Use microphone").click();
  await p.getByText(/Ball #/).waitFor();
  assert.equal(
    await p.getByLabel("Question", { exact: true }).inputValue(),
    "Who is the top scorer?",
  );
  console.log("Simulated speech reached authenticated Q&A");
  await p.getByText("Enable alerts").click();
  await p.getByText("Turn off alerts").click();
  await p.getByText("Enable alerts").waitFor();
  console.log("Simulated push subscription and unsubscribe passed");
} finally {
  await browser?.close();
  proc.kill();
}
