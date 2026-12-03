/** #esport-open-external: ตรวจเบราว์เซอร์ในแอป · ไม่ยุ่งเบราว์เซอร์ปกติ/บอตพรีวิว · intent Android */
import { describe, expect, it } from "vitest";
import { androidIntent, detectInApp, OPEN_EXTERNAL_SCRIPT } from "../src/lib/in-app";
import { UA } from "../e2e/fixtures/ua";



describe("ตรวจเบราว์เซอร์ในแอป", () => {
  it("แอปแชท/โซเชียล = พาออก", () => {
    expect(detectInApp(UA.messengerAndroid)).toBe("messenger");
    expect(detectInApp(UA.messengerIOS)).toBe("messenger");
    expect(detectInApp(UA.facebookAndroid)).toBe("facebook");
    expect(detectInApp(UA.facebookIOS)).toBe("facebook");
    expect(detectInApp(UA.lineAndroid)).toBe("line");
    expect(detectInApp(UA.lineIOS)).toBe("line");
    expect(detectInApp(UA.instagramIOS)).toBe("instagram");
    expect(detectInApp(UA.tiktokAndroid)).toBe("tiktok");
  });
  it("เบราว์เซอร์ปกติ + บอตพรีวิวลิงก์ = ไม่ยุ่ง", () => {
    for (const ua of [UA.chromeAndroid, UA.safariIOS, UA.fbBot, UA.lineBot, UA.telegramBot, UA.discordBot]) expect(detectInApp(ua)).toBeNull();
  });
  it("Android intent → Chrome + fallback URL เดิมครบ", () => {
    const i = androidIntent("https://arena.aaiixz.com/f/abc?x=1#top");
    expect(i).toBe("intent://arena.aaiixz.com/f/abc?x=1#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Farena.aaiixz.com%2Ff%2Fabc%3Fx%3D1%23top;end");
  });
  it("สคริปต์ใน <head> เป็น JS ที่รันได้ + กันวนด้วย sessionStorage", () => {
    expect(() => new Function(OPEN_EXTERNAL_SCRIPT)).not.toThrow();
    expect(OPEN_EXTERNAL_SCRIPT).toContain("sessionStorage");
    expect(OPEN_EXTERNAL_SCRIPT).toContain("display-mode: standalone");
  });
});
