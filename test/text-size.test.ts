/** #text-size-web (issue #244): ขนาดตัวหนังสือที่เลือกไว้ในเครื่อง — สัญญาเดียวกับแอป (arena-superapp issue #156) */
import { describe, expect, it } from "vitest";
import css from "../src/app/globals.css?raw";
import * as EN from "../src/i18n/locales/en";
import * as KO from "../src/i18n/locales/ko";
import * as LO from "../src/i18n/locales/lo";
import * as TH from "../src/i18n/locales/th";
import * as VI from "../src/i18n/locales/vi";
import * as ZH from "../src/i18n/locales/zh-Hans";
import { asTextSize, TEXT_SIZE_KEY, TEXT_SIZE_SCRIPT, TEXT_SIZES, ts } from "@/lib/text-size";

const tsx = (import.meta as unknown as { glob: (p: string, o: object) => Record<string, string> }).glob("../src/**/*.tsx", { query: "?raw", import: "default", eager: true });

/** รันสคริปต์ใน <head> กับเบราว์เซอร์จำลอง → ค่า --arena-ts */
function run(stored: string | null | Error, over: Record<string, unknown> = {}, ua = "Mozilla/5.0") {
  const style = new Map<string, string>();
  const on: Record<string, (e: unknown) => void> = {};
  const ls = { value: stored, getItem: () => { if (ls.value instanceof Error) throw ls.value; return ls.value; } };
  const w = { localStorage: ls, addEventListener: (k: string, f: (e: unknown) => void) => (on[k] = f), ...over };
  const d = { documentElement: { style: { setProperty: (k: string, v: string) => style.set(k, v), removeProperty: (k: string) => style.delete(k) } } };
  new Function("window", "document", "navigator", TEXT_SIZE_SCRIPT)(w, d, { userAgent: ua });
  return { get: () => style.get("--arena-ts") ?? "1", ls, on };
}

describe("#text-size-web", () => {
  it("รับเฉพาะ 7 ขนาด · ไม่มี/เพี้ยน/อ่านไม่ได้ = 100", () => {
    expect(TEXT_SIZE_KEY).toBe("aaiixz-text-size");
    expect(TEXT_SIZES).toEqual(["70", "80", "90", "100", "115", "130", "150"]);
    for (const v of TEXT_SIZES) expect(run(v).get()).toBe(String(Number(v) / 100));
    for (const v of [null, "", "60", "151", "1.5", "150%", "abc", new Error("ปิดที่เก็บ")]) expect(run(v).get(), String(v)).toBe("1");
    expect([asTextSize("70"), asTextSize("71"), asTextSize(null)]).toEqual(["70", "100", "100"]);
  });
  it("ในแอป Android ไม่ใช้ค่านี้ (แอปขยายให้แล้ว) ทั้งแบบมีสะพานและแบบดูจาก User-Agent", () => {
    expect(run("150", { ArenaAndroid: {} }).get()).toBe("1");
    expect(run("150", {}, "Mozilla/5.0 (Linux; Android 15) ArenaApp/1.0").get()).toBe("1");
  });
  it("เปลี่ยนในหน้านี้ แท็บอื่น หรือกลับมาหน้าที่พักไว้ = ใช้ทันที", () => {
    const r = run(null);
    for (const [ev, v, e] of [["arena:text-size", "150", {}], ["storage", "70", { key: TEXT_SIZE_KEY }], ["pageshow", "115", { persisted: true }]] as const) {
      r.ls.value = v;
      r.on[ev]!(e);
      expect(r.get(), ev).toBe(String(Number(v) / 100));
    }
  });
  it("ทุก font-size ใน globals.css คูณ --arena-ts (ยกเว้นขนาดที่อิงตัวแม่ และหน้าสายที่มี 4 ระดับของตัวเอง)", () => {
    const bad = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(?:font-size|font): ?([^;}]+)/g)].map((m) => m[1]!)
      .filter((v) => /[\d.](px|rem)/.test(v) && !v.includes("var(--arena-ts, 1)") && !/^max\(1[36]px, \.?[\d.]+em\)$/.test(v) && !v.includes("var(--t)"));
    expect(bad).toEqual([]);
    expect(css).toMatch(/\.call-ui, \.call-overlay, \.call-ended \{ --arena-ts: 1; \}/);
    expect(css).not.toMatch(/[{;\s]zoom:/);
  });
  it("ขนาดใน style ของ React ใช้ ts() เท่านั้น", () => {
    expect(ts(22)).toBe("calc(22px * var(--arena-ts, 1))");
    const bad = Object.entries(tsx).filter(([, s]) => /fontSize: ?["'`]?\d/.test(s)).map(([f]) => f);
    expect(bad).toEqual([]);
  });
  it("คำในการ์ดตรงกับแอปครบ 6 ภาษา", () => {
    // คัดจาก src/i18n.ts ของแอป (ts*)
    const app = [
      [TH, "ขนาดตัวหนังสือ|เล็กสุด|เล็กกว่า|เล็ก|ปกติ|ใหญ่|ใหญ่มาก|ใหญ่สุด"],
      [EN, "Text size|Smallest|Smaller|Small|Normal|Large|Larger|Largest"],
      [ZH, "字体大小|最小|较小|小|标准|大|很大|最大"],
      [KO, "글자 크기|가장 작게|더 작게|작게|보통|크게|더 크게|가장 크게"],
      [LO, "ຂະໜາດຕົວໜັງສື|ນ້ອຍທີ່ສຸດ|ນ້ອຍກວ່າ|ນ້ອຍ|ປົກກະຕິ|ໃຫຍ່|ໃຫຍ່ຫຼາຍ|ໃຫຍ່ທີ່ສຸດ"],
      [VI, "Cỡ chữ|Nhỏ nhất|Nhỏ hơn|Nhỏ|Bình thường|Lớn|Rất lớn|Lớn nhất"],
    ] as const;
    for (const [L, words] of app) {
      const t = L.u.textSize;
      expect([t.title, ...TEXT_SIZES.map((v) => t[v])].join("|")).toBe(words);
      expect(t.hint.length).toBeGreaterThan(5);
    }
  });
});
