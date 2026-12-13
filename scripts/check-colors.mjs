#!/usr/bin/env node
// #tokens-css: สีในแชทต้องอยู่ในชุด — แบบเดียวกับ scripts/check-colors.mjs ของ superapp (#icon-brand-sweep)
// 1) ทุก #hex / rgb() / rgba() ใน src/**/*.{css,ts,tsx} ต้องเป็นสีของ Arena (scripts/arena-tokens.json = ค่าจาก
//    https://app.aaiixz.com/_shell/tokens.css) หรือสีเดิมของแชทที่จดไว้ (scripts/colors-allowed.json) · alpha ต่างได้
// 2) ใน .css สีที่ค่าตรงกับ token ต้องเขียน var(--arena-x, #ค่าเดิม) (ไฟล์ shell โหลดไม่ขึ้น = ค่าเดิม หน้าตาเท่าเดิม)
//    ยกเว้นบรรทัดที่มี token-ok (สีค่าเดียวกันแต่ความหมายต่าง เช่น สถานะ/กราฟ) · .ts/.tsx (อีเมล/manifest/canvas) ใช้ var ไม่ได้
// คอมเมนต์ไม่ตรวจ · node scripts/check-colors.mjs → exit 1 พร้อม file:line
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const TOKENS = read("./arena-tokens.json").tokens;
const ALLOWED = new Set(read("./colors-allowed.json").colors.map((c) => c.toUpperCase().replace("#", "")));

const HEX = /(?<![\w&-])#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;
const RGB = /rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*[\d.]+%?\s*)?\)/g;
const norm = (h) => {
  h = h.toUpperCase();
  if (h.length === 3 || h.length === 4) h = [...h.slice(0, 3)].map((c) => c + c).join("");
  return h.slice(0, 6);
};
const hexOf = (r, g, b) => [r, g, b].map((x) => Number(x).toString(16).padStart(2, "0")).join("").toUpperCase();

const palette = new Set();
for (const v of Object.values(TOKENS)) {
  for (const m of v.matchAll(HEX)) palette.add(norm(m[1]));
  for (const m of v.matchAll(RGB)) palette.add(hexOf(m[1], m[2], m[3]));
}

/** ลบคอมเมนต์ (คงเลขบรรทัด) · // เฉพาะหลังช่องว่างหรือต้นบรรทัด (URL https:// ไม่โดน) */
function strip(src, css) {
  src = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  return css ? src : src.replace(/(^|\s)\/\/[^\n]*/g, (m, pre) => pre + " ".repeat(m.length - pre.length));
}
/** ตัด var(--arena-…, …) ทั้งก้อน (วงเล็บซ้อนได้) → เหลือสีที่เขียนตรง ๆ */
function dropArenaVars(line) {
  let out = "";
  for (let i = 0; i < line.length; ) {
    if (line.startsWith("var(--arena-", i)) {
      let depth = 0;
      let j = i;
      for (; j < line.length; j++) {
        if (line[j] === "(") depth++;
        else if (line[j] === ")" && --depth === 0) break;
      }
      i = j + 1;
      continue;
    }
    out += line[i++];
  }
  return out;
}

const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
const files = walk("src").filter((f) => /\.(css|tsx?)$/.test(f));
const bad = [];
let seen = 0;
for (const file of files) {
  const css = file.endsWith(".css");
  const raw = readFileSync(file, "utf8").split("\n");
  strip(raw.join("\n"), css)
    .split("\n")
    .forEach((line, i) => {
      const where = `${file}:${i + 1}`;
      const check = (c, shown) => {
        seen++;
        if (!palette.has(c) && !ALLOWED.has(c)) bad.push(`${where}: ${shown} — สีนอกชุด (ใช้ token หรือเพิ่มใน scripts/colors-allowed.json โดยตั้งใจ)`);
      };
      for (const m of line.matchAll(HEX)) check(norm(m[1]), m[0]);
      for (const m of line.matchAll(RGB)) check(hexOf(m[1], m[2], m[3]), `${m[0]} (#${hexOf(m[1], m[2], m[3])})`);
      if (!css || raw[i].includes("token-ok")) return;
      for (const m of dropArenaVars(line).matchAll(HEX)) {
        const c = norm(m[1]);
        const name = Object.keys(TOKENS).find((k) => TOKENS[k] === `#${c}`);
        if (name && m[1].length !== 8 && m[1].length !== 4) bad.push(`${where}: ${m[0]} — ตรงกับ ${name} → เขียน var(${name}, ${m[0]})`);
      }
    });
}
if (bad.length) {
  console.error(`สีไม่ตรงชุด Arena (${bad.length}):\n  ${bad.join("\n  ")}`);
  process.exit(1);
}
console.log(`colours: ${files.length} ไฟล์ · ${seen} จุด · อยู่ในชุดทั้งหมด (token ${palette.size} + สีเดิมของแชท ${ALLOWED.size})`);
