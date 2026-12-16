#!/usr/bin/env bash
# เทสต์ scripts/deploy-summary.sh ด้วย gh ปลอม (ไม่เรียก GitHub จริง) · รันใน CI job check
set -uo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/gh" <<'EOF'
#!/usr/bin/env bash
# บันทึก argv + stdin · FAKE_GH_FAIL=1 = ล้ม
{ printf '%s\n' "$*"; [ "$*" != "${*%check-runs*}" ] && cat; echo "---"; } >> "$FAKE_GH_LOG"
[ "${FAKE_GH_FAIL:-0}" = 1 ] && exit 1
exit 0
EOF
chmod +x "$tmp/gh"
mkdir -p "$tmp/sum"
printf '### D1 migrations\n- d1_migrations ล่าสุด = 0051 ✅\n' > "$tmp/sum/step_summary_a"
printf '### Smoke\n- /chat/terms → 200 ✅\n' > "$tmp/sum/step_summary_b"
: > "$tmp/sum/step_summary_c"
fails=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1"; fails=$((fails + 1)); }
run() { : > "$tmp/log"; env GH="$tmp/gh" FAKE_GH_LOG="$tmp/log" GITHUB_REPOSITORY=o/r SHA=abc123 RUN_URL=https://x/run GITHUB_STEP_SUMMARY="$tmp/sum/step_summary_c" "$@" bash scripts/deploy-summary.sh > "$tmp/out" 2>&1; echo $?; }

c=$(run JOB_STATUS=success DS_D1=0051_support_thai_midnight.sql DS_LAST=0051_support_thai_midnight.sql DS_VER=5bd9060e-1111-2222-3333-444455556666 DS_RB=aacf1de3-aaaa-bbbb-cccc-ddddeeeeffff DS_PLAY=3/3)
[ "$c" = 0 ] && ok "ผ่าน = exit 0" || bad "exit $c"
grep -q "statuses/abc123 -f state=success -f context=deploy-summary -f description=✅ d1=0051 ✅ · ver 5bd9060e · rb aacf1de3 · play 3/3 200" "$tmp/log" && ok "status success + description ตามรูป" || { bad "description"; cat "$tmp/log"; }
grep -q '"name":"deploy-summary"' "$tmp/log" && grep -q '"conclusion":"success"' "$tmp/log" && grep -q 'd1_migrations ล่าสุด = 0051' "$tmp/log" && grep -q '/chat/terms' "$tmp/log" && ok "check-run มี Step Summary ทุกขั้น" || { bad "check-run"; cat "$tmp/log"; }

c=$(run JOB_STATUS=failure DS_D1=0050_call_mb_stats.sql DS_LAST=0051_support_thai_midnight.sql)
grep -q "state=failure" "$tmp/log" && grep -q "d1=0050 ❌ · ver ? · rb ? · play ? 200" "$tmp/log" && grep -q '"conclusion":"failure"' "$tmp/log" && [ "$c" = 0 ] && ok "แดง = failure + ค่าที่ไม่มีเป็น ?" || { bad "failure"; cat "$tmp/log"; }

c=$(run JOB_STATUS=success FAKE_GH_FAIL=1)
[ "$c" = 0 ] && grep -q "เขียน commit status ไม่ได้" "$tmp/out" && grep -q "เขียน check-run ไม่ได้" "$tmp/out" && ok "gh ล้ม = ⚠️ แต่ exit 0" || { bad "gh fail exit $c"; cat "$tmp/out"; }

c=$(run JOB_STATUS=success DS_VER='x$(id)`whoami`;rm -rf /' DS_D1="$(printf 'a%.0s' $(seq 1 300))")
d=$(grep -o 'description=[^\n]*' "$tmp/log" | head -1 | sed 's/ -f target_url.*//; s/^description=//')
n=$(printf '%s' "$d" | LC_ALL=C.UTF-8 wc -m)
[ "$n" -le 140 ] && ! grep -q '\$(\|`' "$tmp/log" && ok "description ≤ 140 ตัว ($n) · ตัดอักขระแปลก" || { bad "ยาว $n / ไม่ได้ล้าง"; cat "$tmp/log"; }

[ "$fails" = 0 ] && echo "deploy-summary: ผ่านทั้งหมด" || { echo "deploy-summary: ล้ม $fails"; exit 1; }
