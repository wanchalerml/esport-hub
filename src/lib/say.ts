/**
 * #kool-voice-short: คำตอบ 2 ชุดในการเรียก AI ครั้งเดียว — `<แท็กอารมณ์><say>ใจความสั้นสำหรับพูด</say>คำตอบเต็มสำหรับแชท`
 * ไฟล์นี้เป็นฟังก์ชันล้วน (ไม่แตะ DB/เครือข่าย) ใช้ร่วมกันทั้งเซิร์ฟเวอร์ (brain/support) หน้าเว็บ (โหมดเสียง) และยกไปให้หุ่น (robot-voice) พอร์ตได้
 * - แท็กอารมณ์ 6 ตัวของหุ่นไม่ถูกแตะ (ตัดด้วย splitEmotion ใน brain.ts ก่อน) · <say> มาหลังแท็กอารมณ์เสมอ
 * - SayStream: ตัวแยกแบบสตรีม รับข้อความทีละชิ้น (ไม่สนว่าแท็กจะขาดกลางชิ้น) → onSay ตอนเจอ </say> ครบ · ที่เหลือเป็นคำตอบเต็ม
 * - ไม่มี <say> = ผ่านทั้งหมดเป็นคำตอบเต็ม (โหมดเสียงพูด firstSentences(speakable(คำตอบ)) แทน)
 * - #say-fallback: SayStream({ autoSay: true }) = ไม่มี <say> → ตัดประโยคแรกของคำตอบเต็มเป็น say ทันทีที่ครบประโยค (ไม่ต้องรอจบคำตอบ)
 *   · normalizeReply = รูปมาตรฐาน `<อารมณ์><say>…</say>คำตอบเต็ม` (ไม่มีแท็กอารมณ์ = เติม <neutral>) — ไม่แตะ prompt ใน brain.ts
 */

/** ความยาว say สูงสุดที่ยอมให้พูด (ตัวอักษร) — prompt ขอ ≤ ~200 */
export const SAY_MAX_CHARS = 240;
/** ถ้ารอ </say> เกินนี้ถือว่า AI ลืมปิดแท็ก → ปล่อยเป็นข้อความธรรมดา (ไม่ค้างเงียบ) */
export const SAY_MAX_BUFFER = 800;
/** ข้อความสำหรับพูดสูงสุดตอนไม่มี <say> (ตัดจากคำตอบเต็ม) */
export const SPEAK_FALLBACK_SENTENCES = 2;
export const SPEAK_MAX_CHARS = 600;

const OPEN = "<say>";
const CLOSE = "</say>";
type ReplyEmotion = "happy" | "heart" | "neutral" | "sorry" | "surprised" | "confused";
/** แท็กปิด (</confused>) ที่ AI เผลอใส่ท้ายคำตอบ — ไม่บันทึกลงแชท (เจอใน eval ของ PR 251) */
const CLOSE_EMOTION_RE = /\s*<\/\s*(?:happy|heart|neutral|sorry|surprised|confused)\s*>/gi;
/** แท็กปิดชื่ออื่นที่ค้างท้ายคำตอบ (เช่น </reasoning_effort>) ทั้งที่ไม่มีแท็กเปิด · </say> และโค้ด HTML ที่มีแท็กเปิดไม่โดน */
function dropOrphanClose(raw: string): string {
  const m = raw.match(/\s*<\/([a-z_]+)\s*>\s*$/i);
  return m && !raw.toLowerCase().includes(`<${m[1].toLowerCase()}`) ? raw.slice(0, m.index) : raw;
}
const LEAD_EMOTION_RE = /^\s*<\s*(happy|heart|neutral|sorry|surprised|confused)\s*>\s*/i;
/** ประโยคแรกจากสตรีม: อย่างน้อยกี่ตัวก่อนนับจุดจบ (กัน "1." / "ค่ะ!" สั้นเกิน) */
export const AUTO_SAY_MIN_CHARS = 8;
/** ภาษาไม่มีจุด (ไทย/ลาว): ช่องว่างหลังตัวที่เท่านี้ = จบประโยค */
export const AUTO_SAY_SPACE_AT = 40;

/** ตัดลิงก์/แหล่งที่มา/อีโมจิ ให้เหลือแต่ข้อความที่พูดได้ (ใช้ทั้งก่อนส่ง TTS และก่อนให้เบราว์เซอร์พูด) */
export function speakable(text: string, max = SPEAK_MAX_CHARS): string {
  return text
    .split("\n")
    .filter((l) => !l.startsWith("🔗"))
    .join(" ")
    .replace(/https?:\/\/\S+|\/[a-z][\w/#?=&.-]*/gi, "")
    .replace(/\[(?:MEMO:[^\]]*|HANDOFF)\]/gi, "")
    .replace(/<\/?(?:say|happy|heart|neutral|sorry|surprised|confused)\s*>/gi, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/[*_`#>|]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** ตัดที่ขอบคำ/ประโยคใกล้เพดาน (ไทยไม่มีจุด → ตัดที่ช่องว่างสุดท้ายก่อนเพดาน) */
function cutAt(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const stop = Math.max(head.lastIndexOf(" "), head.search(/[.!?。！？](?=[^.!?。！？]*$)/));
  return (stop > max * 0.5 ? head.slice(0, stop + (/[.!?。！？]/.test(head[stop]) ? 1 : 0)) : head).trim();
}

/**
 * 2 ประโยคแรก (แยกที่ . ! ? 。！？ หรือขึ้นบรรทัดใหม่) · ถ้าไม่มีตัวแบ่งเลย (ไทย) = ตัดตามความยาว ≤ max ที่ช่องว่าง
 * ใช้เมื่อ AI ไม่ได้ส่ง <say> (ตอบแบบเก่า/ตอบสำเร็จรูป/คำตอบจากคลัง)
 */
export function firstSentences(text: string, n = SPEAK_FALLBACK_SENTENCES, max = SAY_MAX_CHARS): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return "";
  const parts = t.match(/[^.!?。！？]+[.!?。！？]*/gu)?.map((s) => s.trim()).filter(Boolean) ?? [t];
  return cutAt(parts.slice(0, n).join(" "), max);
}

/** ล้าง say ก่อนพูด: เอาแท็ก/ลิงก์/อีโมจิ/มาร์กดาวน์ออก · ยาวเกินเพดาน = ตัดที่ขอบคำ */
export function cleanSay(say: string): string {
  return cutAt(speakable(say, SAY_MAX_BUFFER), SAY_MAX_CHARS);
}

/**
 * ตัวแยกแบบสตรีม: ป้อนข้อความ "หลังแท็กอารมณ์" ทีละชิ้น
 * - ต้นข้อความเป็น <say> (ข้ามช่องว่างนำหน้า) → เก็บจนเจอ </say> แล้ว onSay(ข้อความที่ล้างแล้ว) → ที่เหลือส่ง onText (ตัดบรรทัดว่างนำหน้า)
 * - ต้นข้อความไม่ใช่ <say> → ส่ง onText ทั้งหมดทันที (ไม่หน่วง)
 * - ไม่ปิดแท็ก/ยาวเกิน SAY_MAX_BUFFER → ปล่อยที่เก็บไว้เป็นข้อความธรรมดา (say = null)
 */
export class SayStream {
  say: string | null = null;
  private state: "start" | "say" | "pass" = "start";
  private buf = "";
  /** หลัง </say>: ตัดช่องว่าง/บรรทัดว่างนำหน้าของคำตอบเต็ม แม้มาคนละชิ้นกับแท็ก */
  private lead = false;
  /** #say-fallback: ข้อความเต็มที่ส่งไปแล้วตอนยังไม่มี say (ใช้หาประโยคแรก) */
  private pending = "";
  private autoSay: boolean;
  // ไม่ใช้ parameter property: สคริปต์ eval โหลดไฟล์นี้ใน Node แบบ strip-types
  private onSay: (say: string) => void;
  private onText: (text: string) => void;
  constructor(
    onSay: (say: string) => void,
    onText: (text: string) => void,
    opts: { autoSay?: boolean } = {},
  ) {
    this.onSay = onSay;
    this.onText = onText;
    this.autoSay = !!opts.autoSay;
  }

  /** ส่งคำตอบเต็มต่อ + (autoSay) ตัดประโยคแรกเป็น say ทันทีที่ครบ · ข้อความไม่ถูกหน่วง */
  private text(t: string): void {
    this.onText(t);
    if (!this.autoSay || this.say !== null) return;
    this.pending += t;
    const cut = firstSentenceEnd(this.pending);
    if (cut > 0) this.emitAuto(this.pending.slice(0, cut));
  }

  private emitAuto(src: string): void {
    this.pending = "";
    const say = cleanSay(firstSentences(speakable(src, SAY_MAX_BUFFER), 1));
    if (!say) return;
    this.say = say;
    this.onSay(say);
  }

  push(chunk: string): void {
    if (this.state === "pass") {
      const t = this.lead ? chunk.replace(/^\s+/, "") : chunk;
      if (!t) return;
      this.lead = false;
      return this.text(t);
    }
    this.buf += chunk;
    if (this.state === "start") {
      const t = this.buf.trimStart();
      if (!t) return;
      const head = t.slice(0, OPEN.length).toLowerCase();
      if (head === OPEN) {
        this.state = "say";
        this.buf = t.slice(OPEN.length);
      } else if (t.length < OPEN.length && OPEN.startsWith(t.toLowerCase())) {
        return; // อาจเป็น "<sa" ที่ยังมาไม่ครบ
      } else {
        this.state = "pass";
        this.buf = "";
        return this.text(t);
      }
    }
    // state === "say"
    const i = this.buf.toLowerCase().indexOf(CLOSE);
    if (i >= 0) {
      const say = cleanSay(this.buf.slice(0, i));
      const rest = this.buf.slice(i + CLOSE.length).replace(LEAD_EMOTION_RE, "").replace(/^\s+/, ""); // แท็กอารมณ์ที่ AI วางหลัง </say> ไม่โผล่ในแชท
      this.state = "pass";
      this.buf = "";
      this.lead = !rest;
      if (say) {
        this.say = say;
        this.onSay(say);
      }
      if (rest) this.text(rest);
    } else if (this.buf.length > SAY_MAX_BUFFER) {
      const text = this.buf;
      this.state = "pass";
      this.buf = "";
      this.text(text);
    }
  }

  /** จบสตรีม: ปล่อยของที่ค้างอยู่เป็นข้อความธรรมดา */
  end(): void {
    const rest = this.state === "start" ? this.buf.trim() : this.state === "say" ? this.buf : "";
    this.buf = "";
    this.state = "pass";
    if (rest) this.text(rest);
    // คำตอบสั้นจบโดยไม่มีจุด = ทั้งก้อนคือประโยคแรก
    if (this.autoSay && this.say === null && this.pending.trim()) this.emitAuto(this.pending);
  }
}

/**
 * ตำแหน่งจบประโยคแรกในข้อความที่สตรีมมา (0 = ยังไม่ครบ) · ข้ามบรรทัด 🔗/ช่องว่างนำหน้า
 * จบที่ . ! ? 。！？ ตามด้วยช่องว่าง/ขึ้นบรรทัด · หรือขึ้นบรรทัดใหม่ · หรือ (ไทย/ลาว) ช่องว่างหลังตัวที่ AUTO_SAY_SPACE_AT · หรือยาวถึง SAY_MAX_CHARS
 */
export function firstSentenceEnd(text: string): number {
  const lead = text.length - text.trimStart().length;
  const t = text.slice(lead);
  for (const m of t.matchAll(/[.!?。！？](?=\s)|[。！？]|\n/g)) {
    if (m.index + 1 >= AUTO_SAY_MIN_CHARS) return lead + m.index + 1;
  }
  if (/[\u0E00-\u0EFF]/.test(t)) {
    const sp = t.indexOf(" ", AUTO_SAY_SPACE_AT);
    if (sp > 0 && sp < SAY_MAX_CHARS) return lead + sp;
  }
  return t.length >= SAY_MAX_CHARS ? lead + SAY_MAX_CHARS : 0;
}

/**
 * #say-fallback: รูปมาตรฐานของคำตอบ AI → { emotion, say, text }
 * - ไม่มีแท็กอารมณ์ = neutral (เท่ากับเติม <neutral>) · แท็กอารมณ์ที่หลุดมาหลัง </say> ย้ายมาเป็นอารมณ์ของคำตอบ (ไม่โผล่ในแชท)
 * - ไม่มี <say> = ประโยคแรกของคำตอบเต็ม (ตัวเดียวกับสตรีม autoSay → เสียงที่พูดตรงกับที่บันทึก)
 */
export function parseReply(raw: string): { emotion: ReplyEmotion; say: string; text: string } {
  let emotion: ReplyEmotion = "neutral";
  let body = dropOrphanClose(raw.replace(CLOSE_EMOTION_RE, ""));
  const m = body.match(LEAD_EMOTION_RE);
  if (m) {
    emotion = m[1].toLowerCase() as ReplyEmotion;
    body = body.slice(m[0].length);
  }
  // แท็กอารมณ์ที่ AI วางหลัง </say> (SayStream ตัดออกจากข้อความให้แล้ว) → ใช้เป็นอารมณ์ถ้ายังไม่มีที่หัว
  const late = body.match(/<\/say>\s*<\s*(happy|heart|neutral|sorry|surprised|confused)\s*>/i);
  if (late && !m) emotion = late[1].toLowerCase() as ReplyEmotion;
  const sp = splitSay(body);
  const text = sp.text;
  const say = sp.say ?? (text ? cleanSay(firstSentences(speakable(text, SAY_MAX_BUFFER), 1)) : "");
  return { emotion, say, text };
}

/** รูปเต็ม `<อารมณ์><say>…</say>คำตอบเต็ม` (ใช้กับ eval/หุ่นที่ต้องการแท็กครบทุกครั้ง) */
export function normalizeReply(raw: string): string {
  const r = parseReply(raw);
  return `<${r.emotion}>${r.say ? `${OPEN}${r.say}${CLOSE}` : ""}${r.text}`;
}

/** แยกข้อความเต็ม (ใช้ SayStream ตัวเดียวกัน → ผลตรงกับที่สตรีมให้หน้าจอ) · ไม่มีคำตอบเต็มหลัง </say> = คำตอบเต็มคือ say เอง */
export function splitSay(text: string): { say: string | null; text: string } {
  let full = "";
  const s = new SayStream(
    () => {},
    (t) => (full += t),
  );
  s.push(text);
  s.end();
  const body = full.trim();
  return { say: s.say, text: body || s.say || "" };
}

// ───────── #kool-voice-short D: คำสั่ง "ขอรายละเอียด/อ่านต่อ" (จับฝั่ง client · ไม่ส่ง AI · ไม่เสียโควตา) ─────────
const READ_MORE: RegExp[] = [
  /รายละเอียด|อ่านต่อ|อ่านเต็ม|อ่านทั้งหมด|พูดต่อ|เล่าต่อ|ขอฟังต่อ|ฟังต่อ/, // th
  /more details?|tell me more|read (?:the )?(?:rest|more|full|all)|read it all|go on|continue|keep going/i, // en
  /ລາຍລະອຽດ|ອ່ານຕໍ່|ອ່ານທັງໝົດ|ເວົ້າຕໍ່|ເລົ່າຕໍ່/, // lo
  /chi tiết|đọc tiếp|đọc đầy đủ|đọc hết|nói tiếp|kể tiếp/i, // vi
  /详细|详情|继续|读完整|念完整/, // zh
  /자세히|계속|전체 읽어|끝까지 읽어/, // ko
];
export const READ_MORE_MAX_CHARS = 40;
/** ผู้ใช้สั่งให้อ่านคำตอบเต็มต่อ? (ข้อความสั้นเท่านั้น — ประโยคยาวที่บังเอิญมีคำเหล่านี้ = คำถามจริง ส่ง AI ตามปกติ) */
export function isReadMore(text: string): boolean {
  const t = text.trim();
  return t.length > 0 && t.length <= READ_MORE_MAX_CHARS && READ_MORE.some((r) => r.test(t));
}

// ───────── #kool-voice-short F: ตรวจจับ "พูดแทรก" (ฟังก์ชันล้วน · ทดสอบได้) ─────────
/** ระดับเสียง (RMS) ปกติที่ถือว่าเริ่มพูด · ระหว่าง AI พูดใช้เกณฑ์สูงกว่า (เสียงลำโพงที่หลุดเข้าไมค์ต่ำกว่านี้) */
export const BARGE_RMS_IDLE = 0.035;
export const BARGE_RMS_SPEAKING = 0.12;
/** ต้องดังต่อเนื่องอย่างน้อยกี่ ms ก่อนนับเป็นแทรก (เสียงกระแทก/ไอสั้น ๆ ไม่นับ) · ช่องว่างสั้นกว่า GAP นับว่าต่อเนื่อง */
export const BARGE_HOLD_MS = 400;
export const BARGE_GAP_MS = 120;
export class BargeDetector {
  private since = 0;
  private last = 0;
  /** ป้อนระดับเสียงทุกเฟรม → true เมื่อครบเงื่อนไขแทรก */
  feed(rms: number, now: number, aiSpeaking: boolean, speakingRms: number = BARGE_RMS_SPEAKING): boolean {
    const loud = rms >= (aiSpeaking ? speakingRms : BARGE_RMS_IDLE);
    if (loud) {
      if (!this.since || now - this.last > BARGE_GAP_MS) this.since = now;
      this.last = now;
      return now - this.since >= BARGE_HOLD_MS;
    }
    if (this.since && now - this.last > BARGE_GAP_MS) this.since = 0;
    return false;
  }
  reset() {
    this.since = 0;
    this.last = 0;
  }
}

/** แบ่งข้อความที่ผ่าน speakable() แล้วเป็นท่อน ≤ max ตัวที่ขอบประโยค (TTS พูดทีละท่อน · ตัดกลางทางได้) */
export function speechChunks(text: string, max = 240, cap = 1800): string[] {
  const t = text.slice(0, cap).trim();
  if (!t) return [];
  const parts = t.match(/[^.!?。！？\n]+[.!?。！？]*\s*/gu) ?? [t];
  const out: string[] = [];
  let cur = "";
  for (const p of parts) {
    if (cur && (cur + p).length > max) {
      out.push(cur.trim());
      cur = "";
    }
    cur += p;
    while (cur.length > max) {
      out.push(cur.slice(0, max).trim());
      cur = cur.slice(max);
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** #kool-voice-short J: กดค้างแล้วพูด — กดสั้นกว่านี้ = แตะพลาด ไม่ส่ง */
export const PTT_MIN_MS = 300;
/** ผลของการปล่อยปุ่ม: ส่ง / สั้นเกิน (ไม่ส่ง) / ยกเลิก (นิ้วเลื่อนออกนอกปุ่ม · เสียเฟอคัส) */
export function pttVerdict(heldMs: number, cancelled: boolean): "send" | "short" | "cancel" {
  if (cancelled) return "cancel";
  return heldMs < PTT_MIN_MS ? "short" : "send";
}
/** #kool-voice-short I: เลือกประโยคคั่นตอนค้นเว็บ 1 ใน n แบบ (rnd 0..1) */
export function pickFiller<T>(list: readonly T[], rnd: number): T {
  return list[Math.min(list.length - 1, Math.max(0, Math.floor(rnd * list.length)))];
}

// ───────── #kool-voice-short2 3: สอบเทียบเสียงสะท้อนต่อเครื่อง (ฟังก์ชันล้วน · ในเครื่องเท่านั้น ไม่เก็บเสียง) ─────────
/** วัดเสียงลำโพงตัวเองที่หลุดเข้าไมค์ระหว่าง AI พูด ~2 วิแรก แล้วตั้งเกณฑ์พูดแทรกตอน AI พูดให้สูงกว่าเสียงสะท้อน */
export const CAL_MS = 2000;
export const CAL_MIN_FRAMES = 20;
/** เสียงสะท้อนเบากว่านี้ (p90) = หูฟัง/ไม่มีเสียงสะท้อน → ใช้เกณฑ์เดิม */
export const CAL_QUIET_RMS = 0.02;
/** เกณฑ์ที่คำนวณได้เกินนี้ = สะท้อนแรงเกินแยกเสียงผู้ใช้ไม่ได้ → ปิดการแทรกด้วยเสียงตอน AI พูด (เหลือปุ่มหยุด/กดค้างแล้วพูด) */
export const BARGE_RMS_MAX = 0.45;
export type EchoState = "pending" | "default" | "raised" | "off";
export class EchoCalibrator {
  state: EchoState = "pending";
  /** เกณฑ์พูดแทรกตอน AI พูด (ไม่ต่ำกว่าค่าเดิมเสมอ) */
  speaking = BARGE_RMS_SPEAKING;
  private vals: number[] = [];
  private acc = 0;
  private last = 0;
  /** ป้อนระดับเสียงเฉพาะเฟรมที่ AI กำลังพูด · ครบ CAL_MS สะสม = สรุปผล */
  feed(rms: number, now: number) {
    if (this.state !== "pending") return;
    if (this.last && now - this.last <= 100) this.acc += now - this.last;
    this.last = now;
    this.vals.push(rms);
    if (this.acc >= CAL_MS) this.finish();
  }
  /** AI หยุดพูด (จังหวะเว้น) — ไม่นับเวลาช่วงเงียบเป็นการวัด */
  gap() {
    this.last = 0;
  }
  private finish() {
    const v = [...this.vals].sort((a, b) => a - b);
    const p90 = v.length >= CAL_MIN_FRAMES ? v[Math.floor(0.9 * (v.length - 1))] : 0;
    const thr = p90 * 2 + 0.02;
    if (p90 < CAL_QUIET_RMS || thr <= BARGE_RMS_SPEAKING) this.state = "default";
    else if (thr > BARGE_RMS_MAX) this.state = "off";
    else {
      this.state = "raised";
      this.speaking = thr;
    }
    this.vals = [];
  }
  reset() {
    this.state = "pending";
    this.speaking = BARGE_RMS_SPEAKING;
    this.vals = [];
    this.acc = 0;
    this.last = 0;
  }
}

// ───────── #kool-voice-short2 1: ตัดความเงียบหัวคลิปพูดแทรก ก่อนถอดเสียง ─────────
/** คลิปพูดแทรกเริ่มอัดตั้งแต่ AI ยังพูด (ได้ยินเสียงสะท้อน/เงียบนำหน้า) → ตัดส่วนก่อนผู้ใช้เริ่มพูดออก เหลือเผื่อหัวคำ */
export const TRIM_PAD_MS = 300;
/** ตัดน้อยกว่านี้ไม่คุ้ม (ไม่ถอดรหัสซ้ำ) */
export const TRIM_MIN_MS = 300;
/** triggerMs = เวลา (นับจากเริ่มอัด) ที่ตรวจพบว่าพูดแทรกครบ BARGE_HOLD_MS → ตัดกี่ ms จากหัวคลิป (0 = ไม่ตัด) */
export function leadTrimMs(triggerMs: number): number {
  const cut = Math.max(0, triggerMs - BARGE_HOLD_MS - TRIM_PAD_MS);
  return cut < TRIM_MIN_MS ? 0 : Math.round(cut);
}
/** ลดอัตราสุ่มเป็น 16 kHz (เฉลี่ยกลุ่มตัวอย่าง) */
export function downsample(pcm: Float32Array, from: number, to = 16000): Float32Array {
  if (from <= to) return pcm;
  const r = from / to;
  const n = Math.floor(pcm.length / r);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * r);
    const b = Math.max(a + 1, Math.floor((i + 1) * r));
    let s = 0;
    for (let j = a; j < b && j < pcm.length; j++) s += pcm[j];
    out[i] = s / (b - a);
  }
  return out;
}
/** WAV 16-bit mono (ส่งให้ Whisper ได้ · ไม่ต้องบีบอัดซ้ำ) */
export function encodeWav(pcm: Float32Array, rate = 16000): Uint8Array {
  const out = new Uint8Array(44 + pcm.length * 2);
  const v = new DataView(out.buffer);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF");
  v.setUint32(4, 36 + pcm.length * 2, true);
  w(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, "data");
  v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, pcm[i])) * 32767), true);
  return out;
}
