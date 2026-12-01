#!/usr/bin/env python3
"""
สติกเกอร์เคลื่อนไหวฟรี 2 แพ็ก (#esport-anim-stickers · Kelvin 2 ธ.ค. 00:37) — ออกแบบเองทั้งหมด
ตัวละคร "Volt" (ก้อนกลมม่วง + เสาอากาศสายฟ้าเหลือง เข้าชุดโลโก้) · SVG + CSS keyframes ในไฟล์
- เล่น 3 รอบแล้วหยุด (animation-iteration-count: 3) · รอบละ 1–3 วิ · ไม่กระพริบเร็ว (ไม่มีการกะพริบความสว่าง < 0.4 วิ)
- prefers-reduced-motion = ภาพนิ่ง (media query ในไฟล์) · ไฟล์ still/ = ภาพนิ่งสำหรับตัวเลือก/ลดการเคลื่อนไหว
- อักษรบนสติกเกอร์ = คำสากลเกมเมอร์เท่านั้น (GG/MVP/CLUTCH/LET'S GO/x3/READY?/LAG/AFK/zZ) หรือไม่มีอักษร
- ห้าม: ตัวละคร/มีมที่มีเจ้าของ · อาวุธ/เลือด · ท่ามือที่ความหมายต่างกันตามประเทศ (ไม่มีชูนิ้ว/วงนิ้ว OK)
ใช้: python3 scripts/make-stickers.py → public/stickers/{hype,vibes}/<name>.svg + still/<name>.svg
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "public" / "stickers"

PURPLE = ("#9b7bff", "#5a2fe0")
EDGE = "#2e1a86"
BOLT = "#ffc53d"
NEON = "#4fd1ff"
INK = "#1a1033"

BASE_CSS = (
    "@keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-7px)}}"
    "@keyframes hop{0%,100%{transform:translateY(0) scale(1,1)}20%{transform:translateY(2px) scale(1.06,.94)}50%{transform:translateY(-14px) scale(.96,1.04)}80%{transform:translateY(0) scale(1.03,.97)}}"
    "@keyframes spin{to{transform:rotate(360deg)}}"
    "@keyframes sway{0%,100%{transform:rotate(-7deg)}50%{transform:rotate(7deg)}}"
    "@keyframes shake{0%,100%{transform:rotate(0)}20%{transform:rotate(-6deg)}40%{transform:rotate(5deg)}60%{transform:rotate(-4deg)}80%{transform:rotate(3deg)}}"
    "@keyframes pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.12)}}"
    "@keyframes glow{0%,100%{opacity:.35}50%{opacity:.9}}"
    "@keyframes rise{0%{transform:translateY(8px);opacity:0}30%{opacity:1}100%{transform:translateY(-22px);opacity:0}}"
    "@keyframes drop{0%{transform:translateY(-4px);opacity:0}25%{opacity:1}100%{transform:translateY(14px);opacity:0}}"
    "@keyframes wave{0%,100%{transform:rotate(0)}25%{transform:rotate(-28deg)}75%{transform:rotate(18deg)}}"
    "@keyframes nod{0%,100%{transform:translateY(0) rotate(0)}30%{transform:translateY(5px) rotate(4deg)}60%{transform:translateY(0) rotate(0)}}"
    "@keyframes peek{0%,100%{transform:translateX(0)}40%,60%{transform:translateX(-5px)}}"
    "@keyframes splitL{0%,30%{transform:translate(0,0) rotate(0)}100%{transform:translate(-7px,4px) rotate(-12deg)}}"
    "@keyframes splitR{0%,30%{transform:translate(0,0) rotate(0)}100%{transform:translate(7px,4px) rotate(12deg)}}"
    "@keyframes clapL{0%,100%{transform:translateX(0) rotate(0)}50%{transform:translateX(9px) rotate(8deg)}}"
    "@keyframes clapR{0%,100%{transform:translateX(0) rotate(0)}50%{transform:translateX(-9px) rotate(-8deg)}}"
    "@keyframes jitter{0%,100%{transform:translate(0,0)}25%{transform:translate(-3px,1px)}50%{transform:translate(2px,-1px)}75%{transform:translate(-1px,0)}}"
    "@keyframes flame{0%,100%{transform:scale(1,1)}50%{transform:scale(1.06,1.14)}}"
    ".a{transform-box:fill-box;transform-origin:center}"
    ".ab{transform-box:fill-box;transform-origin:50% 100%}"
    "@media (prefers-reduced-motion:reduce){*{animation:none!important}}"
)


def anim(name: str, dur: float, extra: str = "", origin: str = "a") -> str:
    """class + style สำหรับ element ที่เคลื่อนไหว (เล่น 3 รอบ)"""
    assert 1.0 <= dur <= 3.0, "รอบละ 1–3 วิ"
    return f'class="{origin}" style="animation:{name} {dur}s ease-in-out {extra}3 both"'


def svg(body: str, label: str) -> str:
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" role="img" '
        f'aria-label="{label}"><defs>'
        f'<linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{PURPLE[0]}"/><stop offset="1" stop-color="{PURPLE[1]}"/></linearGradient>'
        f'<linearGradient id="y" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe680"/><stop offset="1" stop-color="{BOLT}"/></linearGradient>'
        '<radialGradient id="g"><stop offset="0" stop-color="#b9a4ff" stop-opacity=".9"/><stop offset="1" stop-color="#b9a4ff" stop-opacity="0"/></radialGradient>'
        f"</defs><style>{BASE_CSS}</style>{body}</svg>"
    )


def text(t: str, y: int = 116, size: int = 22, fill: str = "url(#y)") -> str:
    return (
        f'<text x="64" y="{y}" text-anchor="middle" font-family="Arial Black,Arial,Helvetica,sans-serif" font-weight="900" '
        f'font-size="{size}" fill="{fill}" stroke="{INK}" stroke-width="5" paint-order="stroke" stroke-linejoin="round">{t}</text>'
    )


# ───── ตัวละคร Volt ─────
EYES = {
    "happy": '<path d="M44 58q6-8 12 0M72 58q6-8 12 0" fill="none" stroke="#1a1033" stroke-width="5" stroke-linecap="round"/>',
    "open": '<ellipse cx="50" cy="58" rx="8" ry="10" fill="#fff"/><ellipse cx="78" cy="58" rx="8" ry="10" fill="#fff"/>'
    '<circle cx="52" cy="60" r="4.5" fill="#1a1033"/><circle cx="80" cy="60" r="4.5" fill="#1a1033"/><circle cx="54" cy="57" r="1.6" fill="#fff"/><circle cx="82" cy="57" r="1.6" fill="#fff"/>',
    "wide": '<circle cx="49" cy="57" r="11" fill="#fff"/><circle cx="79" cy="57" r="11" fill="#fff"/>'
    '<circle cx="49" cy="58" r="6" fill="#1a1033"/><circle cx="79" cy="58" r="6" fill="#1a1033"/><circle cx="52" cy="55" r="2.4" fill="#fff"/><circle cx="82" cy="55" r="2.4" fill="#fff"/>',
    "closed": '<path d="M43 60q7 6 14 0M71 60q7 6 14 0" fill="none" stroke="#1a1033" stroke-width="5" stroke-linecap="round"/>',
    "flat": '<path d="M42 59h15M71 59h15" stroke="#1a1033" stroke-width="5" stroke-linecap="round"/>',
    "sleep": '<path d="M42 61q8 5 16 0M70 61q8 5 16 0" fill="none" stroke="#1a1033" stroke-width="4" stroke-linecap="round"/>',
    "focus": '<path d="M40 50l16 5M88 50l-16 5" stroke="#1a1033" stroke-width="5" stroke-linecap="round"/>'
    '<ellipse cx="50" cy="61" rx="6" ry="7" fill="#fff"/><ellipse cx="78" cy="61" rx="6" ry="7" fill="#fff"/><circle cx="51" cy="62" r="3.5" fill="#1a1033"/><circle cx="79" cy="62" r="3.5" fill="#1a1033"/>',
    "grr": '<path d="M41 49l15 7M87 49l-15 7" stroke="#1a1033" stroke-width="5" stroke-linecap="round"/>'
    '<path d="M44 61q6-5 12 0M72 61q6-5 12 0" fill="none" stroke="#1a1033" stroke-width="5" stroke-linecap="round"/>',
    "sad": '<path d="M42 52l13-4M86 52l-13-4" stroke="#1a1033" stroke-width="4" stroke-linecap="round"/>'
    '<ellipse cx="50" cy="61" rx="6" ry="7.5" fill="#fff"/><ellipse cx="78" cy="61" rx="6" ry="7.5" fill="#fff"/><circle cx="50" cy="63" r="3.6" fill="#1a1033"/><circle cx="78" cy="63" r="3.6" fill="#1a1033"/>',
    "think": '<path d="M42 50q8-5 15 0" fill="none" stroke="#1a1033" stroke-width="4" stroke-linecap="round"/>'
    '<ellipse cx="50" cy="59" rx="6" ry="7.5" fill="#fff"/><ellipse cx="78" cy="59" rx="6" ry="7.5" fill="#fff"/><circle cx="53" cy="56" r="3.6" fill="#1a1033"/><circle cx="81" cy="56" r="3.6" fill="#1a1033"/>',
    "star": '<path d="M50 49l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z" fill="url(#y)" stroke="#1a1033" stroke-width="2" stroke-linejoin="round"/>'
    '<path d="M78 49l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z" fill="url(#y)" stroke="#1a1033" stroke-width="2" stroke-linejoin="round"/>',
    "heart": '<path d="M50 66l-9-9a5.5 5.5 0 0 1 9-6 5.5 5.5 0 0 1 9 6z" fill="#ff4d8d" stroke="#1a1033" stroke-width="2"/>'
    '<path d="M78 66l-9-9a5.5 5.5 0 0 1 9-6 5.5 5.5 0 0 1 9 6z" fill="#ff4d8d" stroke="#1a1033" stroke-width="2"/>',
}
MOUTHS = {
    "smile": '<path d="M54 74q10 9 20 0" fill="none" stroke="#1a1033" stroke-width="5" stroke-linecap="round"/>',
    "grin": '<path d="M50 72q14 16 28 0z" fill="#1a1033"/><path d="M56 80q8 5 16 0" fill="#ff7aa8"/>',
    "laugh": '<path d="M47 70q17 22 34 0z" fill="#1a1033"/><path d="M54 81q10 7 20 0" fill="#ff7aa8"/>',
    "o": '<ellipse cx="64" cy="78" rx="6" ry="7" fill="#1a1033"/>',
    "flat": '<path d="M55 77h18" stroke="#1a1033" stroke-width="5" stroke-linecap="round"/>',
    "wavy": '<path d="M52 79q4-4 8 0t8 0 8 0" fill="none" stroke="#1a1033" stroke-width="4" stroke-linecap="round"/>',
    "frown": '<path d="M55 81q9-8 18 0" fill="none" stroke="#1a1033" stroke-width="5" stroke-linecap="round"/>',
    "side": '<path d="M58 77q8 3 14-3" fill="none" stroke="#1a1033" stroke-width="5" stroke-linecap="round"/>',
    "teeth": '<rect x="50" y="71" width="28" height="12" rx="5" fill="#fff" stroke="#1a1033" stroke-width="3.5"/><path d="M59 71v12M69 71v12" stroke="#1a1033" stroke-width="2"/>',
}


def volt(eyes: str, mouth: str, extra_face: str = "", blush: bool = True, body_style: str = "") -> str:
    """ก้อนกลม + เสาสายฟ้า + หน้า (ไม่มีแขน — ใส่แยกตามท่า)"""
    cheeks = '<ellipse cx="40" cy="72" rx="6" ry="4" fill="#ff8ec7" opacity=".55"/><ellipse cx="88" cy="72" rx="6" ry="4" fill="#ff8ec7" opacity=".55"/>' if blush else ""
    return (
        f'<g {body_style}>'
        f'<path d="M64 22v10" stroke="{EDGE}" stroke-width="4" stroke-linecap="round"/>'
        f'<path d="M66 8l-9 13h7l-3 11 10-15h-7z" fill="url(#y)" stroke="{INK}" stroke-width="2.5" stroke-linejoin="round"/>'
        f'<path d="M64 30c26 0 40 18 40 42 0 22-16 34-40 34S24 94 24 72c0-24 14-42 40-42z" fill="url(#b)" stroke="{EDGE}" stroke-width="4"/>'
        '<path d="M44 40q10-6 20-5" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="5" stroke-linecap="round"/>'
        f"{cheeks}{EYES[eyes]}{MOUTHS[mouth]}{extra_face}</g>"
    )


def arm(x: int, y: int, rot: int, style: str = "") -> str:
    """แขนกลมสั้น (มือเปิด ไม่มีท่านิ้ว)"""
    return (
        f'<g transform="translate({x} {y}) rotate({rot})"><g {style}>'
        f'<path d="M0 0q-4-14 2-22" fill="none" stroke="{EDGE}" stroke-width="9" stroke-linecap="round"/>'
        f'<path d="M0 0q-4-14 2-22" fill="none" stroke="#8a67ff" stroke-width="5" stroke-linecap="round"/>'
        f'<circle cx="2" cy="-24" r="7" fill="#9b7bff" stroke="{EDGE}" stroke-width="3"/></g></g>'
    )


def sparkle(x: int, y: int, r: int = 6, color: str = "#fff", delay: float = 0) -> str:
    return (
        f'<path d="M{x} {y - r}q1 {r - 1} {r} {r}q-{r - 1} 1-{r} {r}q-1-{r - 1}-{r}-{r}q{r - 1}-1 {r}-{r}z" fill="{color}" '
        f'{anim("pulse", 1.4, f"{delay}s ")}/>'
    )


def bolt(x: int, y: int, s: float = 1, style: str = "") -> str:
    return (
        f'<g transform="translate({x} {y}) scale({s})"><g {style}><path d="M6-22l-16 24h11l-5 20 17-26h-11z" fill="url(#y)" stroke="{INK}" stroke-width="3" stroke-linejoin="round"/></g></g>'
    )


def heart(x: int, y: int, s: float = 1, fill: str = "#ff4d8d", style: str = "") -> str:
    return (
        f'<g transform="translate({x} {y}) scale({s})"><g {style}><path d="M0 14L-15 -1a9 9 0 0 1 15-10 9 9 0 0 1 15 10z" fill="{fill}" stroke="{INK}" stroke-width="3" stroke-linejoin="round"/></g></g>'
    )


def glow_disc(r: int = 54, dur: float = 2.0) -> str:
    return f'<circle cx="64" cy="66" r="{r}" fill="url(#g)" {anim("glow", dur)}/>'


# ───── แพ็ก Arena Hype ─────
HYPE = {
    "gg": ("GG", glow_disc() + f'<g {anim("hop", 1.4, origin="ab")}>' + volt("happy", "grin") + arm(26, 78, -40) + arm(102, 78, 40) + "</g>" + text("GG", 120, 30)),
    "mvp": ("MVP",
        f'<g transform="translate(64 60)"><g {anim("spin", 3.0)}><path d="M0-56l13 37 39 1-31 24 11 38L0 21l-32 23 11-38-31-24 39-1z" fill="url(#y)" opacity=".9" stroke="{INK}" stroke-width="3" stroke-linejoin="round"/></g></g>'
        + glow_disc(40, 1.5) + f'<g transform="translate(0 6) scale(.82) translate(14 4)">' + volt("star", "grin") + "</g>" + text("MVP", 120, 28)),
    "clutch": ("CLUTCH",
        f'<g {anim("pulse", 1.2)}>' + volt("focus", "flat", '<path d="M92 44q6 8 0 12q-6-4 0-12z" fill="#7fd8ff" stroke="#1a1033" stroke-width="2"/>') + "</g>"
        + text("CLUTCH", 120, 22)),
    "letsgo": ("LET'S GO",
        f'<g {anim("hop", 1.1, origin="ab")}>' + volt("happy", "laugh") + arm(30, 62, -20, anim("wave", 1.1)) + arm(98, 62, 20, anim("wave", 1.1, "0.2s ")) + "</g>"
        + text("LET'S GO", 120, 20)),
    "combo": ("x3",
        bolt(34, 58, 1.2, anim("pulse", 1.2)) + bolt(64, 48, 1.5, anim("pulse", 1.2, "0.2s ")) + bolt(94, 58, 1.2, anim("pulse", 1.2, "0.4s "))
        + text("x3", 116, 34)),
    "fire": ("",
        f'<g transform="translate(64 112)"><g class="ab" style="animation:flame 1.2s ease-in-out 3 both">'
        '<path d="M-38 0c-10-26 8-40 10-56 10 12 8 22 16 26 0-18 10-34 18-48 6 18 22 32 22 52 6-6 6-14 6-20 12 14 12 32 4 46z" fill="#ff7a2e" stroke="#1a1033" stroke-width="3"/>'
        '<path d="M-22 0c-6-14 4-22 6-30 6 8 6 12 10 14 2-10 6-18 10-26 6 12 14 22 12 42z" fill="url(#y)"/></g></g>'
        + f'<g transform="translate(16 30) scale(.75)">' + volt("focus", "grin") + "</g>"),
    "ready": ("READY?",
        f'<g {anim("bob", 1.6)}>' + volt("open", "smile") + arm(24, 84, -60) + arm(104, 84, 60) + "</g>" + text("READY?", 120, 22)),
    "trophy": ("",
        glow_disc(50, 1.8) + f'<g {anim("hop", 1.3, origin="ab")}>'
        f'<path d="M40 30h48v20c0 18-10 28-24 28S40 68 40 50z" fill="url(#y)" stroke="{INK}" stroke-width="4" stroke-linejoin="round"/>'
        f'<path d="M40 38H28q0 18 16 22M88 38h12q0 18-16 22" fill="none" stroke="{INK}" stroke-width="4"/>'
        f'<path d="M58 78h12v12h10v10H48V90h10z" fill="url(#y)" stroke="{INK}" stroke-width="4" stroke-linejoin="round"/>'
        '<path d="M56 46l5 5 11-11" fill="none" stroke="#5a2fe0" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></g>'
        + sparkle(26, 30) + sparkle(104, 26, 5, "#ffe680", 0.4) + sparkle(106, 88, 4, "#fff", 0.8)),
    "lag": ("LAG",
        f'<g {anim("jitter", 1.5)}>' + volt("flat", "wavy", '<path d="M30 34h8M90 34h8" stroke="#4fd1ff" stroke-width="3"/>') + "</g>"
        + f'<g transform="translate(92 24)"><g {anim("glow", 1.5)}><rect x="-14" y="6" width="5" height="6" rx="1" fill="#4fd1ff" stroke="{INK}" stroke-width="2"/>'
        f'<rect x="-6" y="0" width="5" height="12" rx="1" fill="#2a2f45" stroke="{INK}" stroke-width="2"/><rect x="2" y="-6" width="5" height="18" rx="1" fill="#2a2f45" stroke="{INK}" stroke-width="2"/></g></g>'
        + text("LAG", 120, 28)),
    "afk": ("AFK zZ",
        f'<g {anim("bob", 2.4)}>' + volt("sleep", "o", blush=True) + "</g>"
        + f'<g {anim("rise", 2.4)}><text x="96" y="34" font-family="Arial Black,Arial,sans-serif" font-weight="900" font-size="20" fill="#fff" stroke="{INK}" stroke-width="4" paint-order="stroke">zZ</text></g>'
        + text("AFK", 120, 28)),
    "dance": ("",
        f'<g {anim("sway", 1.0, origin="ab")}>' + volt("happy", "grin") + arm(28, 66, -30, anim("wave", 1.0)) + arm(100, 66, 30, anim("wave", 1.0, "0.5s ")) + "</g>"
        + sparkle(18, 24, 5, "#ffe680") + sparkle(110, 20, 6, "#4fd1ff", 0.5) + sparkle(112, 100, 4, "#fff", 0.9)),
    "rage": ("",
        f'<g {anim("shake", 1.3)}>' + volt("grr", "teeth", '<path d="M86 34l6-6M92 40l8-2M80 30l2-8" stroke="#ff5a5a" stroke-width="4" stroke-linecap="round"/>') + "</g>"
        + f'<g transform="translate(64 112)"><g {anim("shake", 1.3, "0.1s ")}>'
        f'<path d="M-30-8q-8 0-8 10t10 10h20l4-6 4 6h20q10 0 10-10t-8-10z" fill="#3a3f5c" stroke="{INK}" stroke-width="3" stroke-linejoin="round"/>'
        '<path d="M2-8l-6 9 7 5-4 6" fill="none" stroke="#ffe680" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
        '<circle cx="-20" cy="2" r="3" fill="#4fd1ff"/><circle cx="20" cy="2" r="3" fill="#ff4d8d"/></g></g>'),
}

# ───── แพ็ก Vibes (ไม่มีอักษร) ─────
TEAR_L = '<path d="M40 64q-4 10 0 14q4-4 0-14z" fill="#7fd8ff" stroke="#1a1033" stroke-width="2" class="a" style="animation:drop 1.2s ease-in 3 both"/>'
TEAR_R = '<path d="M88 64q-4 10 0 14q4-4 0-14z" fill="#7fd8ff" stroke="#1a1033" stroke-width="2" class="a" style="animation:drop 1.2s ease-in .3s 3 both"/>'
VIBES = {
    "lol": ("", f'<g {anim("shake", 1.2)}>' + volt("closed", "laugh", TEAR_L + TEAR_R, blush=True) + "</g>"),
    "love": ("",
        heart(64, 64, 2.6, "#ff4d8d", anim("pulse", 1.2)) + heart(22, 30, 0.8, "#ff8ec7", anim("rise", 1.8)) + heart(106, 34, 0.7, "#ffe680", anim("rise", 1.8, "0.6s "))
        + heart(100, 100, 0.6, "#b9a4ff", anim("rise", 1.8, "1.2s "))),
    "sus": ("",
        volt("flat", "side", '<g class="a" style="animation:peek 2s ease-in-out 3 both"><ellipse cx="50" cy="60" rx="7" ry="5" fill="#fff"/><ellipse cx="78" cy="60" rx="7" ry="5" fill="#fff"/>'
             '<circle cx="47" cy="60" r="3.5" fill="#1a1033"/><circle cx="75" cy="60" r="3.5" fill="#1a1033"/></g>'
             '<path d="M42 54h16M70 54h16" stroke="#1a1033" stroke-width="4" stroke-linecap="round"/>', blush=False)),
    "dead": ("",
        f'<g {anim("shake", 1.4)}>'
        f'<path d="M64 20c26 0 42 18 42 40 0 14-6 22-14 26v14H36V86c-8-4-14-12-14-26 0-22 16-40 42-40z" fill="#f4f1ff" stroke="{EDGE}" stroke-width="4" stroke-linejoin="round"/>'
        '<ellipse cx="48" cy="60" rx="10" ry="11" fill="#2e1a86"/><ellipse cx="80" cy="60" rx="10" ry="11" fill="#2e1a86"/>'
        '<path d="M44 58q4-5 8 0M76 58q4-5 8 0" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>'
        '<path d="M60 76l4-6 4 6z" fill="#2e1a86"/><path d="M46 90h36M52 86v10M60 86v10M68 86v10M76 86v10" stroke="#2e1a86" stroke-width="3" stroke-linecap="round"/>'
        '<path d="M66 8l-9 13h7l-3 11 10-15h-7z" fill="url(#y)" stroke="#1a1033" stroke-width="2.5" stroke-linejoin="round"/></g>'
        + '<path d="M30 70q-4 10 0 14q4-4 0-14z" fill="#7fd8ff" stroke="#1a1033" stroke-width="2" class="a" style="animation:drop 1.4s ease-in 3 both"/>'
        + '<path d="M98 70q-4 10 0 14q4-4 0-14z" fill="#7fd8ff" stroke="#1a1033" stroke-width="2" class="a" style="animation:drop 1.4s ease-in .4s 3 both"/>'),
    "wow": ("", glow_disc(56, 1.6) + volt("wide", "o") + sparkle(22, 28, 7, "#ffe680") + sparkle(106, 30, 6, "#fff", 0.5) + sparkle(108, 96, 5, "#4fd1ff", 1.0) + sparkle(20, 98, 5, "#fff", 0.7)),
    "bruh": ("", f'<g class="ab" style="animation:sway 3s ease-in-out 3 both">' + volt("flat", "flat", '<path d="M40 52h18M70 52h18" stroke="#1a1033" stroke-width="3" stroke-linecap="round" opacity=".6"/>', blush=False) + "</g>"),
    "hi": ("", f'<g {anim("bob", 1.6)}>' + volt("happy", "smile") + "</g>" + arm(102, 72, 30, f'class="ab" style="animation:wave 1s ease-in-out 3 both"')),
    "heartbreak": ("",
        f'<g transform="translate(64 66) scale(2.6)">'
        f'<g class="a" style="animation:splitL 1.6s ease-in-out 3 both"><path d="M0 14L-15 -1a9 9 0 0 1 15-10l-3 7 4 5-3 5z" fill="#ff4d8d" stroke="{INK}" stroke-width="1.6" stroke-linejoin="round"/></g>'
        f'<g class="a" style="animation:splitR 1.6s ease-in-out 3 both"><path d="M0 14L15 -1a9 9 0 0 0-15-10l-3 7 4 5-3 5z" fill="#ff4d8d" stroke="{INK}" stroke-width="1.6" stroke-linejoin="round"/></g></g>'
        + '<path d="M30 104q-4 8 0 12q4-4 0-12z" fill="#7fd8ff" stroke="#1a1033" stroke-width="2" class="a" style="animation:drop 1.6s ease-in 3 both"/>'),
    "clap": ("",
        sparkle(30, 26, 6, "#ffe680") + sparkle(98, 24, 6, "#ffe680", 0.3)
        + f'<g transform="translate(46 70) rotate(-20)"><g class="a" style="animation:clapL 1s ease-in-out 3 both"><rect x="-14" y="-26" width="28" height="44" rx="14" fill="#9b7bff" stroke="{EDGE}" stroke-width="4"/></g></g>'
        + f'<g transform="translate(82 70) rotate(20)"><g class="a" style="animation:clapR 1s ease-in-out 3 both"><rect x="-14" y="-26" width="28" height="44" rx="14" fill="#8a67ff" stroke="{EDGE}" stroke-width="4"/></g></g>'
        + '<path d="M58 106l6-8 6 8" fill="none" stroke="#ffe680" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'),
    "think": ("",
        volt("think", "side") + arm(80, 104, -10)
        + f'<g {anim("bob", 2.0)}><circle cx="100" cy="30" r="5" fill="#fff" stroke="{INK}" stroke-width="2"/><circle cx="110" cy="18" r="7" fill="#fff" stroke="{INK}" stroke-width="2"/></g>'),
    "splash": ("",
        f'<g {anim("hop", 1.3, origin="ab")}>' + volt("happy", "laugh") + "</g>"
        + "".join(
            f'<path d="M{x} {y}q-6 12 0 16q6-4 0-16z" fill="#4fd1ff" stroke="#1a1033" stroke-width="2" class="a" style="animation:rise 1.3s ease-out {d}s 3 both"/>'
            for x, y, d in [(20, 70, 0), (108, 66, 0.2), (30, 40, 0.4), (100, 36, 0.6), (14, 100, 0.3), (114, 96, 0.5)]
        )),
    "ok": ("", f'<g class="a" style="animation:nod 1.2s ease-in-out 3 both">' + volt("happy", "smile") + "</g>"),
}

LABELS = {
    "gg": "GG", "mvp": "MVP", "clutch": "Clutch", "letsgo": "Let's go", "combo": "Combo x3", "fire": "On fire", "ready": "Ready?",
    "trophy": "Trophy", "lag": "Lag", "afk": "AFK", "dance": "Victory dance", "rage": "Rage",
    "lol": "LOL", "love": "Love", "sus": "Sus", "dead": "Dead", "wow": "Wow", "bruh": "Bruh", "hi": "Hi",
    "heartbreak": "Heartbreak", "clap": "Clap", "think": "Thinking", "splash": "Splash", "ok": "OK",
}


def still(s: str) -> str:
    return s.replace("</style>", "*{animation:none!important}</style>", 1)


def main():
    for pack, items in (("hype", HYPE), ("vibes", VIBES)):
        (ROOT / pack / "still").mkdir(parents=True, exist_ok=True)
        for name, (_, body) in items.items():
            s = svg(body, LABELS[name])
            assert len(s.encode()) <= 40 * 1024, name
            (ROOT / pack / f"{name}.svg").write_text(s, encoding="utf-8")
            (ROOT / pack / "still" / f"{name}.svg").write_text(still(s), encoding="utf-8")
            print(f"{pack}/{name}.svg {len(s.encode())} B")


if __name__ == "__main__":
    main()
