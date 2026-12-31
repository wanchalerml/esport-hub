/**
 * ผู้ช่วย AI ส่วนตัว (#esport-ai-assistant · Kelvin 3 ธ.ค. 2569): ตั้งชื่อเองได้ + ความจำเฉพาะคน
 * - ชื่อ ≤ 20 ตัว · ผ่านตัวกรองคำหยาบ · ห้ามชื่อแอบอ้างแอดมิน/ทีมงาน · ค่าเริ่ม = น้อง AaiixZ ตามภาษา (src/lib/assistant-name.ts)
 * - ความจำ: บันทึกสั้นของสิ่งที่ผู้ใช้เล่า (ชื่อเรียก เกม ความชอบ งานค้าง) ≤ ~300 token ส่งใน prompt (cache) · ใช้กับเจ้าของเท่านั้น
 *   ผู้ใหญ่ = ยินยอมก่อนเปิดครั้งแรก · ผู้เยาว์ (< 18 / ไทย < 20) = ปิดเป็นค่าเริ่ม เปิดได้เมื่อผู้ปกครองยินยอมแล้ว (ระบบเดิม)
 *   ห้ามจำข้อมูลอ่อนไหว (สุขภาพ ศาสนา การเมือง เพศวิถี เลขบัตร/บัญชี รหัสผ่าน ที่อยู่ เบอร์ อีเมล)
 */
import { requireActive } from "../authz";
import type { Ctx } from "../ctx";
import { AppError } from "../errors";
import { defaultAssistantName, isDefaultAssistantName } from "@/lib/assistant-name";
import { loadSafetyLists, maskProfanity } from "../safety/filter";

export const NAME_MAX = 20;
export const MEMORY_MAX_NOTES = 20;
export const MEMORY_MAX_CHARS = 900; // ≈ 300 token (ไทย ~1 ตัว/token · อังกฤษ ~4 ตัว/token)
export const NOTE_MAX = 120;

const IMPERSONATE = /admin|แอดมิน|ทีมงาน|staff|moderator|mod\b|official|support|ผู้ดูแล|aaiixz|arena|kelvin|ซัพพอร์ต|ฝ่ายบริการ|管理员|관리자|ແອັດມິນ/i;
/** ข้อมูลอ่อนไหว — ไม่จำเด็ดขาด */
export const SENSITIVE = new RegExp(
  [
    "ป่วย|โรค|ยา(?:รักษา|กิน)|มะเร็ง|ซึมเศร้า|จิตแพทย์|ตั้งครรภ์|ท้อง|hiv|cancer|diagnos|depress|pregnan|medication|disease|health",
    "ศาสนา|พุทธ|คริสต์|อิสลาม|มุสลิม|religio|christian|muslim|buddhis|hindu",
    "การเมือง|พรรค|เลือกตั้ง|politic|election|vote",
    "เกย์|เลสเบี้ยน|ไบเซ็กชวล|lgbt|gay|lesbian|bisexual|transgender|เพศวิถี|orientation",
    "บัตรประชาชน|passport|พาสปอร์ต|เลขบัญชี|บัญชีธนาคาร|account number|credit card|บัตรเครดิต|iban",
    "รหัสผ่าน|password|pin\\b|otp",
    "ที่อยู่|บ้านเลขที่|ซอย|ถนน|address|street",
    "เบอร์|โทรศัพท์|phone|line id|ไลน์ไอดี",
    "\\S+@\\S+\\.\\w",
    "\\d[\\d -]{6,}\\d",
  ].join("|"),
  "i",
);
export const isSensitive = (s: string) => SENSITIVE.test(s);

type Prefs = { name: string | null; memory_on: number; memory_consent_at: number | null; voice_speak?: string; voice_input?: string; voice_caption?: number };

async function prefsOf(ctx: Ctx, uid: string): Promise<Prefs> {
  return (await ctx.db.prepare("SELECT name, memory_on, memory_consent_at, voice_speak, voice_input, voice_caption FROM ai_assistant_prefs WHERE user_id = ?").bind(uid).first<Prefs>()) ?? { name: null, memory_on: 0, memory_consent_at: null };
}
/** ชื่อเริ่มต้นตามภาษาที่ผู้ใช้เลือกในแอป */
async function defaultNameOf(ctx: Ctx, uid: string): Promise<string> {
  const row = await ctx.db.prepare("SELECT coalesce(ui_locale, locale) AS l FROM profiles WHERE id = ?").bind(uid).first<{ l: string | null }>();
  return defaultAssistantName(row?.l);
}
async function savePrefs(ctx: Ctx, uid: string, p: Prefs) {
  await ctx.db
    .prepare(
      `INSERT INTO ai_assistant_prefs (user_id, name, memory_on, memory_consent_at, voice_speak, voice_input, voice_caption, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET name = excluded.name, memory_on = excluded.memory_on, memory_consent_at = excluded.memory_consent_at, voice_speak = excluded.voice_speak, voice_input = excluded.voice_input, voice_caption = excluded.voice_caption, updated_at = excluded.updated_at`,
    )
    .bind(uid, p.name, p.memory_on, p.memory_consent_at, p.voice_speak === "full" ? "full" : "short", p.voice_input === "ptt" ? "ptt" : "auto", p.voice_caption === 0 ? 0 : 1, ctx.now())
    .run();
}

/** ผู้เยาว์ตามกติกาแอป (< 18 ทุกโซน · ไทย < 20 มีแถวยินยอมผู้ปกครอง) → ใช้ความจำได้เมื่อผู้ปกครองยินยอมแล้วเท่านั้น */
export async function memoryPolicy(ctx: Ctx, uid: string): Promise<{ minor: boolean; allowed: boolean }> {
  const age = (await ctx.db.prepare("SELECT age_group FROM profiles WHERE id = ?").bind(uid).first<{ age_group: string }>())?.age_group;
  const consent = (await ctx.db.prepare("SELECT status FROM parental_consents WHERE user_id = ?").bind(uid).first<{ status: string }>())?.status;
  const minor = age !== "adult" || !!consent;
  return { minor, allowed: !minor || consent === "granted" };
}

/** ค่าของผู้ช่วยฉัน (หน้า Settings → ผู้ช่วย AI) */
export async function myAssistant(ctx: Ctx, locale?: string) {
  const uid = await requireActive(ctx);
  const p = await prefsOf(ctx, uid);
  const policy = await memoryPolicy(ctx, uid);
  const notes = (await ctx.db.prepare("SELECT id, note, created_at FROM ai_memory WHERE user_id = ? ORDER BY created_at").bind(uid).all<{ id: string; note: string; created_at: number }>()).results;
  const defaultName = locale ? defaultAssistantName(locale) : await defaultNameOf(ctx, uid);
  return {
    name: p.name ?? defaultName,
    defaultName,
    custom: !!p.name,
    speak: (p.voice_speak === "full" ? "full" : "short") as "short" | "full",
    input: (p.voice_input === "ptt" ? "ptt" : "auto") as "auto" | "ptt",
    caption: p.voice_caption !== 0,
    memory: { on: !!p.memory_on && policy.allowed, consented: !!p.memory_consent_at, minor: policy.minor, allowed: policy.allowed, notes },
  };
}

export async function setAssistantName(ctx: Ctx, raw: string | null) {
  const uid = await requireActive(ctx);
  const p = await prefsOf(ctx, uid);
  const name = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!name || isDefaultAssistantName(name)) {
    await savePrefs(ctx, uid, { ...p, name: null });
    return { name: await defaultNameOf(ctx, uid) };
  }
  if ([...name].length > NAME_MAX) throw new AppError("name_too_long");
  if (IMPERSONATE.test(name)) throw new AppError("name_not_allowed");
  if (maskProfanity(name, (await loadSafetyLists(ctx.db, ctx.now())).words).masked) throw new AppError("name_not_allowed");
  await savePrefs(ctx, uid, { ...p, name });
  return { name };
}

/** เปิด/ปิดความจำ · ผู้ใหญ่เปิดครั้งแรกต้องส่ง consent=true (กดยินยอมในหน้าจอ) · ผู้เยาว์ต้องมีความยินยอมผู้ปกครอง */
export async function setMemory(ctx: Ctx, on: boolean, consent = false) {
  const uid = await requireActive(ctx);
  const p = await prefsOf(ctx, uid);
  if (!on) {
    await savePrefs(ctx, uid, { ...p, memory_on: 0 });
    return { on: false };
  }
  const policy = await memoryPolicy(ctx, uid);
  if (!policy.allowed) throw new AppError("memory_parent_consent_required", 403);
  if (!p.memory_consent_at && !consent) throw new AppError("memory_consent_required", 409);
  await savePrefs(ctx, uid, { ...p, memory_on: 1, memory_consent_at: p.memory_consent_at ?? ctx.now() });
  return { on: true };
}

/** #kool-voice-short H: โหมดเสียงพูด short (ค่าเริ่ม) | full — จำต่อผู้ใช้ */
export async function setSpeakMode(ctx: Ctx, mode: unknown) {
  const uid = await requireActive(ctx);
  if (mode !== "short" && mode !== "full") throw new AppError("invalid_mode");
  const p = await prefsOf(ctx, uid);
  await savePrefs(ctx, uid, { ...p, voice_speak: mode });
  return { speak: mode };
}

/** #kool-voice-short J: โหมดรับเสียง auto (ค่าเริ่ม) | ptt (กดค้างแล้วพูด) — จำต่อผู้ใช้ */
export async function setVoiceInput(ctx: Ctx, mode: unknown) {
  const uid = await requireActive(ctx);
  if (mode !== "auto" && mode !== "ptt") throw new AppError("invalid_mode");
  const p = await prefsOf(ctx, uid);
  await savePrefs(ctx, uid, { ...p, voice_input: mode });
  return { input: mode };
}

/** #kool-voice-short2 2: คำบรรยายสดใต้หุ่นในหน้าคุยเสียง (ค่าเริ่ม เปิด) — จำต่อผู้ใช้ */
export async function setVoiceCaption(ctx: Ctx, on: unknown) {
  const uid = await requireActive(ctx);
  if (typeof on !== "boolean") throw new AppError("invalid_mode");
  const p = await prefsOf(ctx, uid);
  await savePrefs(ctx, uid, { ...p, voice_caption: on ? 1 : 0 });
  return { caption: on };
}

export async function deleteMemory(ctx: Ctx, id: string) {
  const uid = await requireActive(ctx);
  await ctx.db.prepare("DELETE FROM ai_memory WHERE id = ? AND user_id = ?").bind(id, uid).run();
  return { ok: true };
}
export async function clearMemory(ctx: Ctx) {
  const uid = await requireActive(ctx);
  await ctx.db.prepare("DELETE FROM ai_memory WHERE user_id = ?").bind(uid).run();
  return { ok: true };
}

/** "ลืมเรื่อง …" ในแชท → ลบบันทึกที่มีคำนั้น (คืนจำนวนที่ลบ) · null = ไม่ใช่คำสั่งลืม */
export const FORGET_RE = /^\s*(?:ช่วย)?(?:ลืม(?:เรื่อง)?|forget(?: about)?|忘记|잊어(?:줘)?|ລືມ(?:ເລື່ອງ)?)\s*(.*)$/i;
export async function forgetFromChat(ctx: Ctx, uid: string, text: string): Promise<{ removed: number; all: boolean } | null> {
  const m = FORGET_RE.exec(text);
  if (!m) return null;
  const what = m[1].replace(/[“”"'.!?。！？]/g, "").trim();
  const all = !what || /^(ทั้งหมด|ทุกอย่าง|everything|all|全部|모두|ທັງໝົດ)$/i.test(what);
  if (all) {
    const r = await ctx.db.prepare("DELETE FROM ai_memory WHERE user_id = ?").bind(uid).run();
    return { removed: r.meta.changes ?? 0, all: true };
  }
  const r = await ctx.db.prepare("DELETE FROM ai_memory WHERE user_id = ? AND instr(lower(note), lower(?)) > 0").bind(uid, what).run();
  return { removed: r.meta.changes ?? 0, all: false };
}

/** ข้อมูลผู้ช่วยสำหรับ prompt: ชื่อ + บันทึกความจำ (ถ้าเปิดและได้รับอนุญาต) */
export async function assistantContext(ctx: Ctx, uid: string, locale?: string): Promise<{ name: string; memoryOn: boolean; notes: string[]; speak: "short" | "full" }> {
  const p = await prefsOf(ctx, uid);
  const policy = await memoryPolicy(ctx, uid);
  const memoryOn = !!p.memory_on && policy.allowed;
  const notes = memoryOn ? (await ctx.db.prepare("SELECT note FROM ai_memory WHERE user_id = ? ORDER BY created_at").bind(uid).all<{ note: string }>()).results.map((r) => r.note) : [];
  return { name: p.name ?? (locale ? defaultAssistantName(locale) : await defaultNameOf(ctx, uid)), memoryOn, notes, speak: p.voice_speak === "full" ? "full" : "short" };
}

/** บันทึกสิ่งที่ AI ส่งมาใน [MEMO: …] (กรองข้อมูลอ่อนไหว · ไม่ซ้ำ · คุมขนาดรวม ≤ ~300 token) */
export async function rememberNotes(ctx: Ctx, uid: string, notes: string[]) {
  const clean = notes.map((n) => n.replace(/\s+/g, " ").trim().slice(0, NOTE_MAX)).filter((n) => n && !isSensitive(n));
  if (!clean.length) return 0;
  const cur = (await ctx.db.prepare("SELECT id, note FROM ai_memory WHERE user_id = ? ORDER BY created_at").bind(uid).all<{ id: string; note: string }>()).results;
  let added = 0;
  for (const n of clean) {
    if (cur.some((c) => c.note.toLowerCase() === n.toLowerCase())) continue;
    const id = crypto.randomUUID();
    await ctx.db.prepare("INSERT INTO ai_memory (id, user_id, note, created_at) VALUES (?, ?, ?, ?)").bind(id, uid, n, ctx.now() + added).run();
    cur.push({ id, note: n });
    added++;
  }
  // เกินเพดาน = ลบเก่าสุดก่อน
  let total = cur.reduce((a, c) => a + c.note.length, 0);
  while (cur.length > MEMORY_MAX_NOTES || total > MEMORY_MAX_CHARS) {
    const old = cur.shift()!;
    total -= old.note.length;
    await ctx.db.prepare("DELETE FROM ai_memory WHERE id = ?").bind(old.id).run();
  }
  return added;
}

/** แยก [MEMO: …] ออกจากคำตอบ */
export function splitMemos(text: string): { text: string; memos: string[] } {
  const memos: string[] = [];
  const out = text.replace(/\[MEMO:\s*([^\]\n]{1,200})\]/gi, (_, m: string) => (memos.push(m.trim()), "")).replace(/\n{3,}/g, "\n\n").trim();
  return { text: out, memos };
}
