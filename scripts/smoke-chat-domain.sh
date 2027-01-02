#!/usr/bin/env bash
# #chat-domain (issue 283): smoke หลัง deploy ของสองที่อยู่ arena + chat · ข้อไหนไม่ผ่าน = แดง · ไม่ล็อกอิน ไม่เขียนข้อมูล
# assetlinks สองโดเมน = 200 application/json ไม่ redirect เนื้อหาตรงกับ app · เขียนข้ามโดเมน = 403 ทั้งสองทาง · ล็อกอินที่ chat ส่งกลับ chat
set -uo pipefail
ARENA="${ARENA_BASE:-https://arena.aaiixz.com}"
CHAT="${CHAT_BASE:-https://chat.aaiixz.com}"
APP="${APP_BASE:-https://app.aaiixz.com}"
WAIT="${CHAT_WAIT:-30}" # × 10 วิ · โดเมนใหม่ครั้งแรกรอใบรับรอง HTTPS
SUM="${GITHUB_STEP_SUMMARY:-/dev/null}"
fail=0
say() { echo "$1" | tee -a "$SUM"; }
bad() { say "- $1 ❌ $2"; fail=1; }
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

say "### สองที่อยู่ของแชท (#chat-domain)"
i=0
until [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$CHAT/chat/login")" = 200 ]; do
  i=$((i + 1)); [ "$i" -ge "$WAIT" ] && { bad "$CHAT/chat/login" "ยังไม่ตอบ 200"; exit 1; }; sleep "${CHAT_WAIT_S:-10}"
done
say "- $CHAT เปิดได้ ✅"

norm() { jq -S -c '[.[] | {p: .target.package_name, f: (.target.sha256_cert_fingerprints | sort)}]' "$1" 2>/dev/null; }
curl -s --max-time 20 -o "$tmp/app" "$APP/.well-known/assetlinks.json"; want=$(norm "$tmp/app")
for b in "$ARENA" "$CHAT"; do
  r=$(curl -s --max-time 20 -o "$tmp/a" -w '%{http_code} %{content_type}' "$b/.well-known/assetlinks.json")
  if [ "${r%%;*}" = "200 application/json" ] && [ -n "$want" ] && [ "$(norm "$tmp/a")" = "$want" ]; then say "- $b assetlinks → 200 ตรงกับ app ✅"
  else bad "$b assetlinks" "ได้ '$r' หรือลายนิ้วมือไม่ตรงกับ $APP"; fi
done

# POST ไม่มี session: origin ผิด = 403 csrf_origin (ตัดก่อนถึงงานจริง)
for p in "$ARENA $CHAT" "$CHAT $ARENA"; do
  from=${p% *}; to=${p#* }
  r=$(curl -s --max-time 20 -X POST -H "Origin: $from" -H "Content-Type: application/json" --data '{}' "$to/chat/api/auth/email" -w ' %{http_code}')
  case "$r" in *csrf_origin*" 403") say "- เขียนจาก $from ไป $to → 403 ✅";; *) bad "เขียนจาก $from ไป $to" "ต้องเป็น 403 csrf_origin · ได้ ${r##* }";; esac
done

loc() { curl -s -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 20 "$1"; }
r=$(loc "$CHAT/chat/api/auth/sso/start")
enc=$(printf '%s' "$CHAT/api/auth/sso/callback" | jq -sRr @uri)
case "$r" in
  "302 $APP/_shell/sso?"*"return_to=$enc"*)
    r2=$(loc "${r#302 }")
    case "$r2" in
      "302 $APP/me?"*"sso_to=chat-site"*|"302 $CHAT/api/auth/sso/callback?"*) say "- ล็อกอินที่ chat → app รับและจำทางกลับ chat ✅";;
      *) bad "ล็อกอินที่ chat" "app ตอบ ${r2%% *} (1ก ยังไม่ขึ้นหรือถูกย้อน)";;
    esac;;
  *) bad "ล็อกอินที่ chat" "ไม่ส่งทางกลับของ chat (ได้ ${r%% *})";;
esac
r=$(loc "$ARENA/chat/api/auth/sso/start")
case "$r" in "302 $APP/_shell/sso?"*) case "$r" in *return_to=*) bad "ล็อกอินที่ arena" "ต้องไม่มี return_to";; *) say "- ล็อกอินที่ arena เหมือนเดิม ✅";; esac;; *) bad "ล็อกอินที่ arena" "ได้ ${r%% *}";; esac
exit $fail
