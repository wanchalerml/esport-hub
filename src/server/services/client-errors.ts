/**
 * #client-error-log (Kelvin 13:21): error ที่ผู้ใช้เจอบนเครื่อง → D1 `client_errors` ทีละเหตุการณ์ (เก็บ 30 วัน · cron ลบ)
 * เก็บแค่: รหัส · กลุ่ม · หน้า (ตัด query/รหัสห้อง) · เวอร์ชันแอป · เบราว์เซอร์/OS (ตระกูล+รุ่นหลัก) · MIME/ขนาดไฟล์ · HTTP status
 *         · ตำแหน่งโค้ด (ไฟล์ chunk:บรรทัด) · เวลา · user_hash (sha256 ของ user id)
 * ไม่เก็บ: เนื้อหาข้อความ/ไฟล์/เสียง · ข้อความ error อิสระ/stack · เบอร์ · token · IP · UA เต็ม
 * จำกัดต่อผู้ใช้ 30 เหตุการณ์/ชั่วโมง (เกิน = ทิ้งเงียบ ๆ ไม่ให้เครื่องลองส่งซ้ำ)
 */
import { requireAppAdmin, requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run } from "../db";
import { invalid } from "../errors";
import { sha256 } from "../auth/crypto";
import { utcDay } from "../usage";
import { CLIENT_ERROR_CODES, deviceGroup, recordServerError } from "./safety-admin";
import { maybeAlert } from "./client-error-alert";

export const CLIENT_ERROR_AREAS = ["voice", "voice_play", "file", "image", "message", "call", "js", "other"] as const;
export type ClientErrorArea = (typeof CLIENT_ERROR_AREAS)[number];
export const CLIENT_ERROR_PER_HOUR = 30;
export const CLIENT_ERROR_KEEP_DAYS = 30;
const HOUR = 3600_000;
const DAY = 24 * HOUR;

export interface ClientErrorInput {
  area?: unknown;
  code?: unknown;
  page?: unknown;
  app_version?: unknown;
  mime?: unknown;
  size?: unknown;
  status?: unknown;
  src?: unknown;
  /** รูปแบบเดิม (#esport-voice-play-bug): { code, ext } */
  ext?: unknown;
}

/** path หน้าแบบไม่มีข้อมูลระบุตัว: ตัด origin/query/hash/basePath · รหัสห้อง/uuid/รหัสยาว → :room / :id */
export function sanitizePage(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  let p = raw;
  try {
    p = new URL(raw, "https://x.invalid").pathname;
  } catch {
    return null;
  }
  p = p.replace(/^\/chat(?=\/|$)/, "") || "/";
  const segs = p.split("/").filter(Boolean).slice(0, 6);
  const out: string[] = [];
  for (let i = 0; i < segs.length; i++) {
    let s = segs[i];
    try {
      s = decodeURIComponent(s);
    } catch {
      // ใช้ตามเดิม
    }
    if (out[out.length - 1] === "c") out.push(":room");
    else if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s) || /^(dm|channel):/.test(s) || (s.length >= 12 && /\d/.test(s))) out.push(":id");
    else if (/^[a-z0-9_-]{1,32}$/i.test(s)) out.push(s.toLowerCase());
    else out.push(":x");
  }
  return `/${out.join("/")}`.slice(0, 120);
}

/** ตระกูลเบราว์เซอร์ + รุ่นหลัก (ไม่เก็บ UA เต็ม) */
export function browserOf(ua: string | null): string {
  if (!ua) return "unknown";
  const m = (re: RegExp) => ua.match(re)?.[1];
  const v = (name: string, re: RegExp) => {
    const x = m(re);
    return x ? `${name} ${x}` : null;
  };
  if (/FBAN|FBAV/.test(ua)) return "Facebook in-app";
  if (/Instagram/.test(ua)) return "Instagram in-app";
  if (/\bLine\//.test(ua)) return "LINE in-app";
  return (
    v("Edge", /Edg(?:A|iOS)?\/(\d+)/) ??
    v("Samsung", /SamsungBrowser\/(\d+)/) ??
    v("Opera", /OPR\/(\d+)/) ??
    v("Firefox", /(?:Firefox|FxiOS)\/(\d+)/) ??
    v("Chrome", /(?:Chrome|CriOS)\/(\d+)/) ??
    v("Safari", /Version\/(\d+)(?:\.\d+)*.*Safari/) ??
    "other"
  );
}
export function osOf(ua: string | null): string {
  if (!ua) return "unknown";
  const a = ua.match(/Android (\d+)/);
  if (a) return `Android ${a[1]}`;
  const i = ua.match(/(?:iPhone|CPU) OS (\d+)/);
  if (i) return `iOS ${i[1]}`;
  if (/iPad|iPhone|iPod/.test(ua)) return "iOS";
  if (/CrOS/.test(ua)) return "ChromeOS";
  if (/Windows NT/.test(ua)) return "Windows";
  if (/Mac OS X/.test(ua)) return "macOS";
  if (/Linux/.test(ua)) return "Linux";
  return "other";
}

const CODE_RE = /^[a-z0-9_.:-]{1,80}$/;
const VERSION_RE = /^[A-Za-z0-9._-]{1,40}$/;
/** MIME แบบไม่มีพารามิเตอร์ (codecs=... ตัดทิ้ง) */
function cleanMime(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  const base = raw.split(";")[0].trim().toLowerCase();
  return /^[a-z]+\/[a-z0-9.+-]{1,50}$/.test(base) ? base : null;
}
/** ตำแหน่งโค้ด: ชื่อไฟล์ .js (ไม่มี query) + บรรทัด:คอลัมน์ */
function cleanSrc(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  const m = raw.match(/([A-Za-z0-9._-]{1,80}\.js)(?:\?[^:]*)?(?::(\d{1,7}))?(?::(\d{1,7}))?$/);
  return m ? [m[1], m[2], m[3]].filter(Boolean).join(":") : null;
}
const intOrNull = (x: unknown, max: number) => {
  const n = typeof x === "number" ? x : typeof x === "string" && x ? Number(x) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
};

export async function userHash(uid: string): Promise<string> {
  return (await sha256(`client-error:${uid}`)).slice(0, 32);
}

/**
 * #call-no-sound: รหัส info: (สายปกติ/เงียบ) = ยอดรวมต่อวันใน error_daily เท่านั้น — ไม่มี user_hash · ไม่มีเวลาในวัน (last_at = ต้นวัน)
 * ไม่งั้นจะกลายเป็นบันทึกว่าใครโทรเมื่อไหร่ · รับเฉพาะรหัสในชุด (กันสร้างแถวมั่ว) · เพดานต่อคนนับในหน่วยความจำ ไม่ลงฐาน + เพดานรวมต่อรหัสต่อวัน
 */
const INFO_RE = /^info:(?:(?:sound_ok|peer_quiet):(?:ear|spk|bt|wire|auto)|mic_zero|mic_tip|mic_tip_ok)$/;
export const INFO_PER_DAY = 5000;
const infoHits = new Map<string, { at: number; n: number }>();
function infoRateOk(uid: string, now: number): boolean {
  if (infoHits.size > 2000) for (const [k, v] of infoHits) if (now - v.at > HOUR) infoHits.delete(k);
  const h = infoHits.get(uid);
  if (!h || now - h.at > HOUR) {
    infoHits.set(uid, { at: now, n: 1 });
    return true;
  }
  return ++h.n <= CLIENT_ERROR_PER_HOUR;
}
async function recordInfo(ctx: Ctx, uid: string, area: string, code: string, ua: string | null): Promise<boolean> {
  if (area !== "call" || !INFO_RE.test(code)) throw invalid("invalid_input");
  const now = ctx.now();
  if (!infoRateOk(uid, now)) return false;
  const day = utcDay(now);
  const key = `client:${area}:${code}:${deviceGroup(ua)}`;
  const c = await first<{ count: number }>(ctx.db, "SELECT count FROM error_daily WHERE day = ? AND key = ?", day, key);
  if ((c?.count ?? 0) >= INFO_PER_DAY) return false;
  await recordServerError(ctx.env, key, "", Date.parse(`${day}T00:00:00Z`));
  return true;
}

/** บันทึก 1 เหตุการณ์ · คืน false = เกินเพดานต่อชั่วโมง (ทิ้ง) */
export async function recordClientEvent(ctx: Ctx, input: ClientErrorInput, ua: string | null): Promise<boolean> {
  const uid = requireUser(ctx);
  let area: ClientErrorArea;
  let code: string;
  let mime = cleanMime(input.mime);
  if (input.area === undefined) {
    // รูปแบบเดิม (เล่นเสียงไม่ได้): ชุดรหัสตายตัว + นามสกุล → error_daily เหมือนเดิม + แถวใหม่
    code = String(input.code ?? "");
    const ext = String(input.ext ?? "");
    if (!(CLIENT_ERROR_CODES as readonly string[]).includes(code)) throw invalid("invalid_input");
    if (!["", "webm", "ogg", "m4a"].includes(ext)) throw invalid("invalid_input");
    await recordServerError(ctx.env, `client:voice:${code}:${ext || "-"}:${deviceGroup(ua)}`, "", ctx.now());
    area = "voice_play";
    mime = ext ? ({ webm: "audio/webm", ogg: "audio/ogg", m4a: "audio/mp4" } as const)[ext as "webm"] : null;
  } else {
    if (!(CLIENT_ERROR_AREAS as readonly unknown[]).includes(input.area)) throw invalid("invalid_input");
    area = input.area as ClientErrorArea;
    code = String(input.code ?? "").toLowerCase();
    if (!CODE_RE.test(code)) throw invalid("invalid_input");
    if (code.startsWith("info:")) return recordInfo(ctx, uid, area, code, ua);
  }
  const hash = await userHash(uid);
  const now = ctx.now();
  const n = await first<{ n: number }>(ctx.db, "SELECT count(*) AS n FROM client_errors WHERE user_hash = ? AND at > ?", hash, now - HOUR);
  if ((n?.n ?? 0) >= CLIENT_ERROR_PER_HOUR) return false;
  const version = typeof input.app_version === "string" && VERSION_RE.test(input.app_version) ? input.app_version : null;
  await run(
    ctx.db,
    `INSERT INTO client_errors (at, day, area, code, page, app_version, browser, os, device, mime, size, status, src, user_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    now,
    utcDay(now),
    area,
    code,
    sanitizePage(input.page),
    version,
    browserOf(ua),
    osOf(ua),
    deviceGroup(ua),
    mime,
    intOrNull(input.size, 1_000_000_000),
    intOrNull(input.status, 999),
    cleanSrc(input.src),
    hash,
  );
  // #error-alert: รหัสเดียวกัน > 5 ครั้ง/10 นาที → GitHub issue + push แอดมิน (ล้มเหลว = ไม่กระทบการบันทึก)
  await maybeAlert(ctx, area, code).catch((e) => console.warn("error-alert failed", e instanceof Error ? e.message : e));
  return true;
}

/** cron: ลบเกิน 30 วัน */
export async function cleanupClientErrors(ctx: Ctx): Promise<void> {
  await run(ctx.db, "DELETE FROM client_errors WHERE at < ?", ctx.now() - CLIENT_ERROR_KEEP_DAYS * DAY);
}

export interface ClientErrorDay {
  day: string;
  area: string;
  code: string;
  n: number;
  users: number;
  top_browser: string | null;
  top_mime: string | null;
}
/** หน้าแอดมิน: ยอดรายวันตามรหัส (14 วันล่าสุด) · จำนวนผู้ใช้ไม่ซ้ำ · เบราว์เซอร์/MIME ที่เจอบ่อยสุด */
export async function clientErrorDaily(ctx: Ctx, days = 14): Promise<ClientErrorDay[]> {
  await requireAppAdmin(ctx);
  return all<ClientErrorDay>(
    ctx.db,
    `SELECT day, area, code, count(*) AS n, count(DISTINCT user_hash) AS users,
       (SELECT browser FROM client_errors b WHERE b.day = e.day AND b.area = e.area AND b.code = e.code GROUP BY browser ORDER BY count(*) DESC LIMIT 1) AS top_browser,
       (SELECT mime FROM client_errors m WHERE m.day = e.day AND m.area = e.area AND m.code = e.code AND m.mime IS NOT NULL GROUP BY mime ORDER BY count(*) DESC LIMIT 1) AS top_mime
     FROM client_errors e WHERE day >= ? GROUP BY day, area, code ORDER BY day DESC, n DESC LIMIT 200`,
    utcDay(ctx.now() - (days - 1) * DAY),
  );
}
