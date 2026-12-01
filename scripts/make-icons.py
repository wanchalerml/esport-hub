"""สร้างไอคอน PWA ชั่วคราว (ตัวอักษร AZ บนพื้นม่วง · AaiixZ Arena) — รันใหม่เมื่อเปลี่ยนแบรนด์"""
from PIL import Image, ImageDraw, ImageFont
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "icons")
BG, FG = (109, 74, 255), (255, 255, 255)

def font(size):
    for p in ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()

def make(size, name, pad):
    im = Image.new("RGB", (size, size), BG)
    d = ImageDraw.Draw(im)
    f = font(int(size * (0.42 - pad)))
    d.text((size / 2, size / 2), "AZ", font=f, fill=FG, anchor="mm")
    im.save(os.path.join(OUT, name))

make(192, "icon-192.png", 0)
make(512, "icon-512.png", 0)
make(512, "icon-512-maskable.png", 0.12)
