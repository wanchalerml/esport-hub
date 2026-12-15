#!/usr/bin/env bash
# smoke production (ใช้ทั้งหลัง deploy และหลัง rollback) · เขียนผลลง $GITHUB_STEP_SUMMARY ถ้ามี
# แดง (exit ≠ 0) เมื่อ: ล็อกอินทดสอบไม่ใช่ 404 · ข้อความเสียงไม่ผ่าน (เหมือนเดิม) · หน้า /chat/* 4xx/5xx = ⚠️ ในสรุป (ไม่แดง เหมือนเดิม)
set -uo pipefail
BASE="${1:-https://arena.aaiixz.com}"
SUM="${GITHUB_STEP_SUMMARY:-/dev/null}"
fail=0
say() { echo "$1" | tee -a "$SUM"; }

say "### ล็อกอินทดสอบต้องปิด (#preview-test-account)"
for spec in "GET /chat/preview-login" "GET /chat/api/auth/preview-login" "POST /chat/api/auth/preview-login"; do
  m=${spec%% *}; p=${spec#* }
  r=$(curl -s -o /dev/null -w "%{http_code}" --max-time 20 -X "$m" -H "Origin: $BASE" -H "Content-Type: application/json" $([ "$m" = POST ] && echo --data '{"email":"arena-tester-a@preview.invalid","secret":"x"}') "$BASE$p" || echo ERR)
  if [ "$r" = 404 ]; then say "- $spec → 404 ✅"; else say "- $spec → $r ❌ ต้องเป็น 404"; fail=1; fi
done

say "### Smoke $BASE"
for p in / /login /privacy /terms /guidelines /waitlist /api/zones /api/auth/session /home /friends /friends/add /settings /sw.js; do
  r=$(curl -s -o /dev/null -w "%{http_code} %{redirect_url}" --max-time 20 "$BASE$p" || echo ERR)
  say "- $p → $r"
done
for p in /chat/login /chat/privacy /chat/terms /chat/guidelines /chat/home /chat/friends /chat/friends/add /chat/settings /chat/share /chat/sw.js /chat/manifest.webmanifest /chat/api/zones /chat/api/auth/session /chat/api/push/key; do
  r=$(curl -s -o /dev/null -w "%{http_code}" --max-time 20 "$BASE$p" || echo ERR)
  case "$r" in 2*|3*) say "- $p → $r";; *) say "- $p → $r ⚠️";; esac
done

# #play-account-pages (Kelvin 15 ธ.ค.): หน้าที่ Google Play ลิงก์ไป ต้องตอบ 200 ทุก deploy (ไม่ใช่ 200 = แดง)
say "### หน้าสำหรับ Google Play (ต้อง 200)"
play=0
for p in /chat/account/delete /chat/privacy /chat/terms; do
  r=$(curl -s -o /dev/null -w "%{http_code}" --max-time 20 "$BASE$p" || echo ERR)
  if [ "$r" = 200 ]; then say "- $p → 200 ✅"; play=$((play + 1)); else say "- $p → $r ❌ ต้องเป็น 200"; fail=1; fi
done
echo "DS_PLAY=$play/3" >> "${GITHUB_ENV:-/dev/null}" # #deploy-summary-api

say "### Smoke ข้อความเสียง"
bash "$(dirname "$0")/smoke-voice.sh" "$BASE" | tee -a "$SUM" || fail=1
exit $fail
