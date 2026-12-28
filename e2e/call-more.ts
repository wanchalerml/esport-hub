import type { Page } from "@playwright/test";

/** #call-ui: แชร์จอ/ประหยัดเน็ตย้ายไปแผ่น "เพิ่มเติม" → เปิดแผ่นก่อน (เปิดอยู่แล้ว = ไม่ทำอะไร) */
export async function openMore(p: Page) {
  if (!(await p.getByTestId("call-more-sheet").count())) await p.getByTestId("call-more").click();
  await p.getByTestId("call-more-sheet").waitFor();
}
export async function closeMore(p: Page) {
  if (await p.getByTestId("call-more-sheet").count()) await p.locator(".call-more-x").click();
  await p.getByTestId("call-more-sheet").waitFor({ state: "detached" });
}
