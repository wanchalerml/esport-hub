#!/usr/bin/env bash
# #voice-smoke: ส่งไฟล์เสียงตัวอย่าง (อัดจริง 3 วิ) เข้าตัวตรวจข้อความเสียงของเว็บที่ deploy แล้ว
# ใช้: scripts/smoke-voice.sh https://arena.aaiixz.com   (ไม่ผ่านข้อไหน = exit 1 → workflow แดง)
set -uo pipefail
BASE="${1:?base url}"
DIR="$(cd "$(dirname "$0")/../e2e/fixtures/voice" && pwd)"
fail=0
# ไฟล์ : ชนิดที่ต้องได้ (415 = ต้องถูกปัด)
for pair in "chrome-opus.webm:webm" "chrome.m4a:m4a" "aac.m4a:m4a" "opus.ogg:ogg" "video-not-voice.mp4:415"; do
  f="${pair%%:*}"; want="${pair##*:}"
  out=$(curl -s --max-time 20 -X POST -H "Origin: $BASE" -H "Content-Type: application/octet-stream" --data-binary "@$DIR/$f" -w ' %{http_code}' "$BASE/chat/api/health/voice" || echo "ERR 000")
  code="${out##* }"; body="${out% *}"
  if [ "$want" = "415" ]; then ok=$([ "$code" = "415" ] && echo 1 || echo 0)
  else ok=$([ "$code" = "200" ] && printf '%s' "$body" | grep -q "\"ext\":\"$want\"" && echo 1 || echo 0); fi
  if [ "$ok" = 1 ]; then echo "- เสียง $f → $code ✅"; else echo "- เสียง $f → $code $body ⚠️ (ต้องได้ $want)"; fail=1; fi
done
exit $fail
