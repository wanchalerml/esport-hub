/** #arena-responsive-chat: ภาพก่อน-หลัง (SHOTS=before|after) · ไม่ตรวจอะไร แค่ถ่าย · รันเอง: SHOTS=after npx playwright test e2e/responsive-shots.e2e.ts --project=chromium */
import { mkdirSync, readFileSync } from "node:fs";
import { test } from "@playwright/test";

const STATE = ".e2e/state";
const OUT = `docs/review/responsive-chat/${process.env.SHOTS ?? "after"}`;
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string; group: string };
const SIZES: [string, number, number][] = [
  ["320x568", 320, 568], ["390x844", 390, 844], ["844x390", 844, 390], ["fold-280x653", 280, 653], ["fold-717x512", 717, 512],
  ["768x1024", 768, 1024], ["1024x768", 1024, 768], ["1280x800", 1280, 800], ["1440x900", 1440, 900], ["1920x1080", 1920, 1080],
];

test.skip(!process.env.SHOTS, "ถ่ายภาพเฉพาะเมื่อสั่ง SHOTS=before|after");
for (const [name, width, height] of SIZES) {
  test(`shots ${name}`, async ({ browser, browserName }) => {
    test.skip(browserName !== "chromium", "ภาพชุดเดียว");
    mkdirSync(OUT, { recursive: true });
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width, height }, storageState: `${STATE}/nok.json` });
    const page = await ctx.newPage();
    const d = data();
    for (const [label, path] of [["home", "/home"], ["dm", `/c/${encodeURIComponent(d.dm)}`], ["group", `/c/${encodeURIComponent(d.group)}`], ["friends", "/friends"], ["settings", "/settings"]] as const) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await page.screenshot({ path: `${OUT}/${name}-${label}.png` });
    }
    await ctx.close();
  });
}
