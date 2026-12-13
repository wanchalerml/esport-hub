import { describe, expect, it } from "vitest";
import { friendLinkOrigin, friendLinkUrl, inviteRedirect } from "../src/lib/friend-link";

// #invite-to-superapp (Kelvin 16:30 12 ธ.ค.): ลิงก์เพิ่มเพื่อน → Super Apps (app.aaiixz.com) · ลิงก์เก่า arena.aaiixz.com → 302
const PROD = { FRIEND_LINK_ORIGIN: "https://app.aaiixz.com" };

describe("friend link → Super Apps", () => {
  it("ตั้ง FRIEND_LINK_ORIGIN = ลิงก์/QR ใหม่เป็นโดเมน Super Apps · ไม่ตั้ง/ไม่ใช่ https = โฮสต์เดิม", () => {
    expect(friendLinkUrl(friendLinkOrigin(PROD, "https://arena.aaiixz.com"), "abc_123")).toBe("https://app.aaiixz.com/chat/f/abc_123");
    expect(friendLinkOrigin({}, "https://preview.example.dev/")).toBe("https://preview.example.dev");
    expect(friendLinkOrigin({ FRIEND_LINK_ORIGIN: "http://app.aaiixz.com" }, "https://arena.aaiixz.com")).toBe("https://arena.aaiixz.com");
    expect(friendLinkOrigin({ FRIEND_LINK_ORIGIN: "https://app.aaiixz.com/chat/" }, "x")).toBe("https://app.aaiixz.com");
  });

  it("ลิงก์เก่าที่แจกไปแล้ว → โดเมนใหม่ (พา query เดิม เช่น openExternalBrowser)", () => {
    expect(inviteRedirect(new URL("https://arena.aaiixz.com/chat/f/Tok-9"), PROD)).toBe("https://app.aaiixz.com/chat/f/Tok-9");
    expect(inviteRedirect(new URL("https://arena.aaiixz.com/f/Tok-9?openExternalBrowser=1"), PROD)).toBe("https://app.aaiixz.com/chat/f/Tok-9?openExternalBrowser=1");
    expect(inviteRedirect(new URL("https://arena.aaiixz.com/chat/f/Tok-9/"), PROD)).toBe("https://app.aaiixz.com/chat/f/Tok-9");
  });

  it("ไม่ redirect: อยู่โดเมนใหม่แล้ว · ไม่ตั้งค่า (preview/เครื่อง) · ไม่ใช่หน้าลิงก์เพื่อน · token แปลก", () => {
    expect(inviteRedirect(new URL("https://app.aaiixz.com/chat/f/Tok"), PROD)).toBeNull();
    expect(inviteRedirect(new URL("https://arena.aaiixz.com/chat/f/Tok"), {})).toBeNull();
    expect(inviteRedirect(new URL("https://arena.aaiixz.com/chat/friends"), PROD)).toBeNull();
    expect(inviteRedirect(new URL("https://arena.aaiixz.com/chat/f/Tok/extra"), PROD)).toBeNull();
    expect(inviteRedirect(new URL("https://arena.aaiixz.com/chat/f/%3Cx%3E"), PROD)).toBeNull();
    expect(inviteRedirect(new URL("https://arena.aaiixz.com/chat/api/f/Tok"), PROD)).toBeNull();
  });
});
