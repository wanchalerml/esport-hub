# สติกเกอร์ 3D (#stickers-3d · issue #254)

- `art/<ชุด>-<ชื่อ>-A.webp` ตัวละคร · `-B.webp` ของประกอบ (288×288 พื้นใส · วางซ้อน A แล้ว B ยกเว้น `bloom-happy` วาง B ก่อน) · ต้นฉบับ 384 อยู่ในสาขา `claude/stickers-3d-assets`
- คำ 6 ภาษา ชื่อชุด การขยับ สี = `src/stickers/stickers-3d.json` (lo zh ko vi เป็นร่าง ต้องให้เจ้าของภาษาตรวจ)
- `labels.json` = คำเป็นเส้น + กรอบภาพ สร้างด้วย `src/labels.py` (ฟอนต์ @fontsource: mali, noto-sans-lao-looped, noto-sans-sc, noto-sans-kr · OFL)
- `scripts/stickers-3d.mjs` ประกอบ 64 ตัว × 6 ภาษา × (ขยับ, นิ่ง) ตอน build → `public/stickers/3d-<VERSION>/` (ไม่เก็บใน git)
- แก้คำหรือภาพ: แก้ไฟล์ → `src/labels.py` → เพิ่ม `VERSION` ใน `scripts/stickers-3d.mjs` และ `src/stickers/three-d.ts`
- `src/render.py` ปั้นใหม่ด้วย Blender (`pip install bpy`) → `src/shrink.py` ย่อเป็น 288 · ไม่ต้องรันใน CI
- ตัวละครออกแบบเองทั้งหมด
- ชุด `guide` (อิ๊กซี่ มาสคอต · #mascot-guide · issue #256) ต้นฉบับ 384 อยู่ในสาขา `claude/ixzy-assets` · ภาพย่อ 0.82 คำไม่เกิน 20 (`scale` / `font` ใน json) · มี 12 ตัว ช่องเลือกจึงใช้ภาพย่อ `-A-s` / `-B-s` ให้ทั้งชุดไม่เกิน 250 KB
