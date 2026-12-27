/**
 * #chat-text-size (Kelvin 27 ธ.ค. 00:27): ขนาดตัวอักษรขั้นต่ำ + ขนาดหลักของรายการแชท/ในห้อง
 * ทุก font-size ใน globals.css และ style inline ใน TSX ≥ 13px (ยกเว้นตัวเลขใน badge .tab-count/.unread-count)
 * บรรทัดรอง/เวลา/ชื่อผู้ส่ง = สีทึบ ไม่ใช้ opacity · ตรวจภาพจริงที่ 360px 100/130/150% ใน e2e/chat-text-size.e2e.ts
 */
import { describe, expect, it } from "vitest";

const css = (import.meta.glob("../src/app/globals.css", { query: "?raw", import: "default", eager: true }) as Record<string, string>)["../src/app/globals.css"];
const tsx = import.meta.glob(["../src/app/**/*.tsx", "../src/components/**/*.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const BADGE = /^\.(tab-count|unread-count)\b/;
const MIN = 13;

/** กฎ CSS ระดับบนสุดและใน @media: [selector, body] */
function rules(s: string): [string, string][] {
  const out: [string, string][] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  const t = s.replace(/\/\*[\s\S]*?\*\//g, "");
  for (let m = re.exec(t); m; m = re.exec(t)) out.push([m[1].trim().replace(/^@media[^{]*\{\s*/, ""), m[2]]);
  return out;
}
const px = (v: string): number | null => {
  const m = v.trim().match(/^(\d*\.?\d+)(px|rem|em)$/);
  if (!m) return null;
  return m[2] === "px" ? Number(m[1]) : Number(m[1]) * 16; // rem/em คิดจากฐาน 16 (ขนาดหลักของหน้า)
};
const sizeOf = (sel: string) => {
  const r = rules(css).filter(([s]) => s.split(",").map((x) => x.trim()).includes(sel));
  const v = r.map(([, b]) => b.match(/font-size:\s*([^;]+)/)?.[1]).filter(Boolean).at(-1);
  return v ? px(v) : null;
};

describe("#chat-text-size", () => {
  it("globals.css: ทุก font-size ≥ 13px ยกเว้นตัวเลขใน badge", () => {
    const small: string[] = [];
    for (const [sel, body] of rules(css)) {
      if (BADGE.test(sel)) continue;
      for (const m of body.matchAll(/font-size:\s*([^;]+)/g)) {
        const n = px(m[1]);
        if (n !== null && n < MIN) small.push(`${sel} → ${m[1]}`);
      }
      const f = body.match(/(?:^|;)\s*font:\s*[^;]*?(\d*\.?\d+px)/);
      if (f && Number.parseFloat(f[1]) < MIN) small.push(`${sel} → font ${f[1]}`);
    }
    expect(small).toEqual([]);
  });

  it("TSX: style inline fontSize ≥ 13 (Avatar คิดจากขนาดรูปต้องมีขั้นต่ำ)", () => {
    const small: string[] = [];
    for (const [f, s] of Object.entries(tsx))
      for (const m of s.matchAll(/fontSize:\s*(\d+(?:\.\d+)?)\b(?!\s*\*)/g)) if (Number(m[1]) < MIN) small.push(`${f}: ${m[0]}`);
    expect(small).toEqual([]);
    expect(tsx["../src/components/Avatar.tsx"]).toMatch(/fontSize: Math\.max\(13, /);
  });

  it("รายการแชท: ชื่อ 17 · บรรทัดรอง 15 · เวลา 13 · รูป 48 · ในห้อง: ข้อความ 17 · ชื่อ/เวลา 13", () => {
    expect(sizeOf(".chatrow .title")).toBe(17);
    expect(sizeOf(".chatrow .preview")).toBe(15);
    expect(sizeOf(".chatrow .time")).toBe(13);
    expect(sizeOf(".msg .text")).toBe(17);
    expect(sizeOf(".msg .meta")).toBe(13);
    expect(sizeOf(".msg .stamp")).toBe(13);
    const list = tsx["../src/app/home/ChatList.tsx"];
    expect(list).toMatch(/<Avatar name=\{c\.title\} src=\{c\.avatar_url\} size=\{48\} \/>/);
    expect(list).toMatch(/<RobotHead size=\{48\} \/>/);
  });

  it("ข้อความรอง (บรรทัดรอง เวลา ชื่อผู้ส่ง ป้ายใต้ปุ่มโทร หน้าสายเข้า) = สีทึบ ไม่ใช้ opacity", () => {
    for (const sel of [".chatrow .preview", ".chatrow .time", ".msg .meta", ".msg .stamp", ".call-btn-sub", ".audio-dev small", ".ring-center p", ".call-ring-note"]) {
      const bodies = rules(css).filter(([s]) => s.split(",").map((x) => x.trim()).includes(sel)).map(([, b]) => b);
      expect(bodies.length, sel).toBeGreaterThan(0);
      for (const b of bodies) expect(b, sel).not.toMatch(/(?:^|;)\s*opacity:/);
    }
  });

  it("แถบล่าง: ป้ายบรรทัดเดียว (150% ไม่ขึ้น 2 บรรทัดจนทับปุ่มลอย)", () => {
    expect(tsx["../src/components/MainNav.tsx"]).toContain('<span className="tab-label">{x.label}</span>');
    expect(rules(css).find(([s]) => s === ".tab-label")?.[1]).toMatch(/white-space: nowrap;[\s\S]*text-overflow: ellipsis/);
  });
});
