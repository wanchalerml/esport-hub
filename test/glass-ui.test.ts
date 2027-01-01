/** #glass-ui (issue #252): contrast ที่จุดแย่สุด + กติกาพื้นที่ทึบ */
import { describe, expect, it } from "vitest";
import css from "../src/app/globals.css?raw";
import * as EN from "../src/i18n/locales/en";
import * as KO from "../src/i18n/locales/ko";
import * as LO from "../src/i18n/locales/lo";
import * as TH from "../src/i18n/locales/th";
import * as VI from "../src/i18n/locales/vi";
import * as ZH from "../src/i18n/locales/zh-Hans";
import { asLook, asTheme, htmlLook, LOOK_SCRIPT, LOOKS, THEMES } from "../src/lib/look";

type RGB = [number, number, number];
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const over = (top: RGB, a: number, under: RGB) => top.map((v, i) => v * a + under[i] * (1 - a)) as RGB;
const lum = (c: RGB) => {
  const [r, g, b] = c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: RGB, b: RGB) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const NAVY = hex("#0A1020");
const block = (sel: string) => css.slice(css.indexOf(sel), css.indexOf("\n}", css.indexOf(sel)));
const S = ':is(.app:not(.solid), .room-shell) {';
const rgba = (t: string) => { const n = t.match(/[\d.]+/g)!.map(Number); return { c: n.slice(0, 3) as RGB, a: n[3] }; };
const val = (b: string, v: string) => rgba(b.match(new RegExp(`--${v}: (rgba\\([^)]*\\))`))![1]);
/** ไล่สี 4 จุดของแบบนั้น วางบนสีพื้น */
const sky = (sel: string, base: RGB) => {
  const line = css.slice(css.indexOf(sel)).split("\n")[0];
  return [...line.matchAll(/--g\d: ([^;]+);/g)].map(([, v]) => (v.startsWith("#") ? hex(v) : over(rgba(v).c, rgba(v).a, base)));
};

const ink2 = { light: hex("#1E293B"), dark: hex("#CBD5E1") };
const TONES = {
  light: { base: hex("#F4F6FA"), under: [0, 0, 0] as RGB, vars: block(`html[data-arena-look^="glass"] ${S}`), fg: NAVY, muted: ink2.light, accent: over(hex("#1E4DD4"), 0.66, NAVY), missed: hex("#B3123B"), tab: hex("#475569"), tabOn: hex("#1E4DD4"), pre: "html" },
  dark: { base: NAVY, under: [255, 255, 255] as RGB, vars: block(`html[data-arena-theme="dark"][data-arena-look^="glass"] ${S}`), fg: hex("#F1F5F9"), muted: ink2.dark, accent: hex("#22D3EE"), missed: hex("#FF9DAB"), tab: hex("#B9C2D3"), tabOn: hex("#22D3EE"), pre: 'html[data-arena-theme="dark"]' },
};

describe("#glass-ui", () => {
  for (const [theme, t] of Object.entries(TONES))
    it(`${theme}: ตัวอักษร ≥ 4.5:1 ที่จุดแย่สุด — บนไล่สี บนการ์ดโปร่ง และบนแถบที่มีเนื้อหาสีตรงข้ามล้วนเลื่อนผ่าน`, () => {
      const bad: string[] = [];
      const need = (what: string, a: RGB, b: RGB) => ratio(a, b) < 4.5 && bad.push(`${what} ${ratio(a, b).toFixed(2)}`);
      const [pane, bar] = [val(t.vars, "pane"), val(t.vars, "bar")];
      for (const look of ["glass-b", "glass-a"]) {
        const spots = [t.base, ...sky(`${t.pre}[data-arena-look="${look}"] {`, t.base)];
        expect(spots).toHaveLength(5);
        for (const s of spots)
          for (const k of ["fg", "muted", "accent"] as const) {
            need(`${look} ${k} บนพื้น`, t[k], s);
            need(`${look} ${k} บนการ์ด`, t[k], over(pane.c, pane.a, s));
          }
        for (const s of spots) need(`${look} สายที่ไม่ได้รับ บนการ์ดรายการแชท`, t.missed, over(pane.c, pane.a, s)); // #chat-list-icons
      }
      const under = over(bar.c, bar.a, t.under);
      for (const k of ["fg", "muted", "accent", "tab", "tabOn"] as const) need(`${k} บนแถบ`, t[k], under);
      expect(bad).toEqual([]);
    });

  it("ค่าแปลก/ไม่มี = กระจก ข + สว่าง · เซิร์ฟเวอร์กับสคริปต์ใช้รายการค่าเดียวกัน", () => {
    expect([asLook(undefined), asLook("glass"), asLook("solid"), asTheme(undefined), asTheme("DARK")]).toEqual(["glass-b", "glass-b", "solid", "light", "light"]);
    expect(LOOK_SCRIPT).toContain(JSON.stringify(LOOKS));
    expect(THEMES).toHaveLength(3);
    expect(htmlLook("auto", "glass-a")).toEqual({ "data-arena-theme": undefined, "data-arena-look": "glass-a" });
  });

  it("ค่าตรงกับ docs/look-contract.md ของแอป (app.css · nav.js)", () => {
    const [l, d] = [TONES.light.vars, TONES.dark.vars];
    expect([val(l, "bar"), val(l, "pane"), val(d, "bar"), val(d, "pane")]).toEqual([{ c: [255, 255, 255], a: 0.84 }, { c: [255, 255, 255], a: 0.66 }, { c: [10, 16, 32], a: 0.84 }, { c: [22, 34, 58], a: 0.66 }]);
    expect(l).toContain("--blur: blur(18px) saturate(170%)");
    const nav = css.slice(css.indexOf("/* เมนู 4 ปุ่มลอย"));
    for (const v of ["bottom: calc(6px + env(safe-area-inset-bottom))", "min-height: 58px", "border-radius: 26px", "left: 3px; right: 3px"]) expect(nav).toContain(v);
    expect(css).toContain("--g1: #7FB2FF; --g2: #8BE8F6; --g3: #FFC4A8; --g4: #C9B4FF;");
    expect(css).toContain("--g1: #C4DAFF; --g2: #CFF5FA; --g3: #FFE3D6; --g4: #E5DBFF;");
  });

  it("เบลอเฉพาะแถบ (หัว · เมนู) ไม่ใช่ต่อแถว/ฟอง · มีทางถอยเป็นทึบ · ห้องแชททึบ", () => {
    const part = css.slice(css.indexOf("#glass-ui (issue #252)"));
    const blurred = [...part.matchAll(/^(html[^{\n]*)\{[^}]*[^-]backdrop-filter: var\(--blur\)/gm)].map((m) => m[1]);
    expect(blurred).toHaveLength(2);
    expect(blurred.join()).not.toMatch(/chatrow|bubble|card|chatlist|msgs|composer/);
    for (const q of ["prefers-reduced-transparency: reduce", "prefers-contrast: more", "forced-colors: active", "backdrop-filter:blur(1px)"]) expect(LOOK_SCRIPT).toContain(q);
    expect(part).toMatch(/\.msgs \{ background: var\(--bg\); \}/);
    expect(part).not.toMatch(/call-ui|\.bubble/);
  });

  it("คำในการ์ดหน้าตาแอปตรงกับแอปทุกภาษา (arena-superapp src/i18n.ts คีย์ look*)", () => {
    const app = {
      th: ["หน้าตาแอป", "สี", "สว่าง", "มืด", "ตามเครื่อง", "พื้นผิว", "กระจกสี", "กระจกใส", "ทึบ", "ถ้ามือถือช้าหรืออ่านยาก ให้เลือก ทึบ"],
      en: ["App look", "Colour", "Light", "Dark", "Device", "Surface", "Colour glass", "Clear glass", "Solid", "If your phone is slow or text is hard to read, choose Solid"],
      "zh-Hans": ["应用外观", "颜色", "浅色", "深色", "跟随设备", "质感", "彩色玻璃", "透明玻璃", "实色", "手机较慢或看不清时，请选实色"],
      ko: ["앱 모양", "색", "밝게", "어둡게", "기기 설정", "질감", "색 유리", "투명 유리", "불투명", "휴대폰이 느리거나 읽기 어려우면 불투명을 고르세요"],
      lo: ["ໜ້າຕາແອັບ", "ສີ", "ສະຫວ່າງ", "ມືດ", "ຕາມເຄື່ອງ", "ພື້ນຜິວ", "ແກ້ວສີ", "ແກ້ວໃສ", "ທຶບ", "ຖ້າມືຖືຊ້າ ຫຼື ອ່ານຍາກ ໃຫ້ເລືອກ ທຶບ"],
      vi: ["Giao diện", "Màu", "Sáng", "Tối", "Theo máy", "Bề mặt", "Kính màu", "Kính trong", "Đặc", "Máy chậm hoặc khó đọc thì chọn Đặc"],
    };
    const chat = { th: TH, en: EN, "zh-Hans": ZH, ko: KO, lo: LO, vi: VI };
    for (const [l, want] of Object.entries(app)) {
      const k = chat[l as keyof typeof chat].u.look;
      expect([k.title, k.color, k.light, k.dark, k.auto, k.surface, k["glass-b"], k["glass-a"], k.solid, k.hint], l).toEqual(want);
    }
  });
});
