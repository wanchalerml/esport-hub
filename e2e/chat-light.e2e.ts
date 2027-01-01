/** #chat-light (issue #259): เครื่องตั้งโหมดมืด → ทุกหน้ายังสว่างตั้งแต่ภาพแรก · data-arena-theme="dark" → ชุดมืดเดิมครบ · contrast ทุกหน้าอยู่ใน theme-rrevx */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";
import { darkTheme } from "./theme";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string; ccFriendId: string };
/** 9 หน้าตามใบสั่ง + ห้องช่วยเหลือ (ช่วยเหลือ = ห้องผู้ช่วย AI) · auth = เข้าสู่ระบบแล้ว */
const PAGES = (): [string, string, boolean][] => [
  ["/login", "form", false], ["/home", ".chatrow", true], [`/c/${encodeURIComponent(data().dm)}`, ".composer textarea", true], ["/friends", "[data-testid=add-friend-btn]", true],
  ["/timeline", "main", true], ["/settings", "main", true], ["/settings/profile", "main input", true], [`/u/${data().ccFriendId}`, "main", true], ["/support", ".support-room, main", true], ["/settings/assistant", "main", true],
];
type W = { __bg: string[] };
/** จดสีพื้นที่เห็นทุกเฟรมตั้งแต่เริ่มโหลด (จับการกะพริบดำก่อนสว่าง) */
const watchBg = () => {
  const w = window as unknown as W;
  w.__bg = [];
  const tick = () => {
    if (document.body && document.styleSheets.length) {
      const c = getComputedStyle(document.body).backgroundColor;
      if (!w.__bg.includes(c)) w.__bg.push(c);
    }
    requestAnimationFrame(tick);
  };
  tick();
};
const open = async (b: Browser, auth: boolean, dark = false) => {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", colorScheme: dark ? "light" : "dark", viewport: { width: 390, height: 844 }, ...(auth ? { storageState: `${STATE}/nok.json` } : {}) });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }, { name: "arena_look", value: "solid", url: BASE }]); // สีล้วน · กระจกตรวจใน look.e2e + theme-rrevx
  await ctx.addInitScript(watchBg);
  if (dark) await darkTheme(ctx);
  return ctx.newPage();
};
const look = (p: Page) =>
  p.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const top = document.querySelector(".app-top");
    const field = document.querySelector("main input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]), main select, main textarea");
    return { scheme: cs.colorScheme, fg: getComputedStyle(document.body).color, top: top ? getComputedStyle(top).backgroundColor : null, field: field ? getComputedStyle(field).colorScheme : null };
  });

for (const [name, dark, bg, fg, top] of [
  ["เครื่องโหมดมืด → สว่าง", false, "rgb(244, 246, 250)", "rgb(10, 16, 32)", "rgb(255, 255, 255)"],
  ["data-arena-theme=dark บนเครื่องโหมดสว่าง → ชุดมืดเดิม", true, "rgb(10, 16, 32)", "rgb(241, 245, 249)", "rgb(17, 26, 46)"],
] as const)
  test(`${name}: ทุกหน้า ไม่กะพริบสีอื่นก่อน · แถบเลื่อนและช่องกรอกตามชุดสี`, async ({ browser }) => {
    for (const auth of [false, true]) {
      const p = await open(browser, auth, dark);
      for (const [path, ready] of PAGES().filter((x) => x[2] === auth)) {
        await p.goto(`${BASE}/chat${path}`);
        await p.locator(ready).first().waitFor();
        const r = await look(p);
        expect(r.scheme, path).toMatch(dark ? /^dark$/ : /light/);
        if (r.field) expect(r.field, `${path} ช่องกรอก`).toBe(r.scheme);
        expect(r.fg, path).toBe(fg);
        if (r.top) expect(r.top, `${path} หัว`).toBe(top);
        expect(await p.evaluate(() => (window as unknown as W).__bg), `${path} สีพื้นทุกเฟรม`).toEqual([bg]);
      }
      expect(await p.locator('meta[name="theme-color"]').evaluateAll((m) => m.map((x) => [x.getAttribute("content"), x.getAttribute("media")]))).toEqual([[dark ? "#111A2E" : "#FFFFFF", null]]);
      await p.context().close();
    }
  });

test("service worker ตัวใหม่ทิ้งหน้าเก่าที่ค้างในเครื่อง (ผูก CSS มืดเดิม) · ออฟไลน์ก็สว่าง", async ({ browserName }) => {
  test.skip(browserName !== "chromium", "service worker + ตัดเน็ตจำลอง — Chromium");
  const b = await chromium.launch({ args: ["--ignore-certificate-errors"] });
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "allow", colorScheme: "dark", storageState: `${STATE}/nok.json` });
  const p = await ctx.newPage();
  const ready = () => p.waitForFunction(() => navigator.serviceWorker?.ready.then(() => true), null, { timeout: 15_000 });
  const old = () => p.evaluate(async () => (await caches.keys()).includes("arena-pages"));
  await p.goto(`${BASE}/chat/home`);
  await ready();
  // เครื่องที่ใช้อยู่ก่อนอัปเดต: มี cache รุ่นเก่า และยังไม่เคยติดตั้ง SW ตัวนี้
  await p.evaluate(async () => {
    await (await caches.open("arena-pages")).put("/chat/home", new Response("old"));
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
  });
  expect(await old()).toBe(true);
  await p.goto("about:blank");
  await p.goto(`${BASE}/chat/home`);
  await ready();
  await expect.poll(old, { timeout: 10_000 }).toBe(false);
  await p.reload();
  await expect.poll(() => p.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 10_000 }).toBe(true);
  await ctx.setOffline(true);
  await p.goto(`${BASE}/chat/new`);
  await expect(p.locator("h1")).toContainText("Offline");
  expect(await p.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(244, 246, 250)");
  await b.close();
});
