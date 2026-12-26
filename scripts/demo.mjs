// Capture genuine browser checkpoints, then hold them for readability.
// Run against a local simulator with STEP_MS=11000. Uses a fresh guest.
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const directory = "test-results/demo";
mkdirSync(directory, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.BROWSER_PATH || undefined,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(60000);
const frames = [];
async function show(seconds) {
  await page.waitForTimeout(360);
  const f = "frame" + frames.length + ".png";
  await page.screenshot({
    path: directory + "/" + f,
    animations: "disabled",
    caret: "hide",
  });
  frames.push({ name: f, seconds });
  console.log(f);
}
try {
  await page.goto("http://127.0.0.1:3100/");
  await page.getByRole("button", { name: /Something spicy/ }).waitFor();
  await page.waitForFunction(
    () => !document.querySelector("textarea")?.disabled,
  );
  await page.evaluate(() => document.fonts.ready);
  await show(2.4);
  await page
    .locator("textarea")
    .fill(
      "Order something spicy under ₹300 in 30 minutes, no peanuts, I'm vegetarian",
    );
  await show(2.7);
  await page.getByLabel("Send", { exact: true }).click();
  await page.getByText("Order preview").waitFor();
  await show(3.8);
  const trace = page.locator(".trace summary").first();
  await trace.click();
  await show(3.6);
  await trace.click();
  const fit = page.locator(".receipt .fit summary").first();
  await fit.click();
  await show(4);
  await fit.click();
  const yes = page.getByRole("button", { name: /Yes, place order/ });
  await yes.hover();
  await show(1.8);
  await yes.click();
  await page.locator(".tracking").waitFor();
  await show(3.1);
  await page.locator(".tracking").filter({ hasText: "ACCEPTED" }).waitFor();
  await show(2.3);
} finally {
  await browser.close();
}
writeFileSync(
  directory + "/frames.txt",
  frames
    .map((f) => "file '" + f.name + "'\nduration " + f.seconds + "\n")
    .join("") +
    "file '" +
    frames.at(-1).name +
    "'\n",
);
execFileSync("ffmpeg", [
  "-v",
  "error",
  "-y",
  "-f",
  "concat",
  "-i",
  directory + "/frames.txt",
  "-vf",
  "fps=24",
  "-c:v",
  "libx264",
  "-threads",
  "2",
  "-preset",
  "veryfast",
  "-crf",
  "17",
  "-pix_fmt",
  "yuv420p",
  "-movflags",
  "+faststart",
  directory + "/Twiggy_Demo.mp4",
]);
