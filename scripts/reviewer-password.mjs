#!/usr/bin/env node
/**
 * #reviewer-login: สร้าง hash รหัสผ่านผู้ตรวจ Google Play บนเครื่อง Kelvin — รหัสไม่ออกจอ/ไม่ลง log/ไม่ลง repo
 *   node scripts/reviewer-password.mjs                 → สุ่มรหัส 20 ตัว เขียนลงไฟล์ reviewer-password.txt (chmod 600) + พิมพ์แค่ hash
 *   node scripts/reviewer-password.mjs --put           → เหมือนข้างบน + ส่ง hash เข้า Worker secret REVIEWER_PASSWORD_HASH (env production) ผ่าน stdin ของ wrangler
 *   node scripts/reviewer-password.mjs --ask [--put]   → พิมพ์รหัสเอง (ซ่อนตัวอักษร) แทนการสุ่ม
 * hash = PBKDF2-SHA256 100,000 รอบ (เพดาน Workers) · รูปเดียวกับ src/server/auth/reviewer-login.ts
 * หลังคัดรหัสไปใส่ Play Console แล้ว ลบไฟล์ reviewer-password.txt ทิ้ง (ไฟล์อยู่ใน .gitignore)
 */
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

export const ITER = 100_000;
const b64url = (b) => Buffer.from(b).toString("base64url");

export function hashPassword(password, salt = randomBytes(16), iter = ITER) {
  return `pbkdf2-sha256$${iter}$${b64url(salt)}$${b64url(pbkdf2Sync(password, salt, iter, 32, "sha256"))}`;
}

/** 20 ตัว ไม่มีตัวที่สับสน (0/O, 1/l/I) */
export function randomPassword(n = 20) {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const out = [];
  const bytes = randomBytes(n * 2);
  for (let i = 0; out.length < n; i++) if (bytes[i] < 256 - (256 % abc.length)) out.push(abc[bytes[i] % abc.length]);
  return out.join("");
}

function ask(q) {
  return new Promise((resolve) => {
    process.stdout.write(q);
    const stdin = process.stdin;
    stdin.setRawMode?.(true);
    stdin.resume();
    let s = "";
    stdin.on("data", (d) => {
      for (const ch of d.toString("utf8")) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode?.(false);
          stdin.pause();
          process.stdout.write("\n");
          return resolve(s);
        }
        if (ch === "\u0003") process.exit(130);
        if (ch === "\u007f") s = s.slice(0, -1);
        else s += ch;
      }
    });
  });
}

async function main() {
  const args = process.argv.slice(2);
  let pw;
  if (args.includes("--ask")) {
    pw = await ask("รหัสผ่านผู้ตรวจ (≥ 12 ตัว · ไม่แสดงบนจอ): ");
    if (pw.length < 12) {
      console.error("สั้นเกินไป (ต้อง ≥ 12 ตัว)");
      process.exit(1);
    }
    if ((await ask("พิมพ์ซ้ำ: ")) !== pw) {
      console.error("ไม่ตรงกัน");
      process.exit(1);
    }
  } else {
    pw = randomPassword();
    writeFileSync("reviewer-password.txt", pw + "\n", { mode: 0o600 });
    console.log("รหัสผ่านอยู่ในไฟล์ reviewer-password.txt (ไม่แสดงบนจอ) · คัดไปใส่ Play Console แล้วลบไฟล์");
  }
  const hash = hashPassword(pw);
  if (args.includes("--put")) {
    const r = spawnSync("npx", ["wrangler", "secret", "put", "REVIEWER_PASSWORD_HASH", "--env", "production"], { input: hash, stdio: ["pipe", "inherit", "inherit"] });
    if (r.status !== 0) {
      console.error("wrangler secret put ล้ม — ใส่ hash ด้านล่างเองที่ Cloudflare dashboard");
      console.log(hash);
      process.exit(1);
    }
    console.log("ตั้ง REVIEWER_PASSWORD_HASH บน Worker แล้ว ✅");
  } else {
    console.log("hash (ใส่เป็น Worker secret REVIEWER_PASSWORD_HASH):");
    console.log(hash);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) void main();
