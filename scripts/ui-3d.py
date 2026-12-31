"""ภาพ 3D ของหน้าว่างในแชท (#ui-refresh-chat · issue #241) — ชุดเดียวกับการ์ดหน้าหลักของแอป (#home-3d)
วาดด้วยชุดเครื่องมือเดิม kit.py (render() เดิม: กล้อง แสง เงา สีเดียวกัน) จาก brand/home-3d/src ของ arena-superapp
  python3 scripts/ui-3d.py <โฟลเดอร์ที่มี kit.py> <โฟลเดอร์ผลลัพธ์ png> hello friends      (ต้องมี bpy)
แล้วย่อเป็น WebP: python3 scripts/ui-3d-webp.py <โฟลเดอร์ png> <โฟลเดอร์ webp ชุดเดิมของแอป>"""
import os
import sys

OUT = os.path.abspath(sys.argv[2])
os.makedirs(OUT, exist_ok=True)
# kit.py เดิมทั้งไฟล์ เปลี่ยนแค่โฟลเดอร์ผลลัพธ์
exec(compile(open(os.path.join(sys.argv[1], "kit.py")).read().replace("/home/claude/icons3d/out", OUT), "kit.py", "exec"))

BLUE, LIME, NAVY, WHITE = "#1e4dd4", "#9be22d", "#0a1020", "#ffffff"


def bubble(w, h, m, side):
    poly(rrect(w, h, h * .42, 12), .42, m, bev=.15, seg=8)
    poly([(side * w * .12, -h * .36), (side * w * .36, -h * .36), (side * w * .36, -h * .74)], .36, m, bev=.06, seg=6)


def face(D, z=0, s=1, y=-.2):
    """หน้ายิ้ม: ตา 2 จุด + ปาก"""
    for x in (-.27, .27):
        sph(.105 * s, (x * s, y, z + .1 * s), D, (1, .5, 1.25))
    tube([(-.2 * s, y - .02, z - .13 * s), (-.1 * s, y - .02, z - .25 * s), (.1 * s, y - .02, z - .25 * s), (.2 * s, y - .02, z - .13 * s)], .042 * s, D)


def hello():
    """รายการแชทว่าง: ฟองแชทยิ้ม + ฟองเล็กมีเครื่องหมายบวก (เริ่มแชทใหม่)"""
    B = mat("b", BLUE, .22, 0, .8); L = mat("l", LIME, .22, 0, .9); W = mat("w", WHITE, .25, 0, .6); N = mat("n", NAVY, .3, 0, .5)
    b = list(bpy.data.objects); bubble(2.05, 1.5, B, -1); face(W, .02, 1.15)
    group(new_since(b), (-.3, -.3, 1.12), (R(-4), R(-5), R(12)))
    b = list(bpy.data.objects); bubble(1.0, .86, L, 1)
    box((.42, .14, .13), (0, -.2, 0), N, .05); box((.13, .14, .42), (0, -.2, 0), N, .05)
    group(new_since(b), (.86, -.2, 2.02), (R(-4), R(6), R(8)))
    render("hello", (2.2, -9, 3), (0, 0, 1.22), 3.1)


def friends():
    """เพื่อนว่าง: เพื่อน 2 คนตัวกลมยิ้ม ยืนข้างกัน"""
    N = mat("n", NAVY, .3, 0, .5); W = mat("w", WHITE, .25, 0, .7, sss=.05)
    def pal(body, loc, rot, s):
        b = list(bpy.data.objects); M = mat("m", body, .22, 0, .85)
        o = sph(.74, (0, 0, .28), M, (1.02, .8, 1)); k = box((3, 3, 1), (0, 0, -.5), None, 0); cut(o, k)
        tor(.70, .045, (0, 0, .045), M).scale = (1.02, .8, 1)
        h = sph(.5, (0, 0, 1.36), W); face(N, 1.36, .8, -.45)
        # หูฟังสีเดียวกับตัว
        tube([(-.52, 0, 1.4), (-.5, 0, 1.75), (0, 0, 2.02), (.5, 0, 1.75), (.52, 0, 1.4)], .06, M)
        for x in (-1, 1):
            sph(.17, (x * .52, 0, 1.36), M, (.62, 1, 1.15))
        group([q for q in new_since(b)], loc, rot, s)
    pal(LIME, (.62, .5, 0), (0, R(3), R(14)), .95)
    pal(BLUE, (-.5, -.35, 0), (0, R(-3), R(10)), 1.05)
    render("friends", (1.6, -9, 3), (.02, 0, 1.02), 3.0)


if __name__ == "__main__":
    for n in sys.argv[3:]:
        reset()
        globals()[n]()
