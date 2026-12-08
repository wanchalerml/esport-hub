"""ไอคอน AaiixZ Arena = โลโก้ A ธีม RRevX ชุดกลาง (#esport-logo-rrevx · Kelvin 8 ธ.ค. 2569 "ใช้อันใหม่ทุกที่")
ต้นฉบับ = repo arena-superapp (brand/ + public/_shell/) — ห้ามวาดใหม่/ทำเวอร์ชันเอง: สคริปต์นี้ "คัดลอก + ย่อขนาด" เท่านั้น
ใช้: python3 scripts/make-icons.py <โฟลเดอร์ arena-superapp ที่ checkout ไว้>
คัดลอกตรง: icon.svg→arena-icon.svg · arena-mark.svg/-256.png · icon-192/512 · icon-maskable-512→icon-512-maskable
            favicon-32 · favicon-48→icon-48 · apple-touch-icon-180→apple-touch-icon · brand/arena-logo-rrevx-1024.png→docs/brand
ย่อ/รวมจากไฟล์ข้างบน: favicon.ico (16/32/48) · logo-email.png 144 · badge-96.png (A โปร่งใส สำหรับ badge แจ้งเตือน)
            og.png 1200×630 (พื้น navy #0A1020 + โลโก้ 1024 ย่อวางกลาง)"""
import os, shutil, sys
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "public", "icons")
NAVY = (0x0A, 0x10, 0x20)
COPY = {
    "public/_shell/icon.svg": "public/icons/arena-icon.svg",
    "public/_shell/arena-mark.svg": "public/icons/arena-mark.svg",
    "public/_shell/arena-mark-256.png": "public/icons/arena-mark-256.png",
    "public/_shell/icon-192.png": "public/icons/icon-192.png",
    "public/_shell/icon-512.png": "public/icons/icon-512.png",
    "public/_shell/icon-maskable-512.png": "public/icons/icon-512-maskable.png",
    "public/_shell/favicon-32.png": "public/icons/favicon-32.png",
    "public/_shell/favicon-48.png": "public/icons/icon-48.png",
    "public/_shell/apple-touch-icon-180.png": "public/icons/apple-touch-icon.png",
    "brand/arena-logo-rrevx-1024.png": "docs/brand/arena-logo-rrevx-1024.png",
}

def main(src):
    for a, b in COPY.items():
        os.makedirs(os.path.dirname(os.path.join(ROOT, b)), exist_ok=True)
        shutil.copyfile(os.path.join(src, a), os.path.join(ROOT, b))
    big = Image.open(os.path.join(ROOT, "docs/brand/arena-logo-rrevx-1024.png")).convert("RGBA")
    # favicon.ico: 48 = ไฟล์ของชุด · 32 = ไฟล์ของชุด · 16 = ย่อจาก 32
    f32 = Image.open(os.path.join(OUT, "favicon-32.png")).convert("RGBA")
    f48 = Image.open(os.path.join(OUT, "icon-48.png")).convert("RGBA")
    f48.save(os.path.join(ROOT, "public", "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)], append_images=[f32, f32.resize((16, 16), Image.LANCZOS)])
    big.resize((144, 144), Image.LANCZOS).save(os.path.join(OUT, "logo-email.png"), optimize=True)
    Image.open(os.path.join(OUT, "arena-mark-256.png")).convert("RGBA").resize((96, 96), Image.LANCZOS).save(os.path.join(OUT, "badge-96.png"), optimize=True)
    og = Image.new("RGBA", (1200, 630), NAVY + (255,))
    logo = big.resize((440, 440), Image.LANCZOS)
    og.alpha_composite(logo, ((1200 - 440) // 2, (630 - 440) // 2))
    og.convert("RGB").save(os.path.join(OUT, "og.png"), optimize=True)
    print("ok")

if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1])
