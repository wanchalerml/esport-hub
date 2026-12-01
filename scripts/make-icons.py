"""ไอคอน AaiixZ Arena (#esport-logo-banner) — โลโก้ธงทัพโรมัน 3 ระดับ (scripts/make-logo.py) → PNG ทุกขนาด + favicon
ใหญ่ arena-icon.svg → 192/512/maskable/apple-touch 180 (เนื้อหาในวงปลอดภัย 80%) · กลาง -md → 48 + โลโก้อีเมล · เล็ก -sm → favicon 16/32
แปลง SVG ด้วย Chromium ของ Playwright (ติดตั้งระดับเครื่อง) แล้วย่อด้วย PIL · รัน: python3 scripts/make-icons.py"""
import io, os, subprocess, tempfile
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "public", "icons")
SVG = os.path.join(OUT, "arena-icon.svg")
BG = (0x0E, 0x10, 0x20)
SAFE = 0.80  # วงปลอดภัย maskable ของ W3C (เส้นผ่านศูนย์กลาง 80%)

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

def render_master(svg=SVG):
    with tempfile.TemporaryDirectory() as d:
        png = os.path.join(d, "master.png")
        env = dict(os.environ)
        env.setdefault("NODE_PATH", "/usr/local/lib/node_modules_global:/usr/local/lib/node_modules")
        subprocess.run(["node", "-e", NODE, svg, png], check=True, env=env)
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
                    raise SystemExit(f"เนื้อหาเกินวงปลอดภัย 80% ที่ ({x},{y})")

def save(im, size, name):
    im.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, name), optimize=True)

if __name__ == "__main__":
    m = render_master()
    mask = render_master(os.path.join(OUT, "arena-icon-maskable.svg"))
    check_safe_zone(mask)
    save(m, 192, "icon-192.png")
    save(m, 512, "icon-512.png")
    save(mask, 512, "icon-512-maskable.png")
    save(m, 180, "apple-touch-icon.png")
    md = render_master(os.path.join(OUT, "arena-icon-md.svg"))
    sm = render_master(os.path.join(OUT, "arena-icon-sm.svg"))
    save(md, 48, "icon-48.png")
    save(md, 144, "logo-email.png")  # อีเมลล็อกอิน (แสดง 72px · โปรแกรมอีเมลไม่แสดง SVG)
    save(sm, 32, "favicon-32.png")
    sm.resize((256, 256), Image.LANCZOS).save(os.path.join(ROOT, "public", "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)])
    print("icons ✓ (safe zone 80% ผ่าน)")
