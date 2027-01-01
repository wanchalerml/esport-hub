import sys,math,pathlib
from mascot import *
from props import *
O=pathlib.Path('season');O.mkdir(exist_ok=True)
from mathutils import Matrix
def move(f,px,py,rot=0,k=1,y=0,at=(64,24)):   # วาดที่จุด at แล้วย้ายไป px,py เอียง rot
    n=set(bpy.data.objects);f();bpy.context.view_layer.update()
    M=Matrix.Translation((X(px),y,Z(py)))@Matrix.Rotation(math.radians(rot),4,'Y')@Matrix.Scale(k,4)@Matrix.Translation((-X(at[0]),0,-Z(at[1])))
    for o in set(bpy.data.objects)-n: o.matrix_world=M@o.matrix_world
def arc(y0=90,dy=9,w=35,d=27,a0=2,a1=178,n=40):  # เส้นคอด้านหน้า
    return [(w*math.cos(math.radians(a0+(a1-a0)*i/n)),-d*math.sin(math.radians(a0+(a1-a0)*i/n))-3,Z(y0+dy*math.sin(math.radians(a0+(a1-a0)*i/n)))) for i in range(n+1)]
def scarf(c,c2=None):
    p=arc();m=mat(c,.5)
    if not c2: tube(p,4.6,m)
    else:
        for i in range(0,40,4): tube(p[i:i+5],4.6,mat(c2 if (i//4)%2 else c,.5))
    box(80,106,9,17,m,-29,5,2,(0,-10,0));c2 and box(80.700,110,9.200,4,mat(c2,.5),-29.200,5.400,1,(0,-10,0))
def cone(c,band,tip,b=13,h=25):
    cyl(64,13,b,.8,h,mat(c,.4),0,bv=.5);tube([(b*math.cos(t),b*math.sin(t),Z(25)) for t in[2*math.pi*i/40 for i in range(40)]],2.600,mat(band,.5),cyc=True);sph(64,0,4,4,mat(tip,.5),0)
def party():
    cone('#FF4B8B','#FFD43B','#FFD43B',11,22)
    [sph(64+a,y,1.900,1.900,mat('#FFFFFF'),-r,1.2) for a,y,r in((-5,20,9),(3,18,8.500),(0,10,5.500),(6,23,10),(-2,24,10.500))]
def santa():
    cone('#F0283C','#FFFFFF','#FFFFFF',13,24);tube([(13*math.cos(t),13*math.sin(t),Z(25)) for t in[2*math.pi*i/40 for i in range(40)]],3.800,mat('#FFFFFF',.9,coat=0),cyc=True)
def witch():
    cyl(64,13,10,.8,26,mat('#6A35D9',.35,emit=.12),0,bv=.5);cyl(64,25.500,20,19,2.600,mat('#5627BD',.35,emit=.12),0);tube([(10*math.cos(t),10*math.sin(t),Z(22.500)) for t in[2*math.pi*i/40 for i in range(40)]],2.200,mat('#FF9416',.3,emit=.2),cyc=True);box(64,22.500,6,6,mat('#FFD43B',.2),-12,2,.8)
def pumpkin(x,y,k):
    for a in(-6,-3,0,3,6): sph(x+a*k,y,5.500*k,7.500*k,mat('#FF8A1E',.35,emit=.1),-20+abs(a)*.5,5*k)
    T([(x,y-7*k),(x+2*k,y-11*k)],1.500*k,mat('#3E9B45'),-20)
def garland():
    p=arc(91,9,36,29,2,178,11);cs=('#FFC21A','#FFFFFF','#FF7AA8')
    for i,(a,b,c) in enumerate(p): flower(a+64,64-c,cs[i%3],.62,b-2)
def newyear(): move(party,79,31,34,.95,-7,(64,24));firework(15,30,1);firework(114,76,.7)
def cny(): scarf('#E8202E');coin(64,101,7,-34);lantern(15,27,.8);lantern(112,27,.8)
def love():
    for x,y,s,r in((84,29,8,24),): move(lambda:heart(64,24,s,'#FF2F6B',0),x,y,r,1,-20)
    heart(95,39,5,'#FF7AA8',-20);hearts((15,34,8),(112,22,6),(116,84,5))
def songkran(): garland();flower(90,36,'#FF7AA8',.85,-22);[water(*q) for q in((14,36,1.300),(8,58,.9),(113,28,1.100),(119,48,.8))]
def halloween(): move(witch,77,32,30,.95,-9,(64,24));pumpkin(16,104,.9);pumpkin(112,106,.7)
import props;props.moon=lambda *a,**k:None
krath=krathong
def loykrathong(): move(krath,64,106,0,.6,-8,(64,92));flower(90,36,'#FFC21A',.8,-22)
def xmas2(): move(santa,79,31,34,.95,-7,(64,24));scarf('#1FA855','#FFFFFF')
A=dict(newyear=newyear,cny=cny,love=love,songkran=songkran,halloween=halloween,loykrathong=loykrathong,xmas=xmas2)
only=sys.argv[1:] or ['base',*A]
for k in only:
    reset();sc=bpy.context.scene;sc.render.resolution_x=sc.render.resolution_y=512
    if k=='base': aixy('wave','dot','smile')
    else: A[k]()
    sc.render.filepath=str((O/f'{k}.png').resolve());bpy.ops.render.render(write_still=True);print('OK',k,flush=True)
