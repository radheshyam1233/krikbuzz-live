import { chromium } from "playwright";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
  page.setDefaultTimeout(8000);
  page.on("pageerror", console.error);
  await page.goto("http://127.0.0.1:3000");
  await page.locator(".score").waitFor();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 780 });
    for (const label of [
      "Scorecard",
      "Predict",
      "Fan chat",
      "Ask",
      "Live feed",
    ]) {
      await page
        .getByRole("button", { name: label, exact: true })
        .first()
        .click();
      if (
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        )
      )
        throw Error("Overflow " + label + width);
    }
    console.log(width, "all tabs fit");
  }
  await page.setViewportSize({ width: 390, height: 800 });

  await page.context().setOffline(true);
  await page.reload();
  await page.getByText("Scorecard", { exact: true }).click();
  console.log("offline", await page.locator("table").innerText());
} finally {
  await browser.close();
}
