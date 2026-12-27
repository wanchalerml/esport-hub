/**
 * #brand-aaiixz-chat (Kelvin 27 ธ.ค. 2569 01:31/01:43 · issue #189): ชื่อแชท = AaiixZ Chat · ไม่มีคำว่า "Arena" ในจุดที่ผู้ใช้เห็น
 * ห้ามเปลี่ยน (ผู้ใช้หลุดล็อกอิน/แจ้งเตือนหาย/แอปที่ติดตั้งเปิดไม่ได้): โดเมน arena.aaiixz.com · cookie · manifest id/start_url/scope · ชื่อไฟล์/binding/ตัวแปร
 */
import { describe, expect, it } from "vitest";
import { APP_NAME, APP_SHARE_NAME, LOGO_ALT } from "../src/lib/logo";
import { loginEmailHtml } from "../src/server/auth/email";
import * as EN from "../src/i18n/locales/en";
import * as KO from "../src/i18n/locales/ko";
import * as LO from "../src/i18n/locales/lo";
import * as TH from "../src/i18n/locales/th";
import * as VI from "../src/i18n/locales/vi";
import * as ZH from "../src/i18n/locales/zh-Hans";

const DICTS = { th: TH, en: EN, "zh-Hans": ZH, ko: KO, lo: LO, vi: VI };

const guide = import.meta.glob("../src/guide/text/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const code = import.meta.glob(["../src/**/*.{ts,tsx}", "../public/sw.js", "../public/arena-nav-stub.js"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/** คำว่า Arena ที่ไม่ใช่ชื่อแชท (ที่อยู่เว็บ ชื่อเกมของคนอื่น) */
const ARENA = /\bArena\b(?! of Valor)/;
function strings(o: unknown, path = ""): [string, string][] {
  if (typeof o === "string") return [[path, o]];
  if (o && typeof o === "object") return Object.entries(o).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  return [];
}

/**
 * ไฟล์ที่ยังมีสตริง "Arena" ได้ พร้อมเหตุผล — ไฟล์กฎหมาย = รอ PR B (Kelvin ตัดสิน · เพิ่มเวอร์ชันใหม่ ห้ามแก้ของเดิม)
 * ที่เหลือ = ไม่ใช่ข้อความที่ผู้ใช้เห็น
 */
const ALLOW: Record<string, string> = {
  "../src/legal/docs.ts": "ข้อความกฎหมาย → PR B",
  "../src/consent/texts.ts": "ข้อความกฎหมาย → PR B",
  "../src/consent/emails.ts": "ข้อความกฎหมาย → PR B",
  "../src/consent/stt-pairs.ts": "ข้อความกฎหมาย → PR B",
  "../src/server/auth/reviewer-login.ts": "บัญชีผู้ตรวจ Google Play (ชื่อตามสัญญา docs/reviewer-login-contract.md · ไม่ใช่ผู้ใช้จริง)",
  "../src/server/services/support-voice.ts": "คำศัพท์ช่วยถอดเสียง (ผู้ใช้ยังพูดคำว่า Arena ได้)",
};

describe("#brand-aaiixz-chat", () => {
  it("ชื่อแอป = AaiixZ Chat · เมนูแชร์: แอป Android = AaiixZ · PWA = AaiixZ Chat", () => {
    expect(APP_NAME).toBe("AaiixZ Chat");
    expect(LOGO_ALT).toBe("AaiixZ Chat");
    expect(APP_SHARE_NAME).toEqual({ android: "AaiixZ", pwa: "AaiixZ Chat" });
  });

  it("ข้อความ UI 6 ภาษา + คู่มือ: appName = AaiixZ Chat · ไม่มีคำว่า Arena", () => {
    const bad: string[] = [];
    for (const [loc, d] of Object.entries(DICTS)) {
      expect(d.t.appName, loc).toBe("AaiixZ Chat");
      for (const [k, v] of strings({ t: d.t, u: d.u })) if (ARENA.test(v)) bad.push(`${loc}.${k}: ${v.slice(0, 60)}`);
    }
    for (const [f, s] of Object.entries(guide)) if (ARENA.test(s)) bad.push(f);
    expect(bad).toEqual([]);
  });

  it("สตริงในโค้ด (title/push/อีเมล/manifest/OG/AI) ไม่มีคำว่า Arena · รายการยกเว้นไม่ค้าง", () => {
    const bad: string[] = [];
    const hit = new Set<string>();
    for (const [f, s] of Object.entries(code)) {
      if (f.startsWith("../src/i18n/") || f.startsWith("../src/guide/")) continue;
      // ตัดคอมเมนต์ออก แล้วดูเฉพาะสตริง "..." '...' `...`
      const noComments = s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
      for (const m of noComments.matchAll(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g)) {
        if (!ARENA.test(m[0])) continue;
        hit.add(f);
        if (!(f in ALLOW)) bad.push(`${f}: ${m[0].slice(0, 80)}`);
      }
    }
    expect(bad).toEqual([]);
    expect(Object.keys(ALLOW).filter((f) => !hit.has(f))).toEqual([]);
  });

  it("อีเมลล็อกอิน: subject + alt โลโก้ = AaiixZ Chat", () => {
    const html = loginEmailHtml("https://arena.aaiixz.com/api/auth/email/verify?token=a", "https://arena.aaiixz.com");
    expect(html).toContain('alt="AaiixZ Chat"');
    expect(html).not.toMatch(ARENA);
  });

  it("ห้ามเปลี่ยน: manifest id/start_url/scope · โดเมน arena.aaiixz.com · ไฟล์โลโก้ arena-icon.svg", () => {
    const m = code["../src/app/manifest.webmanifest/route.ts"];
    expect(m).toContain('id: "/home"');
    expect(m).toContain('start_url: "/chat/home"');
    expect(m).toContain('scope: "/"');
    expect(m).toContain("short_name: APP_NAME");
    expect(code["../src/lib/logo.ts"]).toContain('iconUrl("/chat/icons/arena-icon.svg")');
  });
});
