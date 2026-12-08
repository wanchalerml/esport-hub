// #arena-chat-same-origin: OpenNext วางไฟล์ public/ ไว้ที่รากของ assets แต่ basePath ของ Next = /chat
// → ย้ายไปไว้ใต้ /chat (app.aaiixz.com ส่งเฉพาะ /chat* มาที่ Worker นี้ · รากเป็นของ shell)
// sw.js คัดลอกไว้ที่รากด้วย: เครื่องที่ติดตั้ง SW เดิม (/sw.js scope /) อัปเดตเป็นตัวใหม่ได้โดยไม่เสียการสมัครแจ้งเตือน
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const A = ".open-next/assets";
const B = join(A, "chat");
mkdirSync(B, { recursive: true });
for (const name of readdirSync(A)) {
  if (name === "chat" || name === "_headers" || name === "_redirects") continue;
  const to = join(B, name);
  if (existsSync(to)) throw new Error(`assets-base: ${to} มีอยู่แล้ว (ชื่อชนกับ route ใต้ /chat)`);
  renameSync(join(A, name), to);
}
if (existsSync(join(B, "sw.js"))) cpSync(join(B, "sw.js"), join(A, "sw.js"));
// Service-Worker-Allowed: / → ลงทะเบียน /chat/sw.js ด้วย scope "/" บน arena.aaiixz.com (แทนที่ registration เดิมตัวเดียวกัน)
const sw = "  Cache-Control: no-cache, no-store, must-revalidate\n  Service-Worker-Allowed: /\n";
writeFileSync(join(A, "_headers"), `/chat/sw.js\n${sw}/sw.js\n${sw}`);
console.log("assets-base: public/ → /chat/");
