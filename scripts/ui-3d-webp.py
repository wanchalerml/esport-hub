"""PNG จาก ui-3d.py + ภาพชุดเดิมของแอป → public/ui-3d/NAME.webp (จอใหญ่ ≤ 25 KB) และ NAME-m.webp (มือถือ ≤ 12 KB)
วิธีตัดเงา/ขอบ = brand/home-3d/src/post.py ของ arena-superapp · python3 scripts/ui-3d-webp.py <โฟลเดอร์ png> <public/_shell/home-3d>"""
import os
import sys

import numpy as np
from PIL import Image

png, shell = sys.argv[1:3]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "ui-3d")
os.makedirs(out, exist_ok=True)


def post(path):
    a = np.asarray(Image.open(path).convert("RGBA")).astype(float)
    h, w = a.shape[:2]
    al = a[..., 3] / 255
    sh = (a[..., :3].max(2) < 6) & (al < .93)
    solid = al > .95
    ys, xs = np.where(solid)
    a[..., 3] = np.where(sh, al * .55, al) * 255
    m = 14
    c = (max(0, xs.min() - m), max(0, ys.min() - m), min(w, xs.max() + 1 + m), min(h, ys.max() + 1 + m + 22))
    b = a[c[1]:c[3], c[0]:c[2]]
    H, W = b.shape[:2]
    Y, X = np.mgrid[0:H, 0:W]
    fade = np.clip(np.minimum.reduce([X, W - 1 - X, H - 1 - Y]) / (W * .1), 0, 1)
    b[..., 3] = np.where(solid[c[1]:c[3], c[0]:c[2]], b[..., 3], b[..., 3] * fade)
    im = Image.fromarray(b.clip(0, 255).astype("uint8"))
    im.thumbnail((360, 360), Image.LANCZOS)
    return im


def save(im, name, limit):
    p = os.path.join(out, name + ".webp")
    im.save(p, quality=84, method=6)
    n = os.path.getsize(p)
    assert n <= limit * 1024, f"{name}: {n} B > {limit} KB"
    print(name, im.size, n)


# ฟองแชทคู่ของแอป = ไฟล์เดิมทุกไบต์ (หน้าเข้าสู่ระบบ)
with open(os.path.join(shell, "chat.webp"), "rb") as f:
    open(os.path.join(out, "chat.webp"), "wb").write(f.read())
pics = {"chat": Image.open(os.path.join(shell, "chat.webp")).convert("RGBA")}
for n in ("hello", "friends"):
    pics[n] = post(os.path.join(png, n + ".png"))
    save(pics[n], n, 25)
for n, im in pics.items():  # มือถือ 220 px = คมที่จอ 2 เท่าสำหรับภาพกว้าง 110–150
    save(im.resize((220, round(im.height * 220 / im.width)), Image.LANCZOS), n + "-m", 12)
