// สร้าง wrangler.local.jsonc สำหรับ wrangler dev ในเครื่อง/E2E (#esport-translate)
// ตัด binding "ai" ออก: Workers AI ในโหมด dev ต้องต่อ remote + CLOUDFLARE_API_TOKEN → ใช้ AI_MOCK=1 แทน
import { readFileSync, writeFileSync } from "node:fs";
const src = readFileSync("wrangler.jsonc", "utf8");
const out = src.split("\n").filter((l) => !/"ai":\s*\{\s*"binding":\s*"AI"\s*\}/.test(l)).join("\n");
writeFileSync("wrangler.local.jsonc", `// สร้างโดย scripts/wrangler-local.mjs — ห้ามแก้เอง\n${out}`);
console.log("wrangler.local.jsonc ✓ (ไม่มี ai binding)");
