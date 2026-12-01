/**
 * สายที่มีผู้เยาว์ต้องผ่าน TURN เสมอ (#esport-teen-relay · Kelvin เลือก ค 1 ธ.ค. 2569)
 * ผู้เยาว์ = อายุ < 18 ทุกโซน + โซนไทยอายุ < 20 (กลุ่มที่ต้องผู้ปกครองยินยอม) · ไม่รู้วันเกิด = ถือว่าผู้เยาว์
 * ฝั่ง server: DO ส่งต่อเฉพาะ ICE candidate ชนิด relay และล้าง IP ใน SDP (client ที่ถูกแก้ก็เผย IP ไม่ได้)
 */
import { ageOn } from "../authz";
import type { Env } from "../env";

export async function isMinorForCalls(db: D1Database, userId: string, now: number): Promise<boolean> {
  const p = await db.prepare("SELECT birth_date, country_zone FROM profiles WHERE id = ?").bind(userId).first<{ birth_date: string | null; country_zone: string | null }>();
  if (!p?.birth_date) return true;
  const age = ageOn(p.birth_date, now);
  return age < 18 || (p.country_zone === "th" && age < 20);
}

export async function callNeedsRelay(db: D1Database, a: string, b: string, now: number): Promise<boolean> {
  return (await isMinorForCalls(db, a, now)) || (await isMinorForCalls(db, b, now));
}

/** มี TURN ให้ใช้ไหม (Cloudflare Realtime TURN หรือ coturn ทดสอบในเครื่อง) */
export function relayAvailable(env: Pick<Env, "TURN_KEY_ID" | "TURN_KEY_API_TOKEN" | "DEV_TURN_URL">): boolean {
  return !!env.DEV_TURN_URL || (!!env.TURN_KEY_ID && !!env.TURN_KEY_API_TOKEN);
}

/** "candidate:... typ relay ..." เท่านั้นที่ผ่าน (host/srflx/prflx ทิ้ง) */
export function isRelayCandidate(candidate: string): boolean {
  return /\styp\s+relay(\s|$)/.test(candidate);
}

/**
 * ล้าง SDP ของสาย relay: ตัด a=candidate ที่ไม่ใช่ relay · c=/a=rtcp เป็น 0.0.0.0 (ไม่เผย IP ของ default candidate)
 * noVideo = ถึงเพดานข้อมูลวันนี้ → ปิด m=video (port 0) เหลือเสียง
 */
export function sanitizeRelaySdp(sdp: string, opts: { noVideo?: boolean } = {}): string {
  const lines = sdp.split(/\r?\n/);
  const out: string[] = [];
  let inVideo = false;
  // mid ของ m=video ที่ถูกปิด ต้องถอดออกจาก a=group:BUNDLE ด้วย (m-section ที่ถูกปฏิเสธห้ามอยู่ใน BUNDLE)
  const rejectedMids = new Set<string>();
  if (opts.noVideo) {
    let v = false;
    for (const l of lines) {
      if (l.startsWith("m=")) v = l.startsWith("m=video");
      else if (v && l.startsWith("a=mid:")) rejectedMids.add(l.slice(6).trim());
    }
  }
  for (let line of lines) {
    if (line.startsWith("m=")) {
      inVideo = line.startsWith("m=video");
      if (inVideo && opts.noVideo) line = line.replace(/^m=video \d+/, "m=video 0");
    }
    if (line.startsWith("a=group:BUNDLE") && rejectedMids.size) {
      line = ["a=group:BUNDLE", ...line.slice(14).trim().split(/\s+/).filter((m) => m && !rejectedMids.has(m))].join(" ");
    }
    if (inVideo && opts.noVideo && line.startsWith("a=bundle-only")) continue;
    if (line.startsWith("a=candidate:") && !isRelayCandidate(line)) continue;
    if (line.startsWith("c=IN IP4 ")) line = "c=IN IP4 0.0.0.0";
    else if (line.startsWith("c=IN IP6 ")) line = "c=IN IP6 ::";
    else if (line.startsWith("a=rtcp:")) line = line.replace(/ IN IP[46] \S+/, " IN IP4 0.0.0.0");
    out.push(line);
  }
  return out.join("\r\n");
}
