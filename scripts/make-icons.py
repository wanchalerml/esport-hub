"""ไอคอน AaiixZ Arena (#esport-icon) — ต้นฉบับ public/icons/arena-icon.svg → PNG ทุกขนาด + favicon
พื้น #0e1016 เต็มภาพ · เนื้อหาอยู่ใน 69% กลาง (วงกลม r330+เส้น22 = 704/1024) → ใช้เป็น maskable ได้เลย
แปลง SVG ด้วย Chromium ของ Playwright (ติดตั้งระดับเครื่อง) แล้วย่อด้วย PIL · รัน: python3 scripts/make-icons.py"""
import io, os, subprocess, tempfile
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "public", "icons")
SVG = os.path.join(OUT, "arena-icon.svg")
BG = (0x0E, 0x10, 0x16)
SAFE = 0.69  # วงปลอดภัยของ maskable (เส้นผ่านศูนย์กลาง 80% ของ W3C มีขอบเผื่อ)

NODE = r"""
const { createRequire } = require("node:module");
const { chromium } = createRequire(process.cwd() + "/")("playwright");
const fs = require("node:fs");
(async () => {
  const svg = fs.readFileSync(process.argv[1], "utf8");
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
  await p.setContent(`<html><body style="margin:0">${svg.replace("<svg ", '<svg width="1024" height="1024" ')}</body></html>`);
  await p.screenshot({ path: process.argv[2], omitBackground: false });
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
"""

def render_master():
    with tempfile.TemporaryDirectory() as d:
        png = os.path.join(d, "master.png")
        env = dict(os.environ)
        env.setdefault("NODE_PATH", "/usr/local/lib/node_modules_global:/usr/local/lib/node_modules")
        subprocess.run(["node", "-e", NODE, SVG, png], check=True, env=env)
        return Image.open(png).convert("RGB")

def check_safe_zone(im):
    """ทุกพิกเซลนอกวง 69% ต้องเป็นสีพื้น (ยอมคลาดเคลื่อนจาก anti-alias เล็กน้อย)"""
    w = im.width
    r = w * SAFE / 2
    px = im.load()
    for y in range(0, w, 4):
        for x in range(0, w, 4):
            if (x - w / 2) ** 2 + (y - w / 2) ** 2 > r * r:
                if max(abs(a - b) for a, b in zip(px[x, y], BG)) > 6:
                    raise SystemExit(f"เนื้อหาเกินวงปลอดภัย 69% ที่ ({x},{y})")

def save(im, size, name):
    im.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, name), optimize=True)

if __name__ == "__main__":
    m = render_master()
    check_safe_zone(m)
    save(m, 192, "icon-192.png")
    save(m, 512, "icon-512.png")
    save(m, 512, "icon-512-maskable.png")
    save(m, 180, "apple-touch-icon.png")
    save(m, 48, "icon-48.png")
    save(m, 32, "favicon-32.png")
    m.resize((256, 256), Image.LANCZOS).save(os.path.join(ROOT, "public", "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)])
    print("icons ✓ (safe zone 69% ผ่าน)")
