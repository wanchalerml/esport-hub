/**
 * #avatar-all-pages (Kelvin ac5 26 ธ.ค. 23:53): รูปโปรไฟล์ทุกหน้าที่แสดง "คน"
 * แชทใหม่ · สร้างกลุ่ม · แชร์ · จอสายเข้าเว็บ (avatarSql ตาม avatar_mode + กันบล็อก)
 * + กวาดทุก <Avatar> ที่เป็นชื่อคนต้องมี src (ยกเว้นหน้าลิงก์เพิ่มเพื่อน f/[token] และโพสต์หน้าเกม — Kelvin สั่งไม่แตะ)
 */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import type { HubServerMsg } from "../src/realtime/user-hub";
import type { ServerMsg } from "../src/realtime/protocol";
import { blockUser } from "../src/server/services/blocks";
import { startDm } from "../src/server/services/dm";
import { listFriends } from "../src/server/services/friends";
import { incomingCalls } from "../src/server/services/presence";
import { setAvatarMode } from "../src/server/services/profile-settings";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const G = "https://lh3.googleusercontent.com/avatar-all-pages";
async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
}
class Sock<T extends { t: string }> {
  msgs: T[] = [];
  constructor(public ws: WebSocket) {
    ws.accept();
    ws.addEventListener("message", (e) => this.msgs.push(JSON.parse(e.data as string)));
  }
  send(m: unknown) {
    this.ws.send(JSON.stringify(m));
  }
  async wait(pred: (m: T) => boolean, ms = 3000): Promise<T> {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const hit = this.msgs.find(pred);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("timeout");
  }
}
async function sock<T extends { t: string }>(path: string, uid: string) {
  const res = await SELF.fetch(`${ORIGIN}${path}`, { headers: { ...(await headers(uid)), Upgrade: "websocket" } });
  if (!res.webSocket) throw new Error(`${path} ${res.status}`);
  const s = new Sock<T>(res.webSocket);
  await s.wait((m) => m.t === "hello");
  return s;
}
async function befriend(a: string, b: string) {
  const [x, y] = a < b ? [a, b] : [b, a];
  await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
}
const google = async (uid: string) => {
  await env.DB.prepare("UPDATE profiles SET avatar_url = ? WHERE id = ?").bind(G, uid).run();
  await setAvatarMode(ctxOf(uid), "google");
};

describe("#avatar-all-pages", () => {
  it("จอสายเข้า: ring จาก UserHub มีรูปผู้โทร (google) · เลือกตัวอักษร = null", async () => {
    const [a, b] = [await mkUser({ name: "Caller" }), await mkUser()];
    await befriend(a, b);
    await google(a);
    const r = `dm:${await startDm(ctxOf(a), b)}`;
    const hb = await sock<HubServerMsg>("/api/hub", b);
    const ra = await sock<ServerMsg>(`/api/rt/${encodeURIComponent(r)}`, a);
    ra.send({ t: "call", action: "invite", callId: "av1", video: false });
    const ring = (await hb.wait((m) => m.t === "ev" && m.ev.t === "call" && m.ev.action === "ring")) as Extract<HubServerMsg, { t: "ev" }>;
    expect(ring.ev).toMatchObject({ action: "ring", callId: "av1", name: "Caller", avatar: G });
    ra.send({ t: "call", action: "hangup", callId: "av1" });
    await hb.wait((m) => m.t === "ev" && m.ev.t === "call" && m.ev.action === "end");

    await setAvatarMode(ctxOf(a), "letter");
    ra.send({ t: "call", action: "invite", callId: "av2", video: false });
    const ring2 = (await hb.wait((m) => m.t === "ev" && m.ev.t === "call" && m.ev.action === "ring" && m.ev.callId === "av2")) as Extract<HubServerMsg, { t: "ev" }>;
    expect(ring2.ev).toMatchObject({ avatar: null }); // ตัวอักษร = ไม่ส่งรูป Google ดิบ
    ra.ws.close();
    hb.ws.close();
  });

  it("สายเข้าสำรอง (/api/calls/incoming): avatar_url ตาม avatar_mode · บล็อกฝั่งไหนก็ได้ = ไม่เห็นสาย/รูป", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    await google(a);
    const r = `dm:${await startDm(ctxOf(a), b).catch(async () => (await befriend(a, b), startDm(ctxOf(a), b)))}`;
    await env.DB.prepare("INSERT INTO call_invites (callee_id, room, caller_id, call_id, video, expires_at) VALUES (?, ?, ?, 'in1', 0, ?)").bind(b, r, a, Date.now() + 60_000).run();
    const api = async () => ((await (await SELF.fetch(`${ORIGIN}/api/calls/incoming`, { headers: await headers(b) })).json()) as { calls: { call_id: string; avatar_url: string | null }[] }).calls;
    expect(await api()).toEqual([expect.objectContaining({ call_id: "in1", avatar_url: G })]);
    await setAvatarMode(ctxOf(a), "letter");
    expect((await incomingCalls(ctxOf(b)))[0].avatar_url).toBeNull();
    await setAvatarMode(ctxOf(a), "google");
    await blockUser(ctxOf(a), b); // ผู้โทรบล็อกคนรับ
    expect(await api()).toEqual([]);
  });

  it("แชทใหม่/สร้างกลุ่ม: รายชื่อเพื่อนมี avatar_url ตาม avatar_mode · บล็อก = หลุดจากรายชื่อเพื่อน", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    await befriend(a, b);
    await google(b);
    expect((await listFriends(ctxOf(a))).find((f) => f.id === b)?.avatar_url).toBe(G);
    await setAvatarMode(ctxOf(b), "letter");
    expect((await listFriends(ctxOf(a))).find((f) => f.id === b)?.avatar_url).toBeNull();
    await blockUser(ctxOf(b), a);
    expect((await listFriends(ctxOf(a))).find((f) => f.id === b)).toBeUndefined();
  });
});

/** <Avatar ...> ที่ชื่อเป็นของคน ต้องส่ง src · ที่ไม่ใช่คน (เซิร์ฟเวอร์/เกม/คำเชิญ) + 2 หน้าที่ห้ามแตะ อยู่ในรายการยกเว้นพร้อมเหตุผล */
const tsx = import.meta.glob(["../src/app/**/*.tsx", "../src/components/**/*.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const NO_SRC_OK: Record<string, string> = {
  "../src/app/discover/page.tsx|s.name": "เซิร์ฟเวอร์",
  "../src/app/servers/page.tsx|s.name": "เซิร์ฟเวอร์",
  "../src/app/g/[slug]/page.tsx|page.game.name": "เกม",
  "../src/app/g/[slug]/page.tsx|s.name": "เซิร์ฟเวอร์ของเกม",
  "../src/app/games/page.tsx|a.name": "เกม",
  "../src/app/games/page.tsx|r.game.name": "เกม (ไม่มีภาพปก)",
  "../src/app/settings/ProfileForm.tsx|s.display_name": "รูปจริงแสดงด้วย <img> ก่อนแล้ว · Avatar = ตัวอักษรสำรอง",
  "../src/app/u/[id]/page.tsx|nameOf(p)": "รูปจริงแสดงด้วย <img> ก่อนแล้ว · Avatar = ตัวอักษรสำรอง",
  "../src/app/invite/[code]/page.tsx|inv.name": "เซิร์ฟเวอร์ (คำเชิญ)",
  "../src/app/f/[token]/page.tsx|name": "หน้าลิงก์เพิ่มเพื่อน — Kelvin สั่งไม่แตะ",
  "../src/app/g/[slug]/GameClient.tsx|p.author_name": "โพสต์หน้าเกม — Kelvin สั่งไม่แตะ",
};
describe("#avatar-all-pages: กวาด <Avatar> ไม่มี src", () => {
  it("ทุก <Avatar> ที่เป็นคนมี src · รายการยกเว้นยังตรงกับโค้ด (ไม่มีค้าง)", () => {
    const missing: string[] = [];
    const seen = new Set<string>();
    for (const [f, s] of Object.entries(tsx)) {
      if (f.endsWith("/components/Avatar.tsx")) continue;
      for (const m of s.matchAll(/<Avatar\b([^>]*?)\/>/g)) {
        if (/\bsrc=/.test(m[1])) continue;
        const name = m[1].match(/name=\{([^}]+)\}/)?.[1].split(" ??")[0].trim() ?? "?";
        const key = `${f}|${name}`;
        seen.add(key);
        if (!(key in NO_SRC_OK)) missing.push(key);
      }
    }
    expect(missing).toEqual([]);
    expect(Object.keys(NO_SRC_OK).filter((k) => !seen.has(k))).toEqual([]);
  });

  it("4 จุดที่แก้ส่ง src จริง", () => {
    expect(tsx["../src/app/new/page.tsx"]).toContain("<Avatar name={f.display_name ?? f.username} src={f.avatar_url} />");
    expect(tsx["../src/app/new/group/NewGroupForm.tsx"]).toContain("<Avatar name={f.name} src={f.avatar_url} />");
    // /share ใช้ตัวเลือกห้องร่วม (#msg-forward) → Avatar อยู่ใน ChatPicker
    expect(tsx["../src/app/share/ShareClient.tsx"]).toContain("<ChatPicker");
    expect(tsx["../src/components/ChatPicker.tsx"]).toContain("<Avatar name={c.title} src={c.avatar_url} size={36} />");
    expect(tsx["../src/components/IncomingCall.tsx"]).toContain('<Avatar name={ring.name ?? "?"} src={ring.group ? null : ring.avatar} size={112} />');
  });
});
