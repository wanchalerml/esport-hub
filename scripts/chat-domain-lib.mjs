/** #chat-domain (issue 283): ตัวตัดสินล้วน (ไม่แตะเครือข่าย) ของ scripts/chat-domain-check.mjs · เทสต์ test/chat-domain.test.ts */
export const HOST = "chat.aaiixz.com";
export const WORKER = "aaiixz-arena";
export const CALLBACK = `https://${HOST}/api/auth/sso/callback`;

const stop = (why) => ({ ok: false, ours: false, why });

/**
 * โดเมนใหม่ deploy ได้ไหม · wrangler ใน CI เขียนทับ DNS เดิมเองโดยไม่ถาม → ต้องหยุดก่อนถึงขั้นนั้น · อ่านไม่ได้ = หยุด (ไม่เดา)
 * domains   = รายการ custom domain ของชื่อนี้ในบัญชี [{hostname, service}] · null = อ่านไม่ได้
 * changeset = แผนที่ Cloudflare จะทำ {added, updated, removed, conflicting} (ตัวเดียวกับที่ wrangler ถามก่อนเขียนทับ) · null = อ่านไม่ได้
 * dns       = record ที่เห็นจากข้างนอก ["A 1.2.3.4"] · null = ถามไม่ได้
 */
export function domainVerdict({ domains, changeset, dns }, host = HOST, worker = WORKER) {
  if (!domains) return stop("อ่านรายการโดเมนของ Cloudflare ไม่ได้ (token ไม่มีสิทธิ์ หรือ API ล่ม)");
  const mine = domains.filter((d) => d.hostname === host);
  if (mine.some((d) => d.service !== worker)) return stop(`${host} ผูกอยู่กับ Worker อื่น (${mine.find((d) => d.service !== worker).service})`);
  if (mine.length) return { ok: true, ours: true, why: `${host} เป็นของ Worker ${worker} อยู่แล้ว` };
  if (!changeset) return stop("ถาม Cloudflare ไม่ได้ว่าชื่อนี้ชนกับ DNS เดิมไหม");
  const has = (k) => (changeset[k] ?? []).some((d) => d.hostname === host);
  if (has("conflicting")) return stop(`${host} มี DNS record อื่นอยู่แล้ว · deploy จะเขียนทับ`);
  if (!has("added")) return stop(`Cloudflare ไม่ได้บอกว่า ${host} เป็นโดเมนใหม่`);
  if (!dns) return stop(`ถาม DNS ของ ${host} ไม่ได้`);
  if (dns.length) return stop(`${host} มี DNS ตอบอยู่แล้ว (${dns.join(" · ")}) · อาจมาจาก record แบบ *`);
  return { ok: true, ours: false, why: `${host} ยังว่าง ไม่มี DNS เดิม` };
}

/** shell (1ก) รับ return_to ของ chat แล้วหรือยัง: 302 ไป callback ของ chat หรือหน้าล็อกอินที่จำทางกลับ chat ไว้ · 400 = ยังไม่ขึ้น */
export function shellReady(status, location) {
  if (status !== 302 || !location) return false;
  const u = new URL(location, "https://app.aaiixz.com");
  if (`${u.origin}${u.pathname}` === CALLBACK) return true;
  return u.origin === "https://app.aaiixz.com" && u.pathname === "/me" && u.searchParams.get("sso_to") === "chat-site";
}
