/** #chat-logo (issue #199): โลโก้ "A นำทาง" — ไม่มีไฟล์ใน public/ ที่ยังเป็นไอคอนเดิม (sha256 ตรงกับไอคอนบน main ก่อน PR นี้) */
import { describe, expect, it } from "vitest";
import { ICON_V } from "../src/lib/icon-version";

// sha256 ของ public/icons/* + public/favicon.ico บน main (e7ecb325) ก่อนเปลี่ยนโลโก้
const OLD = new Set([
  "16d459a4bd46077ce299cd822acfc5748d7682a185927eebd6ffa346b29149b0",
  "308797dc236d4ebf1b370ab461b4e30f6abbe8be7fb603593d13bc252d158f08",
  "358ad96e9f58aedbe28254992929e8b8cca5d15ca394d57df19fc80d5a397d76",
  "3f66e59e9eab65930921d15b5ea730d797e624c853af15da366555e4aaeee803",
  "a4870fd762dbde1c0758e6d3f1e62a9210d338b3d27c4a9c1639825d3f3149d0",
  "a88147628c748398f08b81723ac26fcf1b346f4bb8886893df08c175880d5a9c",
  "b0b84b4e6c82f79e3b3d073df875c907a28c2ed10e4fd243e6f2c71320d0b870",
  "bfb11d465674975915895aee148c2d91e7a16c096a12e9a4774975eadec283ce",
  "c52fc6e6333ed7ca4674d7a686e1f7ffa5ee36bca3ec3dcfd8db64d51fb8b727",
  "ce57be092ec6991365c37c2e7dc14a7aef44c194b4acfb091b181b4fdbf012b3",
  "de6a32de9e9e48dc6e89c1ea12eb5af649ff8d925309fc14950040d89584de11",
  "e7c254a53dff6ae05c3b6ebbcf7a755c56c42fe9377eadfa87717fa271299a13",
  "f8e121c72ea969017eea80973f33a2d3b9e4d3d47c8e5063ae1bca05141628c5",
]);

const bin = import.meta.glob("../public/**/*.{png,ico,webp,jpg}", { query: "?inline", import: "default", eager: true }) as Record<string, string>;
const svg = import.meta.glob("../public/**/*.svg", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

async function sha(bytes: Uint8Array) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const fromDataUrl = (u: string) => Uint8Array.from(atob(u.slice(u.indexOf(";base64,") + 8)), (c) => c.charCodeAt(0));

describe("#chat-logo", () => {
  it("อ่านไฟล์ใน public/ ได้ครบ (กันเทสต์ผ่านเพราะไม่เจอไฟล์)", () => {
    expect(Object.keys(bin).some((k) => k.endsWith("/icons/icon-512.png"))).toBe(true);
    expect(Object.keys(bin).some((k) => k.endsWith("/favicon.ico"))).toBe(true);
    expect(Object.keys(svg).some((k) => k.endsWith("/icons/arena-icon.svg"))).toBe(true);
    for (const [k, v] of Object.entries(bin)) expect(v, k).toContain(";base64,");
  });

  it("ไม่มีไฟล์ใน public/ ที่ sha256 ตรงกับไอคอนเดิม", async () => {
    const hit: string[] = [];
    for (const [k, v] of Object.entries(bin)) if (OLD.has(await sha(fromDataUrl(v)))) hit.push(k);
    for (const [k, v] of Object.entries(svg)) if (OLD.has(await sha(new TextEncoder().encode(v)))) hit.push(k);
    expect(hit).toEqual([]);
  });

  it("ICON_V ใหม่ (ลิงก์ไอคอนเปลี่ยน URL → เบราว์เซอร์/แอปที่ติดตั้งไม่ค้างรูปเก่า + แถบ icon-hint ขึ้น)", () => {
    expect(ICON_V).toMatch(/^[0-9a-f]{8}$/);
    expect(ICON_V).not.toBe("530dcb3f");
  });
});
