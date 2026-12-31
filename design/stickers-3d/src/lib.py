# ปั้นสติกเกอร์ 3D ด้วย Blender (bpy) · หน่วย = ตาราง 128 เดิม · x ขวา, z ขึ้น, y ลบ = เข้าหากล้อง
import bpy,math
from mathutils import Vector
S={}
def rgb(h):
    h=h.lstrip('#');c=[int(h[i:i+2],16)/255 for i in(0,2,4)]
    return [v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in c]+[1]
def mat(c,rough=.38,metal=0,emit=0,coat=.35,trans=0):
    k=(c,rough,metal,emit,coat,trans)
    if k in S and S[k].name in bpy.data.materials: return S[k]
    m=bpy.data.materials.new('m');m.use_nodes=True;b=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED').inputs
    b['Base Color'].default_value=rgb(c);b['Roughness'].default_value=rough;b['Metallic'].default_value=metal;b['Coat Weight'].default_value=coat;b['Coat Roughness'].default_value=.15
    if emit: b['Emission Color'].default_value=rgb(c);b['Emission Strength'].default_value=emit
    if trans: b['Alpha'].default_value=1-trans
    S[k]=m;return m
def X(px): return px-64
def Z(py): return 64-py
LAYER=['A']
def reg(o,m,smooth=True):
    o.data.materials.clear();o.data.materials.append(m if not isinstance(m,str) else mat(m))
    if smooth and o.type=='MESH':
        for p in o.data.polygons:p.use_smooth=True
    o['layer']=LAYER[0];return o
def layer(n): LAYER[0]=n
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True);S.clear();LAYER[0]='A'
    s=bpy.context.scene;s.render.engine='CYCLES';s.cycles.samples=28;s.cycles.use_denoising=True;s.render.film_transparent=True
    s.view_settings.view_transform='Standard';s.render.resolution_x=s.render.resolution_y=384;s.render.image_settings.color_mode='RGBA'
    s.cycles.max_bounces=5
    w=bpy.data.worlds.new('w');s.world=w;w.use_nodes=True;nt=w.node_tree;bg=next(n for n in nt.nodes if n.type=='BACKGROUND')
    tc=nt.nodes.new('ShaderNodeTexCoord');sp=nt.nodes.new('ShaderNodeSeparateXYZ');r=nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(tc.outputs['Generated'],sp.inputs[0]);nt.links.new(sp.outputs['Z'],r.inputs[0]);nt.links.new(r.outputs[0],bg.inputs[0])
    r.color_ramp.elements[0].position=.0;r.color_ramp.elements[0].color=(.42,.40,.50,1);r.color_ramp.elements[1].position=.75;r.color_ramp.elements[1].color=(1,1,1,1);bg.inputs[1].default_value=.72
    for rot,e,a,c in(((48,-28,0),2.6,30,(1,.96,.9)),((60,55,0),.7,40,(.8,.9,1)),((-65,20,0),1.0,20,(1,1,1))):
        l=bpy.data.lights.new('s','SUN');l.energy=e;l.angle=math.radians(a);l.color=c;o=bpy.data.objects.new('s',l);o.rotation_euler=[math.radians(v) for v in rot];s.collection.objects.link(o)
    cam=bpy.data.cameras.new('c');cam.lens=170;cam.clip_end=5000;o=bpy.data.objects.new('c',cam);s.collection.objects.link(o)
    d=128*170/36;el=math.radians(7);o.location=(0,-d*math.cos(el),d*math.sin(el));o.rotation_euler=(math.pi/2-el,0,0);s.camera=o
def sph(px,py,rx,rz,c,y=0,ry=None,rot=0,seg=40):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg,ring_count=seg//2,location=(X(px),y,Z(py)));o=bpy.context.object
    o.scale=(rx,ry or min(rx,rz),rz);o.rotation_euler=(0,math.radians(rot),0);return reg(o,c)
def drop(px,py,w,h,c,y=0,d=None,rot=0,p=.75):   # หยดน้ำ/หู: แหลมบน
    o=sph(px,py,1,1,c,y,1,rot)
    for v in o.data.vertices:
        t=(v.co.z+1)/2;k=(1-t)**p*1.45 if t>.35 else 1;k=min(k,1);r=math.hypot(v.co.x,v.co.y)
        v.co.x*=k;v.co.y*=k
    o.scale=(w,d or w*.6,h);return o
def tube(pts,r,c,cyc=False,res=6):
    cu=bpy.data.curves.new('t','CURVE');cu.dimensions='3D';cu.bevel_depth=r;cu.bevel_resolution=res;sp=cu.splines.new('POLY');sp.points.add(len(pts)-1)
    for q,p in zip(sp.points,pts): q.co=(*p,1)
    sp.use_cyclic_u=cyc;sp.use_smooth=True;o=bpy.data.objects.new('t',cu);bpy.context.scene.collection.objects.link(o);reg(o,c)
    if not cyc:
        for p in(pts[0],pts[-1]):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=16,ring_count=8,location=p,radius=r);reg(bpy.context.object,c)
    return o
def T(pts,r,c,y=0,**k): return tube([(X(t[0]),(t[2] if len(t)>2 else y),Z(t[1])) for t in pts],r,c,**k)
def bez(*p,n=14):
    out=[]
    for i in range(n+1):
        t=i/n;q=[Vector(v) for v in p]
        while len(q)>1:q=[a.lerp(b,t) for a,b in zip(q,q[1:])]
        out.append(tuple(q[0]))
    return out
def box(px,py,w,h,c,y=0,d=10,r=3,rot=(0,0,0),seg=4):
    bpy.ops.mesh.primitive_cube_add(size=1,location=(X(px),y,Z(py)));o=bpy.context.object;o.scale=(w,d,h);bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    o.rotation_euler=[math.radians(v) for v in rot]
    if r: b=o.modifiers.new('b','BEVEL');b.width=min(r,w*.49,h*.49,d*.49);b.segments=seg;b.limit_method='NONE'
    return reg(o,c)
def cyl(px,py,r1,r2,h,c,y=0,rot=(0,0,0),bv=1.2,seg=48):   # แกนตั้ง
    bpy.ops.mesh.primitive_cone_add(vertices=seg,radius1=r1,radius2=r2,depth=h,location=(X(px),y,Z(py)));o=bpy.context.object;o.rotation_euler=[math.radians(v) for v in rot]
    if bv: b=o.modifiers.new('b','BEVEL');b.width=bv;b.segments=3;b.limit_method='ANGLE'
    reg(o,c)
    return o
def disc(px,py,r,d,c,y=0,tilt=(0,0),bv=1.2): return cyl(px,py,r,r,d,c,y,(90+tilt[0],0,tilt[1]),bv)
def ext(poly,c,y=0,d=6,bv=1.6,holes=()):   # แผ่นหนาจากเส้นรอบรูป
    cu=bpy.data.curves.new('e','CURVE');cu.dimensions='2D';cu.fill_mode='BOTH';cu.extrude=max(d/2-bv,.1);cu.bevel_depth=bv;cu.bevel_resolution=4;cu.offset=-bv*.6
    for pl in(poly,*holes):
        sp=cu.splines.new('POLY');sp.points.add(len(pl)-1)
        for q,(a,b) in zip(sp.points,pl): q.co=(X(a),Z(b),0,1)
        sp.use_cyclic_u=True
    o=bpy.data.objects.new('e',cu);o.rotation_euler=(math.pi/2,0,0);o.location=(0,y,0);bpy.context.scene.collection.objects.link(o);return reg(o,c)
def heartP(x,y,s): 
    a=bez((x,y+s*.95),(x-s*1.75,y-s*.05),(x-s*.95,y-s*1.25),(x,y-s*.35));b=bez((x,y-s*.35),(x+s*.95,y-s*1.25),(x+s*1.75,y-s*.05),(x,y+s*.95));return a[:-1]+b[:-1]
def starP(x,y,R,r=.52,n=5): return [(x+(R if i%2==0 else R*r)*math.sin(math.pi*i/n),y-(R if i%2==0 else R*r)*math.cos(math.pi*i/n)) for i in range(2*n)]
def ellP(x,y,a,b,n=28): return [(x+a*math.cos(2*math.pi*i/n),y+b*math.sin(2*math.pi*i/n)) for i in range(n)]
def heart(x,y,s,c='#FF3D74',yy=-20): return ext(heartP(x,y,s),mat(c,.25),yy,s*.9,s*.3)
def star(x,y,s,c='#FFC21A',yy=-20): return ext(starP(x,y,s),mat(c,.25),yy,s*.8,s*.24)
def decal(poly,c,surf,off=.5,rings=5):
    cx=sum(p[0] for p in poly)/len(poly);cy=sum(p[1] for p in poly)/len(poly);n=len(poly);v=[(X(cx),surf(cx,cy)-off,Z(cy))];f=[]
    for k in range(1,rings+1):
        for a,b in poly:
            x=cx+(a-cx)*k/rings;y=cy+(b-cy)*k/rings;v.append((X(x),surf(x,y)-off*(1 if k<rings else .2),Z(y)))
    for i in range(n): f.append((0,1+(i+1)%n,1+i))
    for k in range(rings-1):
        for i in range(n):
            a=1+k*n+i;b=1+k*n+(i+1)%n;f.append((a,b,b+n,a+n))
    me=bpy.data.meshes.new('d');me.from_pydata(v,[],f);o=bpy.data.objects.new('d',me);bpy.context.scene.collection.objects.link(o);return reg(o,c)
def ell_surf(px,py,rx,rz,ry,y=0):
    def s(a,b):
        t=1-((a-px)/rx)**2-((b-py)/rz)**2;return y-ry*math.sqrt(max(t,.02))
    return s
INK='#2B1836'
def face(surf,eye='dot',mouth='smile',x=64,y=50,dx=13,cheek='#FF86A3',ink=None,scale=1,my=None):
    k=scale;m=ink or mat(INK,.12,coat=1);my=my or y+11*k
    line=lambda pts,r=1.75*k: tube([(X(a),surf(a,b)-.9,Z(b)) for a,b in pts],r,m)
    for sx in(-1,1):
        ex=x+dx*sx;e=eye
        if e=='wink': e='dot' if sx<0 else 'happy'
        if e in('dot','sad'):
            r=5*k if e=='dot' else 6*k;sph(ex,y,r,r*1.22,m,surf(ex,y)-.6,2.6)
            if ink is None: sph(ex+1.7*k,y-2.6*k,2*k,2.2*k,mat('#FFFFFF',.2,emit=.6),surf(ex,y)-2.7,1);sph(ex-1.7*k,y+2.6*k,1*k,1*k,mat('#FFFFFF',.2,emit=.6),surf(ex,y)-2.6,.8)
            if e=='sad': line([(ex-5*sx,y-13*k),(ex+5*sx,y-10*k)] if 0 else [(ex-4.5*sx,y-12.5*k),(ex+5*sx,y-9.5*k)],1.4*k);drop(ex+4*sx,y+11*k,3*k,5*k,mat('#5CC8FF',.08,coat=1),surf(ex,y+9)-2)
        elif e=='happy': line([(ex-6*k+12*k*i/10,y+2.5*k-7.5*k*math.sin(math.pi*i/10)) for i in range(11)],1.9*k)
        elif e=='sleep': line([(ex-6*k+12*k*i/10,y-1+5.5*k*math.sin(math.pi*i/10)) for i in range(11)],1.8*k)
        elif e=='laugh': line([(ex+5*sx*k,y-5*k),(ex-4*sx*k,y),(ex+5*sx*k,y+5*k)],1.9*k)
        elif e=='star': star(ex,y,8.5*k,yy=surf(ex,y)-2)
        elif e=='heart': heart(ex,y,7.5*k,yy=surf(ex,y)-2)
        elif e=='dizzy': line([(ex+(6-i*.24)*k*math.cos(i*.62),y+(6-i*.24)*k*math.sin(i*.62)) for i in range(24)],1.2*k)
        if cheek: decal(ellP(ex+7.5*sx*k,y+9.5*k,4.8*k,3.2*k),mat(cheek,.6,coat=0),surf,.45)
    if mouth=='smile': line([(x-6*k+12*k*i/10,my+5*k*math.sin(math.pi*i/10)) for i in range(11)])
    elif mouth=='cat':
        line([(x-7*k+7*k*i/8,my+3.6*k*math.sin(math.pi*i/8)) for i in range(9)],1.5*k);line([(x+7*k*i/8,my+3.6*k*math.sin(math.pi*i/8)) for i in range(9)],1.5*k)
    elif mouth=='open':
        pl=[(x-8*k+16*k*i/8,my-2*k) for i in range(9)]+[(x+8*k*math.cos(t),my-2*k+11.5*k*math.sin(t)) for t in[math.pi*i/14 for i in range(1,14)]]
        decal(pl,mat('#8E1F41',.5) if ink is None else m,surf,.7)
        if ink is None: decal(ellP(x,my+5.6*k,4.6*k,2.8*k),mat('#FF7E97',.4),surf,1.2)
    elif mouth=='o': sph(x,my+3*k,3.4*k,4.2*k,mat('#8E1F41') if ink is None else m,surf(x,my+3)-.2,1.4)
    elif mouth=='sad': line([(x-5*k+10*k*i/10,my+5*k-4.5*k*math.sin(math.pi*i/10)) for i in range(11)])
def arms(pose,c,by=86,front='B'):
    if pose=='wave': sph(41,by+3,6.5,9,c,-15,6.5,25);sph(100,60,7,11.5,c,-10,7,28)
    elif pose=='up': sph(27,60,7,11.5,c,-10,7,-28);sph(101,60,7,11.5,c,-10,7,28)
    elif pose=='hold': layer(front);sph(43,by+2,7,8.5,c,-37,7,-45);sph(85,by+2,7,8.5,c,-37,7,45);layer('A')
    elif pose=='wai':
        T([(43,by+8,-14),(51,by+9,-22),(60,by+1,-27)],5,c);T([(85,by+8,-14),(77,by+9,-22),(68,by+1,-27)],5,c);sph(60.8,by-5,4.6,10,c,-29,4,8);sph(67.2,by-5,4.6,10,c,-29,4,-8)
    else: sph(41,by+3,6.5,9,c,-14,6.5,25);sph(87,by+3,6.5,9,c,-14,6.5,-25)
