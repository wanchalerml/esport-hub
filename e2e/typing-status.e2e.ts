/** #typing-status: พิมพ์ใน DM → หัวห้องของอีกฝ่าย "กำลังพิมพ์…" (แทนสถานะออนไลน์) · อยู่หน้ารายการแชท = บรรทัดข้อความล่าสุดเป็นสีเขียวชั่วคราว */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const VIEW = { width: 384, height: 830 };
const room = () => (JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { qualityDm: string }).qualityDm;

/** พิมพ์ต่อเนื่องเหมือนคนจริง (ส่งสัญญาณทุก ~3 วิ) จนอีกฝั่งเห็น */
async function typeUntil(a: Page, seen: () => Promise<void>) {
  const box = a.locator(".composer textarea");
  await expect(async () => {
    await box.pressSequentially("ab", { delay: 30 });
    await seen();
  }).toPass({ timeout: 20_000, intervals: [1000] });
}

test("DM: หัวห้อง + รายการแชท แสดงกำลังพิมพ์ · ส่งแล้วหายทันที", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "ใช้คู่ผู้ใช้เดียวกัน");
  const href = `/c/${encodeURIComponent(room())}`;
  const ca = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW, storageState: `${STATE}/qa.json`, colorScheme: "light" });
  const cb = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW, storageState: `${STATE}/qb.json`, colorScheme: "light" });
  const a = await ca.newPage();
  const b = await cb.newPage();
  await a.goto(href);
  await a.waitForSelector(".composer textarea");

  // B อยู่หน้ารายการแชท
  await b.goto("/home?app=superapp");
  const row = b.locator(`.chatrow[href$="${encodeURIComponent(room())}"]`).getByTestId("row-typing");
  await typeUntil(a, () => expect(row).toBeVisible({ timeout: 1500 }));
  await expect(row).toHaveText(/กำลังพิมพ์|typing/);
  expect(await row.evaluate((el) => getComputedStyle(el).color)).toBe("rgb(21, 128, 61)"); // เขียว #15803D
  await b.screenshot({ path: "docs/review/typing-status/list-384.png" });
  await a.locator(".composer textarea").fill("");
  await expect(row).toBeHidden({ timeout: 10_000 }); // ชั่วคราว: หยุดพิมพ์แล้วหายเอง

  // B เปิดห้อง → หัวห้อง
  await b.goto(href);
  await b.waitForSelector(".composer textarea");
  const head = b.getByTestId("room-typing");
  await typeUntil(a, () => expect(head).toBeVisible({ timeout: 1500 }));
  await expect(head).toHaveText(/กำลังพิมพ์|typing/);
  await b.screenshot({ path: "docs/review/typing-status/room-384.png" });
  const text = `typed ${Date.now()}`;
  await a.locator(".composer textarea").fill(text);
  await a.locator(".composer form button[type=submit]").click();
  await expect(b.locator(".msg", { hasText: text })).toBeVisible();
  await expect(head).toBeHidden(); // ข้อความมาแล้ว = เลิกแสดง
  await ca.close();
  await cb.close();
});
