# มาสคอต AaiixZ 3 แบบ · ใช้ชุดเครื่องมือเดียวกับสติกเกอร์ 3D
from lib import *
from mathutils.bvhtree import BVHTree
def grad(stops,z0,z1,emit=.32,rough=.28,diag=.35,fold=0):   # ไล่สีตามพิกัดจริง ซ้ายล่าง -> ขวาบน
    m=bpy.data.materials.new('g');m.use_nodes=True;nt=m.node_tree;b=next(n for n in nt.nodes if n.type=='BSDF_PRINCIPLED')
    g=nt.nodes.new('ShaderNodeNewGeometry');s=nt.nodes.new('ShaderNodeSeparateXYZ');a=nt.nodes.new('ShaderNodeMath');a.operation='MULTIPLY_ADD';a.inputs[1].default_value=diag
    r=nt.nodes.new('ShaderNodeMapRange');r.inputs[1].default_value=z0;r.inputs[2].default_value=z1;c=nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(g.outputs['Position'],s.inputs[0]);nt.links.new(s.outputs['X'],a.inputs[0]);nt.links.new(s.outputs['Z'],a.inputs[2]);nt.links.new(a.outputs[0],r.inputs[0]);nt.links.new(r.outputs[0],c.inputs[0])
    e=c.color_ramp.elements;e[0].position,e[0].color=stops[0][0],rgb(stops[0][1]);e[1].position,e[1].color=stops[-1][0],rgb(stops[-1][1])
    for p,h in stops[1:-1]: q=e.new(p);q.color=rgb(h)
    out=c.outputs[0]
    if fold:   # ครึ่งขวาสว่างกว่า เหมือนรอยพับของโลโก้
        gt=nt.nodes.new('ShaderNodeMath');gt.operation='GREATER_THAN';gt.inputs[1].default_value=0;nt.links.new(s.outputs['X'],gt.inputs[0])
        mu=nt.nodes.new('ShaderNodeMath');mu.operation='MULTIPLY';mu.inputs[1].default_value=fold;nt.links.new(gt.outputs[0],mu.inputs[0])
        mx=nt.nodes.new('ShaderNodeMixRGB');mx.inputs[2].default_value=(1,1,1,1);nt.links.new(mu.outputs[0],mx.inputs[0]);nt.links.new(out,mx.inputs[1]);out=mx.outputs[0]
    i=b.inputs;nt.links.new(out,i['Base Color']);nt.links.new(out,i['Emission Color']);i['Emission Strength'].default_value=emit;i['Roughness'].default_value=rough;i['Coat Weight'].default_value=.6;i['Coat Roughness'].default_value=.12
    return m
BR=[(0,'#1E4DD4'),(.5,'#119BCC'),(1,'#6ED78B')]
def ray(o,fb=-20):   # ผิวหน้าจริงของวัตถุ มองจากกล้อง
    bpy.context.view_layer.update();dg=bpy.context.evaluated_depsgraph_get();t=BVHTree.FromObject(o,dg);inv=o.matrix_world.inverted()
    def s(px,py):
        p0=inv@Vector((X(px),-200,Z(py)));p1=inv@Vector((X(px),200,Z(py)));h=t.ray_cast(p0,(p1-p0).normalized())
        return (o.matrix_world@h[0]).y if h[0] else fb
    return s
def zmark(x,y,k,yy,c): T([(x-6*k,y-6*k),(x+6*k,y-6*k),(x-6*k,y+6*k),(x+6*k,y+6*k)],2.9*k,c,yy)
def body_a(c):      # ทรงหยดปลายมน = หัวลูกศรนำทาง
    bpy.ops.mesh.primitive_uv_sphere_add(segments=96,ring_count=64,location=(0,0,Z(63)));o=bpy.context.object
    for v in o.data.vertices:
        r=math.hypot(v.co.x,v.co.y)
        if r<1e-6: continue
        a=(1-v.co.z)/2;k=min(1,a/.6)**.36;v.co.x*=k;v.co.y*=k
    o.scale=(43,31,42);reg(o,c);s=o.modifiers.new('s','SMOOTH');s.iterations=14;s.factor=.5;return o
def aixy(pose='down',eye='dot',mouth='smile',up=0):   # อิ๊กซี่
    g=grad(BR,-44,44,fold=.12);w=mat('#F6FFFC',.4,emit=.12);y=mat('#FFC933',.22,emit=.3);dk=mat('#1B46C4',.3,emit=.15);ar=mat('#1583D6',.3,emit=.2)
    for s in(-1,1): sph(64+s*15,103,11,7.5,dk,-5,13)
    b=body_a(g);h=ray(b);fc=lambda a,b_:h(a,b_)-1
    decal([(64+27.5*math.copysign(abs(math.cos(t))**.8,math.cos(t)),69-up+(20-up*.15)*math.copysign(abs(math.sin(t))**.8,math.sin(t))) for t in[2*math.pi*i/64 for i in range(64)]],w,h,.5,10)
    T([(64,25,0),(64,18,0)],1.7,y);zmark(64,10.5,1.0,0,y)
    face(fc,eye,mouth,64,66-up,13,my=76-up-up*.06,scale=.95)
    if pose=='wave': sph(27,86,6,9.5,ar,-6,6,42);sph(103,62,7,12,ar,-4,7,34)
    elif pose=='up': [sph(64+s*40,62,7,12,ar,-4,7,s*34) for s in(-1,1)]
    elif pose=='hold': layer('B');[sph(64+s*18,96,6.3,7.6,ar,-44,6.3,s*45) for s in(-1,1)];layer('A')
    elif pose=='wide': layer('B');[sph(64+s*32,97,6.3,7.6,ar,-46,6.3,s*35) for s in(-1,1)];layer('A')
    elif pose=='show': sph(27,86,6,9.5,ar,-6,6,42);sph(104,74,6.5,11.5,ar,-10,6.5,62)
    else: [sph(64+s*37,86,6,9.5,ar,-6,6,-s*42) for s in(-1,1)]
def naga(pose='down',eye='dot',mouth='smile'):   # นาคน้อย
    g=grad(BR,-50,50);go=mat('#FFC02E',.25,.2,emit=.2);w=mat('#EFFFF6',.45)
    n=60;tube([(27*math.cos(a),27*math.sin(a)*.8,Z(101)) for a in[2*math.pi*i/n for i in range(n)]],8.5,g,cyc=True)
    T(bez((88,101,2),(112,102,4),(108,80,4),(118,76,4)),4,g);drop(119,70,5,9,go,4,3,18)
    sph(64,86,17,17,g,0,15);[decal(ellP(64,y,9-i,2.2),w,ell_surf(64,86,17,17,15),.5) for i,y in enumerate((84,90,95))]
    sph(64,50,33,28,g,0,28);h=ell_surf(64,50,33,28,28);decal(ellP(64,58,25,16,36),w,h,.5,6)
    for x,y,k,r in((64,20,1,0),(50,24,.8,-22),(78,24,.8,22)): drop(x,y,7*k,14*k,go,2,5*k,r)
    for s in(-1,1): drop(64+s*34,44,7,12,go,4,4,s*62)
    face(lambda a,b:h(a,b)-1,eye,mouth,64,52,14,my=63)
    [sph(64+s*20,86,6,8.5,mat('#119BCC',.3,emit=.2),-10,6,-s*30) for s in(-1,1)]
def glow(pose='down',eye='dot',mouth='smile'):   # หิ่งห้อยนำทาง
    n=mat('#1C3FAE',.25,emit=.12,coat=.8);l=mat('#FFE25A',.15,emit=.9);wg=mat('#BDF5E4',.08,coat=1,trans=.35,emit=.25);w=mat('#F3FFFB',.4)
    for s in(-1,1): sph(64+s*32,74,12,23,wg,12,3,s*50);sph(64+s*27,92,8,15,wg,12,3,s*68)
    sph(64,83,16,14,n,0,14);sph(64,97,15,12.5,l,-1,14)
    sph(64,49,33,30,n,0,28);h=ell_surf(64,49,33,30,28);decal(ellP(64,54,26,20,40),w,h,.5,7)
    for s in(-1,1): T(bez((64+s*10,22,-4),(64+s*13,12,-4),(64+s*22,10,-4)),1.8,n);sph(64+s*23,10,4.6,4.6,mat('#6ED78B',.2,emit=.7),-4)
    face(lambda a,b:h(a,b)-1,eye,mouth,64,50,13.5,my=60)
    [sph(64+s*18,82,5.5,8,mat('#2F5FE0',.3,emit=.1),-9,5.5,-s*35) for s in(-1,1)]

def small(f,k=.8,py=109):   # ย่อของที่ถือ ไม่ให้บังปาก
    from mathutils import Matrix
    def g():
        n=set(bpy.data.objects);f();bpy.context.view_layer.update();P=Matrix.Translation((0,-42,Z(py)));M=P@Matrix.Scale(k,4)@P.inverted()
        for o in set(bpy.data.objects)-n: o.matrix_world=M@o.matrix_world
    return g
