#!/bin/bash
# เซิร์ฟเวอร์ทดสอบในเครื่อง (ฐานว่าง · ค่า dummy เดียวกับ playwright.config.ts · ไม่มี secret) + ใบรับรองทดสอบที่สร้างใหม่ทุกครั้ง
set -euo pipefail
T=${1:?โฟลเดอร์ใบรับรอง}; mkdir -p "$T"
openssl req -x509 -newkey rsa:2048 -nodes -days 7 -subj "/CN=proof-ca" -keyout "$T/ca.key" -out "$T/ca.pem" -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=localhost" -keyout "$T/key.pem" -out "$T/csr.pem" 2>/dev/null
printf 'subjectAltName=DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' > "$T/ext"
openssl x509 -req -in "$T/csr.pem" -CA "$T/ca.pem" -CAkey "$T/ca.key" -CAcreateserial -days 7 -extfile "$T/ext" -out "$T/cert.pem" 2>/dev/null
rm -rf .e2e && mkdir -p .e2e
node scripts/wrangler-local.mjs
export WRANGLER_SEND_METRICS=false
npx wrangler d1 migrations apply esport-hub --local --config wrangler.local.jsonc --persist-to .e2e/d1 > /dev/null
exec npx wrangler dev --config wrangler.local.jsonc --port 8790 --persist-to .e2e/d1 --local-protocol https --https-key-path "$T/key.pem" --https-cert-path "$T/cert.pem" \
  --var DEV_EMAIL_ECHO:1 --var AI_MOCK:1 --var SFU_MOCK:1 --var ROOT_API:0
