import { chromium } from "playwright";
import assert from "node:assert/strict";
import { deliver, fresh } from "./game.ts";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 700 } });
  page.setDefaultTimeout(5000);
  let socket;
  let score = fresh(),
    seq = 0;
  const make = (result) => {
    const b = deliver(score, result, ++seq);
    score = b.score;
    return { ...b, nextAt: Date.now() + 3000 };
  };
  const history = Array.from({ length: 20 }, () => make("1"));
  await page.route("**/api/matches", (route) =>
    route.fulfill({
      json: [
        {
          latest: history.at(-1),
          serverTime: Date.now(),
          nextAt: Date.now() + 3000,
        },
      ],
    }),
  );
  await page.routeWebSocket("**/ws?*", (ws) => {
    socket = ws;
    for (const b of history) ws.send(JSON.stringify(b));
  });
  await page.goto("http://127.0.0.1:3000");
  await page.locator('[data-seq="20"]').waitFor();
  await page.getByText("Next ball in 2s").waitFor();
  await page
    .locator('[data-seq="12"]')
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.getByText("Resume feed").waitFor();
  const top = async () =>
    Math.round((await page.locator('[data-seq="12"]').boundingBox()).y);
  const before = await top();
  for (const result of ["4", "6", "W"]) {
    socket.send(JSON.stringify(make(result)));
    await page.locator(".hit.r" + result).waitFor();
    assert.equal(await top(), before);
  }
  await page.getByText("Show 3 new").click();
  await page.locator('[data-seq="23"]').waitFor();
  await page.getByText("Pause feed").click();
  socket.send(JSON.stringify(make("1")));
  await page.getByText("Show 1 new").click();
  await page.locator('[data-seq="24"]').waitFor();
  await page.emulateMedia({ reducedMotion: "reduce" });
  socket.send(JSON.stringify(make("6")));
  assert.equal(
    await page
      .locator(".hit")
      .evaluate((el) => getComputedStyle(el).animationName),
    "none",
  );
  console.log(
    "Countdown, 4/6/W, reading position, manual pause, catch-up and reduced motion passed",
  );
} finally {
  await browser.close();
}
