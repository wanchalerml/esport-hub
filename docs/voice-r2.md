# R2 สำหรับไฟล์อัดเสียงผู้ช่วย AI (#arena-voice-r2-ok)

Kelvin 8 ธ.ค. 2569 14:42 อนุมัติทาง ก: ยกเว้น "ห้าม R2" **เฉพาะไฟล์อัดเสียงวัดคุณภาพผู้ช่วย AI** (D1/DO จำกัด 2 MB/ค่า + 10 GB/ฐาน · R2 ฟรี 10 GB/เดือน)

## สร้าง bucket (แผนทำใน Cloudflare dashboard → R2)

| | production | preview (ไม่บังคับ) |
| --- | --- | --- |
| ชื่อ bucket | `aaiixz-arena-voice` | `esport-hub-voice` |
| Location | Automatic + hint **Asia-Pacific (APAC)** | เหมือนกัน |
| Storage class | Standard | Standard |
| Public access | **ปิด** (ห้ามเปิด r2.dev / custom domain) | ปิด |
| CORS / lifecycle | ไม่ต้องตั้ง (Worker ลบตามอายุเอง) | — |

- binding ใน Worker = `VOICE_REC` — CI (`scripts/ci-wrangler-config.mjs`) ใส่ให้เองเมื่อเจอชื่อ bucket ข้างบน · ไม่ต้องแก้ wrangler.jsonc / ไม่มี secret ใหม่
- ไม่มี bucket = ฟีเจอร์ปิด (API ตอบ 503 `voice_rec_disabled`) ไม่ตกไปเก็บที่อื่น
- preview ใช้โควตาฟรี 10 GB ก้อนเดียวกับ production → สร้างเฉพาะถ้าจะทดสอบบน preview
- ห้ามตั้งชื่อ `aaiixz-arena-media` / `esport-hub-media` (ชื่อนั้น = เปิด R2 สำหรับรูปแนบทั้งเว็บ ยังไม่อนุมัติ)

## กติกา (โค้ด `src/server/services/voice-recordings.ts`)

- อัดได้เฉพาะคนที่แอดมินแอปเชิญ (`POST /api/voice-rec/invites` {user_id, retention_days, consent_version}) และผู้อัดกดยอมรับฉบับเดียวกัน (`POST /api/voice-rec/accept`) · ผู้ใหญ่เท่านั้น (<18 / ไทย <20 = ไม่ได้)
- อายุเก็บ = `retention_days` ที่ตกลงตอนเชิญ (1–365 วัน) → cron รายชั่วโมงลบไฟล์ใน R2 + แถวใน D1 · ผู้อัดลบเองได้ทุกเมื่อ · ถอนยินยอม (`POST /api/voice-rec/withdraw`) = ลบทุกไฟล์ทันที · ลบบัญชี = ลบไฟล์ใน R2 ก่อน
- อ่าน `GET /api/voice-rec/:id` ผ่าน Worker เท่านั้น: เจ้าของ หรือแอดมินแอป · `Cache-Control: private, no-store`
- ไฟล์: audio/webm|ogg|mp4|mpeg|wav|aac ≤ 10 MB · key `rec/<uuid>` (ไม่มี id/ชื่อผู้ใช้) · เพดานรวม `VOICE_REC_MAX_GB` ค่าเริ่ม 5 (สูงสุด 9) → เต็ม = 507
- ข้อความยินยอม + หน้าอัด = งาน voice-ai ถัดไป (ข้อความกฎหมายเป็นร่าง รอทนาย · ห้ามแก้ถ้อยคำเอง)

## ย้ายของเดิม

ไม่มีไฟล์อัดเก็บใน D1/DO มาก่อน (หน้าอัดแบบเชิญยังไม่ได้สร้าง · ชุดทดสอบเดิมใช้เสียงสังเคราะห์ + ข้อความเคสจริง ไม่มีไฟล์เสียงผู้ใช้) → ไม่มีอะไรต้องย้าย/ลบ
