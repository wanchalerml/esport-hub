# AaiixZ Chat (repo esport-hub · โดเมน arena.aaiixz.com)

แอปชุมชนคอเกม: แชทสด เซิร์ฟเวอร์/ห้อง DM สติกเกอร์ โซนประเทศ · **Cloudflare ทั้งหมด** (Kelvin ยืนยัน 1 ธ.ค. 2569 #esport-cf):
Next.js App Router (TS, PWA) บน Workers ผ่าน `@opennextjs/cloudflare` · D1 · Durable Objects · R2 · Auth ทำเอง
แผนรวม: https://claude.ai/artifact/45wM5GYmCqfpsWNoUoMcwv · งานค้างทุกแชท: https://claude.ai/artifact/38DSNke8yvnGcQETHjHJUA · สถานะ = `docs/handover-esport.md`

## กติกา
- ตอบไทย สั้น · รายงานกลับแชท "Esport Hub แผน" ผ่าน items หน้างานค้าง (kind "dispatch", to "Esport Hub แผน")
- **ห้าม** บริการเสียเงิน (ยกเว้น Cloudflare Realtime/TURN ภายในเพดาน $100/เดือนที่ Kelvin อนุมัติ), Workers Paid, R2 (ยกเว้น bucket private รูปแจ้งปัญหา `REPORTS` ที่ Kelvin เลือก #91-r2 10 ธ.ค. 2569 · ไม่มี binding = D1 ≤ 50 MB), Cloudflare Images, ระบบรับเงิน/ขายพรีเมียม, โฆษณา · เงิน/กฎหมาย = Kelvin ตัดสิน · ห้ามลบโปรเจกต์ Netlify `esport-hub-preview`
- `migrations/` (D1) = source of truth ห้ามแก้ไฟล์ที่ apply แล้ว → เพิ่ม `migrations/000N_<ชื่อ>.sql` + test
- **ไม่มี RLS**: ทุก query ผ่าน `src/server/authz.ts` + `src/server/services/*` · `src/app/**`, `src/lib/**`, `src/server/router.ts` ห้าม import `@/server/db` หรือเรียก `.prepare/.batch/.exec` (ESLint บังคับ)
- ข้อความแชทเก็บใน Durable Object `ChatRoom` (SQLite) 1 ตัว/ห้อง · DO ตรวจสิทธิ์กับ D1 ทุกครั้งที่ส่ง/แก้/ลบ
- อายุ: MIN_AGE=13 ทุกโซน · โซนไทย 13–19 ต้องผู้ปกครองยินยอมก่อนใช้งาน (`services/consent.ts`, ไม่ยินยอมใน 14 วัน = ลบ, ถอน = ระงับ) · ข้อความยินยอม `src/consent/texts.ts` เป็นร่าง รอทนายตรวจ
- **ไม่ถามวันเกิด** (#arena-no-age-step-ก Kelvin 8 ธ.ค.): ยืนยันอายุด้วยบรรทัด `u.loginAgeLine` ใต้ปุ่มเข้าสู่ระบบ (`AgeConfirmLine`) · ไม่มีวันเกิด = age_group unknown = ถือเป็นผู้เยาว์ทุกจุด (โทร relay) · ถามวันเกิดตอนจะใช้ครั้งแรก (#arena-age-jit-ก: ค้นหา/ขอเพื่อน/DM คนแปลกหน้า · ห้อง 18+ → error `age_required` → แผ่น `AgeGate`) · วันเกิดเดิมเก็บไว้ห้ามลบ · Premium 18+ ยืนยันที่ปุ่มซื้อ
- ข้อมูลอายุ (`birth_date`) ห้ามคืนให้คนอื่น (`PUBLIC_PROFILE_COLUMNS`) · teen (<18) ปิด DM คนแปลกหน้าเสมอ · ลบข้อความ = ซ่อน (เก็บไว้ให้คิวรีวิว)
- ภาษา 6 ภาษา (#esport-i18n · #arena-lang-vi): th/en/zh-Hans/ko/lo/vi · ข้อความ UI อยู่ใน `src/i18n/locales/<locale>.ts` เท่านั้น ห้าม hardcode (test ตรวจ key ครบ + ไม่มีข้อความไทยใน src/app) · zh/ko/lo/vi = machine draft (`docs/i18n-review.md`) · ภาษาในโปรไฟล์ = `profiles.ui_locale` · ข้อความกฎหมายมีแค่ th/en ห้ามแปลเอง
- ชื่อแอป = **AaiixZ Chat** (#brand-aaiixz-chat Kelvin 27 ธ.ค.: ห้ามใช้ชื่อ Arena ในจุดที่ผู้ใช้เห็น · แอปรวม = AaiixZ Super Apps · ใต้ไอคอน Android = AaiixZ · โดเมน arena.aaiixz.com/cookie/ชื่อไฟล์/binding/ตัวแปร/โลโก้ตัว A ห้ามเปลี่ยน) · cookie ต้องเป็น `__Host-` (host-only ห้าม `Domain=.aaiixz.com`) · CORS/CSP/Origin เฉพาะ arena · บัญชีแยกจากเกม aaiixz.com · ห้ามแตะ DNS record อื่นของ aaiixz.com
- โทร (เฟส 2): 1:1 ผู้ใหญ่ = P2P + TURN · **สายที่มีผู้เยาว์ (<18 / ไทย <20) = relay เท่านั้น** (DO ทิ้ง candidate ที่ไม่ใช่ relay + ล้าง IP ใน SDP · ไม่มี TURN = โทรไม่ได้ ห้ามตกกลับ P2P · `src/server/calls/relay.ts`) · กลุ่ม = Cloudflare Realtime SFU · วิดีโอฟรี ≤ 360p ≤ 8 จอ · พรีเมียม (`PREMIUM_VIDEO_ENABLED`) ปิดไว้ ห้ามเปิดขาย · เพดานข้อมูล 100 GB/วัน (`MEDIA_DAILY_CAP_GB`) ถึงแล้วปิดวิดีโอกลุ่มใหม่
- เกม (เฟส 3): หน้าเว็บอ่าน D1 อย่างเดียว · ข้อมูลภายนอกผ่าน cron รายชั่วโมงตัวเดิม ภายนอก ≤ 40/รอบ · เกมในเครือห้ามบวกคะแนน + ลิงก์หน้าแรกเท่านั้น (ห้ามลิงก์ shop/Gold) · ห้ามแตะ repo/shop/ทางรับเงิน Lumivara · กิจกรรมไม่มีค่าสมัคร/รางวัลเงิน
- ความปลอดภัย (ประตู B): ดู `docs/gate-b-checklist.md` · ข้อมูลจราจรต่อ session (user id/IP/port/เวลา ไม่เก็บ UA) append-only เก็บ ≥ 90 วัน แยกจากเนื้อหา ส่งออกเฉพาะ super admin (`SUPER_ADMIN_EMAILS`) · ออกจากห้องต้องบันทึก `room_history` (PDPA) · หน้ากฎหมายเป็นร่าง ห้ามเผยแพร่เป็นฉบับจริง
- ห้าม secret ลง repo: Worker secrets ใส่ที่ Cloudflare dashboard · token deploy อยู่ใน GitHub secrets · local ใช้ `.dev.vars` (ดู `.dev.vars.example`)
- ส่งงานเป็น PR + ลิงก์ preview + test ที่ผ่าน

## คำสั่ง
| งาน | คำสั่ง |
| --- | --- |
| ติดตั้ง | `pnpm install` |
| test ทั้งหมด (vitest บน workerd: สิทธิ์ 56 ข้อ + DO/WebSocket + auth + ยินยอมผู้ปกครอง) | `pnpm test` |
| lint / typecheck | `pnpm lint` · `pnpm typecheck` |
| build Worker | `pnpm build:cf` |
| รันในเครื่องแบบ Workers จริง | `npx wrangler d1 migrations apply esport-hub --local` แล้ว `pnpm preview` |
| deploy preview | push → GitHub Actions `deploy-preview.yml` (ต้องมี secret) |
| deploy production (arena.aaiixz.com) | อัตโนมัติเมื่อ merge/push เข้า main (`deploy-production.yml` · ยกเว้น docs/*.md) · เส้นเงินต้อง #review + #อนุญาต ก่อน merge · กดเองได้ (Run workflow + พิมพ์ยืนยัน) |
| ไอคอน PWA (คัดลอกโลโก้ชุดกลางจาก arena-superapp ห้ามวาดเอง) | `python3 scripts/make-icons.py <โฟลเดอร์ arena-superapp>` |
