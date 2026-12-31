# อิ๊กซี่ (Ixzy) มาสคอต AaiixZ

ภาพรวม: https://claude.ai/artifact/685se45vN7fjBNUyh35BwN

- `ixzy.webp` ตัวเต็ม 1200 px พื้นใส
- `art/guide-<ชื่อ>-A.webp` ตัวละคร · `-B.webp` ของประกอบ (384 px พื้นใส · วาง A แล้ว B)
- `src/guide.json` ชื่อชุด การขยับ และคำ 6 ภาษา (lo zh ko vi เป็นร่าง)
- `ui/tour-*.webp` ภาพพาชมแอป · `ui/empty-*.webp` ภาพหน้าว่าง · ลงท้าย `-m` = มือถือ
- `src/r.py` ปั้นสติกเกอร์ · `src/ui.py` ปั้นภาพหน้าจอ · `src/build.py` ประกอบ SVG (Blender: `pip install bpy` · ไม่ต้องรันใน CI)
- ชุดนี้ใน build.py ย่อภาพ 0.82 และคำไม่เกิน 20 เพื่อไม่ให้คำบังของที่ถือ (ชุดเดิม 0.86 และ 26)
- ลาย QR เป็นภาพตกแต่ง สแกนไม่ได้ · ตัวละครออกแบบเอง
