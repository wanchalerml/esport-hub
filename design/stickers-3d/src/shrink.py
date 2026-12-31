# ภาพจาก render.py (384) → art/*.webp 288 px ที่ใช้ประกอบจริง · ใช้: python3 shrink.py <โฟลเดอร์ภาพ 384> · pip install pillow
import sys,pathlib
from multiprocessing import Pool
from PIL import Image
OUT=pathlib.Path(__file__).resolve().parents[1]/'art'
def one(f):Image.open(f).convert('RGBA').resize((288,288),Image.LANCZOS).save(OUT/f'{f.stem}.webp','WEBP',quality=80,alpha_quality=70,method=4)
if __name__=='__main__':
    with Pool() as p:p.map(one,[f for f in pathlib.Path(sys.argv[1]).iterdir() if f.suffix in('.webp','.png')])
