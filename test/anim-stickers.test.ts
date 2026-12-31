/** #esport-anim-stickers: แพ็กฟรีเคลื่อนไหว Arena Hype + Vibes (ออกแบบเอง) — ไฟล์ · ความปลอดภัย · ข้อมูล · ค้นหา 5 ภาษา */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { isPublishedSticker, listStickerPacks } from "../src/server/services/stickers";
import { KEYWORD_IDS, matchSticker } from "../src/stickers/keywords";
import { ctxOf } from "./helpers";

const files = import.meta.glob("../public/stickers/{hype,vibes}/**/*.svg", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const animated = Object.entries(files).filter(([f]) => !f.includes("/still/"));
// คำสากลเกมเมอร์เท่านั้น (Kelvin #esport-anim-stickers ข้อ 2)
const ALLOWED_TEXT = new Set(["GG", "MVP", "CLUTCH", "LET'S GO", "x3", "READY?", "LAG", "AFK", "zZ"]);

describe("ไฟล์สติกเกอร์", () => {
  it("24 ตัว (แพ็กละ 12) + ภาพนิ่งครบ · ตัวละ ≤ 40 KB", () => {
    expect(animated.length).toBe(24);
    for (const [f, s] of animated) {
      expect(new TextEncoder().encode(s).length, f).toBeLessThanOrEqual(40 * 1024);
      expect(files[f.replace(/\/([^/]+)$/, "/still/$1")], `still ${f}`).toBeTruthy();
    }
  });

  it("วน 1–3 วิ · เล่น 3 รอบแล้วหยุด (ไม่มี infinite) · ลดการเคลื่อนไหว = นิ่ง · ภาพนิ่งไม่มีแอนิเมชัน", () => {
    for (const [f, s] of animated) {
      expect(s, f).not.toMatch(/infinite/);
      expect(s, f).toContain("@media (prefers-reduced-motion:reduce){*{animation:none!important}}");
      const uses = [...s.matchAll(/animation:(\w+) ([\d.]+)s [^;"]*?(\d+) both/g)];
      expect(uses.length, f).toBeGreaterThan(0);
      for (const [, , dur, n] of uses) {
        expect(Number(dur), f).toBeGreaterThanOrEqual(1);
        expect(Number(dur), f).toBeLessThanOrEqual(3);
        expect(n, f).toBe("3");
      }
      expect(files[f.replace(/\/([^/]+)$/, "/still/$1")]).toContain("*{animation:none!important}</style>");
    }
  });

  it("ปลอดภัยต่ออาการชักจากแสง: แอนิเมชันความทึบ (glow) รอบ ≥ 1 วิ = ≤ 1 ครั้ง/วิ", () => {
    for (const [f, s] of animated) for (const [, dur] of s.matchAll(/animation:glow ([\d.]+)s/g)) expect(Number(dur), f).toBeGreaterThanOrEqual(1);
  });

  it("อักษรบนสติกเกอร์ = คำสากลเกมเมอร์เท่านั้น · ไม่มีไฟล์/ลิงก์ภายนอก", () => {
    for (const [f, s] of animated) {
      for (const [, t] of s.matchAll(/<text[^>]*>([^<]*)<\/text>/g)) expect(ALLOWED_TEXT.has(t), `${f}: ${t}`).toBe(true);
      expect(s.replace('xmlns="http://www.w3.org/2000/svg"', ""), f).not.toMatch(/https?:|href|<image|@import|url\((?!#)/);
    }
    // แพ็ก Vibes ไม่มีอักษร
    for (const [f, s] of animated) if (f.includes("/vibes/")) expect(s, f).not.toContain("<text");
  });
});

describe("ข้อมูลสติกเกอร์", () => {
  it("แพ็กเดิม 3 แพ็ก (ต่อจากชุด 3D · #stickers-3d): Starter 12 + Hype 12 + Vibes 12 · URL static · ภาพนิ่ง still/", async () => {
    const packs = (await listStickerPacks(ctxOf(null))).filter((p) => !p.slug.startsWith("3d-"));
    expect(packs.map((p) => p.name)).toEqual(["Starter", "Hype", "Vibes"]);
    expect(packs.map((p) => p.slug)).toEqual(["starter", "arena-hype", "vibes"]);
    expect(packs.map((p) => p.stickers.length)).toEqual([12, 12, 12]);
    const starter = packs[0].stickers[0];
    expect(starter).toMatchObject({ url: "/chat/stickers/starter/gg.svg", still: "/chat/stickers/starter/gg.svg", animated: false });
    const gg = packs[1].stickers[0];
    expect(gg).toMatchObject({ id: "stk-hype-gg", url: "/chat/stickers/hype/gg.svg", still: "/chat/stickers/hype/still/gg.svg", animated: true });
    for (const s of [...packs[1].stickers, ...packs[2].stickers]) {
      expect(files[`../public${s.url.replace(/^\/chat/, "")}`], s.url).toBeTruthy();
      expect(files[`../public${s.still.replace(/^\/chat/, "")}`], s.still).toBeTruthy();
    }
  });

  it("ค้นหาได้ทุกภาษา (th/en/zh/ko/lo) · มีคำค้นครบทุกตัว", async () => {
    const packs = await listStickerPacks(ctxOf(null));
    const all = packs.flatMap((p) => p.stickers);
    const find = (q: string) => all.filter((s) => matchSticker(s, q)).map((s) => s.id);
    expect(find("แลค")).toContain("stk-hype-lag");
    expect(find("ping")).toContain("stk-hype-lag");
    expect(find("卡")).toContain("stk-hype-lag");
    expect(find("렉")).toContain("stk-hype-lag");
    expect(find("ແລັກ")).toContain("stk-hype-lag");
    expect(new Set(KEYWORD_IDS)).toEqual(new Set(all.filter((s) => s.animated).map((s) => s.id)));
  });

  it("ส่งได้เฉพาะสติกเกอร์ที่เผยแพร่ · ข้อความเก็บแค่ sticker id", async () => {
    expect(await isPublishedSticker(env.DB, "stk-vibes-ok")).toBe(true);
    expect(await isPublishedSticker(env.DB, "stk-vibes-nope")).toBe(false);
  });
});
