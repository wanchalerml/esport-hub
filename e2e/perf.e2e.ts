/**
 * #esport-speed: วัดความเร็ว (local wrangler dev · Chromium จำลองมือถือ + เน็ต 4G ช้า)
 * - โหลดหน้าแรก: TTFB + Server-Timing (D1 กี่ครั้ง/กี่ ms)
 * - สลับหน้าในแอป (แตะเมนูล่าง): เวลาตั้งแต่แตะ → เห็นหน้าใหม่ (เป้า < 300 ms หลังโหลดครั้งแรก)
 * - เวลาตอบสนองตอนแตะ (มีอะไรเปลี่ยนบนจอ) — ใกล้เคียง INP
 * ผลเขียน docs/review/speed/perf-<label>.json (label จาก PERF_LABEL)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { devices, expect, test } from "@playwright/test";

const STATE = ".e2e/state";
const PAGES = ["/home", "/friends", "/servers", "/games", "/settings"];

test("วัดความเร็วหน้า + สลับหน้าในแอป (มือถือ)", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "วัดบน Chromium อย่างเดียว");
  test.setTimeout(180_000);
  const dm = `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string }).dm)}`;
  const ctx = await browser.newContext({ ...devices["Pixel 7"], ignoreHTTPSErrors: true, serviceWorkers: "block", storageState: `${STATE}/nok.json` });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  // 4G ช้า (RTT 150 ms · 1.6 Mbps) + CPU มือถือ ×4
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000 });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });

  const doc: Record<string, { ttfb: number; timing: string }> = {};
  for (const p of [...PAGES, dm]) {
    const res = await page.goto(`/chat${p}`, { waitUntil: "load" });
    const t = await page.evaluate(() => {
      const n = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
      return n.responseStart - n.requestStart;
    });
    doc[p.startsWith("/c/") ? "/c/<dm>" : p] = { ttfb: Math.round(t), timing: (await res?.headerValue("server-timing")) ?? "" };
  }

  // สลับแท็บในแอป: แตะเมนูล่าง (หลังโหลดครั้งแรกแล้ว)
  await page.goto("/chat/home", { waitUntil: "load" });
  const nav: Record<string, { feedback: number; done: number }> = {};
  for (const round of [1, 2]) {
    for (const [href, label] of [["/friends", "friends"], ["/servers", "servers"], ["/games", "games"], ["/settings", "settings"], ["/home", "home"]] as const) {
      const link = page.locator(`nav.tabbar a.tab[href="/chat${href}"]`);
      await link.dispatchEvent("touchstart").catch(() => {});
      const t0 = Date.now();
      const fb = page.waitForFunction(
        (h) => location.pathname === "/chat" + h || !!document.querySelector(".skeleton, [aria-busy=true], .tab.pending"),
        href,
        { polling: 16 },
      ).then(() => Date.now() - t0);
      await link.click();
      await page.waitForURL(`**/chat${href}`);
      await page.waitForFunction(() => !document.querySelector(".skeleton, [aria-busy=true]"), null, { polling: 16 });
      const done = Date.now() - t0;
      nav[`${label}#${round}`] = { feedback: await fb, done };
    }
  }
  const out = { label: process.env.PERF_LABEL ?? "local", doc, nav };
  writeFileSync(`docs/review/speed/perf-${out.label}.json`, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  expect(Object.keys(doc).length).toBe(PAGES.length + 1);
  await ctx.close();
});
