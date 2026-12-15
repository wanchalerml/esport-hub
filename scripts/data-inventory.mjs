#!/usr/bin/env node
/**
 * #data-inventory: สร้าง src/server/data-inventory.gen.ts จาก migrations/*.sql (โครงสร้างอย่างเดียว ไม่มีข้อมูลผู้ใช้ · ไม่แตะ D1)
 *   pnpm data:inventory   (ต้องรันหลังเพิ่ม migration — test ตรวจว่าตรงกัน)
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseMigrations } from "../src/server/data-inventory.ts";

const dir = new URL("../migrations/", import.meta.url);
const files = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".sql")).map((f) => [f, readFileSync(new URL(f, dir), "utf8")]));
const inv = parseMigrations(files);
const out = `// สร้างด้วย scripts/data-inventory.mjs (pnpm data:inventory) — ห้ามแก้มือ · test/data-inventory.test.ts ตรวจว่าตรงกับ migrations\nimport type { InventoryTable } from "./data-inventory";\n\nexport const DATA_INVENTORY: InventoryTable[] = ${JSON.stringify(inv, null, 2)};\n`;
writeFileSync(new URL("../src/server/data-inventory.gen.ts", import.meta.url), out);
console.log(`data-inventory: ${inv.length} ตาราง`);
