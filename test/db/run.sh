#!/usr/bin/env bash
# รัน migration ทั้งหมด + test/db/*.test.sql บน PostgreSQL 16 เปล่า (ไม่ใช้ Docker)
# ถ้ารันด้วย root จะสลับไปใช้ผู้ใช้ postgres อัตโนมัติ
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
DATA="$(mktemp -d)"
PORT="${PGPORT_TEST:-54329}"
SOCK="$DATA"
as_pg() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$DATA"
cleanup() { as_pg "$PGBIN/pg_ctl -D $DATA/db -m immediate stop" >/dev/null 2>&1 || true; rm -rf "$DATA"; }
trap cleanup EXIT
as_pg "$PGBIN/initdb -D $DATA/db -U postgres --auth=trust -E UTF8 --locale=C.UTF-8" >/dev/null
as_pg "$PGBIN/pg_ctl -D $DATA/db -o '-p $PORT -k $SOCK -c listen_addresses=' -l $DATA/log -w start" >/dev/null
PSQL=(psql -X -q -t -o /dev/null -v ON_ERROR_STOP=1 -h "$SOCK" -p "$PORT" -U postgres -d postgres)
"${PSQL[@]}" -f "$ROOT/test/db/supabase_stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "· migrate $(basename "$f")"
  "${PSQL[@]}" -f "$f"
done
fail=0
for t in "$ROOT"/test/db/*.test.sql; do
  echo "· test $(basename "$t")"
  if ! "${PSQL[@]}" -f "$t"; then fail=1; fi
done
[ $fail = 0 ] && echo "ALL DB TESTS PASSED" || { echo "DB TESTS FAILED"; exit 1; }
