/** #esport-profile: ตั้งค่าโปรไฟล์ · ชื่อแอบอ้าง · ตัวกรอง · username 30 วัน · รูป · ไอดีเกม · ผู้เยาว์เห็นเฉพาะเพื่อน · PDPA */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import * as PS from "../src/server/services/profile-settings";
import { resetSafetyCache } from "../src/server/safety/filter";
import { exportMyData } from "../src/server/services/privacy";
import { listFriends } from "../src/server/services/friends";
import { getMyProfile, getPublicProfile } from "../src/server/services/profiles";
import { listChats } from "../src/server/services/chats";
import { createGroupDm, startDm } from "../src/server/services/dm";
import { incomingCalls } from "../src/server/services/presence";
import { googlePictureUrl } from "../src/server/services/avatar-url";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const code = (c: string) => expect.objectContaining({ code: c });
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
async function friends(a: string, b: string) {
  const [x, y] = a < b ? [a, b] : [b, a];
  await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
}

describe("โปรไฟล์", () => {
  it("แนะนำตัว ≤160 · สถานะหมดอายุได้ · แบนเนอร์สำเร็จรูปเท่านั้น", async () => {
    const ctx = ctxOf(await mkUser());
    const r = await PS.updateProfileDetails(ctx, { bio: "สายซัพ RoV", status_emoji: "🎮", status_text: "ranked", status_minutes: 60, banner: "ocean" });
    expect(r).toMatchObject({ bio: "สายซัพ RoV", status: { emoji: "🎮", text: "ranked" }, banner: "ocean" });
    await expect(PS.updateProfileDetails(ctx, { bio: "x".repeat(161) })).rejects.toEqual(code("too_long"));
    await expect(PS.updateProfileDetails(ctx, { banner: "https://evil" })).rejects.toEqual(code("invalid_banner"));
    await expect(PS.updateProfileDetails(ctx, { status_emoji: "hello" })).rejects.toEqual(code("invalid_emoji"));
    const later = { ...ctx, now: () => Date.now() + 61 * 60_000 };
    expect((await PS.myProfileSettings(later)).status).toBeNull();
  });

  it("ชื่อแอบอ้างทีมงาน/แบรนด์/เกมในเครือ = ปฏิเสธ", async () => {
    const ctx = ctxOf(await mkUser());
    for (const n of ["Admin", "AaiixZ Official", "arena_support", "Lumivara GM", "ทีมงาน", "m0derator"]) {
      await expect(PS.updateProfileDetails(ctx, { display_name: n }), n).rejects.toEqual(code("reserved_name"));
    }
    await expect(PS.changeUsername(ctx, "arena_admin")).rejects.toEqual(code("reserved_name"));
    expect(PS.isReservedName("modern_gamer")).toBe(true); // ขึ้นต้น mod = กันไว้ก่อน
    expect(PS.isReservedName("kaimook")).toBe(false);
  });

  it("ตัวกรองคำหยาบ + ลิงก์ดำ ใช้กับ ชื่อ/แนะนำตัว/สถานะ/ไอดีเกม", async () => {
    await env.DB.prepare("INSERT INTO safety_words (word, lang, added_by, created_at) VALUES ('badword', 'en', NULL, 0) ON CONFLICT DO NOTHING").run();
    await env.DB.prepare("INSERT INTO blocked_domains (domain, reason, added_by, created_at) VALUES ('scam.example', NULL, NULL, 0) ON CONFLICT DO NOTHING").run();
    resetSafetyCache();
    const ctx = ctxOf(await mkUser());
    expect((await PS.updateProfileDetails(ctx, { bio: "you badword" })).bio).toBe("you ***");
    await expect(PS.updateProfileDetails(ctx, { status_text: "free skins scam.example" })).rejects.toEqual(code("blocked_link"));
    await expect(PS.setGameHandle(ctx, "g-rov", "visit scam.example", "everyone")).rejects.toEqual(code("blocked_link"));
  });

  it("@username เปลี่ยนได้ 1 ครั้ง / 30 วัน · ซ้ำไม่ได้", async () => {
    const ctx = ctxOf(await mkUser());
    const name = `n${Date.now().toString(36)}`;
    await PS.changeUsername(ctx, name);
    await expect(PS.changeUsername(ctx, `${name}x`)).rejects.toEqual(code("username_cooldown"));
    const in31 = { ...ctx, now: () => Date.now() + 31 * 24 * 3600_000 };
    expect((await PS.changeUsername(in31, `${name}x`)).username).toBe(`${name}x`);
    await expect(PS.changeUsername(ctxOf(await mkUser()), `${name}x`)).rejects.toEqual(code("username_taken"));
  });

  it("รูปโปรไฟล์: ตรวจหัวไฟล์จริง · ≤200KB · URL ลับ /m/a/<token> · ลบได้", async () => {
    const ctx = ctxOf(await mkUser());
    await expect(PS.uploadAvatar(ctx, new TextEncoder().encode("<svg onload=x>").buffer as ArrayBuffer)).rejects.toEqual(code("invalid_image"));
    await expect(PS.uploadAvatar(ctx, new Uint8Array(200 * 1024 + 1).buffer)).rejects.toEqual(code("avatar_too_large"));
    const r = await PS.uploadAvatar(ctx, PNG.buffer);
    expect(r.avatar).toMatch(/^\/chat\/m\/a\/[A-Za-z0-9_-]{32}\?v=2$/);
    const res = await SELF.fetch(`https://arena.test${r.avatar}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toContain("public");
    // #chat-avatar-blank: ไบต์ต้องตรงไฟล์ที่อัปโหลด (D1 คืน BLOB เป็น number[] → เคยเสิร์ฟเป็นข้อความ "137,80,...")
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 26, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c, 13, 0, 0, 0, 0x2f, 0, 0, 0, 0x10, 0x07, 0x10, 0x11, 0x11, 0x88, 0x88, 0xfe, 0x07, 0]);
    const w = await PS.uploadAvatar(ctx, webp.buffer);
    const wr = await SELF.fetch(`https://arena.test${w.avatar}`);
    expect(wr.headers.get("content-type")).toBe("image/webp");
    const wb = new Uint8Array(await wr.arrayBuffer());
    expect(String.fromCharCode(...wb.slice(0, 4)) + String.fromCharCode(...wb.slice(8, 12))).toBe("RIFFWEBP");
    expect(wb).toEqual(webp);
    await PS.deleteAvatar(ctx);
    expect((await PS.myProfileSettings(ctx)).avatar).toBeNull();
    await expect(PS.setAvatarMode(ctx, "google")).rejects.toEqual(code("no_google_avatar"));
  });

  it("#chat-buttons-check + #avatar-fix: รายชื่อเพื่อนคืนรูปตาม avatar_mode (ไม่เคยเลือก = Google · เลือกตัวอักษร = null · อัปโหลด)", async () => {
    const a = await mkUser();
    const b = await mkUser();
    await friends(a, b);
    const av = async () => (await listFriends(ctxOf(a))).find((p) => p.id === b)!.avatar_url;
    expect(await av()).toBeNull(); // ไม่มีรูป Google + ไม่เคยเลือก = ตัวอักษร
    await env.DB.prepare("UPDATE profiles SET avatar_url = 'https://lh3.googleusercontent.com/x' WHERE id = ?").bind(b).run();
    expect(await av()).toBe("https://lh3.googleusercontent.com/x"); // #avatar-fix: ค่าเริ่ม (ไม่เคยเลือก) + มีรูป Google = รูป Google
    expect((await PS.myProfileSettings(ctxOf(b))).avatar_mode).toBe("google");
    await PS.setAvatarMode(ctxOf(b), "letter");
    expect(await av()).toBeNull(); // เลือกตัวอักษรเอง = เคารพเสมอ
    expect((await PS.myProfileSettings(ctxOf(b))).avatar).toBeNull();
    await PS.setAvatarMode(ctxOf(b), "google");
    expect(await av()).toBe("https://lh3.googleusercontent.com/x");
    const up = await PS.uploadAvatar(ctxOf(b), PNG.buffer);
    expect(await av()).toBe(up.avatar);
    expect(up.avatar).toMatch(/^\/chat\/m\/a\/[A-Za-z0-9_-]{32}\?v=2$/);
    await PS.deleteAvatar(ctxOf(b));
    expect(await av()).toBe("https://lh3.googleusercontent.com/x"); // ลบรูปอัปโหลด = กลับค่าเริ่ม (ไม่ใช่เลือกตัวอักษร)
  });

  it("#avatar-fix: รายการแชท DM ส่งรูปอีกฝ่าย · กลุ่ม/ห้อง = null · สายเข้าส่งรูปคนโทร", async () => {
    const a = await mkUser();
    const b = await mkUser();
    const c = await mkUser();
    await friends(a, b);
    await friends(a, c);
    await env.DB.prepare("UPDATE profiles SET avatar_url = 'https://lh3.googleusercontent.com/b' WHERE id = ?").bind(b).run();
    const dm = await startDm(ctxOf(a), b);
    const g = await createGroupDm(ctxOf(a), [b, c], "ทีม");
    const rows = await listChats(ctxOf(a));
    expect(rows.find((r) => r.room === `dm:${dm}`)!.avatar_url).toBe("https://lh3.googleusercontent.com/b");
    expect(rows.find((r) => r.room === `dm:${g}`)!.avatar_url).toBeNull();
    await PS.setAvatarMode(ctxOf(b), "letter");
    expect((await listChats(ctxOf(a))).find((r) => r.room === `dm:${dm}`)!.avatar_url).toBeNull();
    await PS.setAvatarMode(ctxOf(b), "google");
    await env.DB.prepare("INSERT INTO call_invites (callee_id, room, caller_id, call_id, video, expires_at) VALUES (?, ?, ?, 'c1', 0, ?)").bind(a, `dm:${dm}`, b, Date.now() + 60_000).run();
    expect((await incomingCalls(ctxOf(a)))[0].avatar).toBe("https://lh3.googleusercontent.com/b");
  });

  it("#avatar-fix ข: บัญชีเดิม (avatar_mode_set = 1 จาก 0033) ที่เป็นตัวอักษร = คงเดิม + แถบชวนใช้รูป Google · ใช้แล้ว/ไม่มีรูป = ไม่ชวน", async () => {
    const a = await mkUser();
    expect(await PS.avatarNudge(ctxOf(a))).toBeNull(); // ไม่มีรูป Google
    await env.DB.prepare("UPDATE profiles SET avatar_url = 'https://lh3.googleusercontent.com/old', avatar_mode_set = 1 WHERE id = ?").bind(a).run();
    expect((await PS.myProfileSettings(ctxOf(a))).avatar).toBeNull(); // คนเดิม = ตัวอักษรเหมือนเดิม
    expect(await PS.avatarNudge(ctxOf(a))).toBe("https://lh3.googleusercontent.com/old");
    await PS.setAvatarMode(ctxOf(a), "google");
    expect(await PS.avatarNudge(ctxOf(a))).toBeNull();
  });

  it("#avatar-same-everywhere: ทุกจอได้รูปเดียวกัน (เพื่อน = รายการแชท = โปรไฟล์ = สายเข้า) · บัญชีเดิมหลัง 0033", async () => {
    // prod 23:34: แท็บเพื่อนมีรูป (avatar_mode google/upload) แต่รายการแชทบน main ไม่ส่ง avatar_url ของ DM เลย → ตัวอักษร
    const a = await mkUser();
    const seen = async (b: string) => {
      const dm = await startDm(ctxOf(a), b);
      await env.DB.prepare("DELETE FROM call_invites WHERE callee_id = ?").bind(a).run();
      await env.DB.prepare("INSERT INTO call_invites (callee_id, room, caller_id, call_id, video, expires_at) VALUES (?, ?, ?, 'c', 0, ?)").bind(a, `dm:${dm}`, b, Date.now() + 60_000).run();
      return [
        (await listFriends(ctxOf(a))).find((p) => p.id === b)!.avatar_url,
        (await listChats(ctxOf(a))).find((r) => r.room === `dm:${dm}`)!.avatar_url,
        (await PS.profileView(ctxOf(a), b)).avatar ?? null,
        (await incomingCalls(ctxOf(a)))[0].avatar ?? null,
        (await getPublicProfile(ctxOf(a), b)).avatar_url, // GET /api/users/:id
        (await getMyProfile(ctxOf(b))).avatar_url, // GET /api/me ("ฉัน")
      ];
    };
    const pic = "https://lh3.googleusercontent.com/same";
    // บัญชีเดิมที่เคยเลือกรูป Google (หลัง 0033: avatar_mode_set = 1) = รูปทุกจอ
    const g = await mkUser();
    await friends(a, g);
    await env.DB.prepare("UPDATE profiles SET avatar_url = ?, avatar_mode = 'google', avatar_mode_set = 1 WHERE id = ?").bind(pic, g).run();
    expect(await seen(g)).toEqual([pic, pic, pic, pic, pic, pic]);
    // บัญชีเดิมที่อัปโหลดรูป = รูปอัปโหลดทุกจอ
    const u = await mkUser();
    await friends(a, u);
    const up = await PS.uploadAvatar(ctxOf(u), PNG.buffer);
    await env.DB.prepare("UPDATE profiles SET avatar_mode_set = 1 WHERE id = ?").bind(u).run();
    expect(await seen(u)).toEqual(Array(6).fill(up.avatar));
    // ไม่เคยเลือก + มีรูป = รูปทุกจอ · กดเลือกตัวอักษร = ตัวอักษรทุกจอ (แท็บเพื่อนด้วย)
    const n = await mkUser();
    await friends(a, n);
    await env.DB.prepare("UPDATE profiles SET avatar_url = ?, avatar_mode_set = 0 WHERE id = ?").bind(pic, n).run();
    expect(await seen(n)).toEqual(Array(6).fill(pic));
    await PS.setAvatarMode(ctxOf(n), "letter");
    expect(await seen(n)).toEqual(Array(6).fill(null));
    expect((await getMyProfile(ctxOf(n))).google_avatar_url).toBe(pic); // รูป Google ดิบยังอยู่ (เปลี่ยนกลับได้)
  });

  it("#avatar-same-everywhere: service ที่คืนรูปคนอื่นใช้ avatarSql() ตัวเดียว (ไม่อ่าน avatar_url ดิบ)", () => {
    const src = import.meta.glob("../src/server/services/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    // ดูเฉพาะสตริง SQL (มี SELECT): ห้ามเลือก x.avatar_url ดิบ ยกเว้นเก็บเป็น google_avatar_url (ใช้ภายในหน้าตั้งค่า)
    const raw: string[] = [];
    for (const [f, s] of Object.entries(src)) {
      if (/avatar-url|profile-settings|privacy|reports/.test(f)) continue;
      for (const sql of s.match(/`[^`]*SELECT[^`]*`|"[^"\n]*SELECT[^"\n]*"/g) ?? []) {
        const hits = sql.replace(/\$\{avatarSql\([^)]*\)\}/g, "").match(/\b\w+\.avatar_url\b(?!\s+AS google_avatar_url)/g);
        if (hits) raw.push(`${f}: ${hits.join(",")}`);
      }
    }
    expect(raw).toEqual([]);
  });

  it("#avatar-fix: รับรูปเฉพาะ https://lh3.googleusercontent.com", () => {
    expect(googlePictureUrl("https://lh3.googleusercontent.com/a/x=s96-c")).toBe("https://lh3.googleusercontent.com/a/x=s96-c");
    for (const bad of ["http://lh3.googleusercontent.com/a", "https://evil.example/a.png", "javascript:alert(1)", "https://lh3.googleusercontent.com.evil.example/a", 42, null, "x".repeat(2000)]) expect(googlePictureUrl(bad)).toBeNull();
  });

  it("ผู้เยาว์: โปรไฟล์/ไอดีเกม เห็นเฉพาะเพื่อน/เซิร์ฟเวอร์เดียวกัน เปิดกว้างไม่ได้ · ไม่คืนวันเกิด", async () => {
    const teen = await mkUser({ birth: birthForAge(15), zone: "sg" });
    const stranger = await mkUser();
    const friend = await mkUser();
    await friends(teen, friend);
    expect((await PS.setPrivacy(ctxOf(teen), { profile_visibility: "everyone" })).profile_visibility).toBe("friends");
    await PS.updateProfileDetails(ctxOf(teen), { bio: "hi" });
    const h = await PS.setGameHandle(ctxOf(teen), "g-rov", "TeenRoV", "everyone");
    expect(h.handles[0].visibility).toBe("friends");
    const asStranger = await PS.profileView(ctxOf(stranger), teen);
    expect(asStranger).toMatchObject({ full: false, bio: null, status: null, handles: [] });
    const asFriend = await PS.profileView(ctxOf(friend), teen);
    expect(asFriend).toMatchObject({ full: true, bio: "hi" });
    expect(asFriend.handles.map((x) => x.handle)).toEqual(["TeenRoV"]);
    expect(JSON.stringify(asFriend)).not.toMatch(/birth|age_group/);
  });

  it("ผู้ใหญ่: ไอดีเกม ทุกคน/เพื่อน/ซ่อน · ดูแบบที่คนอื่นเห็น · บล็อกกันแล้วเห็นแค่ชื่อ", async () => {
    const a = await mkUser();
    const b = await mkUser();
    await PS.setGameHandle(ctxOf(a), "g-valorant", "Ace#TH1", "everyone");
    await PS.setGameHandle(ctxOf(a), "g-cs2", "steam_ace", "friends");
    await PS.setGameHandle(ctxOf(a), "g-lol", "secret", "hidden");
    expect((await PS.profileView(ctxOf(b), a)).handles.map((x) => x.handle)).toEqual(["Ace#TH1"]);
    expect((await PS.profileView(ctxOf(a), a, { asStranger: true })).handles.map((x) => x.handle)).toEqual(["Ace#TH1"]);
    await env.DB.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 0)").bind(a, b).run();
    expect(await PS.profileView(ctxOf(b), a)).toMatchObject({ full: false, handles: [], bio: null });
  });

  it("ปิดแสดงสถานะออนไลน์ → Worker ส่ง x-eh-hidden ให้ DO (ไม่อยู่ในรายชื่อออนไลน์)", async () => {
    const uid = await mkUser();
    expect(await PS.hidesOnline(env.DB, uid)).toBe(false);
    await PS.setPrivacy(ctxOf(uid), { show_online: false });
    expect(await PS.hidesOnline(env.DB, uid)).toBe(true);
  });

  it("PDPA: ดาวน์โหลดมี แนะนำตัว/สถานะ/ไอดีเกม/รูปที่อัปโหลด · ลบบัญชีแล้วรูป+ไอดีเกมหาย", async () => {
    const uid = await mkUser();
    const ctx = ctxOf(uid);
    await PS.updateProfileDetails(ctx, { bio: "about me" });
    await PS.setGameHandle(ctx, "g-rov", "Me", "friends");
    await PS.uploadAvatar(ctx, PNG.buffer);
    const out = (await exportMyData(ctx)) as Record<string, unknown> & { profile: { bio: string }; game_handles: unknown[]; avatar_upload: { data_base64: string } };
    expect(out.profile.bio).toBe("about me");
    expect(out.game_handles).toHaveLength(1);
    expect(out.avatar_upload.data_base64.length).toBeGreaterThan(0);
    await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(uid).run();
    expect(await env.DB.prepare("SELECT count(*) AS n FROM avatars WHERE user_id = ?").bind(uid).first("n")).toBe(0);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM game_handles WHERE user_id = ?").bind(uid).first("n")).toBe(0);
  });
});
