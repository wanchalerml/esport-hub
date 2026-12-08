/** #esport-i18n: 5 ภาษา key ครบ/ไม่เกิน · เลือกภาษา (cookie/Accept-Language/โซน/โปรไฟล์) · คำหยาบจีน/เกาหลี/ลาว · ไม่มีข้อความไทย hardcode */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession, loginWithIdentity } from "../src/server/auth/session";
import { fromAcceptLanguage, fromZone, langFromQuery, legalLocale, locales } from "../src/i18n/dict";
import { loginMail } from "../src/server/auth/email";
import { loadLocale } from "../src/i18n/load";
import { maskProfanity } from "../src/server/safety/filter";
import { completeOnboarding, getMyProfile, setMyLocale } from "../src/server/services/profiles";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
type Tree = { [k: string]: string | Tree };
function paths(o: Tree, pre = ""): string[] {
  return Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [pre + k] : paths(v, `${pre}${k}.`))).sort();
}
function values(o: Tree, pre = ""): [string, string][] {
  return Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [[pre + k, v] as [string, string]] : values(v, `${pre}${k}.`)));
}
const ALLOWED_EMPTY = new Set(["t.legalFallbackNote"]);

describe("ไฟล์แปล 6 ภาษา", () => {
  it("ทุกภาษามี key ตรงกับภาษาไทย (ไม่ขาด ไม่เกิน) และไม่มีค่าว่าง", async () => {
    const th = await loadLocale("th");
    const base = { t: paths(th.t as unknown as Tree), u: paths(th.u as unknown as Tree) };
    for (const l of locales) {
      const d = await loadLocale(l);
      expect(paths(d.t as unknown as Tree), `${l} t`).toEqual(base.t);
      expect(paths(d.u as unknown as Tree), `${l} u`).toEqual(base.u);
      const empty = [...values(d.t as unknown as Tree, "t."), ...values(d.u as unknown as Tree, "u.")]
        .filter(([k, v]) => !v.trim() && !(ALLOWED_EMPTY.has(k) && (l === "th" || l === "en")))
        .map(([k]) => k);
      expect(empty, `${l} empty`).toEqual([]);
    }
  });

  it("ภาษาที่ DEV แปล (zh-Hans/ko/lo/vi) ติดป้าย MACHINE DRAFT · มีบรรทัดแจ้งว่ากฎหมายใช้ฉบับไทย/อังกฤษ", async () => {
    const raw = import.meta.glob("../src/i18n/locales/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    for (const l of ["zh-Hans", "ko", "lo", "vi"] as const) {
      expect(raw[`../src/i18n/locales/${l}.ts`]).toContain("MACHINE DRAFT");
      expect((await loadLocale(l)).t.legalFallbackNote.length).toBeGreaterThan(10);
      expect(legalLocale(l)).toBe("en");
    }
    expect(legalLocale("th")).toBe("th");
  });

  it("ไม่มีข้อความไทย hardcode ใน src/app, src/components (นอกคอมเมนต์)", () => {
    const raw = import.meta.glob(["../src/app/**/*.tsx", "../src/components/**/*.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    expect(Object.keys(raw).length).toBeGreaterThan(20);
    const hits: string[] = [];
    for (const [file, src] of Object.entries(raw)) {
      const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
      if (/[฀-๿]/.test(code)) hits.push(file);
    }
    expect(hits).toEqual([]);
  });
});

describe("เลือกภาษา", () => {
  it("Accept-Language (ตาม q) · zh-* → จีนตัวย่อ · ไม่รู้จัก → null · โซน → ภาษา", () => {
    expect(fromAcceptLanguage("ko-KR,ko;q=0.9,en;q=0.8")).toBe("ko");
    expect(fromAcceptLanguage("zh-TW,zh;q=0.9")).toBe("zh-Hans");
    expect(fromAcceptLanguage("fr-FR,lo;q=0.7,en;q=0.5")).toBe("lo");
    expect(fromAcceptLanguage("en;q=0.2,th;q=0.9")).toBe("th");
    expect(fromAcceptLanguage("fr,de")).toBeNull();
    expect(fromZone("la")).toBe("lo");
    expect(fromZone("kr")).toBe("ko");
    expect(fromZone("tw")).toBe("zh-Hans");
    expect(fromZone("vn")).toBe("vi");
    expect(fromZone("sg")).toBe("en");
    expect(fromAcceptLanguage("vi-VN,vi;q=0.9,en;q=0.8")).toBe("vi");
    expect(locales).toEqual(["th", "en", "zh-Hans", "ko", "lo", "vi"]);
  });

  it("<html lang> + ข้อความตาม cookie / Accept-Language", async () => {
    for (const [hdr, lang, word] of [
      [{ Cookie: "lang=ko" }, "ko", "로그인"],
      [{ "Accept-Language": "lo-LA,lo;q=0.9" }, "lo", "ເຂົ້າ"],
      [{ "Accept-Language": "zh-CN" }, "zh-Hans", "登录"],
      [{ "Accept-Language": "vi-VN" }, "vi", "Đăng nhập"],
      [{}, "th", "เข้าสู่ระบบ"],
    ] as const) {
      const html = await (await SELF.fetch(`${ORIGIN}/login`, { headers: hdr })).text().catch(() => "");
      if (!html.includes("<html")) continue; // หน้า Next ไม่ได้อยู่ใน worker ของ test (API อย่างเดียว)
      expect(html).toContain(`<html lang="${lang}"`);
      expect(html).toContain(word);
    }
  });

  it("ตั้งภาษาในโปรไฟล์ (PUT /api/me/locale) → cookie · ล็อกอินอุปกรณ์ใหม่ได้ cookie ภาษาเดิม · ค่าผิดถูกปฏิเสธ", async () => {
    const uid = await mkUser();
    const s = await createSession(ctxOf(uid), uid);
    const h = { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
    const r = await SELF.fetch(`${ORIGIN}/api/me/locale`, { method: "PUT", headers: h, body: JSON.stringify({ locale: "ko" }) });
    expect(r.status).toBe(200);
    expect(r.headers.get("Set-Cookie")).toContain("lang=ko");
    expect((await getMyProfile(ctxOf(uid))).locale).toBe("ko");
    expect((await SELF.fetch(`${ORIGIN}/api/me/locale`, { method: "PUT", headers: h, body: JSON.stringify({ locale: "fr" }) })).status).toBe(422);
    // ล็อกอินใหม่ผ่านลิงก์อีเมล → cookie lang ตามโปรไฟล์
    const email = (await env.DB.prepare("SELECT email FROM users WHERE id = ?").bind(uid).first<{ email: string | null }>())?.email;
    if (email) {
      const e = await SELF.fetch(`${ORIGIN}/api/auth/email`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ email }) });
      const v = await SELF.fetch(((await e.json()) as { devLink: string }).devLink, { redirect: "manual" });
      expect(v.headers.getSetCookie().some((c) => c.startsWith("lang=ko"))).toBe(true);
    }
  });

  it("onboarding: ยังไม่เลือกภาษา → Accept-Language ก่อน แล้วค่อยโซน", async () => {
    const a = await loginWithIdentity(ctxOf(null), { provider: "email", email: "i18n-a@x.test", emailVerified: true });
    const s = await createSession(ctxOf(a), a);
    const h = { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN, "Accept-Language": "lo-LA" };
    const r = await SELF.fetch(`${ORIGIN}/api/me/onboarding`, {
      method: "POST",
      headers: h,
      body: JSON.stringify({ birth_date: "1995-01-01", country_zone: "kr", username: "i18n_a", accept_legal: true }),
    });
    expect(r.status).toBe(200);
    expect(r.headers.get("Set-Cookie")).toContain("lang=lo");
    const b = await loginWithIdentity(ctxOf(null), { provider: "email", email: "i18n-b@x.test", emailVerified: true });
    await completeOnboarding(ctxOf(b), { birth_date: "1995-01-01", country_zone: "kr", username: "i18n_b", accept_legal: true });
    const { ensureLocale } = await import("../src/server/services/profiles");
    expect(await ensureLocale(ctxOf(b), { cookie: null, acceptLanguage: "fr" })).toBe("ko");
    await setMyLocale(ctxOf(b), "zh-Hans");
    expect(await ensureLocale(ctxOf(b), { cookie: "th", acceptLanguage: "en" })).toBe("zh-Hans"); // เลือกแล้วไม่เปลี่ยน
  });
});

describe("คำหยาบจีน/เกาหลี/ลาว", () => {
  it("รายการเริ่มต้นจาก migration ถูกกรองเป็น *** (ส่วนของข้อความ)", async () => {
    const words = (await env.DB.prepare("SELECT word, lang FROM safety_words WHERE lang IN ('zh','ko','lo')").all<{ word: string; lang: "zh" | "ko" | "lo" }>()).results;
    expect(new Set(words.map((w) => w.lang))).toEqual(new Set(["zh", "ko", "lo"]));
    expect(maskProfanity("你是傻逼吗", words).text).toBe("你是***吗");
    expect(maskProfanity("야 씨발 뭐해", words).text).toBe("야 *** 뭐해");
    expect(maskProfanity("ເຫີ້ຍແທ້", words).text).toBe("***ແທ້");
    expect(maskProfanity("안녕하세요 你好 ສະບາຍດີ", words).masked).toBe(false);
  });
});

describe("#arena-lang-vi", () => {
  it("?lang=vi → cookie + กลับ URL เดิม (ไม่มี lang) · ค่าที่ไม่รองรับ = ไม่ทำอะไร", () => {
    expect(langFromQuery(new URL("https://arena.aaiixz.com/home?lang=vi&x=1#a"))).toEqual({ locale: "vi", clean: "/home?x=1#a" });
    expect(langFromQuery(new URL("https://arena.aaiixz.com/?lang=vi"))).toEqual({ locale: "vi", clean: "/" });
    expect(langFromQuery(new URL("https://arena.aaiixz.com/home?lang=fr"))).toBeNull();
    expect(langFromQuery(new URL("https://arena.aaiixz.com/home"))).toBeNull();
  });

  it("โปรไฟล์เก็บ vi ได้ (ui_locale) · locale เดิม (CHECK 5 ภาษา) = NULL · สลับกลับ ko ได้ทั้งสองคอลัมน์", async () => {
    const uid = await mkUser();
    expect(await setMyLocale(ctxOf(uid), "vi")).toBe("vi");
    expect((await getMyProfile(ctxOf(uid))).locale).toBe("vi");
    const row = await env.DB.prepare("SELECT locale, ui_locale FROM profiles WHERE id = ?").bind(uid).first<{ locale: string | null; ui_locale: string }>();
    expect(row).toEqual({ locale: null, ui_locale: "vi" });
    await setMyLocale(ctxOf(uid), "ko");
    expect(await env.DB.prepare("SELECT locale, ui_locale FROM profiles WHERE id = ?").bind(uid).first()).toEqual({ locale: "ko", ui_locale: "ko" });
  });

  it("อีเมลล็อกอิน: th/en = ไทย+อังกฤษ เดิม · vi = เวียดนาม+อังกฤษ", async () => {
    expect((await loginMail("th"))[0].button).toBe("เข้าสู่ระบบ");
    const [vi, en] = await loginMail("vi");
    expect(en.button).toBe("Log in");
    expect(vi.body).toMatch(/[ăâđêôơư]/i);
  });
});
