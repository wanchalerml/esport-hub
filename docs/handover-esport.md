# Handover — Esport Hub

## สถานะ (30 พ.ย. 2569 · #esport-p01)
### เฟส 0 — ตั้งระบบ (เป้า 7 ธ.ค. 2569)
| ข้อ | งาน | สถานะ |
| --- | --- | --- |
| 1 | Next.js App Router + TS + PWA (manifest, service worker, ไอคอน) + ไทย/อังกฤษ (cookie `lang`) | ✅ โค้ดเสร็จ build ผ่าน |
| 1 | Netlify preview | ⏳ สร้างโปรเจกต์ `esport-hub-preview` (ทีม Free) แล้ว ยังไม่ได้ deploy — ดู "ค้าง" |
| 2 | Supabase project ใหม่ (ฟรี) | ⛔ หยุดตามคำสั่ง: org เดียวที่มี (`Bisedd (HASHBX)`) เป็นแพ็กเกจ **Pro** → โปรเจกต์ที่ 3 คิดค่า compute เพิ่ม |
| 3 | Auth Google + Discord + อีเมล (magic link) | ✅ โค้ดฝั่งเว็บเสร็จ · ⏳ ต้องเปิด provider ใน Supabase หลังมีโปรเจกต์ |
| 4 | ตาราง + RLS ทุกตาราง | ✅ `supabase/migrations/…0001_init.sql` + `…0002_realtime.sql` · test 56 ข้อผ่าน |

### ตารางที่มี
ตามแผน: profiles, servers, channels, members, roles, invites, messages, dm_threads, sticker_packs, stickers, reports, blocks
เพิ่มเพราะจำเป็น: `country_zones` (รายชื่อโซน), `dm_members` (สมาชิก DM/กลุ่ม DM), `read_states` (ยังไม่อ่าน), `app_admins` (แอดมินคิวรีวิว)

### RPC (เรียกจากเว็บ)
`get_my_profile` · `complete_onboarding` · `create_server` · `join_server(code)` · `join_discoverable_server` · `leave_server` · `set_member_role` · `kick_member` · `start_dm` · `create_group_dm` · `delete_message` (soft) · `mark_read` · `submit_report` (เก็บ snapshot) · `review_report` (app_admins เท่านั้น)

### Realtime (เตรียมไว้สำหรับเฟส 1)
topic private `channel:<uuid>` / `dm:<uuid>` · trigger `messages_broadcast` ส่ง event `message` ทุก insert/update · policy บน `realtime.messages` ให้เฉพาะสมาชิก subscribe/ส่ง typing + presence

## ตัดสินใจแทน (ให้ Kelvin ตรวจย้อนหลัง)
- สร้าง repo `wanchalerml/esport-hub` (private) เอง เพราะยังไม่มี
- ตั้งชื่อโปรเจกต์ Netlify `esport-hub-preview` · Netlify ตั้งให้ต้องล็อกอินทีมก่อนดู preview (ค่าเริ่มต้น) — คงไว้
- teen-by-default: **ทุกบัญชี** ปิด DM คนแปลกหน้าตั้งแต่แรก · ผู้ใหญ่เปิดเองได้ · teen เปิดไม่ได้ และ teen ทักผู้ใหญ่แปลกหน้าไม่ได้ · DM ได้เมื่ออยู่เซิร์ฟเวอร์เดียวกัน
- วันเกิดตั้งได้ครั้งเดียว (กันเด็กแก้อายุ) · คนอื่นมองไม่เห็น
- กลุ่ม DM สูงสุด 10 คน · ลบข้อความ = soft delete (เก็บไว้ให้คิวรีวิว)

## รอ Kelvin (เงิน/กฎหมาย)
- **Supabase ฟรี**: สร้าง organization ใหม่แบบ Free (เช่น "Esport Hub") ใน dashboard → แจ้ง DEV ให้สร้างโปรเจกต์ใน org นั้น (ราคา $0) · หรือ Kelvin ตัดสินว่าจะใช้ org Pro เดิม (เสียเงินเพิ่ม)
- **อายุขั้นต่ำ**: ตอนนี้ตั้ง 13 ปี (มาตรฐานแพลตฟอร์มทั่วไป) — เป็นเรื่องกฎหมาย/PDPA ต้องยืนยัน รวมถึงต้องขอความยินยอมผู้ปกครองสำหรับผู้เยาว์หรือไม่
- Netlify ↔ GitHub: เชื่อม repo ใน Netlify (ต้องกด authorize GitHub เอง) เพื่อให้ทุก PR ได้ Deploy Preview อัตโนมัติ

## ค้าง / ขั้นต่อไป
- หลังมี Supabase: apply migration 0001+0002 → เปิด Auth providers (Google/Discord ต้องมี OAuth client — Kelvin สร้างเอง) → ใส่ env ใน Netlify → ทดสอบล็อกอินจริง
- สร้าง app_admins คนแรก (SQL)
- เฟส 1 (เป้า 4 ม.ค. 2570): UI แชท/DM/เซิร์ฟเวอร์/สติกเกอร์ (R2)/Discover/รายงาน-บล็อก/คิวรีวิว
