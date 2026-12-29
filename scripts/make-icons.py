"""ไอคอน AaiixZ Chat = โลโก้ "A นำทาง" (#chat-logo issue #199 · Kelvin เลือกแบบ ค 27 ธ.ค. 2569 16:52)
(ก่อนหน้า: โลโก้ v3 #arena-logo-v3-chat 9 ธ.ค. · โลโก้ A ธีม RRevX 8 ธ.ค.)
ต้นฉบับ = repo arena-superapp (brand/aaiixz/ + public/_shell/ · #aaiixz-logo arena #126) — ห้ามวาดใหม่/ทำเวอร์ชันเอง:
สคริปต์นี้ "คัดลอก + ย่อขนาด" เท่านั้น
ใช้: python3 scripts/make-icons.py <โฟลเดอร์ arena-superapp ที่ checkout ไว้>
คัดลอกตรง (path ในแชทเดิมทั้งหมด เปลี่ยนแค่เนื้อ): icon.svg→arena-icon.svg · arena-mark.svg/-256.png · icon-192/512
            icon-maskable-512→icon-512-maskable · favicon-32 · favicon-48→icon-48 · apple-touch-icon-180→apple-touch-icon
            brand/aaiixz/Social/aaiixz-og-1200x630.png→og.png · brand/aaiixz/Logos/aaiixz-mark*.svg → docs/brand
ย่อ/รวมจากไฟล์ข้างบน: favicon.ico (16/32/48) · logo-email.png 144 (ย่อจาก icon-512 มุมโค้ง)
            badge-96.png = ทรง A จาก arena-mark-256 เป็นขาวล้วนโปร่งใส (Android ใช้แค่ช่องโปร่งใส)
เวอร์ชัน: ICON_V = sha256 ของไฟล์ใน public/icons + favicon.ico → src/lib/icon-version.ts + public/sw.js · ทุกลิงก์ไอคอนต่อ ?v=ICON_V
            (โลโก้ใหม่ = URL ใหม่ → เบราว์เซอร์/หน้าจอหลัก/แอปที่ติดตั้งไม่ค้างรูปเก่า)"""
import hashlib, os, re, shutil, sys
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "public", "icons")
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
    "brand/aaiixz/Social/aaiixz-og-1200x630.png": "public/icons/og.png",
    "brand/aaiixz/Logos/aaiixz-mark.svg": "docs/brand/aaiixz-mark.svg",
    "brand/aaiixz/Logos/aaiixz-mark-white.svg": "docs/brand/aaiixz-mark-white.svg",
    "brand/aaiixz/Logos/aaiixz-mark-navy.svg": "docs/brand/aaiixz-mark-navy.svg",
    "brand/aaiixz/Logos/aaiixz-chat-dark.svg": "docs/brand/aaiixz-chat-dark.svg",
    "brand/aaiixz/Logos/aaiixz-chat-light.svg": "docs/brand/aaiixz-chat-light.svg",
    "brand/README.md": "docs/brand/README-superapp.md",
}
OLD = ["docs/brand/arena-logo-rrevx-1024.png", "docs/brand/arena-logo-v3-1024.png", "docs/brand/arena-logo-v3-navy-1024.png"]

def main(src):
    for a, b in COPY.items():
        os.makedirs(os.path.dirname(os.path.join(ROOT, b)), exist_ok=True)
        shutil.copyfile(os.path.join(src, a), os.path.join(ROOT, b))
    for o in OLD:
        if os.path.exists(os.path.join(ROOT, o)):
            os.remove(os.path.join(ROOT, o))
    # favicon.ico: 48 = ไฟล์ของชุด · 32 = ไฟล์ของชุด · 16 = ย่อจาก 32
    f32 = Image.open(os.path.join(OUT, "favicon-32.png")).convert("RGBA")
    f48 = Image.open(os.path.join(OUT, "icon-48.png")).convert("RGBA")
    f48.save(os.path.join(ROOT, "public", "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)], append_images=[f32, f32.resize((16, 16), Image.LANCZOS)])
    Image.open(os.path.join(OUT, "icon-512.png")).convert("RGBA").resize((144, 144), Image.LANCZOS).save(os.path.join(OUT, "logo-email.png"), optimize=True)
    # badge แจ้งเตือน: ทรง A ของชุด เป็นขาวล้วน (alpha เดิม) — ไม่วาดใหม่
    a = Image.open(os.path.join(OUT, "arena-mark-256.png")).convert("RGBA").getchannel("A").resize((96, 96), Image.LANCZOS)
    badge = Image.new("RGBA", (96, 96), (255, 255, 255, 0))
    badge.putalpha(a)
    badge.save(os.path.join(OUT, "badge-96.png"), optimize=True)
    h = hashlib.sha256()
    for f in sorted(os.listdir(OUT)):
        with open(os.path.join(OUT, f), "rb") as fh:
            h.update(f.encode() + fh.read())
    with open(os.path.join(ROOT, "public", "favicon.ico"), "rb") as fh:
        h.update(fh.read())
    v = h.hexdigest()[:8]
    with open(os.path.join(ROOT, "src", "lib", "icon-version.ts"), "w") as fh:
        fh.write("// เขียนโดย scripts/make-icons.py — hash ของไฟล์ไอคอน · ทุกลิงก์ไอคอนต่อ ?v=ICON_V (#chat-logo)\n")
        fh.write(f'export const ICON_V = "{v}";\n\n')
        fh.write('/** "/chat/icons/x.png" → "/chat/icons/x.png?v=ICON_V" (โลโก้ใหม่ = URL ใหม่ ไม่ค้างแคช) */\n')
        fh.write("export const iconUrl = (p: string): string => `${p}?v=${ICON_V}`;\n")
    sw = os.path.join(ROOT, "public", "sw.js")
    src_sw = open(sw, encoding="utf8").read()
    new_sw, n = re.subn(r'const ICON_V = "[0-9a-f]*";', f'const ICON_V = "{v}";', src_sw)
    if n != 1:
        sys.exit("public/sw.js: ไม่เจอบรรทัด const ICON_V")
    open(sw, "w", encoding="utf8").write(new_sw)
    print("ok", v)

if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1])
