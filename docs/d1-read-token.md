# D1 read token (#d1-read-token)

workflow **D1 read** (`.github/workflows/d1-read.yml`) ให้ DEV/แผน query ตาราง D1 prod (`aaiixz-arena`) แบบ**อ่านอย่างเดียว** ไม่ต้องรอ log · ค่าใช้จ่าย $0 (GitHub runner ของ repo public ฟรี · D1 อ่านอยู่ในโควตาฟรี)

## ทำไมใช้สิทธิ์ Read ได้
OpenAPI ทางการของ Cloudflare (`cloudflare/api-schemas` › `openapi.json`) ระบุสิทธิ์ที่รับของ endpoint ที่ใช้:
- `GET /accounts/{account_id}/d1/database` (หา uuid จากชื่อ) — D1 Metadata Read / **D1 Read** / D1 Write
- `POST /accounts/{account_id}/d1/database/{database_id}/query` — **D1 Read** / D1 Write

ไม่ใช้ `wrangler d1 execute` (wrangler เรียก API อื่นเพิ่ม เช่นข้อมูลบัญชี/ผู้ใช้) → token ต้องการแค่ D1 Read

## Kelvin สร้าง token (ทำเองครั้งเดียว · ห้ามวางค่าในแชท)
1. dash.cloudflare.com › ไอคอนโปรไฟล์ขวาบน › **My Profile** › **API Tokens** › **Create Token**
2. เลื่อนลงล่าง › **Custom token** › **Get started**
3. Token name: `esport-hub D1 read`
4. Permissions: **Account** · **D1** · **Read** (บรรทัดเดียว · ไม่เพิ่มสิทธิ์อื่น)
5. Account Resources: **Include** · บัญชีที่มี `aaiixz-arena`
6. Client IP Address Filtering: เว้นว่าง (IP ของ GitHub runner เปลี่ยนทุกรอบ)
7. TTL: ตั้งวันหมดอายุได้ (แนะนำ ≤ 1 ปี แล้วจดวันไว้)
8. **Continue to summary** › ตรวจว่าเห็นแค่ `D1:Read` › **Create Token** › คัดค่า token (แสดงครั้งเดียว)
9. github.com/wanchalerml/esport-hub › **Settings** › **Secrets and variables** › **Actions** › **New repository secret**
   - Name: `CF_D1_READ_TOKEN`
   - Secret: วางค่าจากข้อ 8 › **Add secret**

`CLOUDFLARE_ACCOUNT_ID` มีอยู่แล้ว (ใช้ร่วมกับ deploy) · ไม่แตะ `CLOUDFLARE_API_TOKEN` ของ deploy

## ใช้งาน
ฐานที่อ่าน = ตัวเดียวกับที่เว็บจริงใช้ (กติกาเดียวกับ `scripts/ci-wrangler-config.mjs`: มี `<ชื่อ>-apac` ที่ย้ายเสร็จแล้ว = ตัวนั้น) · ชื่อฐานขึ้นใน Summary

Actions › **D1 read (อ่านอย่างเดียว)** › **Run workflow** › ใส่ SQL › ผลอยู่ใน Summary ของรอบ
- รับ: `SELECT …` / `WITH … SELECT …` / `PRAGMA table_info(ตาราง)` (และ PRAGMA อ่านอย่างเดียวอื่นในรายการ) · 1 คำสั่ง · ≤ 2000 ตัว
- ไม่รับ: `;` หลายคำสั่ง · คอมเมนต์ · INSERT/UPDATE/DELETE/DROP/ALTER/ATTACH/CREATE/REPLACE ฯลฯ (รวมฟังก์ชัน `replace()` — ตัดทิ้งทั้งคำ) · PRAGMA ที่มี `=`
- **repo public = log ใครก็เห็น**: ผลจากตารางผู้ใช้พิมพ์เฉพาะคอลัมน์สรุปที่เป็นตัวเลข (ชื่อ `n`, `count(*)`, `sum(…)`, `…_count` ฯลฯ) · ค่าอื่นแสดง `•` · ตารางโครงสร้าง (`sqlite_master`, `d1_migrations`, PRAGMA) แสดงหมด
- ตัวอย่าง: `SELECT status, count(*) AS n FROM support_threads GROUP BY status` → เห็นจำนวนต่อกลุ่ม (ชื่อกลุ่มซ่อน · อยากเห็นกลุ่มให้แยกเป็นหลายคำสั่งที่ WHERE ค่าคงที่)

## ถ้าต้องยกเลิก
ลบ token ที่ Cloudflare › API Tokens (มีผลทันที) และลบ secret `CF_D1_READ_TOKEN` ใน GitHub
