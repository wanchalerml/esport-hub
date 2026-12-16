#!/usr/bin/env bash
# #deploy-mig-assert-fix (เลขา v141 15 ธ.ค. 23:1x): ขั้น "D1 migrations" ของ deploy-production
# 1) apply migrations (wrangler ล้ม = แดง) · ชื่อที่ apply รอบนี้ลง Summary
# 2) "No migrations to apply" = ผ่าน (เดิม grep ไม่เจอชื่อ + pipefail + bash -e = exit 1 → deploy ข้ามทั้งหมด · run 49586161400)
# 3) อ่านอย่างเดียว: d1_migrations ล่าสุดใน DB ต้องตรงไฟล์ล่าสุดใน migrations/ (ไม่ตรง/อ่านไม่ได้ = แดง ก่อน deploy)
# WRANGLER (ค่าเริ่ม "npx wrangler") · D1_ENV (ค่าเริ่ม production) · MIG_DIR (ค่าเริ่ม migrations) — เทสต์ใช้ตัวปลอมแทน
set -euo pipefail
WRANGLER=${WRANGLER:-npx wrangler}
D1_ENV=${D1_ENV:-production}
MIG_DIR=${MIG_DIR:-migrations}
SUMMARY=${GITHUB_STEP_SUMMARY:-/dev/null}
out=$(mktemp)
$WRANGLER d1 migrations apply DB --remote --env "$D1_ENV" 2>&1 | tee "$out"
applied=$(grep -oE '[0-9]{4}_[A-Za-z0-9_]+\.sql[^│]*│ *✅' "$out" | grep -oE '[0-9]{4}_[A-Za-z0-9_]+\.sql' | sort -u | tr '\n' ' ' || true)
last=$(ls "$MIG_DIR"/*.sql | tail -1 | xargs basename)
echo "### D1 migrations" >> "$SUMMARY"
if [ -n "$applied" ]; then echo "- apply รอบนี้: $applied✅" | tee -a "$SUMMARY"
elif grep -q "No migrations to apply" "$out"; then echo "- ไม่มี migration ใหม่ (ล่าสุดใน repo: $last)" | tee -a "$SUMMARY"
else echo "- ไม่พบผล apply ที่รู้จัก — ตรวจจาก d1_migrations ต่อ" | tee -a "$SUMMARY"; fi
got=$($WRANGLER d1 execute DB --remote --env "$D1_ENV" --json --command "SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1" 2>/dev/null | jq -r 'if type == "array" then .[0] else . end | .results[0].name // empty' 2>/dev/null || true)
# #deploy-summary-api: ส่งต่อให้ขั้นสรุป (commit status / check-run)
printf 'DS_D1=%s\nDS_LAST=%s\n' "$got" "$last" >> "${GITHUB_ENV:-/dev/null}"
if [ "$got" = "$last" ]; then echo "- d1_migrations ล่าสุด = $got ✅" | tee -a "$SUMMARY"
else echo "- d1_migrations ล่าสุด = ${got:-อ่านไม่ได้} ❌ ไฟล์ล่าสุด $last" | tee -a "$SUMMARY"; exit 1; fi
