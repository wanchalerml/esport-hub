/**
 * #stickers-3d (issue #254): ประกอบสติกเกอร์ 3D ตอน build → public/stickers/3d-<VERSION>/<ภาษา>/<ชุด>/[still/]<ชื่อ>.svg (ไม่เก็บใน git)
 * ภาพชุดเดียว (design/stickers-3d/art) + คำ 6 ภาษาเป็นเส้น (labels.json) · ไฟล์ static = ฟรี ไม่นับคำขอ Worker ไม่ใช้ CPU · service worker จำยาวตาม URL
 * แก้ภาพ/คำ/การขยับ = เพิ่ม VERSION ที่นี่และใน src/stickers/three-d.ts (test ตรวจว่าตรงกัน)
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const VERSION = 1;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ART = join(ROOT, "design/stickers-3d/art");
const OUT = join(ROOT, "public/stickers");
const PX = 288; // ขนาดไฟล์ใน art
const n1 = (v) => String(Math.round(v * 10) / 10);
const MOVE = {
  bob: "0%,100%{transform:none}50%{transform:translateY(-5px)}",
  hop: "0%,100%{transform:none}20%{transform:scale(1.05,.94)}50%{transform:translateY(-9px) scale(.97,1.04)}75%{transform:scale(1.03,.97)}",
  sway: "0%,100%{transform:rotate(-5deg)}50%{transform:rotate(5deg)}",
  nod: "0%,100%{transform:none}40%{transform:translateY(4px) rotate(4deg)}",
  ride: "0%,100%{transform:translateX(-4px)}50%{transform:translate(4px,-2px)}",
  float: "0%,100%{transform:rotate(-4deg)}50%{transform:translateY(-6px) rotate(4deg)}",
  pop: "0%,100%{transform:none}50%{transform:scale(1.07)}",
};
const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** 1 ตัว 1 ภาษา → SVG · still = ไม่มี CSS ขยับ */
export function compose({ key, anim, word, col, meta, lang, art, still, scale = 0.86 }) {
  const K = (128 / PX) * scale; // ภาพเต็มกรอบ → 110 หน่วย เว้นที่ให้คำด้านล่าง
  const OX = 64 - 64 * scale;
  const origin = (l, end) => {
    const [x0, y0, x1, y1] = meta.box[l];
    return `${n1(((x0 + x1) / 2) * K + OX)}px ${n1((end ? y1 : (y0 + y1) / 2) * K + 1)}px`;
  };
  const layers = (key === "bloom-happy" ? "BA" : "AB").split("").filter((l) => meta.box[l]);
  const imgs = layers
    .map((l) => `<image${still ? "" : ` class="${l.toLowerCase()}"`} x="${n1(OX)}" y="1" width="${n1(PX * K)}" height="${n1(PX * K)}" href="data:image/webp;base64,${art[l]}"/>`)
    .join("");
  const css = still
    ? ""
    : `<style>@keyframes a{${MOVE[anim]}}@keyframes b{${MOVE[anim === "ride" ? "ride" : "pop"]}}.a{transform-origin:${origin("A", true)};animation:a 1.6s ease-in-out 3 both}` +
      `${meta.box.B ? `.b{transform-origin:${origin("B", false)};animation:b 1.6s ease-in-out .1s 3 both}` : ""}@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style>`;
  const [x, y, d] = meta.label[lang];
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" role="img" aria-label="${esc(word)}">${css}${imgs}` +
    `<path transform="translate(${x} ${y}) scale(.1)" d="${d}" fill="${col}" stroke="#fff" stroke-width="70" stroke-linejoin="round" paint-order="stroke"/></svg>`
  );
}

export function build(out = OUT) {
  const packs = JSON.parse(readFileSync(join(ROOT, "src/stickers/stickers-3d.json"), "utf8"));
  const metas = JSON.parse(readFileSync(join(ROOT, "design/stickers-3d/labels.json"), "utf8"));
  if (existsSync(out)) for (const d of readdirSync(out)) if (/^3d-\d+$/.test(d)) rmSync(join(out, d), { recursive: true });
  let files = 0;
  let max = 0;
  let packMax = 0;
  for (const p of packs) {
    const sum = {};
    for (const s of p.stickers) {
      const key = `${p.slug}-${s.name}`;
      const meta = metas[key];
      const load = (tail) => Object.fromEntries(Object.keys(meta.box).map((l) => [l, readFileSync(join(ART, `${key}-${l}${tail}.webp`)).toString("base64")]));
      const art = load("");
      const small = existsSync(join(ART, `${key}-A-s.webp`)) ? load("-s") : art; // ชุดใหญ่: ช่องเลือกใช้ภาพย่อ
      for (const [lang, word] of Object.entries(s.words))
        for (const still of [false, true]) {
          const svg = compose({ key, anim: s.anim, word, col: p.col, meta, lang, art: still ? small : art, still, scale: p.scale });
          const f = join(out, `3d-${VERSION}`, lang, p.slug, still ? "still" : "", `${s.name}.svg`);
          mkdirSync(dirname(f), { recursive: true });
          writeFileSync(f, svg);
          const b = Buffer.byteLength(svg);
          files++;
          max = Math.max(max, b);
          if (still) packMax = Math.max(packMax, (sum[lang] = (sum[lang] ?? 0) + b));
        }
    }
  }
  return { files, max, packMax };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = build();
  console.log(`stickers-3d: ${r.files} ไฟล์ · ใหญ่สุด ${(r.max / 1024).toFixed(1)} KB · ภาพนิ่งต่อชุดสูงสุด ${(r.packMax / 1024).toFixed(0)} KB`);
  if (r.max > 40 * 1024 || r.packMax > 250 * 1024) throw new Error("stickers-3d: เกินเพดาน 40 KB/ตัว หรือ 250 KB/ชุด");
}
