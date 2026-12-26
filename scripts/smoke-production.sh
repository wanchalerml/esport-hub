#!/usr/bin/env bash
# smoke production (ใช้ทั้งหลัง deploy และหลัง rollback) · เขียนผลลง $GITHUB_STEP_SUMMARY ถ้ามี
# แดง (exit ≠ 0) เมื่อ: ล็อกอินทดสอบไม่ใช่ 404 · ข้อความเสียงไม่ผ่าน (เหมือนเดิม) · หน้า /chat/* 4xx/5xx = ⚠️ ในสรุป (ไม่แดง เหมือนเดิม)
#   · HSTS/X-Frame-Options หาย (#smoke-hsts) — หลัง rollback (SMOKE_MODE=rollback) หมวดนี้เตือนอย่างเดียว (รุ่นก่อน #177 ไม่มี header)
#   · /chat/home ที่มี cookie หมดอายุ (ปลอม) ไม่ใช่ 200 + meta เด้งไป login (#smoke-expired-cookie) — หลัง rollback เตือนอย่างเดียว
#   · /chat/home ไม่มี cookie ไม่ใช่ 307 ไป login (#login-307-guard) — หลัง rollback เตือนอย่างเดียว (รุ่นก่อน #180 ตอบ 200)
#   · http:// ไม่เด้งไป https (#smoke-http) — แดงทั้งหลัง deploy และหลัง rollback (การเด้งอยู่ที่ Cloudflare ไม่ขึ้นกับรุ่นโค้ด)
# APP_BASE = โดเมนแอป (route /chat* เดียวกัน) · ค่าเริ่ม https://app.aaiixz.com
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

# #smoke-expired-cookie (แผน v48): คนที่ session หมดแต่ cookie ยังอยู่ → /chat/home ต้องตอบ 200 + แท็ก <meta id="__next-page-redirect" … url=/chat/login…>
# (แท็กนี้คือสิ่งที่ sw.js ใช้ล้าง cache ผู้ใช้ · #sw-expired-wipe) · cookie ปลอมค่าคงที่ ไม่ใช่ session จริง/secret · ไม่ตาม redirect
# ไม่พิมพ์เนื้อหน้า (บอกแค่สถานะ/มีแท็กไหม/ปลายทาง path) · หลัง rollback (SMOKE_MODE=rollback) เตือนอย่างเดียว
FAKE_SID="smoke-expired-cookie-fake-not-a-session"
say "### cookie หมดอายุ → หน้าเด้งไป login ที่ SW จับได้ (#smoke-expired-cookie)$([ "${SMOKE_MODE:-}" = rollback ] && echo " · หลัง rollback = เตือนอย่างเดียว")"
xc_hdr=$(mktemp); xc_body=$(mktemp)
xc_code=$(curl -s -o "$xc_body" -D "$xc_hdr" -w "%{http_code}" --max-time 20 -H "Cookie: __Host-eh_sid=$FAKE_SID" "$BASE/chat/home" || true)
case "$xc_code" in ""|000) xc_code=ERR;; esac
xc_tag=$(grep -o '<meta[^>]*[[:space:]]id="__next-page-redirect"[^>]*>' "$xc_body" | head -1)
xc_to=$(printf '%s' "$xc_tag" | sed -n 's/.*content="[^"]*url=\([^"?]*\).*/\1/p')
xc_loc=$(tr -d '\r' < "$xc_hdr" | grep -i '^location:' | head -1 | cut -d: -f2- | sed 's/^ *//; s/?.*//')
rm -f "$xc_hdr" "$xc_body"
if [ "$xc_code" = 200 ] && [ "$xc_to" = /chat/login ]; then say "- $BASE/chat/home (cookie ปลอม) → 200 + meta ไป /chat/login ✅"
else
  if [ "$xc_code" = 200 ] && [ -z "$xc_tag" ]; then xc_why="200 แต่ไม่มีแท็ก meta id=\"__next-page-redirect\" (SW จะไม่ล้าง cache)"
  elif [ "$xc_code" = 200 ]; then xc_why="200 + meta แต่ปลายทาง '${xc_to:-อ่านไม่ได้}' ไม่ใช่ /chat/login"
  else xc_why="สถานะ ${xc_code:-ERR}${xc_loc:+ location $xc_loc}"; fi
  say "- $BASE/chat/home (cookie ปลอม) → ❌ $xc_why · ต้องเป็น 200 + meta ไป /chat/login"
  if [ "${SMOKE_MODE:-}" = rollback ]; then say "- ⚠️ หลัง rollback: เตือนอย่างเดียว ไม่แดง"; else fail=1; fi
fi

# #login-307-guard (#180): /chat/home ไม่มี cookie = 307 ไป /chat/login?next=%2Fhome ก่อน stream · ไม่ตาม redirect
# หลัง rollback (SMOKE_MODE=rollback) เตือนอย่างเดียว (รุ่นก่อน #180 ตอบ 200 + meta เด้ง)
say "### หน้าแอปไม่มี cookie = 307 ไป login (#login-307-guard)$([ "${SMOKE_MODE:-}" = rollback ] && echo " · หลัง rollback = เตือนอย่างเดียว")"
h=$(curl -s -o /dev/null -D - --max-time 20 "$BASE/chat/home" | tr -d '\r' || true)
code=$(echo "$h" | awk 'NR==1{print $2}')
loc=$(echo "$h" | grep -i '^location:' | head -1 | cut -d: -f2- | sed 's/^ *//')
case "$loc" in "/chat/login?next=%2Fhome"|"$BASE/chat/login?next=%2Fhome") ok_loc=1;; *) ok_loc=0;; esac
if [ "$code" = 307 ] && [ "$ok_loc" = 1 ]; then say "- $BASE/chat/home → 307 $loc ✅"
else
  say "- $BASE/chat/home → ${code:-ERR} ${loc:-(ไม่มี location)} ❌ ต้องเป็น 307 ไป /chat/login?next=%2Fhome"
  if [ "${SMOKE_MODE:-}" = rollback ]; then say "- ⚠️ หลัง rollback: รุ่นก่อน #180 ยังไม่ตอบ 307 → เตือนอย่างเดียว ไม่แดง"; else fail=1; fi
fi

# #smoke-hsts (Kelvin ac5 25 ธ.ค.): #177 ใส่ HSTS 1 วัน → ห้ามหลุดหาย · ใช้ GET (HEAD ตอบ 404) · ไม่ตามredirect (ดู header ของ 308 เอง)
APP_BASE="${APP_BASE:-https://app.aaiixz.com}"
say "### HSTS + X-Frame-Options (#smoke-hsts)$([ "${SMOKE_MODE:-}" = rollback ] && echo " · หลัง rollback = เตือนอย่างเดียว")"
hsts_bad=0
for url in "$BASE/" "$BASE/chat" "$BASE/chat/home" "$BASE/chat/api/zones" "$APP_BASE/chat/home"; do
  h=$(curl -s -o /dev/null -D - --max-time 20 "$url" | tr -d '\r' || true)
  code=$(echo "$h" | awk 'NR==1{print $2}')
  sts=$(echo "$h" | grep -i '^strict-transport-security:' | head -1 | cut -d: -f2- | sed 's/^ *//')
  xfo=$(echo "$h" | grep -i '^x-frame-options:' | head -1 | cut -d: -f2- | sed 's/^ *//')
  why=""
  [ "$sts" = "max-age=86400" ] || why="$why HSTS='${sts:-ไม่มี}' ต้องเป็น max-age=86400 พอดี (ไม่มี includeSubDomains/preload)"
  [ "$xfo" = "DENY" ] || why="$why X-Frame-Options='${xfo:-ไม่มี}' ต้องเป็น DENY"
  if [ "$url" = "$BASE/" ] && [ "$code" != 308 ]; then why="$why สถานะ ${code:-ERR} ต้องเป็น 308"; fi
  if [ -z "$why" ]; then say "- $url → ${code} ✅"; else say "- $url → ${code:-ERR} ❌$why"; hsts_bad=1; fi
done
if [ "$hsts_bad" = 1 ]; then
  if [ "${SMOKE_MODE:-}" = rollback ]; then say "- ⚠️ หลัง rollback: header ไม่ครบ (รุ่นก่อน #177 ไม่มี HSTS) → เตือนอย่างเดียว ไม่แดง"; else fail=1; fi
fi

# #smoke-http (Kelvin ac5 25 ธ.ค.): http:// ต้องเด้งไป https (Cloudflare Always Use HTTPS) · ไม่ตาม redirect · ไม่มีโหมดเตือน (rollback ก็แดง)
HTTP_URL="${HTTP_URL:-http://arena.aaiixz.com/chat/home}"
HTTPS_PREFIX="${HTTPS_PREFIX:-https://arena.aaiixz.com/}"
say "### http → https (#smoke-http)"
h=$(curl -s -o /dev/null -D - --max-time 20 "$HTTP_URL" | tr -d '\r' || true)
code=$(echo "$h" | awk 'NR==1{print $2}')
loc=$(echo "$h" | grep -i '^location:' | head -1 | cut -d: -f2- | sed 's/^ *//')
case "$code" in 301|308) ok_code=1;; *) ok_code=0;; esac
if [ "$ok_code" = 1 ] && [ "${loc#"$HTTPS_PREFIX"}" != "$loc" ]; then say "- $HTTP_URL → $code $loc ✅"
else say "- $HTTP_URL → ${code:-ERR} ${loc:-(ไม่มี location)} ❌ ต้องเป็น 301/308 ไป ${HTTPS_PREFIX}…"; fail=1; fi

say "### Smoke ข้อความเสียง"
bash "$(dirname "$0")/smoke-voice.sh" "$BASE" | tee -a "$SUM" || fail=1
exit $fail
