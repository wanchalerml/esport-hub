#!/usr/bin/env python3
"""ตัดหัว+คอหุ่นจากภาพเรนเดอร์จริง → public/ai/robot-face.webp

ใช้: python3 scripts/make-robot-face.py <concept_final_render_v1.jpg> [out.webp]
ภาพต้นฉบับอยู่ใน repo หุ่น (docs/images/concept_final_render_v1.jpg, 1024×572)
ตา LED วาดทับด้วย SVG ใน src/components/RobotFace.tsx (viewBox 0 0 98 106 = กรอบตัดนี้)
"""
import sys
from PIL import Image, ImageDraw, ImageFilter

BOX = (150, 22, 248, 128)  # 98×106 ในภาพต้นฉบับ
SCALE = 3


def main(src: str, out: str) -> None:
    im = Image.open(src).convert("RGB").crop(BOX)
    w, h = im.size
    big = im.resize((w * SCALE, h * SCALE), Image.LANCZOS)
    big = big.filter(ImageFilter.UnsharpMask(radius=1.2, percent=60, threshold=2))

    # หน้ากาก: วงรีหัว + คอสี่เหลี่ยมมุมมน (พิกัดในหน่วยกรอบ 98×106)
    s = SCALE
    mask = Image.new("L", big.size, 0)
    d = ImageDraw.Draw(mask)
    d.ellipse((13.5 * s, 8.5 * s, 82.5 * s, 94 * s), fill=255)
    d.rounded_rectangle((33 * s, 84 * s, 66 * s, 106 * s), radius=4 * s, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(1.2 * s))
    # จางล่างคอ y 98→106
    px = mask.load()
    for y in range(int(98 * s), big.height):
        k = max(0.0, 1 - (y - 98 * s) / (8 * s))
        for x in range(big.width):
            px[x, y] = int(px[x, y] * k)

    big.putalpha(mask)
    big.save(out, "WEBP", quality=72, method=6)
    print(out, big.size)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "public/ai/robot-face.webp")
