# Esport Hub (ชื่อชั่วคราว)

แอปชุมชนคอเกม: แชทสด เซิร์ฟเวอร์/ห้อง DM สติกเกอร์ โซนประเทศ · Next.js App Router (TS) เป็น PWA + Supabase + Netlify
แผนรวม: https://claude.ai/artifact/45wM5GYmCqfpsWNoUoMcwv · งานค้างทุกแชท: https://claude.ai/artifact/38DSNke8yvnGcQETHjHJUA · สถานะ = `docs/handover-esport.md`

## กติกา
- ตอบไทย สั้น · รายงานกลับแชท "Esport Hub แผนโปรเจกต์" เป็นกล่องเดียว บรรทัดแรก `วางที่: <แชท>`
- **ห้าม** ระบบรับเงิน ค่าสมัคร โฆษณา บริการเสียเงินทุกชนิด (Supabase/Netlify/R2 ใช้ฟรีเท่านั้น) · เรื่องเงิน/กฎหมาย = Kelvin ตัดสิน
- ระบบโทร/เสียง = เฟส 2 ยังไม่ทำ
- `supabase/migrations/` = source of truth ของ schema ห้ามแก้ไฟล์ที่ apply แล้ว → สร้างไฟล์ใหม่ `YYYYMMDDHHMMSS_hub_00NN_<ชื่อ>.sql` + เพิ่ม test ใน `test/db/`
- ทุกตารางเปิด RLS (มี test บังคับ) · RPC = `security definer` + `set search_path = ''` · ตารางที่สร้างผ่าน RPC ห้ามเปิด insert ตรง
- ข้อมูลอายุ (`birth_date`, `age_group`) คนอื่นอ่านไม่ได้ (column grant) · teen (<18) ปิด DM คนแปลกหน้าเสมอ
- ห้าม secret ลง repo (`.env.local` / Netlify env เท่านั้น) · อัปเดต `.env.example` เมื่อเพิ่มตัวแปร
- ส่งงานเป็น PR ทีละเฟส + ลิงก์ preview + รายการที่ทดสอบแล้ว

## คำสั่ง
| งาน | คำสั่ง |
| --- | --- |
| ติดตั้ง | `pnpm install` |
| dev / build | `pnpm dev` · `pnpm build` |
| lint / typecheck | `pnpm lint` · `pnpm typecheck` |
| ทดสอบ migration + RLS บน PostgreSQL 16 เปล่า (ไม่ใช้ Docker) | `pnpm test:db` |
| ไอคอน PWA | `python3 scripts/make-icons.py` |
