/** prod: Cloudflare Web Analytics ถูก zone แทรกทุกหน้า → error ในสคริปต์นั้นไม่นับเป็น error ของแชท */
import { describe, expect, it } from "vitest";
import { isForeignScript } from "../src/lib/foreign-script";

describe("isForeignScript", () => {
  it("cloudflareinsights = ไม่นับ · ไฟล์ของแอป/shell/ไม่มีที่มา = นับ", () => {
    expect(isForeignScript("https://static.cloudflareinsights.com/beacon.min.js/vcd15cbe7772f49c399c6a5babf22c1241717689176015")).toBe(true);
    expect(isForeignScript("https://cloudflareinsights.com/cdn-cgi/rum")).toBe(true);
    expect(isForeignScript("https://app.aaiixz.com/chat/_next/static/chunks/app.js")).toBe(false);
    expect(isForeignScript("https://app.aaiixz.com/_shell/nav.js")).toBe(false);
    expect(isForeignScript("https://evil-cloudflareinsights.com.example/x.js")).toBe(false);
    expect(isForeignScript("")).toBe(false);
    expect(isForeignScript(null)).toBe(false);
  });
});
