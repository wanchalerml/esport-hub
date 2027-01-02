// พิมพ์ results.json ของรอบก่อนลงล็อก (ข้อมูลสังเคราะห์ทั้งหมด) — ไม่เรียก AI ไม่ใช้โควตา
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
const s = readFileSync(`${process.argv[2]}/results.json`, "utf8");
const b = gzipSync(s, { level: 9 }).toString("base64");
for (let i = 0; i < b.length; i += 8000) console.log(`@@${b.slice(i, i + 8000)}`);
