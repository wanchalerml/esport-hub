# สติกเกอร์ 3D (AaiixZ Chat) · ต้นฉบับจากแชทแผน v64

- `art/<ชุด>-<ชื่อ>-A.webp` ตัวละคร · `-B.webp` ของประกอบ (384×384 พื้นใส · วางซ้อน A แล้ว B ยกเว้น `bloom-happy` วาง B ก่อน)
- `src/stickers.json` ชื่อชุด ชื่อไฟล์ การขยับ และคำ 6 ภาษา (lo zh ko vi เป็นร่าง ต้องให้เจ้าของภาษาตรวจ)
- `src/build.py` ประกอบเป็น SVG: ภาพ webp + คำเป็นเส้น + CSS ขยับ 3 รอบ (อ่าน `art/*.png` ถ้าใช้ webp ให้แก้นามสกุล) · ฟอนต์จาก @fontsource: mali, noto-sans-lao-looped, noto-sans-sc, noto-sans-kr (OFL)
- `src/render.py` ปั้นใหม่ด้วย Blender (`pip install bpy`) · ไม่ต้องรันใน CI
- ตัวละครออกแบบเองทั้งหมด
