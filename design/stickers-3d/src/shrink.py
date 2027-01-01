# ภาพจาก render.py (384) → art/*.webp 288 px ที่ใช้ประกอบจริง · ใช้: python3 shrink.py <โฟลเดอร์ภาพ 384> · pip install pillow
# ชุดที่มีเกิน 8 ตัว (guide): ช่องเลือกใช้ภาพย่ออีกไฟล์ <ชื่อ>-A-s.webp เพื่อให้ภาพนิ่งทั้งชุดไม่เกิน 250 KB
import sys,pathlib
from multiprocessing import Pool
from PIL import Image
OUT=pathlib.Path(__file__).resolve().parents[1]/'art'
SMALL={'guide':216}
def one(f):
    im=Image.open(f).convert('RGBA');px=SMALL.get(f.stem.split('-')[0])
    im.resize((288,288),Image.LANCZOS).save(OUT/f'{f.stem}.webp','WEBP',quality=80,alpha_quality=70,method=4)
    if px:im.resize((px,px),Image.LANCZOS).save(OUT/f'{f.stem}-s.webp','WEBP',quality=78,alpha_quality=70,method=4)
if __name__=='__main__':
    with Pool() as p:p.map(one,[f for f in pathlib.Path(sys.argv[1]).iterdir() if f.suffix in('.webp','.png')])
