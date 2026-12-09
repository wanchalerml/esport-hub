/**
 * #icon-badge-count-chat: ตรรกะ push ข้อความของ SW แชท (public/sw.js ตัวจริง) ในตัวจำลอง registration/notification
 * (headless Chromium ไม่ให้สิทธิ์แจ้งเตือน + ใบรับรองชั่วคราวของ wrangler ลงทะเบียน SW ไม่ได้ → รันสคริปต์ SW กับ self จำลองในหน้า)
 * 1 แจ้งเตือนต่อข้อความ (tag <room>#<mid>) สูงสุด 5/ห้อง · badge ใน payload → setAppBadge · อ่านห้อง = ปิดของห้องนั้น · ไม่มี mid = รวม "(n)" แบบเดิม
 */
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const SW = readFileSync("public/sw.js", "utf8");

test("SW: 1 แจ้งเตือนต่อข้อความ · สูงสุด 5/ห้อง · badge จริง · อ่านห้อง = ปิด · server เก่า = รวม (n)", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "ตรรกะ JS ล้วน — รันเบราว์เซอร์เดียวพอ");
  const out = await page.evaluate(async (src) => {
    type N = { title: string; tag: string; body: string; data: { rtag?: string }; timestamp: number; close: () => void };
    let list: N[] = [];
    let clock = 0;
    const badges: number[] = [];
    const handlers: Record<string, (e: unknown) => void> = {};
    const registration = {
      async getNotifications(f?: { tag?: string }) {
        return list.filter((n) => !f?.tag || n.tag === f.tag);
      },
      async showNotification(title: string, o: { tag: string; body: string; data: { rtag?: string } }) {
        list = list.filter((n) => n.tag !== o.tag); // tag เดิม = แทนที่
        const n: N = { title, tag: o.tag, body: o.body, data: o.data, timestamp: ++clock, close: () => (list = list.filter((x) => x !== n)) };
        list.push(n);
      },
    };
    const self = {
      location: new URL("https://arena.aaiixz.com/chat/sw.js?v=t"),
      registration,
      navigator: { setAppBadge: async (n: number) => void badges.push(n) },
      clients: { matchAll: async () => [] },
      addEventListener: (t: string, h: (e: unknown) => void) => (handlers[t] = h),
      skipWaiting: () => {},
    };
    new Function("self", "caches", src)(self, undefined);
    const fire = async (t: string, e: Record<string, unknown>) => {
      let p: Promise<unknown> = Promise.resolve();
      handlers[t]({ ...e, waitUntil: (x: Promise<unknown>) => (p = x) });
      await p;
    };
    const push = (d: object) => fire("push", { data: { json: () => d } });
    const snap = () => list.map((n) => ({ tag: n.tag, body: n.body, rtag: n.data.rtag ?? null }));
    const A = "dm:aaaa";
    const B = "dm:bbbb";
    for (let i = 1; i <= 7; i++) await push({ title: "Ann", body: `m${i}`, url: "/chat/c/a", tag: A, room: A, mid: `mid-${i}`, kind: "message", badge: i + 1 });
    await push({ title: "Bee", body: "b1", url: "/chat/c/b", tag: B, room: B, mid: "mid-b1", kind: "message", badge: 9 });
    const afterPush = snap();
    const badgesAfterPush = [...badges];
    await fire("message", { data: { t: "badge", total: 1, unread: [B], on: true } }); // เปิดห้อง A แล้ว
    const afterRead = snap();
    const C = "dm:cccc";
    await push({ title: "Cat", body: "c1", url: "/chat/c/c", tag: C, kind: "message" });
    await push({ title: "Cat", body: "c2", url: "/chat/c/c", tag: C, kind: "message" });
    return { afterPush, badgesAfterPush, afterRead, legacy: snap().filter((n) => n.tag === C) };
  }, SW);
  const a = out.afterPush.filter((n) => n.rtag === "dm:aaaa");
  expect(a.map((n) => n.body)).toEqual(["m3", "m4", "m5", "m6", "m7"]); // สูงสุด 5 · ปิดเก่าสุด
  expect(a.map((n) => n.tag)).toEqual([3, 4, 5, 6, 7].map((i) => `dm:aaaa#mid-${i}`));
  expect(out.afterPush.filter((n) => n.rtag === "dm:bbbb").map((n) => n.tag)).toEqual(["dm:bbbb#mid-b1"]);
  expect(out.badgesAfterPush).toEqual([2, 3, 4, 5, 6, 7, 8, 9]); // เลขบนไอคอน = badge ใน payload (ยอดค้างจริง)
  expect(out.afterRead.map((n) => n.rtag)).toEqual(["dm:bbbb"]); // อ่านห้อง A = ปิดทุกข้อความของ A
  expect(out.legacy.map((n) => n.body)).toEqual(["(2) c2"]); // ไม่มี mid = แจ้งเตือนเดียวต่อห้องแบบเดิม
});
