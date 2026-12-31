#!/usr/bin/env node
/**
 * #kool-fix-calls: คัดลอกข้อความ "สายเข้าไม่ดัง" จาก arena-superapp (public/_shell/help/calls/*.json) มาใช้กับ KOOL แบบไบต์ต่อไบต์
 *   node scripts/sync-call-help.mjs <โฟลเดอร์ arena-superapp> [ref=origin/main]
 * ห้ามแก้ไฟล์ใน src/server/ai/call-help/ ด้วยมือ: แก้ที่ต้นทางแล้วรันสคริปต์นี้ (test/call-help ตรวจว่า hash ตรงกับ source.json)
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const [repo, ref = "origin/main"] = process.argv.slice(2);
if (!repo) {
  console.error("ใช้: node scripts/sync-call-help.mjs <โฟลเดอร์ arena-superapp> [ref]");
  process.exit(1);
}
const DIR = "public/_shell/help/calls";
const OUT = new URL("../src/server/ai/call-help/", import.meta.url).pathname;
const git = (...a) => execFileSync("git", ["-C", repo, ...a], { maxBuffer: 1 << 24 });
const commit = git("rev-parse", ref).toString().trim();
const blobs = {};
for (const line of git("ls-tree", commit, `${DIR}/`).toString().trim().split("\n")) {
  const [, , sha, path] = line.split(/\s+/);
  const name = path.slice(DIR.length + 1);
  if (!name.endsWith(".json")) continue;
  writeFileSync(join(OUT, name), git("cat-file", "blob", sha));
  blobs[name] = sha;
}
const checked = JSON.parse(git("cat-file", "blob", blobs["index.json"]).toString()).checked;
writeFileSync(join(OUT, "source.json"), `${JSON.stringify({ repo: "arena-superapp", path: DIR, commit, checked, blobs }, null, 2)}\n`);
console.log(`คัดลอก ${Object.keys(blobs).length} ไฟล์ จาก ${commit.slice(0, 8)} (ตรวจล่าสุด ${checked})`);
