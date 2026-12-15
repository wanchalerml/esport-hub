#!/usr/bin/env bash
# เทสต์ scripts/d1-migrate.sh ด้วย wrangler ปลอม (ไม่แตะ Cloudflare) · รันใน CI (job check) และในเครื่อง: bash scripts/d1-migrate.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
mkdir -p "$tmp/mig"
touch "$tmp/mig/0050_a.sql" "$tmp/mig/0051_b.sql"
cat > "$tmp/wrangler" <<'W'
#!/usr/bin/env bash
if [ "$2" = "migrations" ]; then
  case "$FAKE_APPLY" in
    new) printf 'Migrations to be applied:\n│ 0051_b.sql │\n│ 0051_b.sql │ ✅       │\n' ;;
    none) printf '✅ No migrations to apply!\n' ;;
    fail) echo "✘ [ERROR] boom"; exit 1 ;;
  esac
else
  [ "$FAKE_DB" = "error" ] && exit 1
  printf '[{"results":[{"name":"%s"}],"success":true}]\n' "$FAKE_DB"
fi
W
chmod +x "$tmp/wrangler"
fails=0
check() { # ชื่อ · ผลที่คาด (0/1) · FAKE_APPLY · FAKE_DB
  WRANGLER="$tmp/wrangler" MIG_DIR="$tmp/mig" GITHUB_STEP_SUMMARY="$tmp/sum" FAKE_APPLY=$3 FAKE_DB=$4 bash "$here/d1-migrate.sh" >"$tmp/log" 2>&1
  got=$?; [ "$got" -ne 0 ] && got=1
  if [ "$got" = "$2" ]; then echo "ok   $1"; else echo "FAIL $1 (exit $got คาด $2)"; cat "$tmp/log"; fails=$((fails+1)); fi
}
check "มี migration ใหม่ + DB ล่าสุดตรง = ผ่าน" 0 new 0051_b.sql
check "No migrations to apply + DB ล่าสุดตรง = ผ่าน" 0 none 0051_b.sql
check "No migrations to apply + DB ล่าสุดไม่ตรง = แดง" 1 none 0050_a.sql
check "อ่าน d1_migrations ไม่ได้ = แดง" 1 none error
check "wrangler apply ล้ม = แดง" 1 fail 0051_b.sql
grep -q "ไม่มี migration ใหม่ (ล่าสุดใน repo: 0051_b.sql)" "$tmp/sum" || { echo "FAIL summary ไม่มีบรรทัดไม่มี migration ใหม่"; fails=$((fails+1)); }
rm -rf "$tmp"
[ "$fails" -eq 0 ] && echo "d1-migrate: ผ่านทั้งหมด" || { echo "d1-migrate: ไม่ผ่าน $fails ข้อ"; exit 1; }
