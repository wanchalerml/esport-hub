import { describe, expect, it } from "vitest";
import { allowedShareUrl, parseShare, shareCard } from "@/lib/share";

describe("#arena-share-target allowlist", () => {
  it("รับเฉพาะ https://rrevx.com และ https://app.aaiixz.com", () => {
    expect(allowedShareUrl("https://rrevx.com/p/1")).toBe("https://rrevx.com/p/1");
    expect(allowedShareUrl("https://app.aaiixz.com/x?y=1")).toBe("https://app.aaiixz.com/x?y=1");
    for (const bad of [
      "http://rrevx.com/",
      "https://evil.com/",
      "https://rrevx.com.evil.com/",
      "https://sub.rrevx.com/",
      "https://user:pw@rrevx.com/",
      "https://rrevx.com:8443/",
      "javascript:alert(1)",
      "not a url",
      `https://rrevx.com/${"a".repeat(3000)}`,
      "",
      null,
    ])
      expect(allowedShareUrl(bad)).toBeNull();
  });
  it("parseShare: ลิงก์ใน text (Android) + ข้อความที่เหลือ · ลิงก์นอกรายการ = blocked", () => {
    expect(parseShare({ text: "ดูอันนี้ https://rrevx.com/a" })).toEqual({ url: "https://rrevx.com/a", blocked: false, text: "ดูอันนี้" });
    expect(parseShare({ url: "https://evil.com/", text: "hi" })).toEqual({ url: null, blocked: true, text: "hi" });
    expect(parseShare({ title: "T" })).toEqual({ url: null, blocked: false, text: "T" });
  });
  it("shareCard: ชื่อเว็บ + ที่อยู่ย่อ · %xx เสียไม่ throw · นอกรายการ = null", () => {
    expect(shareCard("https://rrevx.com/p/1/")).toEqual({ site: "RRevX", label: "rrevx.com/p/1" });
    expect(shareCard("https://app.aaiixz.com/%E0%A4%A")?.site).toBe("AaiixZ Super Apps");
    expect(shareCard("https://evil.com/")).toBeNull();
  });
});
