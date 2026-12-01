#!/usr/bin/env python3
"""โลโก้ธงทัพโรมัน (#esport-logo-banner · Kelvin อนุมัติ 2 ธ.ค. 2569 01:37) — วาดเวกเตอร์เอง 3 ระดับ
ใหญ่ arena-icon.svg (≥128px ไอคอนแอป/login) · กลาง arena-icon-md.svg (24–127px header/เมนู) · เล็ก arena-icon-sm.svg (favicon 16–32)
ใช้: python3 scripts/make-logo.py public/icons && python3 scripts/make-icons.py"""
# วาดโลโก้ธงทัพโรมัน 3 ระดับ (เวกเตอร์เอง)
PURPLE_DEF = '<linearGradient id="p" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7B5CFF"/><stop offset="1" stop-color="#6D4CF5"/></linearGradient>'
GOLD_DEF = '<linearGradient id="o" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFD36B"/><stop offset="1" stop-color="#F5B83D"/></linearGradient>'
BG = "#0E1020"
A = "M482 395H542L655 625H680V655H580V625H603L582 575H442L421 625H444V655H344V625H369ZM512 452L460 540H564Z"

def a_glyph(cx, top, scale):
    # A ออกแบบที่ cx=512 top=395 สูง 260 → ย้าย/ย่อ
    return f'<g transform="translate({cx} {top}) scale({scale}) translate(-512 -395)"><path d="{A}" fill="url(#o)" fill-rule="evenodd" stroke="#3a2390" stroke-width="6" stroke-linejoin="round"/></g>'

def fringe(x0, x1, y, h, n, color="#4B2FC0"):
    w = (x1 - x0) / n
    d = f"M{x0} {y}" + "".join(f"L{x0 + w*(i+0.5):.1f} {y+h}L{x0 + w*(i+1):.1f} {y}" for i in range(n)) + "Z"
    return f'<path d="{d}" fill="{color}"/>'

def flag(x0, y0, x1, y1):
    return (f'<rect x="{x0}" y="{y0}" width="{x1-x0}" height="{y1-y0}" fill="url(#p)"/>'
            f'<path d="M{x1} {y0}L{x0} {y1}H{x1}Z" fill="#1a0f5c" opacity=".16"/>')

def bar(x0, x1, y, t, knob, blocks=True):
    s = f'<rect x="{x0}" y="{y}" width="{x1-x0}" height="{t}" rx="{t/2}" fill="url(#o)"/>'
    s += f'<circle cx="{x0}" cy="{y+t/2}" r="{knob}" fill="url(#o)"/><circle cx="{x1}" cy="{y+t/2}" r="{knob}" fill="url(#o)"/>'
    if blocks:
        bw = t * 1.1
        for bx in (x0 + knob + 22, x1 - knob - 22 - bw):
            s += f'<rect x="{bx:.0f}" y="{y - t*0.35:.0f}" width="{bw:.0f}" height="{t*1.7:.0f}" rx="6" fill="#6D4CF5" stroke="#F5B83D" stroke-width="6"/>'
    return s

def laurel(cx, y):
    # พวงมาลัยลอเรล: ใบเรียงตามวงโค้งเปิดด้านบน (ก้อนชัด ใบน้อย)
    import math
    r = 74
    cy = y - 10
    out = ""
    for sgn in (-1, 1):
        for deg in (104, 134, 164, 194, 222):
            t = math.radians(deg)
            x = cx + sgn * r * math.cos(t) * -1
            yy = cy + r * math.sin(t) * 1 * (1 if deg <= 180 else 1)
            ang = deg - 90 if sgn < 0 else 90 - deg
            out += f'<ellipse cx="{x:.0f}" cy="{yy:.0f}" rx="28" ry="14" transform="rotate({ang} {x:.0f} {yy:.0f})" fill="url(#o)"/>'
    return out

def svg(body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs>{PURPLE_DEF}{GOLD_DEF}</defs><rect width="1024" height="1024" fill="{BG}"/>{body}</svg>'

# ใหญ่: ครบทุกส่วน · ธงใหญ่ · เสาสั้น — big = ไอคอนทั่วไป/หน้า login (ธงกินกรอบมากขึ้น) · safe = maskable (เนื้อหาในวง 80%)
def large_at(scale):
    return svg(
        f'<g transform="translate(512 512) scale({scale}) translate(-512 -482)">'
        + laurel(512, 208)
        + bar(250, 774, 292, 44, 30)
        + flag(300, 336, 724, 690)
        + fringe(300, 724, 690, 62, 8)
        + '<rect x="498" y="752" width="28" height="78" rx="8" fill="url(#o)"/>'
        + a_glyph(512, 400, 1.08)
        + "</g>"
    )
large = large_at(1.2)
maskable = large_at(1.0)
# กลาง: ธง + คาน + A + พู่ (ไม่มีพวงมาลัย/เสา)
medium = svg(
    bar(150, 874, 168, 64, 44, blocks=False)
    + flag(212, 232, 812, 772)
    + fringe(212, 812, 772, 96, 6)
    + a_glyph(512, 330, 1.55)
)
# เล็ก: ธงม่วงเต็มกรอบ + ขอบบนทอง + A ทองหนา
small = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs>' + PURPLE_DEF + GOLD_DEF + "</defs>"
    '<rect width="1024" height="1024" rx="120" fill="url(#p)"/><rect width="1024" height="120" rx="60" fill="url(#o)"/><rect y="60" width="1024" height="60" fill="url(#o)"/>'
    + f'<g transform="translate(512 240) scale(2.55) translate(-512 -395)"><path d="{A}" fill="url(#o)" fill-rule="evenodd" stroke="#2a1670" stroke-width="10" stroke-linejoin="round"/></g>'
    + "</svg>"
)
import sys
out = sys.argv[1] if len(sys.argv) > 1 else "public/icons"
for n, s in (("arena-icon.svg", large), ("arena-icon-maskable.svg", maskable), ("arena-icon-md.svg", medium), ("arena-icon-sm.svg", small)):
    open(f"{out}/{n}", "w").write(s)
