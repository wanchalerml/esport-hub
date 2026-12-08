/** #arena-voice-r2-ok: ไฟล์อัดเสียง AI ใน R2 private — เชิญเท่านั้น · ผู้ใหญ่ · เจ้าของ/แอดมินอ่านได้ · ลบตามอายุ · ลบบัญชี = ลบไฟล์ */
import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { deleteAccount } from "../src/server/services/consent";
import * as V from "../src/server/services/voice-recordings";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const AUDIO = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4]).buffer;
let admin: string, rec: string, other: string, teen: string;

async function auth(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
}
const keyOf = async (id: string) => (await env.DB.prepare("SELECT r2_key FROM voice_recordings WHERE id = ?").bind(id).first<{ r2_key: string }>())?.r2_key;

beforeAll(async () => {
  admin = await mkUser({ admin: true });
  rec = await mkUser();
  other = await mkUser();
  teen = await mkUser({ birth: birthForAge(16), zone: "la" });
});

describe("เชิญ + ยินยอม", () => {
  it("ไม่ได้เชิญ = อัดไม่ได้ · คนทั่วไปเชิญไม่ได้ · ผู้เยาว์เชิญไม่ได้", async () => {
    await expect(V.saveRecording(ctxOf(rec), AUDIO, "audio/webm", null)).rejects.toMatchObject({ message: "not_invited" });
    await expect(V.inviteRecorder(ctxOf(other), { user_id: rec, retention_days: 30, consent_version: "v1" })).rejects.toMatchObject({ status: 403 });
    await expect(V.inviteRecorder(ctxOf(admin), { user_id: teen, retention_days: 30, consent_version: "v1" })).rejects.toMatchObject({ message: "minor_not_allowed" });
    await expect(V.inviteRecorder(ctxOf(admin), { user_id: rec, retention_days: 400, consent_version: "v1" })).rejects.toMatchObject({ message: "invalid_retention" });
  });
  it("เชิญแล้วต้องยอมรับฉบับเดียวกันก่อน", async () => {
    await V.inviteRecorder(ctxOf(admin), { user_id: rec, retention_days: 30, consent_version: "v1" });
    expect(await V.myRecorderStatus(ctxOf(rec))).toMatchObject({ invited: true, accepted: false, retention_days: 30 });
    await expect(V.saveRecording(ctxOf(rec), AUDIO, "audio/webm", null)).rejects.toMatchObject({ message: "not_invited" });
    await expect(V.acceptInvite(ctxOf(rec), "v0")).rejects.toMatchObject({ message: "consent_version_mismatch" });
    await V.acceptInvite(ctxOf(rec), "v1");
    expect(await V.myRecorderStatus(ctxOf(rec))).toMatchObject({ accepted: true });
  });
});

describe("อัป/อ่าน/ลบ ผ่าน Worker", () => {
  let id = "";
  it("อัปผ่าน API → ไฟล์อยู่ใน R2 key rec/<uuid> · delete_after = 30 วัน", async () => {
    const r = await SELF.fetch(`${ORIGIN}/api/voice-rec?script=lo-01`, { method: "POST", headers: { ...(await auth(rec)), "Content-Type": "audio/webm;codecs=opus" }, body: AUDIO });
    expect(r.status).toBe(201);
    const b = (await r.json()) as { id: string; delete_after: number };
    id = b.id;
    const key = (await keyOf(id))!;
    expect(key).toMatch(/^rec\/[0-9a-f-]{36}$/);
    expect(key).not.toContain(rec);
    expect((await env.VOICE_REC!.get(key))?.size).toBe(8);
    expect(b.delete_after - Date.now()).toBeGreaterThan(29 * 86_400_000);
  });
  it("ชนิด/ขนาดผิด = ปฏิเสธ", async () => {
    await expect(V.saveRecording(ctxOf(rec), AUDIO, "text/html", null)).rejects.toMatchObject({ message: "invalid_audio_type" });
    await expect(V.saveRecording(ctxOf(rec), new ArrayBuffer(0), "audio/webm", null)).rejects.toMatchObject({ message: "invalid_audio_size" });
  });
  it("เจ้าของ + แอดมินอ่านได้ (no-store) · คนอื่น/ไม่ล็อกอิน = 404/401", async () => {
    const mine = await SELF.fetch(`${ORIGIN}/api/voice-rec/${id}`, { headers: await auth(rec) });
    expect(mine.status).toBe(200);
    expect(mine.headers.get("Cache-Control")).toBe("private, no-store");
    expect(new Uint8Array(await mine.arrayBuffer()).length).toBe(8);
    expect((await SELF.fetch(`${ORIGIN}/api/voice-rec/${id}`, { headers: await auth(admin) })).status).toBe(200);
    expect((await SELF.fetch(`${ORIGIN}/api/voice-rec/${id}`, { headers: await auth(other) })).status).toBe(404);
    expect((await SELF.fetch(`${ORIGIN}/api/voice-rec/${id}`)).status).toBe(401);
  });
  it("รายการ: ของตัวเอง · ?all=1 เฉพาะแอดมิน", async () => {
    expect((await V.listRecordings(ctxOf(rec))).map((r) => r.id)).toEqual([id]);
    expect(await V.listRecordings(ctxOf(other))).toEqual([]);
    await expect(V.listRecordings(ctxOf(rec), true)).rejects.toMatchObject({ status: 403 });
    expect((await V.listRecordings(ctxOf(admin), true)).some((r) => r.id === id)).toBe(true);
  });
  it("ลบเอง → ไฟล์ใน R2 หายด้วย", async () => {
    const key = (await keyOf(id))!;
    await expect(V.deleteRecording(ctxOf(other), id)).rejects.toMatchObject({ status: 404 });
    await V.deleteRecording(ctxOf(rec), id);
    expect(await env.VOICE_REC!.get(key)).toBeNull();
    expect(await keyOf(id)).toBeUndefined();
  });
});

describe("อายุเก็บ + ถอนยินยอม + ลบบัญชี", () => {
  it("cron ลบไฟล์ที่ครบอายุ ไม่แตะไฟล์ที่ยังไม่ครบ", async () => {
    const a = await V.saveRecording(ctxOf(rec), AUDIO, "audio/ogg", null);
    const b = await V.saveRecording(ctxOf(rec), AUDIO, "audio/ogg", null);
    const ka = (await keyOf(a.id))!;
    await env.DB.prepare("UPDATE voice_recordings SET delete_after = ? WHERE id = ?").bind(Date.now() - 1, a.id).run();
    expect(await V.purgeExpiredRecordings(ctxOf(null))).toBe(1);
    expect(await env.VOICE_REC!.get(ka)).toBeNull();
    expect(await keyOf(b.id)).toBeTruthy();
  });
  it("ถอนยินยอม = ลบทุกไฟล์ + อัดต่อไม่ได้", async () => {
    expect((await V.withdraw(ctxOf(rec))).deleted).toBe(1);
    expect(await V.listRecordings(ctxOf(rec))).toEqual([]);
    await expect(V.saveRecording(ctxOf(rec), AUDIO, "audio/ogg", null)).rejects.toMatchObject({ message: "not_invited" });
  });
  it("ลบบัญชี = ลบไฟล์ใน R2 (ไม่มีไฟล์กำพร้า)", async () => {
    const u = await mkUser();
    await V.inviteRecorder(ctxOf(admin), { user_id: u, retention_days: 7, consent_version: "v1" });
    await V.acceptInvite(ctxOf(u), "v1");
    const { id } = await V.saveRecording(ctxOf(u), AUDIO, "audio/mp4", null);
    const key = (await keyOf(id))!;
    await deleteAccount(ctxOf(u), u);
    expect(await env.VOICE_REC!.get(key)).toBeNull();
  });
  it("ไม่มี binding = 503 voice_rec_disabled (ไม่ตกไปเก็บที่อื่น)", async () => {
    const ctx = { ...ctxOf(rec), env: { ...env, VOICE_REC: undefined } };
    await V.inviteRecorder(ctxOf(admin), { user_id: rec, retention_days: 7, consent_version: "v2" });
    await V.acceptInvite(ctxOf(rec), "v2");
    await expect(V.saveRecording(ctx, AUDIO, "audio/ogg", null)).rejects.toMatchObject({ message: "voice_rec_disabled", status: 503 });
  });
});
