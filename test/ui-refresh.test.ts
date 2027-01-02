/** #ui-refresh-chat (issue #241) ขั้น 1: ชุดสีเดียวกับแอป (คู่สีอ่านออก ≥ 4.5:1 ทั้งสว่าง/มืด) · ภาพ 3D ขนาดไฟล์ + ใช้เฉพาะจุดใหญ่ */
import { describe, expect, it } from "vitest";
import tokensJson from "../scripts/arena-tokens.json";
import css from "../src/app/globals.css?raw";

const src = import.meta.glob(["../src/app/**/*.tsx", "../src/components/**/*.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const pics = import.meta.glob("../public/ui-3d/*.webp", { query: "?inline", import: "default", eager: true }) as Record<string, string>;
const tokens = tokensJson.tokens as Record<string, string>;

/** ตัวแปรใน :root ของไฟล์ · dark = ทับด้วยบล็อก html[data-arena-theme="dark"] แรก (#chat-light) */
const head = css.slice(0, css.indexOf("* { box-sizing"));
const DARK = 'html[data-arena-theme="dark"]';
const at = head.indexOf(`${DARK} {`);
const [lightCss, darkCss] = [head.slice(0, at), head.slice(at)];
const vars = (s: string) => Object.fromEntries([...s.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const light = vars(lightCss);
const dark = { ...light, ...vars(darkCss) };
type RGB = [number, number, number];
/** แปลงค่าเป็นสีจริง: #hex · var(--arena-x, #ค่าสำรอง) (สองค่าต้องตรงกัน) · var(--x) · color-mix(in srgb, A n%, B) */
function color(v: string, set: Record<string, string>): RGB {
  const hex = v.match(/^#([0-9a-f]{6})$/i);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) as RGB;
  const arena = v.match(/^var\((--arena-[\w-]+), (#[0-9a-fA-F]{6})\)$/);
  if (arena) {
    expect(tokens[arena[1]], `${arena[1]} = ค่าสำรอง`).toBe(arena[2]);
    return color(arena[2], set);
  }
  const ref = v.match(/^var\((--[\w-]+)\)$/);
  if (ref) return color(set[ref[1]], set);
  const mix = v.match(/^color-mix\(in srgb, (var\(--[\w-]+\)) (\d+)%, (var\(--[\w-]+\))\)$/);
  if (!mix) throw new Error(`อ่านสีไม่ออก: ${v}`);
  const [a, b, t] = [color(mix[1], set), color(mix[3], set), Number(mix[2]) / 100];
  return a.map((x, i) => x * t + b[i] * (1 - t)) as RGB;
}
const lum = (c: RGB) => {
  const [r, g, b] = c.map((x) => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: RGB, b: RGB) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const every = import.meta.glob(["../src/**/*.{ts,tsx,css}", "../public/**/*.{js,svg,css,html}"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("#chat-light (issue #259)", () => {
  it("ไม่มีที่ไหนใน src และ public เลือกสีตามโหมดของเครื่อง · ยกเว้น look.ts เมื่อผู้ใช้เลือกตามเครื่อง", () => {
    expect(Object.keys(every).length).toBeGreaterThan(100);
    expect(Object.entries(every).filter(([, s]) => /\(\s*prefers-color-scheme|color-scheme:\s*light dark|light-dark\(/.test(s)).map(([f]) => f)).toEqual(["../src/lib/look.ts"]);
  });
  it("ชุดมืดอยู่หลัง data-arena-theme=dark ทั้งหมด · ตั้งค่านี้จาก look.ts ที่เดียว", () => {
    const rules = [...css.matchAll(/^html\[data-arena-theme="dark"\]([^{]*)\{/gm)].map((m) => m[1].trim()).filter((r) => !r.startsWith("[data-arena-look")); // #glass-ui มีเทสต์ของตัวเอง
    expect(rules).toEqual(["", ".banner", "", ".maint-banner", ".gsi-btn", ".gsi-btn:hover", "", ".stt-rate", "", ".look-opt:has(input:checked)::after"]);
    expect(lightCss).toContain("color-scheme: only light;");
    expect(darkCss).toContain("color-scheme: dark;");
    expect([dark["--bg"], dark["--card"]]).toEqual(["var(--arena-navy, #0A1020)", "var(--arena-card, #111A2E)"]);
    expect(Object.entries(every).filter(([f, s]) => !f.endsWith(".css") && /data-arena-theme|arenaTheme/.test(s)).map(([f]) => f)).toEqual(["../src/lib/look.ts"]);
  });
});

describe("#contact-color: เมนู +", () => {
  it("PlusKey ทุกตัวมีวงสีของตัวเอง ไม่ซ้ำกัน · ไอคอนอ่านออก ≥ 4.5:1", () => {
    const keys = [...src["../src/components/ComposerBar.tsx"].match(/export type PlusKey = ([^;]+);/)![1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
    expect(keys).toEqual(expect.arrayContaining(["contact", "screenshot"]));
    const bg = keys.map((k) => css.match(new RegExp(`\\.plus-ico-${k} \\{ background: ([^;]+); \\}`))?.[1] ?? `ไม่มีสี: ${k}`);
    expect(bg.filter((v) => v.startsWith("ไม่มีสี"))).toEqual([]);
    expect(new Set(bg).size).toBe(keys.length);
    const ink = color("var(--arena-navy, #0A1020)", light);
    for (const v of bg) expect(ratio(ink, color(v, light)), v).toBeGreaterThanOrEqual(4.5);
  });
});

describe("#ui-refresh-chat", () => {
  it("ค่าหลักของโหมดสว่างตรงใบสั่ง: พื้น #F4F6FA · การ์ดขาว · ปุ่มหลัก #1E4DD4", () => {
    expect([light["--bg"], light["--card"], light["--btn"]]).toEqual(["var(--arena-l-bg, #F4F6FA)", "var(--arena-l-card, #FFFFFF)", "var(--arena-blue, #1E4DD4)"]);
  });

  for (const [name, set] of [["สว่าง", light], ["มืด", dark]] as const) {
    it(`contrast ≥ 4.5:1 ทุกคู่สี (${name})`, () => {
      const pairs = [
        ...["--bg", "--card", "--card-2", "--mine", "--soft"].flatMap((bg) => ["--fg", "--ink2", "--muted", "--accent", "--danger"].map((fg) => [fg, bg])),
        ["--tick-read", "--bg"], ["--tick-read", "--mine"], ["--btn-fg", "--btn"], ["--accent-fg", "--accent"], ["--fg", "--line"],
      ];
      expect(pairs.map(([f, b]) => [`${f} บน ${b}`, ratio(color(set[f], set), color(set[b], set))] as const).filter(([, r]) => r < 4.5)).toEqual([]);
    });
  }

  it("ปุ่มสำคัญ (แบบ ข): ไล่สีฟ้า→เขียว ตัวหนังสือ/ไอคอนอ่านออก ≥ 4.5:1 ตลอดแถบสี ทั้งสว่างและมืด", () => {
    for (const set of [light, dark]) {
      expect(set["--hero"]).toBe("var(--brand-grad)");
      const stops = [...set["--brand-grad"].matchAll(/(#[0-9A-F]{6}) (\d+)%/gi)].map((m) => ({ c: color(m[1], set), at: Number(m[2]) }));
      expect(stops.map((s) => s.at)).toEqual([0, 55, 100]);
      const fg = color(set["--hero-fg"], set);
      for (let x = 0; x <= 100; x++) {
        const i = x <= 55 ? 0 : 1;
        const [a, b] = [stops[i], stops[i + 1]];
        const t = (x - a.at) / (b.at - a.at);
        const mid = a.c.map((v, k) => v * (1 - t) + b.c[k] * t) as RGB;
        expect(ratio(fg, mid), `${x}%`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("ไอคอนบนแผ่นมน (ขั้น 2): เส้นอ่านออก ≥ 4.5:1 บนพื้นแผ่น ทุกสีหมวด ทั้งสว่างและมืด", () => {
    const tile = css.slice(css.indexOf(".ic-tile {"));
    const tones = [...tile.matchAll(/--tone: (var\(--arena-[\w-]+, #[0-9A-Fa-f]{6}\))/g)].map((m) => m[1]);
    expect(tones).toHaveLength(7);
    const [, bg, ink] = tile.match(/background: color-mix\(in srgb, var\(--tone\) (\d+)%, var\(--card\)\); color: color-mix\(in srgb, var\(--tone\) (\d+)%, var\(--fg\)\)/)!;
    for (const set of [light, dark])
      for (const t of tones) {
        const s = { ...set, "--tone": t };
        const r = ratio(color(`color-mix(in srgb, var(--tone) ${ink}%, var(--fg))`, s), color(`color-mix(in srgb, var(--tone) ${bg}%, var(--card))`, s));
        expect(r, t).toBeGreaterThanOrEqual(4.5);
      }
  });

  it("ภาพ 3D: อยู่ใน repo ครบคู่ จอใหญ่ ≤ 25 KB · มือถือ ≤ 12 KB", () => {
    expect(Object.keys(pics).map((f) => f.split("/").pop()).sort()).toEqual(["chat", "empty-friends", "empty-group", "empty-star", "empty-timeline", "tour-chat"].flatMap((n) => [`${n}-m.webp`, `${n}.webp`]));
    for (const [f, data] of Object.entries(pics)) {
      const bytes = atob(data.split(",")[1]).length;
      expect(bytes, f).toBeGreaterThan(1000);
      expect(bytes, f).toBeLessThanOrEqual((f.includes("-m.") ? 12 : 25) * 1024);
    }
  });

  it("ภาพ 3D ใช้เฉพาะหน้าเข้าสู่ระบบ · หน้าว่าง 5 หน้า (#ixzy-empty · ไม่ใช้ในห้องแชท หน้าโทร หน้ากฎหมาย)", () => {
    const users = Object.entries(src).filter(([, s]) => /<Pic3d\b/.test(s)).map(([f]) => f.replace("../src/", "")).sort();
    expect(users).toEqual(["app/friends/FriendsClient.tsx", "app/home/ChatList.tsx", "app/login/page.tsx", "app/new/group/NewGroupForm.tsx", "app/starred/StarredClient.tsx", "app/timeline/TimelineClient.tsx"]);
  });
});
