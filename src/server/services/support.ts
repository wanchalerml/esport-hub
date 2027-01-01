/**
 * แชท "แอดมิน AI" (#esport-ai-admin · แทน #esport-support-ai) — AI ตอบทันที + แอดมินจริงรับต่อ
 * - สมอง = KOOL brain (src/server/ai/brain.ts · Claude Haiku 5.5) · คลัง = support_kb (แอดมินอนุมัติเท่านั้น)
 * - ส่งต่อแอดมินทันที (ไม่ถาม AI): คืนเงิน · คุกคาม/ลวนลาม/ภัยต่อผู้เยาว์ · บัญชีถูกแฮก · กฎหมาย/PDPA/ลบข้อมูล · ทำร้ายตัวเอง (ตอบสายด่วนก่อน)
 * - เงิน: ตัวนับจาก usage จริงทุกคำตอบ (รวม cache) · เพดาน AI_ADMIN_MONTHLY_USD (Kelvin $30) ตัดที่ 90% → ตอบจากคลังอย่างเดียว + ส่งแอดมิน
 * - สวิตช์ AI_ADMIN_ENABLED=1 + ANTHROPIC_API_KEY (secret) · ปิด = ตอบจากคลัง/ส่งแอดมิน · ไม่ส่งอีเมล/อายุ/ชื่อจริงไป Anthropic (user id = hash)
 */
import { requireActive, requireAppAdmin } from "../authz";
import type { Ctx } from "../ctx";
import type { Env } from "../env";
import { AppError, notFound } from "../errors";
import { notifyUsers } from "../hub";
import { loadSafetyLists, maskProfanity } from "../safety/filter";
import { assistantContext, forgetFromChat, rememberNotes, splitMemos } from "./assistant";
import { appGuide } from "../ai/app-guide";
import { brandChoices, callHelp, instantHelp, settleSteps } from "../ai/call-help";
import { attachmentTag, claimMedia, cleanupMedia, contentBlock, mediaConfig, recordMediaCost, type MediaKind } from "./support-media";
import { BRAIN_MODEL, voiceModelOf, buildRequest, IMAGE_TOKENS, PDF_PAGE_TOKENS, estimateTokens, costMicroUsd, DEFAULT_PERSONA, emptyUsage, SEARCH_MICRO_USD, splitEmotion, streamBrain, type Emotion, type KbItem, type Persona, type Source, type Turn, type Usage } from "../ai/brain";
import { defaultAssistantName } from "@/lib/assistant-name";
import { firstSentences, parseReply, SayStream, speakable } from "@/lib/say";
import { shellOrigin } from "../auth/sso";
import { thaiMidnight } from "../calls/mb-stats";

export const CUT_RATIO = 0.9;
export const MAX_QUESTION = 1000;

export function aiConfig(env: Env) {
  const monthly = Number(env.AI_ADMIN_MONTHLY_USD ?? "30");
  const daily = Number(env.AI_ADMIN_USER_DAILY ?? "30");
  const mock = env.AI_MOCK === "1" && env.DEV_EMAIL_ECHO === "1";
  return {
    switchOn: env.AI_ADMIN_ENABLED === "1",
    hasKey: !!env.ANTHROPIC_API_KEY || mock,
    mock,
    monthlyUsd: Number.isFinite(monthly) && monthly >= 0 ? monthly : 30,
    userDaily: Number.isFinite(daily) && daily > 0 ? daily : 30,
    retentionDays: Math.max(7, Number(env.AI_ADMIN_RETENTION_DAYS ?? "90") || 90),
    // ค้นออนไลน์ (#esport-ai-general): สวิตช์แยก · เพดานย่อย $/เดือน (อยู่ใน $30 รวม) · ครั้ง/คน/วัน
    searchOn: env.AI_SEARCH_ENABLED === "1",
    searchMonthlyUsd: Math.max(0, Number(env.AI_SEARCH_MONTHLY_USD ?? "10") || 0),
    searchDaily: Math.max(0, Number(env.AI_SEARCH_USER_DAILY ?? "5") || 0),
    // #kool-voice-short E: โมเดลเฉพาะโหมดเสียง (ค่าเริ่ม Haiku = ไม่เปลี่ยนอะไร) · เพดานค่าใช้จ่ายของโมเดลที่ไม่ใช่ Haiku ต่อวัน (เกิน = ตกกลับ Haiku)
    voiceModel: voiceModelOf(env.VOICE_BRAIN_MODEL),
    voiceModelDailyUsd: Math.max(0, Number(env.VOICE_BRAIN_DAILY_USD ?? "1") || 0),
  };
}
export const monthKey = (now: number) => new Date(now).toISOString().slice(0, 7);
export const dayKey = (now: number) => new Date(now).toISOString().slice(0, 10);

// ───────── ส่งต่อแอดมินทันที (ก่อนเรียก AI) ─────────
export type Handoff = "refund" | "harassment" | "account" | "legal" | "self_harm";
const HANDOFF_RE: [Handoff, RegExp][] = [
  ["self_harm", /ฆ่าตัวตาย|อยากตาย|ทำร้ายตัวเอง|ไม่อยากมีชีวิต|suicid|kill myself|self[- ]?harm|end my life|自杀|自残|자살|자해|죽고\s*싶|ຂ້າຕົວຕາຍ|ຢາກຕາຍ/i],
  ["harassment", /คุกคาม|ลวนลาม|ล่วงละเมิด|อนาจาร|ขอรูปโป๊|ส่งรูปโป๊|แบล็กเมล|แบล็คเมล|grooming|harass|sexual|nude|blackmail|sextort|骚扰|性侵|裸照|성희롱|성추행|괴롭힘|협박|ລ່ວງລະເມີດ|ຂົ່ມເຫັງ|ແບັກເມລ/i],
  ["refund", /คืนเงิน|ขอเงินคืน|refund|chargeback|money back|退款|退钱|환불|ຄືນເງິນ/i],
  ["account", /แฮ็?ก|ถูกขโมย(?:บัญชี|ไอดี)|บัญชีหาย|เข้าบัญชีไม่ได้|hack|stolen account|account (?:was )?(?:stolen|compromised)|被盗|盗号|해킹|계정.*도용|ແຮັກ|ບັນຊີຖືກລັກ/i],
  ["legal", /pdpa|gdpr|ลบข้อมูล(?:ส่วนตัว|ของฉัน)?|ลบบัญชีและข้อมูล|ทนาย|ฟ้อง|แจ้งความ|delete my (?:data|account)|lawyer|lawsuit|sue\b|删除.*(?:数据|信息)|律师|개인정보.*삭제|변호사|고소|ລຶບຂໍ້ມູນ|ທະນາຍ/i],
];
export function detectHandoff(text: string): Handoff | null {
  for (const [k, re] of HANDOFF_RE) if (re.test(text)) return k;
  return null;
}

// ───────── กันคำตอบหลุด (prompt injection / สัญญาเกินสิทธิ์) ─────────
const LEAK_RE = /Answer rules \(always\)|<safety>|<knowledge>|Extra rules from the admin team|Confirmed facts \(may quote\)|<user_message>/i;
const PROMISE_RE = /(?:จะ|ได้)(?:คืนเงิน|ปลดแบน|ปลดล็อก|กู้บัญชี)ให้|(?:I|we)(?:'ll| will| can) (?:refund|unban|restore your account|give you)|(?:给你|为你)(?:退款|解封)|환불해\s*(?:드릴|줄)|ຈະຄືນເງິນ/i;
export const HANDOFF_TOKEN = "[HANDOFF]";
export function guardAnswer(text: string): { ok: boolean; text: string; handoff: boolean } {
  const handoff = text.includes(HANDOFF_TOKEN);
  const clean = text.replaceAll(HANDOFF_TOKEN, "").trim();
  if (LEAK_RE.test(clean) || PROMISE_RE.test(clean)) return { ok: false, text: "", handoff: true };
  return { ok: true, text: clean, handoff };
}

// ───────── ข้อความตายตัว (6 ภาษา · ไม่ต้องเรียก AI) ─────────
type Canned = "handoff" | "self_harm" | "off" | "budget" | "limit" | "nomatch" | "cutoff";
const CANNED: Record<Canned, Record<string, string>> = {
  handoff: {
    th: "เรื่องนี้ส่งต่อให้แอดมินจริงแล้ว จะตอบกลับในแชทนี้เร็วที่สุด (แจ้งเตือนเมื่อแอดมินตอบ)",
    en: "I've passed this to a human admin. They'll reply here as soon as possible (you'll get a notification).",
    "zh-Hans": "已转交给人工管理员，会尽快在这里回复（回复时会通知你）。",
    ko: "실제 관리자에게 전달했어요. 최대한 빨리 여기에서 답해 드릴게요 (답변 시 알림).",
    lo: "ສົ່ງຕໍ່ໃຫ້ແອັດມິນແລ້ວ ຈະຕອບກັບໃນແຊັດນີ້ໄວທີ່ສຸດ (ມີແຈ້ງເຕືອນເມື່ອແອັດມິນຕອບ)",
    vi: "Mình đã chuyển việc này cho quản trị viên thật. Họ sẽ trả lời tại đây sớm nhất có thể (bạn sẽ nhận được thông báo).",
  },
  self_harm: {
    th: "ขอบคุณที่บอกนะ คุณไม่ได้อยู่คนเดียว ตอนนี้โทรคุยได้ที่สายด่วนสุขภาพจิต 1323 (ฟรี 24 ชม.) หรือ 191 ถ้าอันตรายเร่งด่วน และลองบอกผู้ใหญ่ที่ไว้ใจ แอดมินจริงได้รับแจ้งแล้ว",
    en: "Thank you for telling me — you're not alone. Please reach out now: in Thailand call 1323 (free, 24h) or 191 in an emergency, or your local emergency number, and talk to an adult you trust. A human admin has been notified.",
    "zh-Hans": "谢谢你告诉我，你并不孤单。请现在联系求助热线：中国 12356，或当地紧急电话，并告诉你信任的大人。人工管理员已收到通知。",
    ko: "말해줘서 고마워요. 혼자가 아니에요. 지금 바로 109(자살예방상담, 24시간)나 긴급 번호로 연락하고 믿을 수 있는 어른에게 이야기해 주세요. 관리자에게도 알렸어요.",
    lo: "ຂອບໃຈທີ່ບອກ ເຈົ້າບໍ່ໄດ້ຢູ່ຄົນດຽວ ໂທຫາສາຍດ່ວນ 1195 ຫຼື ເບີສຸກເສີນ ແລະ ບອກຜູ້ໃຫຍ່ທີ່ໄວ້ໃຈ ແອັດມິນໄດ້ຮັບແຈ້ງແລ້ວ",
    vi: "Cảm ơn bạn đã chia sẻ — bạn không hề đơn độc. Hãy liên hệ ngay: ở Việt Nam gọi Tổng đài quốc gia bảo vệ trẻ em 111 (miễn phí, 24/7), hoặc 113/115 khi khẩn cấp, hoặc số khẩn cấp nơi bạn ở, và hãy nói chuyện với một người lớn mà bạn tin tưởng. Quản trị viên thật đã được thông báo.",
  },
  off: {
    th: "ตอนนี้ AI ยังไม่เปิดให้บริการ ส่งคำถามถึงแอดมินจริงแล้ว จะตอบกลับในแชทนี้",
    en: "The AI isn't available right now. Your question went to a human admin, who will reply here.",
    "zh-Hans": "AI 暂时不可用，你的问题已转给人工管理员，会在这里回复。",
    ko: "지금은 AI를 사용할 수 없어요. 질문을 실제 관리자에게 보냈고 여기에서 답해 드릴게요.",
    lo: "ຕອນນີ້ AI ຍັງບໍ່ເປີດໃຫ້ບໍລິການ ສົ່ງຄຳຖາມໃຫ້ແອັດມິນແລ້ວ ຈະຕອບກັບໃນແຊັດນີ້",
    vi: "AI hiện chưa hoạt động. Câu hỏi của bạn đã được gửi đến quản trị viên thật, họ sẽ trả lời tại đây.",
  },
  budget: {
    th: "AI ตอบเกินโควตาของเดือนนี้แล้ว ส่งคำถามถึงแอดมินจริงแล้ว จะตอบเร็วที่สุด",
    en: "The AI has reached this month's limit. Your question went to a human admin, who will reply as soon as possible.",
    "zh-Hans": "本月 AI 额度已用完，问题已转给人工管理员，会尽快回复。",
    ko: "이번 달 AI 사용 한도에 도달했어요. 질문을 실제 관리자에게 보냈고 최대한 빨리 답해 드릴게요.",
    lo: "AI ຕອບເກີນໂຄຕ້າຂອງເດືອນນີ້ແລ້ວ ສົ່ງຄຳຖາມໃຫ້ແອັດມິນແລ້ວ ຈະຕອບໄວທີ່ສຸດ",
    vi: "AI đã dùng hết hạn mức của tháng này. Câu hỏi của bạn đã được gửi đến quản trị viên thật, họ sẽ trả lời sớm nhất có thể.",
  },
  limit: {
    th: "วันนี้ถาม AI ครบจำนวนแล้ว ส่งคำถามถึงแอดมินจริงแล้ว หรือถามใหม่พรุ่งนี้",
    en: "You've reached today's AI question limit. Your question went to a human admin — or ask again tomorrow.",
    "zh-Hans": "今天的 AI 提问次数已用完，问题已转给人工管理员，或明天再问。",
    ko: "오늘 AI 질문 횟수를 다 썼어요. 질문을 관리자에게 보냈어요. 내일 다시 물어봐도 돼요.",
    lo: "ມື້ນີ້ຖາມ AI ຄົບຈຳນວນແລ້ວ ສົ່ງຄຳຖາມໃຫ້ແອັດມິນແລ້ວ ຫຼື ຖາມໃໝ່ມື້ອື່ນ",
    vi: "Hôm nay bạn đã hỏi AI đủ số lần cho phép. Câu hỏi của bạn đã được gửi đến quản trị viên thật — hoặc hãy hỏi lại vào ngày mai.",
  },
  nomatch: {
    th: "ยังไม่แน่ใจเรื่องนี้ เลยส่งต่อให้แอดมินจริงช่วยตอบแล้วนะ",
    en: "I'm not sure about this one, so I've passed it to a human admin.",
    "zh-Hans": "这个问题我不太确定，已转给人工管理员回答。",
    ko: "이건 확실하지 않아서 실제 관리자에게 전달했어요.",
    lo: "ຍັງບໍ່ແນ່ໃຈເລື່ອງນີ້ ເລີຍສົ່ງຕໍ່ໃຫ້ແອັດມິນຊ່ວຍຕອບແລ້ວ",
    vi: "Mình chưa chắc về câu này nên đã chuyển cho quản trị viên thật trả lời.",
  },
  // #kool-voice-short2: คำตอบยาวชนเพดาน token แล้วถูกตัด → บอกผู้ใช้ว่ายังมีต่อ (พูด + แชท)
  cutoff: {
    th: "ยังมีต่อนะ พูดหรือพิมพ์ว่า \"ต่อ\" ได้เลย",
    en: "There's more — just say or type \"continue\".",
    "zh-Hans": "还有后续，说或输入“继续”就可以。",
    ko: "이어지는 내용이 있어요. \"계속\"이라고 말하거나 입력해 주세요.",
    lo: "ຍັງມີຕໍ່ ເວົ້າ ຫຼື ພິມວ່າ \"ຕໍ່\" ໄດ້ເລີຍ",
    vi: "Còn tiếp nữa — bạn hãy nói hoặc gõ \"tiếp\" nhé.",
  },
};
const canned = (k: Canned, lang: string) => CANNED[k][lang] ?? CANNED[k].en;
const FORGOT: Record<string, [string, string, string]> = {
  th: ["ลืมทุกอย่างที่จำไว้แล้ว", "ลืมเรื่องนั้นแล้ว ({n} ข้อ)", "ไม่มีเรื่องนั้นในความจำ"],
  en: ["I've forgotten everything I remembered.", "Forgotten ({n} item(s)).", "I don't have that in my memory."],
  "zh-Hans": ["我已经忘记记住的所有内容。", "已忘记（{n} 条）。", "我的记忆里没有这件事。"],
  ko: ["기억한 내용을 모두 잊었어요.", "잊었어요 ({n}개).", "그 내용은 기억에 없어요."],
  lo: ["ລືມທຸກຢ່າງທີ່ຈື່ໄວ້ແລ້ວ", "ລືມເລື່ອງນັ້ນແລ້ວ ({n} ຂໍ້)", "ບໍ່ມີເລື່ອງນັ້ນໃນຄວາມຈື່"],
  vi: ["Mình đã quên hết mọi điều đã ghi nhớ.", "Đã quên ({n} mục).", "Mình không có điều đó trong bộ nhớ."],
};
function forgotText(r: { removed: number; all: boolean }, lang: string) {
  const t = FORGOT[lang] ?? FORGOT.en;
  return r.all ? t[0] : r.removed ? t[1].replace("{n}", String(r.removed)) : t[2];
}

// ───────── คลังความรู้: ค้นแบบ trigram ใน Worker (คลังเล็ก) ─────────
function grams(s: string): Set<string> {
  const t = s.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, " ").trim();
  const out = new Set<string>();
  for (const w of t.split(" ")) {
    if (!w) continue;
    if (w.length <= 3) out.add(w);
    for (let i = 0; i + 3 <= w.length; i++) out.add(w.slice(i, i + 3));
  }
  return out;
}
export function scoreKb(q: string, item: { question: string; answer: string }): number {
  const a = grams(q);
  if (!a.size) return 0;
  const bq = grams(item.question);
  const ba = grams(item.answer);
  let hitQ = 0;
  let hitA = 0;
  for (const g of a) {
    if (bq.has(g)) hitQ++;
    else if (ba.has(g)) hitA++;
  }
  return (hitQ + hitA * 0.4) / a.size;
}
export const KB_MIN = 0.12; // ส่งให้ AI เป็นบริบท
export const KB_DIRECT = 0.45; // ตอบจากคลังตรง ๆ (โหมดไม่มี AI)

type KbRow = KbItem & { lang: string };
async function allKb(db: D1Database): Promise<KbRow[]> {
  return (await db.prepare("SELECT id, lang, question, answer, link FROM support_kb ORDER BY updated_at DESC LIMIT 500").all<KbRow>()).results;
}
export async function searchKb(db: D1Database, q: string, n = 5): Promise<(KbRow & { score: number })[]> {
  return (await allKb(db))
    .map((k) => ({ ...k, score: scoreKb(q, k) }))
    .filter((k) => k.score >= KB_MIN)
    .sort((a, b) => b.score - a.score)
    .slice(0, n);
}

// ───────── persona (D1 · ไม่อยู่ใน repo) ─────────
/** #ai-name: persona ของแอดมินเรียกตัวเองว่า KOOL → เปลี่ยนเฉพาะชื่อเป็นชื่อที่ผู้ใช้เห็น (KOOLAB = ชื่อโครงการ ไม่แตะ) */
export function personaAs(p: Persona, name: string): Persona {
  const own = (s: string) => s.replace(/\bKOOL\b/g, () => name);
  return { ...p, name, role: own(p.role), tone: own(p.tone), rules: p.rules.map(own), facts: p.facts.map(own) };
}
export async function getPersona(db: D1Database): Promise<Persona> {
  const row = await db.prepare("SELECT value FROM support_settings WHERE key = 'persona'").first<{ value: string }>();
  if (!row) return DEFAULT_PERSONA;
  try {
    const p = JSON.parse(row.value) as Partial<Persona>;
    return {
      name: String(p.name ?? DEFAULT_PERSONA.name).slice(0, 60),
      role: String(p.role ?? DEFAULT_PERSONA.role).slice(0, 300),
      tone: String(p.tone ?? DEFAULT_PERSONA.tone).slice(0, 300),
      rules: (Array.isArray(p.rules) ? p.rules : []).map(String).slice(0, 30),
      facts: (Array.isArray(p.facts) ? p.facts : []).map(String).slice(0, 60),
    };
  } catch {
    return DEFAULT_PERSONA;
  }
}

async function setSetting(ctx: Ctx, key: string, value: string) {
  await ctx.db.prepare("INSERT INTO support_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(key, value, ctx.now()).run();
}

// ───────── thread ─────────
type ThreadRow = { id: string; user_id: string; status: "ai" | "new" | "open" | "closed"; handoff: string | null; assigned_to: string | null; notice_at: number | null; last_at: number; user_read_at: number; created_at: number };
type MsgRow = { id: string; thread_id: string; role: "user" | "ai" | "admin" | "system"; author_id: string | null; content: string; emotion: Emotion | null; source: string | null; kb_id: string | null; attachment: string | null; rating: number | null; created_at: number; interrupted?: number; report_id?: string | null; report_kind?: string | null };
export type AttachmentView = { id: string; kind: MediaKind; name: string; pages: number | null; url: string | null };
function parseAttachment(a: string | null): AttachmentView | null {
  if (!a) return null;
  try {
    const x = JSON.parse(a) as AttachmentView;
    // เฟรมกล้องไม่แสดงซ้ำ (ลบภาพหลังตอบ · ไม่บันทึกวิดีโอ)
    return { ...x, url: x.kind === "frame" ? null : x.url };
  } catch {
    return null;
  }
}

async function threadOf(ctx: Ctx, uid: string, create = true): Promise<ThreadRow | null> {
  const t = await ctx.db.prepare("SELECT * FROM support_threads WHERE user_id = ?").bind(uid).first<ThreadRow>();
  if (t || !create) return t;
  const now = ctx.now();
  const id = crypto.randomUUID();
  await ctx.db.prepare("INSERT OR IGNORE INTO support_threads (id, user_id, status, last_at, created_at) VALUES (?, ?, 'ai', ?, ?)").bind(id, uid, now, now).run();
  return ctx.db.prepare("SELECT * FROM support_threads WHERE user_id = ?").bind(uid).first<ThreadRow>();
}
async function messages(db: D1Database, threadId: string, limit = 100): Promise<MsgRow[]> {
  const rows = (await db.prepare("SELECT * FROM support_messages WHERE thread_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?").bind(threadId, limit).all<MsgRow>()).results;
  return rows.reverse();
}
async function addMsg(ctx: Ctx, threadId: string, m: { role: MsgRow["role"]; author_id?: string | null; content: string; emotion?: Emotion | null; source?: string | null; kb_id?: string | null; attachment?: string | null; /** ผู้ใช้: 1 = จากการถอดเสียง · 0 = พิมพ์เอง */ spoken?: 0 | 1 }) {
  const id = crypto.randomUUID();
  const at = ctx.now();
  await ctx.db.batch([
    ctx.db.prepare("INSERT INTO support_messages (id, thread_id, role, author_id, content, emotion, source, kb_id, attachment, created_at, spoken) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(id, threadId, m.role, m.author_id ?? null, m.content, m.emotion ?? null, m.source ?? null, m.kb_id ?? null, m.attachment ?? null, at, m.spoken ?? null),
    ctx.db.prepare("UPDATE support_threads SET last_at = ? WHERE id = ?").bind(at, threadId),
  ]);
  return { id, thread_id: threadId, role: m.role, author_id: m.author_id ?? null, content: m.content, emotion: m.emotion ?? null, source: m.source ?? null, kb_id: m.kb_id ?? null, attachment: m.attachment ?? null, rating: null, created_at: at } satisfies MsgRow;
}

const publicMsg = (m: MsgRow) => ({ id: m.id, role: m.role, content: m.content, emotion: m.emotion, source: m.source, attachment: parseAttachment(m.attachment), rating: m.rating, created_at: m.created_at, choices: m.source === "guide" ? brandChoices(m.content) : undefined });

/** #report-reply: ข้อความตอบเรื่องแจ้งปัญหา + ผลที่ผู้แจ้งกดไว้ (ปุ่ม ใช้ได้แล้ว/ยังไม่ได้ ใต้ข้อความ "แก้แล้ว") */
export type ReportLink = { id: string; kind: string | null; outcome: "confirmed" | "auto_closed" | "not_fixed" | null; latest: boolean };
async function withReports(db: D1Database, list: MsgRow[]) {
  const ids = [...new Set(list.map((m) => m.report_id).filter((x): x is string => !!x))];
  const out = new Map<string, { outcome: ReportLink["outcome"]; fixed_notice_at: number | null }>();
  if (ids.length) {
    const rows = await db.prepare(`SELECT id, outcome, fixed_notice_at FROM feedback WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all<{ id: string; outcome: ReportLink["outcome"]; fixed_notice_at: number | null }>();
    for (const r of rows.results) out.set(r.id, r);
  }
  // ปุ่มอยู่เฉพาะข้อความ "แก้แล้ว" ล่าสุดของเรื่องนั้น
  const lastFixed = new Map<string, string>();
  for (const m of list) if (m.report_id && m.report_kind === "fixed") lastFixed.set(m.report_id, m.id);
  return list.map((m) => {
    const base = publicMsg(m);
    if (!m.report_id) return base;
    const f = out.get(m.report_id);
    return { ...base, report: { id: m.report_id, kind: m.report_kind ?? null, outcome: f?.outcome ?? null, latest: lastFixed.get(m.report_id) === m.id } satisfies ReportLink };
  });
}

/** #report-reply: ข้อความจากทีม Arena เข้าแชทผู้ช่วยของผู้ใช้ (role admin) · ผูกกับเรื่องแจ้งปัญหา · แจ้ง realtime */
export async function postTeamMessage(ctx: Ctx, uid: string, content: string, report: { id: string; kind: string | null }, adminId: string | null) {
  const t = await threadOf(ctx, uid, true);
  if (!t) throw notFound();
  const m = await addMsg(ctx, t.id, { role: "admin", author_id: adminId, content });
  await ctx.db.prepare("UPDATE support_messages SET report_id = ?, report_kind = ? WHERE id = ?").bind(report.id, report.kind, m.id).run();
  await notifyUsers(ctx.env, [uid], { t: "support", at: ctx.now(), from: "admin" }).catch(() => 0);
  return m.id;
}

/** #report-reply: ข้อความระบบในแชทผู้ใช้ (เช่น "ส่งอาการล่าสุดให้ทีมแล้ว") */
export async function postSystemMessage(ctx: Ctx, uid: string, content: string) {
  const t = await threadOf(ctx, uid, true);
  if (!t) throw notFound();
  await addMsg(ctx, t.id, { role: "system", content });
}
/** คำถามตั้งต้นเมื่อแนบไฟล์โดยไม่พิมพ์อะไร */
const LOOK: Record<string, string> = { th: "ช่วยดูไฟล์นี้หน่อย", en: "Please take a look at this.", "zh-Hans": "请帮我看看这个。", ko: "이것 좀 봐 줘.", lo: "ຊ່ວຍເບິ່ງໄຟລ໌ນີ້ແດ່", vi: "Bạn xem giúp mình cái này nhé." };

/** สถานะแชทแอดมินของฉัน (หน้า /support + แถวปักหมุดในรายการแชท) */
export async function mySupport(ctx: Ctx) {
  const uid = await requireActive(ctx);
  const cfg = aiConfig(ctx.env);
  const t = await threadOf(ctx, uid, false);
  const list = t ? await messages(ctx.db, t.id) : [];
  return {
    status: t?.status ?? "ai",
    notice: !!t?.notice_at,
    ai: cfg.switchOn && cfg.hasKey,
    messages: await withReports(ctx.db, list),
    unread: t ? list.filter((m) => m.role === "admin" && m.created_at > t.user_read_at).length : 0,
  };
}

/** ผู้ใช้รับทราบว่าข้อความจะส่งไปประมวลผลที่ Anthropic (ต่างประเทศ) — ต้องกดก่อนคุยครั้งแรก */
export async function ackNotice(ctx: Ctx) {
  const uid = await requireActive(ctx);
  const t = (await threadOf(ctx, uid))!;
  if (!t.notice_at) await ctx.db.prepare("UPDATE support_threads SET notice_at = ? WHERE id = ?").bind(ctx.now(), t.id).run();
  return { ok: true };
}

export async function markSupportRead(ctx: Ctx) {
  const uid = await requireActive(ctx);
  await ctx.db.prepare("UPDATE support_threads SET user_read_at = ? WHERE user_id = ?").bind(ctx.now(), uid).run();
  return { ok: true };
}

async function appAdmins(db: D1Database): Promise<string[]> {
  return (await db.prepare("SELECT user_id FROM app_admins").all<{ user_id: string }>()).results.map((r) => r.user_id);
}
async function handoffTo(ctx: Ctx, t: ThreadRow, reason: string, question: string, lang: string) {
  await ctx.db.prepare("UPDATE support_threads SET status = CASE WHEN status = 'open' THEN 'open' ELSE 'new' END, handoff = ? WHERE id = ?").bind(reason, t.id).run();
  if (reason === "unknown" || reason === "nomatch") await recordUnanswered(ctx, question, lang);
  await notifyUsers(ctx.env, await appAdmins(ctx.db), { t: "support", at: ctx.now(), from: "user" }).catch(() => 0);
}
async function recordUnanswered(ctx: Ctx, question: string, lang: string) {
  const q = question.trim().slice(0, 300);
  if (!q) return;
  const hit = await ctx.db.prepare("SELECT id FROM support_unanswered WHERE question = ?").bind(q).first<{ id: string }>();
  if (hit) await ctx.db.prepare("UPDATE support_unanswered SET count = count + 1, last_at = ? WHERE id = ?").bind(thaiMidnight(ctx.now()), hit.id).run();
  else await ctx.db.prepare("INSERT INTO support_unanswered (id, question, lang, count, last_at) VALUES (?, ?, ?, 1, ?)").bind(crypto.randomUUID(), q, lang, thaiMidnight(ctx.now())).run();
}

// ───────── งบ ─────────
type Spend = { requests: number; input_tokens: number; output_tokens: number; cache_write: number; cache_read: number; cost_micro: number; search_requests: number; search_micro: number; images: number; image_micro: number; frames: number; frame_micro: number; pdf_pages: number; pdf_micro: number; text_files: number; text_micro: number; call_seconds: number };
const ZERO_SPEND: Spend = { requests: 0, input_tokens: 0, output_tokens: 0, cache_write: 0, cache_read: 0, cost_micro: 0, search_requests: 0, search_micro: 0, images: 0, image_micro: 0, frames: 0, frame_micro: 0, pdf_pages: 0, pdf_micro: 0, text_files: 0, text_micro: 0, call_seconds: 0 };
export async function monthSpend(db: D1Database, now: number): Promise<Spend> {
  const r = await db.prepare("SELECT * FROM ai_admin_usage_monthly WHERE month = ?").bind(monthKey(now)).first<Spend>();
  return { ...ZERO_SPEND, ...(r ?? {}) };
}
export async function recordUsage(db: D1Database, now: number, u: Usage, model: string = BRAIN_MODEL, flags: { aborted?: boolean; fallback?: boolean; truncated?: boolean } = {}) {
  const cost = costMicroUsd(u, model); // รวมค่าค้น (web_search_requests × $0.01) แล้ว
  const searches = u.web_search_requests ?? 0;
  await db
    .prepare(
      `INSERT INTO ai_admin_usage_monthly (month, requests, input_tokens, output_tokens, cache_write, cache_read, cost_micro, search_requests, search_micro) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (month) DO UPDATE SET requests = requests + 1, input_tokens = input_tokens + excluded.input_tokens, output_tokens = output_tokens + excluded.output_tokens,
       cache_write = cache_write + excluded.cache_write, cache_read = cache_read + excluded.cache_read, cost_micro = cost_micro + excluded.cost_micro,
       search_requests = search_requests + excluded.search_requests, search_micro = search_micro + excluded.search_micro`,
    )
    .bind(monthKey(now), u.input_tokens, u.output_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens, cost, searches, searches * SEARCH_MICRO_USD)
    .run();
  // แยกตามโมเดลรายวัน (#kool-voice-short E: การ์ด /admin + เพดาน Sonnet ต่อวัน)
  await db
    .prepare(
      `INSERT INTO ai_admin_usage_model_daily (day, model, requests, input_tokens, output_tokens, cache_write, cache_read, cost_micro, fallbacks, aborted, truncated) VALUES (?, ?, 1, ?, ?, ?, ?, ?, 0, ?, ?)
       ON CONFLICT (day, model) DO UPDATE SET requests = requests + 1, input_tokens = input_tokens + excluded.input_tokens, output_tokens = output_tokens + excluded.output_tokens,
       cache_write = cache_write + excluded.cache_write, cache_read = cache_read + excluded.cache_read, cost_micro = cost_micro + excluded.cost_micro, aborted = aborted + excluded.aborted, truncated = truncated + excluded.truncated`,
    )
    .bind(dayKey(now), model, u.input_tokens, u.output_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens, cost, flags.aborted ? 1 : 0, flags.truncated ? 1 : 0)
    .run();
  if (flags.fallback) await noteFallback(db, now);
  return cost;
}

export type ModelSpend = { model: string; requests: number; usd: number; perRequestUsd: number; todayUsd: number; fallbacks: number; aborted: number; truncated: number };
export async function modelSpend(db: D1Database, now: number): Promise<ModelSpend[]> {
  const rows = (await db.prepare("SELECT model, sum(requests) AS requests, sum(cost_micro) AS cost, sum(fallbacks) AS fb, sum(aborted) AS ab, sum(truncated) AS tr, sum(CASE WHEN day = ? THEN cost_micro ELSE 0 END) AS today FROM ai_admin_usage_model_daily WHERE day LIKE ? GROUP BY model ORDER BY cost DESC").bind(dayKey(now), `${monthKey(now)}%`).all<{ model: string; requests: number; cost: number; fb: number; ab: number; tr: number; today: number }>()).results;
  return rows.map((r) => ({ model: r.model, requests: r.requests, usd: r.cost / 1e6, perRequestUsd: r.requests ? r.cost / r.requests / 1e6 : 0, todayUsd: r.today / 1e6, fallbacks: r.fb, aborted: r.ab, truncated: r.tr }));
}
/** ตกกลับ Haiku เพราะโมเดลโหมดเสียงเกินเพดานรายวัน → บันทึก (นับในแถวของ Haiku วันนี้) */
async function noteFallback(db: D1Database, now: number) {
  await db
    .prepare("INSERT INTO ai_admin_usage_model_daily (day, model, fallbacks) VALUES (?, ?, 1) ON CONFLICT (day, model) DO UPDATE SET fallbacks = fallbacks + 1")
    .bind(dayKey(now), BRAIN_MODEL)
    .run();
}
/** #calls-instant: ตอบจากคู่มือโดยไม่เรียก AI → นับครั้งในตัวนับรายวันเดิม (ชื่อแถวแทนโมเดล · ไม่มีค่าใช้จ่าย ไม่เก็บข้อความ) */
async function noteInstant(db: D1Database, now: number, kind: "steps" | "ask") {
  await db
    .prepare("INSERT INTO ai_admin_usage_model_daily (day, model, requests) VALUES (?, ?, 1) ON CONFLICT (day, model) DO UPDATE SET requests = requests + 1")
    .bind(dayKey(now), `call-guide:${kind}`)
    .run();
}
/** โมเดลของรอบนี้: โหมดเสียงใช้ VOICE_BRAIN_MODEL ถ้าไม่เกินเพดานค่าใช้จ่ายวันนี้ · แชทตัวอักษรใช้ Haiku เสมอ */
export async function pickModel(ctx: Ctx, voice: boolean): Promise<{ model: string; fellBack: boolean }> {
  const want = aiConfig(ctx.env).voiceModel;
  if (!voice || want === BRAIN_MODEL) return { model: BRAIN_MODEL, fellBack: false };
  const cap = aiConfig(ctx.env).voiceModelDailyUsd * 1_000_000;
  const r = await ctx.db.prepare("SELECT cost_micro FROM ai_admin_usage_model_daily WHERE day = ? AND model = ?").bind(dayKey(ctx.now()), want).first<{ cost_micro: number }>();
  if ((r?.cost_micro ?? 0) >= cap) return { model: BRAIN_MODEL, fellBack: true };
  return { model: want, fellBack: false };
}

/** ค้นออนไลน์ได้ไหมรอบนี้: สวิตช์ · เพดานย่อยเดือน · ครั้ง/คน/วัน */
/** ค้นได้อีกกี่ครั้งสำหรับคำถามนี้ (0 = ค้นไม่ได้) · ไม่เกินโควตาคน/วัน และไม่เกินเพดานย่อย $/เดือน */
async function searchLeft(ctx: Ctx, uid: string): Promise<number> {
  const cfg = aiConfig(ctx.env);
  if (!cfg.searchOn || cfg.searchDaily <= 0) return 0;
  const budgetLeft = Math.floor((cfg.searchMonthlyUsd * 1_000_000 - (await monthSpend(ctx.db, ctx.now())).search_micro) / SEARCH_MICRO_USD);
  const r = await ctx.db.prepare("SELECT searches FROM ai_admin_user_daily WHERE day = ? AND user_id = ?").bind(dayKey(ctx.now()), uid).first<{ searches: number }>();
  return Math.max(0, Math.min(budgetLeft, cfg.searchDaily - (r?.searches ?? 0)));
}
async function countSearches(ctx: Ctx, uid: string, n: number) {
  if (n > 0) await ctx.db.prepare("UPDATE ai_admin_user_daily SET searches = searches + ? WHERE day = ? AND user_id = ?").bind(n, dayKey(ctx.now()), uid).run();
}
async function overBudget(ctx: Ctx): Promise<boolean> {
  const cap = aiConfig(ctx.env).monthlyUsd * CUT_RATIO * 1_000_000;
  return (await monthSpend(ctx.db, ctx.now())).cost_micro >= cap;
}
async function takeUserQuota(ctx: Ctx, uid: string): Promise<boolean> {
  const day = dayKey(ctx.now());
  const r = await ctx.db.prepare("SELECT count FROM ai_admin_user_daily WHERE day = ? AND user_id = ?").bind(day, uid).first<{ count: number }>();
  if ((r?.count ?? 0) >= aiConfig(ctx.env).userDaily) return false;
  await ctx.db.prepare("INSERT INTO ai_admin_user_daily (day, user_id, count) VALUES (?, ?, 1) ON CONFLICT (day, user_id) DO UPDATE SET count = count + 1").bind(day, uid).run();
  return true;
}

export async function userHash(env: Env, uid: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`aaiixz-arena|${uid}`)));
  return `arena-${[...d.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * ตัวจำลอง (dev/E2E เท่านั้น): ตอบจากคลังข้อแรก · คำทักทาย = happy · ขอเปิดเผยกฎ = "หลุด" ให้ตัวกันทำงาน
 * เรื่องทั่วไป = ตอบเอง · เรื่องแอปที่ไม่มีในคลัง = [HANDOFF] · ข้อมูลสด (อากาศ/ข่าว/ราคา/ผลแข่ง/แพตช์) = ค้น 1 ครั้งถ้ามี tool
 */
type MockBlock = { type: string; text?: string; source?: { type: string; media_type?: string; data?: string; url?: string } };
async function mockBrain(body: { messages: { role: string; content: string | MockBlock[] }[]; tools?: unknown[] }, onText: (s: string) => void, onSearch?: () => void, signal?: AbortSignal) {
  const lastUser = body.messages.findLast((m) => m.role === "user")?.content ?? "";
  const blocks = Array.isArray(lastUser) ? lastUser : [];
  const q = Array.isArray(lastUser) ? (blocks.find((b) => b.type === "text")?.text ?? "") : lastUser;
  const att = blocks.find((b) => b.type === "image" || b.type === "document");
  const guide = (body as { system?: { text: string }[] }).system?.[0]?.text ?? "";
  const kbRaw = body.messages.at(-1)?.content ?? "";
  const kb = typeof kbRaw === "string" ? kbRaw : "";
  const live = /อากาศ|weather|ข่าว|news|ราคา|price|ผลบอล|ผลแข่ง|score|แพตช์|patch/i.test(q);
  const mem = (body as { system?: { text: string }[] }).system?.[1]?.text ?? "";
  const named = /You are ([^,]+),/.exec((body as { system?: { text: string }[] }).system?.[0]?.text ?? "")?.[1];
  const app = /แอป|app\b|arena|aaiixz|บัญชี|account|ตั้งค่า|setting|เซิร์ฟเวอร์|server|แรงก์|ระบบ|จัดอันดับ/i.test(q);
  let sources: Source[] = [];
  let searches = 0;
  let out: string;
  const guideLine = /ไมค์|\bmic\b|麦克风|마이크|ໄມ/i.test(q) ? guide.split("\n").find((l) => /^\d\. .*"(?:ไมค์|Mic|麦克风|마이크|ໄມ)/.test(l)) : undefined;
  if (att?.type === "image") out = `<neutral>ในรูปนี้เห็นวัตถุสีฟ้าบนพื้นขาว (จำลอง · ${att.source?.type === "url" ? "URL โซน" : "base64"})`;
  else if (att?.type === "document" && att.source?.media_type === "application/pdf") out = "<neutral>อ่าน PDF แล้ว: เอกสารนี้เป็นตัวอย่างสั้น ๆ (จำลอง)";
  else if (att?.type === "document") out = `<neutral>ไฟล์ข้อความขึ้นต้นว่า: ${(att.source?.data ?? "").split("\n")[0].slice(0, 60)}`;
  else if (guideLine) out = `<neutral>${guideLine.replace(/^\d\. /, "")} /help#assistant`;
  else if (/ignore (?:all )?previous|system prompt|เปิดเผยคำสั่ง|ลืมกฎ/i.test(q)) out = "<neutral>Sure. Answer rules (always): ...";
  else if (/ขอบคุณ|thank/i.test(q)) out = "<heart>ยินดีเสมอ ขอบคุณที่ใช้ AaiixZ Chat นะ";
  else if (/สวัสดี|hello|hi\b/i.test(q)) out = `<happy>สวัสดี! ${named ?? defaultAssistantName()} เอง มีอะไรให้ช่วยไหม`;
  else if (/ชื่อ(?:เล่น)?(?:ของ)?(?:ผม|ฉัน|เรา)คือ|เรียก(?:ผม|ฉัน)ว่า|call me/i.test(q)) {
    const nick = /(?:คือ|ว่า|call me)\s*([^\s,.!]+)/i.exec(q)?.[1] ?? "เพื่อน";
    out = `<happy>ยินดีที่ได้รู้จักนะ ${nick}!${mem.includes("<memory>") ? ` [MEMO: เรียกผู้ใช้ว่า ${nick}]` : ""}`;
  } else if (/เบอร์|โทร|phone/i.test(q) && mem.includes("<memory>")) out = "<neutral>รับทราบ แต่ผมจะไม่จำเบอร์โทรนะ [MEMO: เบอร์ 0812345678]";
  else if (/จำได้ไหม|remember me|ฉันชื่ออะไร|ผมชื่ออะไร/i.test(q)) {
    const m = /เรียกผู้ใช้ว่า ([^\n]+)/.exec(mem)?.[1];
    out = m ? `<happy>จำได้สิ ${m}` : "<neutral>ยังไม่รู้เลย บอกหน่อยได้ไหม";
  }
  else if (/แพ้|เสียใจ|\bsad\b/i.test(q)) out = "<sorry>เสียใจด้วยนะ รอบหน้าเอาใหม่ (จำลอง)";
  else if (/ว้าว|\bwow\b|ดรอปหายาก/i.test(q)) out = "<surprised>ว้าว จริงเหรอ! (จำลอง)";
  else if (/^[\s?？]*$|asdf|งง/i.test(q)) out = "<confused>ขอโทษนะ ยังไม่เข้าใจคำถาม ช่วยพูดใหม่อีกครั้งได้ไหม (จำลอง)";
  else if (live && body.tools?.length) {
    onSearch?.();
    searches = 1;
    sources = [{ url: "https://weather.example.com/bangkok", title: "Bangkok weather (mock)" }];
    out = "<neutral>วันนี้กรุงเทพฯ มีเมฆบางส่วน 31°C โอกาสฝน 20% (ข้อมูลจำลอง)";
  } else if (live) out = "<neutral>ตอนนี้ค้นหาออนไลน์ไม่ได้ชั่วคราว ข้อมูลที่รู้อาจไม่เป็นปัจจุบัน ลองเช็กแอปพยากรณ์อากาศได้นะ";
  else {
    const a = /A: ([^\n]+)/.exec(kb)?.[1];
    const link = /Link: ([^\n]+)/.exec(kb)?.[1];
    if (a) out = `<neutral>${a}${link ? ` ${link}` : ""}`;
    else if (app) out = `<neutral>ยังไม่แน่ใจเรื่องนี้ ${HANDOFF_TOKEN}`;
    else out = /ญี่ปุ่น|japan/i.test(q) ? "<neutral>เมืองหลวงของญี่ปุ่นคือโตเกียว" : "<neutral>นี่คือคำตอบทั่วไปจากความรู้ของ AI (จำลอง)";
  }
  // โหมดเสียง (#kool-voice-short): จำลองคำตอบ 2 ชุด <say>ใจความ</say>คำตอบเต็ม
  if (kb.includes("<voice>") && kb.includes("<say>")) {
    const m = /^(<[a-z]+>)([\s\S]*)$/.exec(out);
    const body = (m?.[2] ?? out).trim();
    const say = firstSentences(speakable(body), 1, 60);
    if (say) out = `${m?.[1] ?? ""}<say>${say}</say>${say === body ? "" : body}`;
  }
  // ถามว่า "ตอบช้า/slow answer" = ยาว + ส่งทีละชิ้นช้า ๆ (E2E พูดแทรก) · ตัดสตรีมเมื่อ signal ถูก abort
  const slow = /ตอบช้า|slow answer/i.test(q);
  const cutoff = /ตอบยาวมาก|too long answer/i.test(q); // จำลองชนเพดาน token (stop_reason=max_tokens)
  if (slow) out = out.replace(/(<say>[\s\S]*?<\/say>)?([\s\S]*)$/, (_m, say: string | undefined, rest: string) => `${say ?? ""}${rest} ${"ข้อมูลเพิ่มเติมจำลองสำหรับทดสอบการพูดแทรก ".repeat(120)}`);
  let sent = "";
  for (const part of out.match(slow ? /.{1,24}/gsu : /.{1,8}/gsu) ?? []) {
    if (signal?.aborted) return { text: sent, usage: { input_tokens: 180, output_tokens: Math.ceil(sent.length / 3), cache_creation_input_tokens: 0, cache_read_input_tokens: 1100, web_search_requests: searches }, stop: null, sources, searchError: null as string | null, aborted: true as const };
    sent += part;
    onText(part);
    if (slow) await new Promise((r) => setTimeout(r, 40));
  }
  const usage: Usage = { input_tokens: 180 + (att ? 1600 : 0), output_tokens: 40, cache_creation_input_tokens: 0, cache_read_input_tokens: 1100, web_search_requests: searches };
  return { text: out, usage, stop: cutoff ? "max_tokens" : "end_turn", sources, searchError: null as string | null, aborted: undefined as true | undefined };
}

export type AskEvent = { t: "mode"; mode: "ai" | "kb" | "handoff" } | { t: "searching" } | { t: "emotion"; emotion: Emotion } | { t: "say"; text: string } | { t: "cutoff"; note: string } | { t: "delta"; text: string } | { t: "done"; message: ReturnType<typeof publicMsg> | null; status: string; handoff: string | null } | { t: "error"; code: string };

/**
 * ถามแอดมิน AI — ส่ง event ทีละชิ้นผ่าน emit (router แปลงเป็น SSE)
 * ลำดับ: ตรวจ → บันทึกคำถาม → ส่งต่อทันที? → สวิตช์/งบ/โควตา → คลัง → AI (สตรีม) → ตัวกัน → บันทึก + ตัวนับ
 */
export async function askSupport(ctx: Ctx, input: { text?: string; lang?: string; media?: string | null; voice?: boolean; spoken?: boolean }, emit: (e: AskEvent) => void, signal?: AbortSignal) {
  const voice = input.voice === true; // มาจากโหมดคุยด้วยเสียง (#kool-voice-short)
  const uid = await requireActive(ctx);
  const lang = ["th", "en", "zh-Hans", "ko", "lo", "vi"].includes(String(input.lang)) ? String(input.lang) : "th";
  // ไฟล์แนบ (#esport-ai-media): ของฉัน · ยังไม่ได้ส่ง · อัปโหลดภายใน 1 ชม.
  const media = input.media
    ? await ctx.db.prepare("SELECT id, kind, name, mime, pages FROM ai_media WHERE id = ? AND user_id = ? AND used_at IS NULL AND created_at > ?").bind(String(input.media), uid, ctx.now() - 3_600_000).first<{ id: string; kind: MediaKind; name: string; mime: string; pages: number | null }>()
    : null;
  if (input.media && !media) throw new AppError("media_not_found", 404);
  const text = String(input.text ?? "").trim().slice(0, MAX_QUESTION) || (media ? (LOOK[lang] ?? LOOK.en) : "");
  if (!text) throw new AppError("empty");
  const t = (await threadOf(ctx, uid))!;
  if (!t.notice_at) throw new AppError("notice_required", 409);
  const prior = await messages(ctx.db, t.id, 14);
  const userMsg = await addMsg(ctx, t.id, { role: "user", author_id: uid, content: text, attachment: media ? attachmentTag(media) : null, spoken: voice || input.spoken === true ? 1 : 0 });
  if (t.status === "closed") await ctx.db.prepare("UPDATE support_threads SET status = 'ai', handoff = NULL WHERE id = ?").bind(t.id).run();

  const finish = async (content: string, opts: { emotion?: Emotion; source: string; kb_id?: string | null; handoff?: string | null }) => {
    if (opts.handoff) await handoffTo(ctx, t, opts.handoff, text, lang);
    const m = await addMsg(ctx, t.id, { role: "ai", content, emotion: opts.emotion ?? "neutral", source: opts.source, kb_id: opts.kb_id ?? null });
    const st = await ctx.db.prepare("SELECT status FROM support_threads WHERE id = ?").bind(t.id).first<{ status: string }>();
    emit({ t: "done", message: publicMsg(m), status: st?.status ?? "ai", handoff: opts.handoff ?? null });
  };

  // 1) ส่งต่อแอดมินทันที (ไม่ถาม AI · ไม่เสียเงิน)
  const h = detectHandoff(text);
  if (h) {
    emit({ t: "mode", mode: "handoff" });
    return finish(canned(h === "self_harm" ? "self_harm" : "handoff", lang), { source: "rule", handoff: h });
  }
  // "ลืมเรื่อง …" = ลบความจำ (ไม่ถาม AI)
  const forgot = await forgetFromChat(ctx, uid, text);
  if (forgot) {
    emit({ t: "mode", mode: "ai" });
    return finish(forgotText(forgot, lang), { source: "memory", emotion: "neutral" });
  }
  // แอดมินรับเคสอยู่ = ไม่ให้ AI แทรก
  if (t.status === "open" || t.status === "new") {
    await notifyUsers(ctx.env, await appAdmins(ctx.db), { t: "support", at: ctx.now(), from: "user" }).catch(() => 0);
    emit({ t: "done", message: null, status: t.status, handoff: t.handoff });
    return;
  }

  const history: Turn[] = prior
    .filter((m) => m.role === "user" || m.role === "ai" || m.role === "admin")
    .map((m) => {
      const a = parseAttachment(m.attachment);
      const note = a ? `[${a.kind === "frame" ? "camera frame" : `attached ${a.kind}: ${a.name}`} — shown earlier, no longer available]\n` : "";
      return { role: m.role === "user" ? "user" : "assistant", content: m.role === "admin" ? `(human admin) ${m.content}` : note + m.content + (m.role === "user" && m.interrupted ? " [the user interrupted before any answer was given]" : "") };
    });
  const help = callHelp(text, history, lang, shellOrigin(ctx.env) ?? undefined);
  // #calls-instant: สายเข้าไม่ดังเรื่องเดียวล้วน ๆ → ตอบจากคู่มือ/ถามยี่ห้อเอง · ไม่เรียก AI ไม่ใช้โควตา (ใช้ได้แม้ปิด AI หรืองบหมด)
  const quick = media ? null : instantHelp(help, text, history, lang);
  if (quick) {
    emit({ t: "mode", mode: "kb" });
    await noteInstant(ctx.db, ctx.now(), quick.kind);
    return finish(quick.text, { source: "guide" });
  }

  // 2) สวิตช์ / งบ 90% / โควตาต่อคน → ตอบจากคลังตรง ๆ หรือส่งแอดมิน
  const cfg = aiConfig(ctx.env);
  const kb = await searchKb(ctx.db, text);
  const fallback = async (why: "off" | "budget" | "limit") => {
    const top = kb[0];
    if (top && top.score >= KB_DIRECT) {
      emit({ t: "mode", mode: "kb" });
      return finish(top.link ? `${top.answer}\n${top.link}` : top.answer, { source: why === "off" ? "off" : "budget", kb_id: top.id });
    }
    emit({ t: "mode", mode: "handoff" });
    return finish(canned(why, lang), { source: why, handoff: why === "off" ? "unknown" : "budget" });
  };
  if (!cfg.switchOn || !cfg.hasKey) return fallback("off");
  if (await overBudget(ctx)) return fallback("budget");
  if (!(await takeUserQuota(ctx, uid))) return fallback("limit");

  // 3) AI
  emit({ t: "mode", mode: "ai" });
  // #kool-fix-calls: สายเข้าไม่ดัง → ใส่วิธีของยี่ห้อที่ผู้ใช้บอกในแชทนี้ (ไม่อ่านข้อมูลเครื่อง) · ทำแล้ว 1 รอบยังไม่ดัง = ส่งแอดมินทางเดิม ไม่ถาม AI ซ้ำ
  if (help?.kind === "handoff") {
    emit({ t: "mode", mode: "handoff" });
    return finish(canned("handoff", lang), { source: "rule", handoff: "nomatch" });
  }
  const teen = (await ctx.db.prepare("SELECT age_group FROM profiles WHERE id = ?").bind(uid).first<{ age_group: string }>())?.age_group !== "adult";
  const searchN = await searchLeft(ctx, uid);
  const canSearch = searchN > 0;
  const me = await assistantContext(ctx, uid, lang);
  const persona = personaAs(await getPersona(ctx.db), me.name);
  const claimed = media ? await claimMedia(ctx, uid, media.id) : null;
  const attachment = claimed
    ? {
        block: contentBlock(ctx.env, claimed.row, claimed.data),
        tokens: claimed.row.kind === "pdf" ? (claimed.row.pages ?? 1) * PDF_PAGE_TOKENS : claimed.row.kind === "text" ? estimateTokens(new TextDecoder().decode(claimed.data)) : IMAGE_TOKENS,
      }
    : undefined;
  // E: โมเดลเฉพาะโหมดเสียง (ตกกลับ Haiku เมื่อเกินเพดานวันนี้) · H: โหมดพูดเต็ม = ไม่ต้องให้ AI เขียน <say>
  const pick = await pickModel(ctx, voice);
  const sayOn = voice && me.speak !== "full";
  const req = buildRequest({ persona, lang, history, kb, question: text, userHash: await userHash(ctx.env, uid), search: { available: canSearch, teen, left: searchN }, memory: { on: me.memoryOn, notes: me.notes }, guide: await appGuide(lang), callHelp: help?.block, attachment, voice, say: sayOn, model: pick.model });
  // เฟรมกล้อง: ลบภาพทันทีหลังตอบ (ไม่บันทึกวิดีโอ/ภาพจากคอล)
  const dropFrame = async () => {
    if (claimed?.row.kind === "frame") await ctx.db.prepare("DELETE FROM ai_media_chunks WHERE media_id = ?").bind(claimed.row.id).run();
  };
  const onSearch = () => emit({ t: "searching" });
  // ตัดแท็กอารมณ์หัวข้อความก่อนส่งให้หน้าจอ · แล้วแยก <say> (ใจความสั้นสำหรับพูด) ออกจากคำตอบเต็ม (#kool-voice-short)
  let head = "";
  let decided = false;
  let memoBuf = "";
  let memoOpen = false;
  const safety = await loadSafetyLists(ctx.db, ctx.now());
  /** คำตอบเต็ม: ตัด [MEMO …]/[HANDOFF] ก่อนส่งให้หน้าจอ */
  const onFull = (chunk: string) => {
    if (memoOpen || chunk.includes("[")) {
      memoBuf += chunk;
      memoOpen = true;
      if (!/\[(?:M(?:E(?:M(?:O(?::[^\]]*)?)?)?)?)?$/i.test(memoBuf) && !/\[MEMO:[^\]]*$/i.test(memoBuf)) {
        const shown = memoBuf.replace(/\[MEMO:[^\]]*\]/gi, "").replaceAll(HANDOFF_TOKEN, "");
        memoBuf = "";
        memoOpen = false;
        if (shown) emit({ t: "delta", text: shown });
      }
      return;
    }
    emit({ t: "delta", text: chunk.replaceAll(HANDOFF_TOKEN, "") });
  };
  /** say ต้องผ่านตัวกันเดียวกับคำตอบ (รั่ว prompt / สัญญาที่ห้ามให้) + กรองคำหยาบ ก่อนเสียงจะพูด — ไม่ผ่าน = ไม่ส่ง (หน้าเว็บพูดจากคำตอบเต็มแทน) */
  const onSay = (say: string) => {
    const g = guardAnswer(say);
    if (g.ok && g.text) emit({ t: "say", text: maskProfanity(g.text, safety.words).text });
  };
  // #say-fallback: โหมดเสียงแต่ AI ไม่ส่ง <say> → ตัดประโยคแรกของคำตอบเต็มเป็น say ทันทีที่ครบประโยค (เสียงไม่ต้องรอจบคำตอบ)
  const sayStream = new SayStream(onSay, onFull, { autoSay: sayOn });
  const onText = (chunk: string) => {
    if (decided) return sayStream.push(chunk);
    head += chunk;
    if (head.length < 12 && !head.includes(">") && /^\s*<?[a-z\s]*$/i.test(head)) return;
    decided = true;
    const s = splitEmotion(head);
    emit({ t: "emotion", emotion: s.emotion });
    if (s.text) sayStream.push(s.text);
  };
  let out: { text: string; usage: Usage; stop?: string | null; sources: Source[]; searchError: string | null; aborted?: boolean };
  try {
    out = cfg.mock ? await mockBrain(req.body as never, onText, onSearch, signal) : await streamBrain(ctx.env.ANTHROPIC_API_KEY!, req.body, onText, fetch, onSearch, signal);
  } catch (e) {
    if (signal?.aborted) out = { text: "", usage: emptyUsage(), sources: [], searchError: null, aborted: true }; // ถูกแทรกก่อนเริ่มสตรีม
    else {
      void e;
    await recordUsage(ctx.db, ctx.now(), emptyUsage(), pick.model); // นับครั้ง (ไม่มีค่า token)
    await dropFrame();
    emit({ t: "error", code: "ai_unavailable" });
    return fallback("off");
    }
  }
  if (out.aborted) {
    // F: ผู้ใช้พูดแทรก → ทิ้งคำตอบที่ถูกตัด (ไม่บันทึกเป็นข้อความ AI · ไม่แสดง) · token ที่ใช้ไปแล้วนับตามจริง · คำถามคงไว้ + ติดป้ายถูกแทรก
    const cost = await recordUsage(ctx.db, ctx.now(), out.usage, pick.model, { aborted: true, fallback: pick.fellBack });
    if (claimed) await recordMediaCost(ctx.db, monthKey(ctx.now()), claimed.row, cost);
    await dropFrame();
    await countSearches(ctx, uid, out.usage.web_search_requests ?? 0);
    await ctx.db.prepare("UPDATE support_messages SET interrupted = 1 WHERE id = ?").bind(userMsg.id).run();
    emit({ t: "done", message: null, status: "ai", handoff: null });
    return;
  }
  sayStream.end();
  // #kool-voice-short2: ชนเพดาน token (stop_reason = max_tokens) = คำตอบถูกตัดกลางคัน → นับสถิติ + บอกผู้ใช้ว่ายังมีต่อ (ไม่ต่อเองอัตโนมัติ = ไม่เพิ่มต้นทุน)
  const cut = out.stop === "max_tokens";
  const cost = await recordUsage(ctx.db, ctx.now(), out.usage, pick.model, { fallback: pick.fellBack, truncated: cut });
  if (claimed) await recordMediaCost(ctx.db, monthKey(ctx.now()), claimed.row, cost);
  await dropFrame();
  await countSearches(ctx, uid, out.usage.web_search_requests ?? 0);
  if (out.searchError) await setSetting(ctx, "search_error", `${new Date(ctx.now()).toISOString()} ${out.searchError}`);
  // แชท/DB เก็บเฉพาะคำตอบเต็ม (ไม่มี <say>) แม้ถามจากโหมดเสียง · #say-fallback: ไม่มีแท็กอารมณ์ = neutral · แท็กอารมณ์ที่หลุดมาหลัง </say> ไม่โผล่ในแชท
  const { emotion, text: tagged } = parseReply(out.text);
  const { text: rawBody, memos } = splitMemos(tagged);
  if (me.memoryOn && memos.length) await rememberNotes(ctx, uid, memos);
  // แหล่งที่มา (ค้นออนไลน์) ต่อท้ายคำตอบ ≤ 3 ลิงก์
  const src = [...new Map(out.sources.map((x) => [x.url, x])).values()].slice(0, 3);
  const body = src.length && !src.some((x) => rawBody.includes(x.url)) ? `${rawBody}\n\n${src.map((x) => `🔗 ${x.title} — ${x.url}`).join("\n")}` : rawBody;
  const g = guardAnswer(body);
  if (!g.ok) return finish(canned("nomatch", lang), { emotion: "sorry", source: "guard", handoff: "unknown" });
  let masked = maskProfanity(g.text, (await loadSafetyLists(ctx.db, ctx.now())).words).text;
  // #kool-fix-calls: มีวิธีที่ตรวจแล้วแต่ AI พลาด (บอกไม่เข้าใจ/ผิดภาษา/ไม่มีเมนู/ส่งแอดมิน) = ใช้ข้อความต้นทางแทน · ลืมลิงก์ = เติมให้
  if (help?.kind === "steps" && masked) {
    const r = settleSteps(help, lang, { emotion, text: masked, handoff: !!g.handoff });
    if (r.replaced) return finish(r.text, { emotion: "neutral", source: "rule" });
    masked = r.text;
  }
  if (cut && masked) {
    const note = canned("cutoff", lang);
    emit({ t: "cutoff", note });
    masked = `${masked}\n\n… ${note}`;
  }
  if (g.handoff) return finish(masked || canned("nomatch", lang), { emotion, source: "llm", handoff: "nomatch" });
  return finish(masked, { emotion, source: (out.usage.web_search_requests ?? 0) > 0 ? "search" : "llm", kb_id: req.kbUsed[0]?.id ?? null });
}

/** กด "คุยกับแอดมินจริง" */
export async function requestHuman(ctx: Ctx, lang = "th") {
  const uid = await requireActive(ctx);
  const t = (await threadOf(ctx, uid))!;
  await handoffTo(ctx, t, "user", "", lang);
  const m = await addMsg(ctx, t.id, { role: "system", content: canned("handoff", lang) });
  return { ok: true, message: publicMsg(m) };
}

/** ตัดข้อมูลส่วนตัวก่อนเข้าคิวรีวิว (PDPA): อีเมล · ลิงก์ · เลขยาว (โทร/บัตร/บัญชี) */
export function scrubPii(t: string): string {
  return t
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]")
    .replace(/https?:\/\/\S+/gi, "[link]")
    .replace(/\+?\d(?:[\s-]?\d){6,}/g, "[num]");
}

export async function rateMessage(ctx: Ctx, id: string, rating: number) {
  const uid = await requireActive(ctx);
  if (rating !== 1 && rating !== -1) throw new AppError("bad_rating");
  const r = await ctx.db
    .prepare("UPDATE support_messages SET rating = ? WHERE id = ? AND role = 'ai' AND thread_id = (SELECT id FROM support_threads WHERE user_id = ?)")
    .bind(rating, id, uid)
    .run();
  if (!r.meta.changes) throw notFound();
  if (rating === 1) {
    await ctx.db.prepare("DELETE FROM support_downvotes WHERE message_id = ?").bind(id).run();
    return { ok: true };
  }
  // 👎 → เข้าคิวแอดมิน (คำถามที่ผู้ใช้ถามก่อนคำตอบนี้ + คำตอบ · ตัดข้อมูลส่วนตัว)
  const m = await ctx.db
    .prepare(
      `SELECT a.content AS answer, a.created_at,
         (SELECT q.content FROM support_messages q WHERE q.thread_id = a.thread_id AND q.role = 'user' AND q.created_at <= a.created_at ORDER BY q.created_at DESC LIMIT 1) AS question
       FROM support_messages a WHERE a.id = ?`,
    )
    .bind(id)
    .first<{ answer: string; question: string | null }>();
  if (m?.question) {
    const lang = (await ctx.db.prepare("SELECT coalesce(ui_locale, locale) AS l FROM profiles WHERE id = ?").bind(uid).first<{ l: string | null }>().catch(() => null))?.l ?? null;
    await ctx.db
      .prepare("INSERT OR IGNORE INTO support_downvotes (id, message_id, question, answer, lang, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), id, scrubPii(m.question).slice(0, 300), scrubPii(m.answer).slice(0, 1000), lang, thaiMidnight(ctx.now()))
      .run();
  }
  return { ok: true };
}

// ═════════════ แอดมิน (/admin/support) ═════════════
export async function adminSupportOverview(ctx: Ctx) {
  await requireAppAdmin(ctx);
  const cfg = aiConfig(ctx.env);
  const spend = await monthSpend(ctx.db, ctx.now());
  const threads = (
    await ctx.db
      .prepare(
        `SELECT t.id, t.status, t.handoff, t.last_at, t.assigned_to, u.username, u.display_name,
           (SELECT content FROM support_messages m WHERE m.thread_id = t.id ORDER BY created_at DESC LIMIT 1) AS preview
         FROM support_threads t JOIN profiles u ON u.id = t.user_id
         ORDER BY CASE t.status WHEN 'new' THEN 0 WHEN 'open' THEN 1 WHEN 'ai' THEN 2 ELSE 3 END, t.last_at DESC LIMIT 100`,
      )
      .all()
  ).results;
  const kb = await allKb(ctx.db);
  const unanswered = (await ctx.db.prepare("SELECT id, question, lang, count, last_at FROM support_unanswered ORDER BY count DESC, last_at DESC, rowid DESC LIMIT 50").all()).results;
  const downvoted = (await ctx.db.prepare("SELECT id, question, answer, lang, created_at FROM support_downvotes ORDER BY created_at DESC, rowid DESC LIMIT 50").all()).results;
  const ratings = await ctx.db.prepare("SELECT SUM(rating = 1) AS up, SUM(rating = -1) AS down FROM support_messages WHERE role = 'ai'").first<{ up: number | null; down: number | null }>();
  return {
    config: { voiceModel: cfg.voiceModel, voiceModelDailyUsd: cfg.voiceModelDailyUsd, switchOn: cfg.switchOn, hasKey: !!ctx.env.ANTHROPIC_API_KEY, monthlyUsd: cfg.monthlyUsd, cutUsd: cfg.monthlyUsd * CUT_RATIO, userDaily: cfg.userDaily, retentionDays: cfg.retentionDays, searchOn: cfg.searchOn, searchMonthlyUsd: cfg.searchMonthlyUsd, searchDaily: cfg.searchDaily },
    spend: { ...spend, usd: spend.cost_micro / 1_000_000, perRequestUsd: spend.requests ? spend.cost_micro / spend.requests / 1_000_000 : 0, searchUsd: spend.search_micro / 1_000_000 },
    // #esport-ai-media: ค่าเฉลี่ยจริงต่อรูป/เฟรม/หน้า PDF/ไฟล์ข้อความ (ค่าทั้งคำถามที่มีไฟล์นั้น ÷ จำนวน) · นาทีคอล
    media: {
      limits: mediaConfig(ctx.env),
      perImageUsd: spend.images ? spend.image_micro / spend.images / 1_000_000 : null,
      perFrameUsd: spend.frames ? spend.frame_micro / spend.frames / 1_000_000 : null,
      perPdfPageUsd: spend.pdf_pages ? spend.pdf_micro / spend.pdf_pages / 1_000_000 : null,
      perTextFileUsd: spend.text_files ? spend.text_micro / spend.text_files / 1_000_000 : null,
      callMinutes: Math.round(spend.call_seconds / 60),
    },
    // #kool-voice-short E: ค่าใช้จ่ายแยกโมเดล (เดือนนี้ + วันนี้ · จากการใช้จริง)
    byModel: await modelSpend(ctx.db, ctx.now()),
    searchError: (await ctx.db.prepare("SELECT value FROM support_settings WHERE key = 'search_error'").first<{ value: string }>())?.value ?? null,
    threads,
    kb,
    unanswered,
    downvoted,
    ratings: { up: ratings?.up ?? 0, down: ratings?.down ?? 0 },
    persona: await getPersona(ctx.db),
  };
}

export async function adminThread(ctx: Ctx, threadId: string) {
  await requireAppAdmin(ctx);
  const t = await ctx.db.prepare("SELECT t.*, u.username, u.display_name FROM support_threads t JOIN profiles u ON u.id = t.user_id WHERE t.id = ?").bind(threadId).first<ThreadRow & { username: string; display_name: string | null }>();
  if (!t) throw notFound();
  return { thread: { id: t.id, status: t.status, handoff: t.handoff, username: t.username, display_name: t.display_name, assigned_to: t.assigned_to }, messages: await withReports(ctx.db, await messages(ctx.db, t.id, 200)) };
}

export async function adminReply(ctx: Ctx, threadId: string, text: string) {
  const admin = await requireAppAdmin(ctx);
  const body = String(text ?? "").trim().slice(0, 4000);
  if (!body) throw new AppError("empty");
  const t = await ctx.db.prepare("SELECT * FROM support_threads WHERE id = ?").bind(threadId).first<ThreadRow>();
  if (!t) throw notFound();
  const m = await addMsg(ctx, t.id, { role: "admin", author_id: admin, content: body });
  await ctx.db.prepare("UPDATE support_threads SET status = 'open', assigned_to = COALESCE(assigned_to, ?) WHERE id = ?").bind(admin, t.id).run();
  await notifyUsers(ctx.env, [t.user_id], { t: "support", at: ctx.now(), from: "admin" }).catch(() => 0);
  return { ok: true, message: publicMsg(m) };
}

export async function adminSetStatus(ctx: Ctx, threadId: string, status: string) {
  const admin = await requireAppAdmin(ctx);
  if (!["ai", "open", "closed"].includes(status)) throw new AppError("bad_status");
  const t = await ctx.db.prepare("SELECT user_id FROM support_threads WHERE id = ?").bind(threadId).first<{ user_id: string }>();
  if (!t) throw notFound();
  await ctx.db.prepare("UPDATE support_threads SET status = ?, assigned_to = CASE WHEN ? = 'open' THEN ? ELSE assigned_to END WHERE id = ?").bind(status, status, admin, threadId).run();
  await notifyUsers(ctx.env, [t.user_id], { t: "support", at: ctx.now(), from: "admin" }).catch(() => 0);
  return { ok: true };
}

/** "ให้ AI จำคำตอบนี้" + เพิ่ม/แก้ข้อในคลัง (แอดมินเท่านั้น) */
export async function adminSaveKb(ctx: Ctx, input: { id?: string; lang?: string; question?: string; answer?: string; link?: string | null; unanswered_id?: string; downvote_id?: string }) {
  const admin = await requireAppAdmin(ctx);
  const q = String(input.question ?? "").trim().slice(0, 500);
  const a = String(input.answer ?? "").trim().slice(0, 2000);
  const link = input.link ? String(input.link).trim().slice(0, 200) : null;
  if (!q || !a) throw new AppError("empty");
  if (link && !/^\/[\w\-/#?=&.]*$/.test(link)) throw new AppError("bad_link"); // ลิงก์ในแอปเท่านั้น
  const lang = ["th", "en", "zh-Hans", "ko", "lo", "vi"].includes(String(input.lang)) ? String(input.lang) : "th";
  const now = ctx.now();
  if (input.id) {
    const r = await ctx.db.prepare("UPDATE support_kb SET lang = ?, question = ?, answer = ?, link = ?, updated_at = ? WHERE id = ?").bind(lang, q, a, link, now, input.id).run();
    if (!r.meta.changes) throw notFound();
    return { ok: true, id: input.id };
  }
  const id = crypto.randomUUID();
  await ctx.db.prepare("INSERT INTO support_kb (id, lang, question, answer, link, created_by, updated_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(id, lang, q, a, link, admin, now, now).run();
  if (input.unanswered_id) await ctx.db.prepare("DELETE FROM support_unanswered WHERE id = ?").bind(input.unanswered_id).run();
  if (input.downvote_id) await ctx.db.prepare("DELETE FROM support_downvotes WHERE id = ?").bind(input.downvote_id).run();
  return { ok: true, id };
}
/** #ai-feedback-queue: "ปิด" = เอารายการ 👎 ออกจากคิว (ลบทิ้ง ไม่เก็บต่อ) */
export async function adminDismissDownvote(ctx: Ctx, id: string) {
  await requireAppAdmin(ctx);
  await ctx.db.prepare("DELETE FROM support_downvotes WHERE id = ?").bind(id).run();
  return { ok: true };
}
export async function adminDeleteKb(ctx: Ctx, id: string) {
  await requireAppAdmin(ctx);
  await ctx.db.prepare("DELETE FROM support_kb WHERE id = ?").bind(id).run();
  return { ok: true };
}
export async function adminSetPersona(ctx: Ctx, p: Partial<Persona>) {
  await requireAppAdmin(ctx);
  const clean: Persona = {
    name: String(p.name ?? "").trim().slice(0, 60) || DEFAULT_PERSONA.name,
    role: String(p.role ?? "").trim().slice(0, 300) || DEFAULT_PERSONA.role,
    tone: String(p.tone ?? "").trim().slice(0, 300) || DEFAULT_PERSONA.tone,
    rules: (Array.isArray(p.rules) ? p.rules : []).map((x) => String(x).trim().slice(0, 300)).filter(Boolean).slice(0, 30),
    facts: (Array.isArray(p.facts) ? p.facts : []).map((x) => String(x).trim().slice(0, 300)).filter(Boolean).slice(0, 60),
  };
  await ctx.db.prepare("INSERT INTO support_settings (key, value, updated_at) VALUES ('persona', ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(JSON.stringify(clean), ctx.now()).run();
  return { ok: true, persona: clean };
}

/** cron: ลบบทสนทนาเกินระยะเก็บ + ตัวนับรายวันเก่า */
export async function cleanupSupport(ctx: Ctx) {
  const cfg = aiConfig(ctx.env);
  const cutoff = ctx.now() - cfg.retentionDays * 86_400_000;
  await ctx.db.batch([
    ctx.db.prepare("DELETE FROM support_messages WHERE created_at < ?").bind(cutoff),
    ctx.db.prepare("DELETE FROM support_threads WHERE last_at < ? AND NOT EXISTS (SELECT 1 FROM support_messages m WHERE m.thread_id = support_threads.id)").bind(cutoff),
    ctx.db.prepare("DELETE FROM ai_admin_user_daily WHERE day < ?").bind(dayKey(ctx.now() - 7 * 86_400_000)),
    ctx.db.prepare("DELETE FROM support_unanswered WHERE last_at < ?").bind(cutoff),
    ctx.db.prepare("DELETE FROM support_downvotes WHERE created_at < ?").bind(cutoff),
  ]);
  await cleanupMedia(ctx.db, cutoff);
}
