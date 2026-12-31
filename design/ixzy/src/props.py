from lib import *
G=lambda:mat('#FFB81C',.22,.55,coat=1);Wh=lambda:mat('#FFFFFF',.3)
def hearts(*p):
    for x,y,s,*c in p: heart(x,y,s,*(c or ['#FF3D74']))
def stars(*p):
    for x,y,s in p: star(x,y,s)
def tick(x,y,k=1,c='#FFFFFF',yy=-26): T([(x-6*k,y),(x-1.5*k,y+5*k),(x+7*k,y-5*k)],2.1*k,mat(c),yy)
def check(x=104,y=24): disc(x,y,15,7,mat('#22C45E',.25),-20);tick(x,y)
def zz():
    for x,y,k in((15,40,.8),(28,20,1.2)): T([(x-6*k,y-7*k),(x+6*k,y-7*k),(x-6*k,y+7*k),(x+6*k,y+7*k)],2*k,mat('#6C5CFF'),-20)
def moon(x=101,y=24,k=1):
    a=[(x+17*k*math.cos(t),y+17*k*math.sin(t)) for t in[math.radians(-60+i*300/30-0) for i in range(31)]] if 0 else None
    out=[(x-2+16*k*math.cos(t),y+16*k*math.sin(t)) for t in[math.radians(40+i*280/30) for i in range(31)]];inn=[(x+6*k+12.500*k*math.cos(t),y+12.5*k*math.sin(t)) for t in[math.radians(302-i*244/24) for i in range(25)]]
    ext(out+inn,mat('#FFD43B',.3,emit=.15),-15,9*k,3*k)
def steam(xs,y,yy=-40):
    for x in xs: T([(x,y,yy),(x-2.500,y-4,yy),(x+2,y-8,yy),(x,y-12,yy)],1.2,mat('#FFFFFF',.5,emit=.2))
def bowl():
    sph(64,86,27,21,mat('#FF4B4B',.2),-38,20);o=bpy.context.object
    for v in o.data.vertices:
        if v.co.z>.05: v.co.z=.05
    sph(64,86,23,4,mat('#FFF9EC',.6),-38,17);sph(56,83,8,5,mat('#FFF9EC',.6),-40);sph(70,83,9,5.500,mat('#FFF9EC',.6),-38);sph(64,82,5,3.500,mat('#FFB81C'),-46);T([(72,86,-44),(94,62,-34)],1.5,mat('#A8662B'));T([(76,87,-42),(99,65,-32)],1.5,mat('#A8662B'));steam((52,62),76)
def basket(): 
    o=cyl(64,94,18,23,22,mat('#D79A43',.6),-38);
    for z in(88,94,100): 
        r=22.500-(z-88)*.22;tube([(r*math.cos(a),-38+r*math.sin(a),Z(z)) for a in[2*math.pi*i/36 for i in range(36)]],1,mat('#A8662B',.6),cyc=True)
    tube([(23.5*math.cos(a),-38+23.500*math.sin(a),Z(83)) for a in[2*math.pi*i/36 for i in range(36)]],2.4,mat('#F0BE6C',.5),cyc=True)
    for x,y in((54,80),(63,76),(73,79),(60,82),(68,83)): sph(x,y,8,6.500,mat('#FFFFFF',.6),-38)
def flower(x,y,c,k=1,yy=-18):
    for i in range(5): a=math.radians(i*72);sph(x+6*k*math.sin(a),y-6*k*math.cos(a),4.6*k,4.6*k,mat(c),yy,2.6*k)
    sph(x,y,3.6*k,3.6*k,mat('#FFF3B0'),yy-2*k)
def flowers(): [flower(*p) for p in((14,30,'#FF7AA8'),(114,26,'#FF7AA8'),(10,62,'#FFC21A'),(118,58,'#FFC21A'))]
def note(x,y,c): m=mat(c,.25);T([(x,y),(x,y-17),(x+13,y-21),(x+13,y-4)],1.8,m,-20);sph(x-3.500,y+1,5.4,4.2,m,-20,3,-18);sph(x+9.500,y-3,5.4,4.2,m,-20,3,-18)
def water(x,y,k=1,yy=-30): drop(x,y,4.5*k,7*k,mat('#35B8FF',.05,coat=1),yy)
def bucket():
    cyl(64,95,17,23,22,mat('#C6CFE2',.22,.75),-38);tube([(23.500*math.cos(a),-38+23.500*math.sin(a),Z(84)) for a in[2*math.pi*i/36 for i in range(36)]],1.8,mat('#E9EEF8',.2,.6),cyc=True);sph(64,84,22,2.500,mat('#35B8FF',.05,coat=1),-38,21)
    for x,y,k in((20,72,1.2),(108,70,1.3),(12,92,.8),(116,92,.9),(48,70,.8),(80,72,.7)): water(x,y,k)
def clover(x=64,y=86,yy=-40):
    T([(x,y,yy+3),(x+3,y+12,yy+3),(x+8,y+18,yy+3)],1.8,mat('#1F8A48'))
    for a in(0,90,180,270):
        t=math.radians(a);p=[(x+(u-x)*math.cos(t)-(v-y)*math.sin(t),y+(u-x)*math.sin(t)+(v-y)*math.cos(t)) for u,v in heartP(x,y-9,8.5)];ext(p,mat('#2FC065',.3),yy,6,2)
def sun(x=106,y=24):
    sph(x,y,11.500,11.500,mat('#FFC21A',.3,emit=.2),-10)
    for i in range(8): a=math.radians(i*45);T([(x+16*math.sin(a),y-16*math.cos(a)),(x+20*math.sin(a),y-20*math.cos(a))],2.2,mat('#FF9416'),-10)
def cup():
    cyl(64,93,14,17,24,mat('#FFFFFF',.2),-40);tube([(17+7*math.sin(a),-40,Z(93)+7*math.cos(a)) for a in[math.pi*i/14 for i in range(15)]],2.200,mat('#FFFFFF',.2));sph(64,81.500,15,1.5,mat('#6B3A1E',.15),-40,15);heart(64,94,6.5,yy=-57);steam((58,69),77)
def pulse(): ext(heartP(64,90,17),mat('#FF3D74',.22),-40,14,5);T([(48,89),(56,89),(60,82),(66,96),(70,89),(80,89)],1.7,Wh(),-49)
def rainbow():
    for i,c in enumerate(('#FF4B4B','#FF9416','#FFD43B','#2FC065','#2E8BFF','#7C4DFF')): r=60-i*6.2;tube([(r*math.cos(math.pi*k/40),18,Z(80)+r*math.sin(math.pi*k/40)) for k in range(41)],3.3,mat(c))
    for s in(-1,1):
        for a,b,r in((0,0,9),(8,2,7),(-8,2,7)): sph(64+s*46+a,80+b,r,r*.85,mat('#FFFFFF',.6),12)
def gift(x=64,y=94,k=1,c='#7C4DFF',yy=-38):
    box(x,y+2*k,40*k,24*k,mat(c),yy,28*k,2);box(x,y-11*k,45*k,8*k,mat(c),yy,32*k,2);r=mat('#FFD43B',.25);box(x,y,7*k,29*k,r,yy,33.500*k,1)
    for s in(-1,1): sph(x+s*8*k,y-20*k,8*k,5*k,r,yy,3.500*k,s*-22)
    sph(x,y-18*k,3.6*k,3.6*k,r,yy-2)
def car(c='#FF4B4B'):
    m=mat(c,.2);gl=mat('#BFEAFF',.08,coat=1);k=mat('#2B2740',.5);box(64,97,68,15,m,-38,28,6);box(62,85,40,17,m,-38,24,7);box(53,85.500,14,10,gl,-49.500,3,2);box(71,85.500,14,10,gl,-49.500,3,2);sph(97,96,3,3,mat('#FFF3B0',.2,emit=1),-49)
    for x in(43,85): disc(x,104,8.500,7,k,-51);disc(x,104,4,8,mat('#D9DEEC',.25,.6),-52)
def scooter():
    m=mat('#2E6BFF',.2);k=mat('#2B2740',.5);box(60,96,50,7,m,-40,16,3);sph(34,91,15,10,m,-40,9);box(33,79,17,4,k,-40,11,2);T([(80,97,-40),(90,66,-40)],3.200,m);T([(84,65,-48),(98,63,-40)],2.200,k);sph(92,72,4,4,mat('#FFF3B0',.2,emit=1),-44);box(26,66,24,20,mat('#FF6A3D'),-38,18,3);box(26,66,25,4,mat('#FFD43B'),-38,19,1)
    for x in(34,92): disc(x,103,9,6,k,-40);disc(x,103,4,7,mat('#D9DEEC',.25,.6),-41)
def pin(x=104,y=24,yy=-18): o=drop(x,y+3,13,20,mat('#FF3D57',.2),yy,10,180,.6);sph(x,y-3,5.5,5.500,Wh(),yy-8,4)
def hourglass(x=106,y=30):
    w=mat('#C4722B',.35);disc
    for d in(-17,17): cyl(x,y+d,11,11,4,w,-14)
    drop(x,y-7,9,11,mat('#D6F0FF',.05,coat=1,trans=.35),-14,9,180,.5);drop(x,y+7,9,11,mat('#D6F0FF',.05,coat=1,trans=.35),-14,9,0,.5);sph(x,y+11,6.500,3.5,mat('#FFC21A'),-16);sph(x,y-9,4.500,2.600,mat('#FFC21A'),-16)
    for s in(-1,1): T([(x+s*9,y-16),(x+s*9,y+16)],1.2,w,-14)
def laptop(): 
    box(64,90,56,34,mat('#5A6690',.25,.5),-40,4,3,(-10,0,0));box(64,89.500,49,27,mat('#BFE0FF',.2,emit=.5),-42.500,2,1.5,(-10,0,0));T([(46,96),(55,89),(63,93),(80,82)],1.5,mat('#2E6BFF'),-46);box(64,107,66,4,mat('#AEB9D6',.25,.5),-46,22,2)
def bag(): 
    T([(52,80,-40),(53,68,-40),(64,62,-40),(75,68,-40),(76,80,-40)],2.200,mat('#A3164D'));box(64,93,44,28,mat('#FF4B8B',.25),-38,24,4);heart(64,93,8,'#FFFFFF',-52)
def box3(): box(64,93,46,30,mat('#DDA455',.55),-38,30,2);box(64,93,10,30.6,mat('#F7DFAE',.4),-38,31,.6);box(78,101,9,6,Wh(),-53.500,1.5,.5)
def coin(x,y,r=11,yy=-24,tilt=(0,0),d=5):
    disc(x,y,r,d,G(),yy,tilt);k=d/2+.2;n=30
    if tilt==(0,0): tube([(X(x)+(r-2)*math.cos(2*math.pi*i/n),yy-k,Z(y)+(r-2)*math.sin(2*math.pi*i/n)) for i in range(n)],.9,mat('#FFE07A',.2,.4),cyc=True);star(x,y,r*.55,'#FFF0A8',yy-k)
def stack(x,n,yy=-40,r=10):
    for i in range(n): cyl(x+(i%2)*.8,104-i*4.6,r,r,4.2,G(),yy,bv=1)
def coins(): coin(64,92,14,-42,d=8);coin(18,34,10);coin(110,28,11);coin(12,66,7)
def bill(x,y,rot,yy,c='#2FC065'): box(x,y,40,20,mat(c,.5),yy,2.5,1,(0,rot,0));o=disc(x,y,6,3.6,mat('#D9FFE3',.5),yy)
def bills(): bill(64,96,-10,-34,'#26A95A');bill(64,92,8,-39);bill(64,88,-2,-44,'#4ADE80');coin(104,34,10)
def salary(): bill(64,95,-6,-36);bill(64,90,5,-41,'#4ADE80');[coin(*p) for p in((16,30,9),(112,30,10),(8,60,6.5),(121,58,6.500),(30,10,6),(98,8,6))]
def chart():
    box(64,91,64,36,mat('#FFFFFF',.3),-36,5,4)
    for i,(h,c) in enumerate(((9,'#2E8BFF'),(14,'#7C4DFF'),(19,'#FF9416'),(25,'#22C45E'))): box(43+i*14,105-h/2,9,h,mat(c,.25),-43,8,1.8)
    T([(38,92,-50),(52,86,-50),(66,87,-50),(92,68,-50)],2.200,mat('#FF3D74'));ext([(97,63),(95,75),(86,66)],mat('#FF3D74'),-50,5,1)
def wallet(empty=True): box(64,93,50,30,mat('#8A4B22',.45),-38,16,5);box(64,87,51,14,mat('#A35A2A',.45),-40,16,5);box(84,95,14,9,mat('#6B3516',.45),-46,7,3);sph(83,95,2.500,2.500,G(),-50);T([(24,60,-24),(18,52,-24),(26,46,-24)],1,mat('#9AA7C7'));T([(108,58,-24),(114,50,-24),(106,44,-24)],1,mat('#9AA7C7'))
def jar(): cyl(64,93,18,18,26,mat('#D6F0FF',.05,coat=1,trans=.55),-40,bv=4);[cyl(64+a,103-i*4.200,8,8,3.800,G(),-40+b,bv=.8) for i,(a,b) in enumerate(((-7,0),(7,-3),(-2,2),(6,0),(-6,-3)))];cyl(64,80,19,19,5,mat('#2E8BFF',.3),-40);coin(16,36,9);coin(112,30,10)
def split():
    box(44,93,30,28,mat('#FFFFFF',.4),-50,4,2,(0,-6,0));box(84,93,30,28,mat('#FFFFFF',.4),-50,4,2,(0,6,0))
    for x in(44,84): T([(x-9,86),(x+9,86)],1.3,mat('#AEB9D6'),-54);T([(x-9,92),(x+5,92)],1.3,mat('#AEB9D6'),-54);coin(x,101,6,-56,d=4)
    T([(64,78,-56),(64,84,-56)],1.6,mat('#FF3D74'));T([(64,90,-56),(64,96,-56)],1.6,mat('#FF3D74'))
def card3(): box(64,92,48,30,mat('#7C4DFF',.2),-40,4,3.5,(0,-8,0));box(64,86,49,6,mat('#2B1B5E',.3),-42,2,.4,(0,-8,0));box(53,97,9,7,G(),-43,2,1.2,(0,-8,0));T([(66,101,-43),(80,103,-43)],1.200,Wh());food(100,30)
def food(x,y): sph(x,y+4,15,5,mat('#E8A04A',.5),-18,12);sph(x,y-3,15,9,mat('#F2B45C',.45),-18,12);sph(x,y+1.500,16,2.600,mat('#58C24A',.5),-18,13);[sph(x+a,y-9+abs(a)*.25,1.1,.8,mat('#FFF3D6'),-28) for a in(-7,-2,3,8)]
def gems(): 
    for x,y,k in((64,92,1),(18,32,.55),(111,28,.6)):
        o=cyl(x,y-7*k,18*k,11*k,8*k,mat('#37D6FF',.05,coat=1),-40 if k==1 else -20,bv=.4,seg=8);[setattr(p,'use_smooth',False) for p in o.data.polygons];o=cyl(x,y+7*k,1*k,18*k,20*k,mat('#1FB6F0',.05,coat=1),-40 if k==1 else -20,bv=.4,seg=8);[setattr(p,'use_smooth',False) for p in o.data.polygons]
def bubble(x,y,c='#FFFFFF',yy=-20,kind='spark'):
    box(x,y,34,24,mat(c,.25),yy,8,8);o=drop(x-9,y+13,4,7,mat(c,.25),yy,3,200)
    if kind=='spark': ext(starP(x,y,9,.34,4),mat('#7C4DFF',.2,emit=.3),yy-5,4,1);ext(starP(x+9,y-5,4,.34,4),mat('#FF4B8B',.2,emit=.3),yy-5,3,.7)
    elif kind=='dots': [sph(x-9+i*9,y,2.900,2.900,mat('#7C4DFF'),yy-5) for i in range(3)]
    elif kind=='q': T([(x-4,y-4),(x-2,y-8),(x+3,y-8),(x+4,y-3),(x,y),(x,y+2)],1.7,mat('#7C4DFF'),yy-5);sph(x,y+7,2,2,mat('#7C4DFF'),yy-5)
def chip():
    box(64,92,34,34,mat('#1E6B4F',.4),-40,6,3);box(64,92,22,22,mat('#17123A',.2,coat=1),-44,5,2.500)
    for i in range(4):
        for a in((64-19+0,81+i*7.500),(64+19,81+i*7.500)): box(a[0],a[1],7,2.600,G(),-40,3,.6)
        for b in((52.500+i*7.600,73.500),(52.500+i*7.600,110.500)): box(b[0],b[1],2.600,7,G(),-40,3,.6)
    ext(starP(64,92,8,.34,4),mat('#5CF2FF',.2,emit=1.500),-48,3,.7)
def bulb(x=106,y=26): sph(x,y,13.500,13.500,mat('#FFE45C',.1,emit=.45,coat=1),-16);cyl(x,y+15,6,7.500,7,mat('#AEB9D6',.25,.6),-16);T([(x-6,y+13.500),(x+6,y+12.500)],1.2,mat('#8893B5',.3,.5),-23);[T([(x+18*math.sin(a),y-18*math.cos(a)),(x+22*math.sin(a),y-22*math.cos(a))],1.6,mat('#FF9416'),-16) for a in(-1.1,-.5,0,.5)]
def refresh(x=104,y=26):
    disc(x,y,15,7,mat('#2E8BFF',.25),-20)
    for b in(0,math.pi): T([(x+7.500*math.cos(b+t*.26),y+7.500*math.sin(b+t*.26)) for t in range(9)],1.7,Wh(),-26);a=b+8*.26;ext([(x+u*7.500+math.cos(a)*7.500-0*u,0) for u in(0,)]*0 or [(x+math.cos(a)*11.500,y+math.sin(a)*11.500),(x+math.cos(a)*3.500,y+math.sin(a)*3.500),(x+math.cos(a+.65)*7.500,y+math.sin(a+.65)*7.500)],Wh(),-26,4,.7)
def battery(): box(62,93,50,24,mat('#E6EAF6',.25),-40,14,5);box(90,93,5,11,mat('#AEB9D6',.3),-40,8,1.500);box(62,93,43,17,mat('#2B2740',.3),-44,8,3);box(45,93,7,12,mat('#FF3D57',.25,emit=.8),-49,4,1.500);zz()
def magnify(): T([(77,94,-44),(94,110,-44)],4,mat('#FF6A3D'));n=36;tube([(X(62)+17*math.cos(2*math.pi*i/n),-44,Z(84)+17*math.sin(2*math.pi*i/n)) for i in range(n)],3.4,mat('#7C4DFF',.25),cyc=True);disc(62,84,16,2,mat('#BFEAFF',.05,coat=1,trans=.35),-43);ext(starP(62,84,9,.34,4),mat('#FFC21A',.2,emit=.4),-46,4,1)
def rocket(x=64,y=66,k=1,yy=-40,rot=0):
    r=[];n0=set(bpy.data.objects);w=mat('#FFFFFF',.2);o=mat('#FF4B4B',.25)
    sph(x,y,12*k,24*k,w,yy,12*k);drop(x,y-17*k,8.500*k,10*k,o,yy,8.5*k);disc(x,y-3*k,6*k,3*k,mat('#2E6BFF',.25),yy-11*k);disc(x,y-3*k,4*k,3.500*k,mat('#BFEAFF',.05,coat=1),yy-11.500*k)
    for s in(-1,1): ext([(x+s*9*k,y+6*k),(x+s*20*k,y+20*k),(x+s*19*k,y+27*k),(x+s*7*k,y+20*k)],o,yy,5*k,1.200*k)
    drop(x,y+30*k,6.500*k,11*k,mat('#FF9416',.3,emit=.8),yy,6*k,180);drop(x,y+27*k,3.600*k,7*k,mat('#FFE45C',.3,emit=1.2),yy-4*k,3.500*k,180)
    for ob in set(bpy.data.objects)-n0:
        if rot:
            a=math.radians(rot);p=ob.location;cx,cz=X(x),Z(y)
            from mathutils import Matrix
            bpy.context.view_layer.update();ob.matrix_world=Matrix.Translation((cx,0,cz))@Matrix.Rotation(a,4,'Y')@Matrix.Translation((-cx,0,-cz))@ob.matrix_world
def planet(x,y,r,c='#FF9A5C',yy=-6,ring='#FFE0A8'):
    sph(x,y,r,r,mat(c),yy);h=ell_surf(x,y,r,r,r,yy);decal(ellP(x-r*.3,y-r*.25,r*.25,r*.18),mat('#E8743A',.5),h,.3);decal(ellP(x+r*.25,y+r*.35,r*.2,r*.14),mat('#E8743A',.5),h,.3)
    if ring:
        n=48;tube([(X(x)+r*1.700*math.cos(a)*.96,yy+r*1.700*math.sin(a),Z(y)+r*.55*math.cos(a)*-.6+r*.35*math.sin(a)) for a in[2*math.pi*i/n for i in range(n)]],r*.13,mat(ring),cyc=True)
def moonball(): 
    sph(64,122,46,30,mat('#D9DEEC',.7),-14,30);h=ell_surf(64,122,46,30,30,-14)
    for a,b,r in((40,104,5),(80,101,6),(97,110,4),(60,107,3.500)): decal(ellP(a,b,r,r*.55),mat('#AEB9D6',.8),h,.3)
def flag(): moonball();T([(103,100,-20),(103,38,-20)],1.500,mat('#E9EEF8',.2,.6));ext([(104,39),(124,43),(116,49),(124,56),(104,55)],mat('#FF4B8B',.3),-20,3,.6);star(111,47.500,4,yy=-23)
def ufo(x=100,y=24): sph(x,y-4,9,9,mat('#8CF5C8',.08,coat=1),-14);sph(x,y+3,20,6.500,mat('#AEB9D6',.2,.6),-14,18);[sph(x+a,y+5.500,2,2,mat(c,.2,emit=1),-31+abs(a)*.4) for a,c in((-12,'#FFC21A'),(-4,'#FF4B8B'),(4,'#5CF2FF'),(12,'#FFC21A'))]
def dish(): 
    o=sph(64,84,19,19,mat('#E9EEF8',.25),-40,8,-20);T([(64,84,-48),(70,76,-58)],1.300,mat('#8893B5',.3,.5));sph(70,76,2.800,2.800,mat('#FF3D57',.2,emit=.8),-58);T([(64,96,-38),(64,108,-38)],3,mat('#8893B5',.3,.5));cyl(64,108,13,9,4,mat('#8893B5',.3,.5),-38)
    for r in(8,14): T([(100+r*math.cos(t),36-r*math.sin(t)) for t in[math.radians(20+i*7) for i in range(9)]],1.700,mat('#FF3D57'),-20)
    sph(98,38,2.600,2.600,mat('#FF3D57'),-20)
def hat(x=64,y=14,c='#FF4B8B'): cyl(x,y,12,.8,22,mat(c),2,bv=.5);sph(x,y-12,4,4,mat('#FFD43B'),2);[sph(x+a,y+b,1.900,1.900,mat('#FFFFFF'),2-10+(b*-.4)) for a,b in((-4,5),(4,3),(0,-3))]
def firework(x,y,k=1,cs=('#FF4B8B','#FFC21A','#5CF2FF')):
    for i in range(10): a=math.radians(i*36);T([(x+6*k*math.sin(a),y-6*k*math.cos(a)),(x+(13 if i%2 else 10)*k*math.sin(a),y-(13 if i%2 else 10)*k*math.cos(a))],1.500*k,mat(cs[i%3],.3,emit=.5),-12)
def newyear(): hat();firework(16,28,1);firework(112,26,1.1);firework(112,62,.6)
def gun(): c=mat('#FF6A3D',.2);g=mat('#22C45E',.2);box(60,90,44,13,c,-42,11,4);box(48,101,11,16,g,-42,9,3,(0,-12,0));cyl(56,78,8,8,14,mat('#35B8FF',.05,coat=1,trans=.25),-42);T([(82,90,-42),(94,90,-42)],2.600,g);[water(*p) for p in((104,88,.8),(113,82,1),(118,94,.7),(16,34,1.2),(110,34,1.1),(12,62,.8))]
def stupa(x=101,y=52,yy=8):
    g=mat('#FFB81C',.25,.5,coat=1);k=1
    for i,(w,h) in enumerate(((40,7),(33,7),(26,6))): box(x,y+34-i*6.500,w,h,g,yy,w*.8,1.500)
    [drop(x+a,y+14,2.600,8,g,yy-8,2.600) for a in(-14,14)];drop(x,y+7,10,17,g,yy,10,0,.55);drop(x,y-14,4,20,g,yy,4,0,.5);sph(x,y-34,2,2,g,yy)
def thatluang(): stupa();[flower(*p) for p in((14,40,'#FFC21A'),(12,66,'#FF9416'))]
def krathong():
    [sph(64+24*math.cos(a),98-0*a,9,5,mat('#38B764' if i%2 else '#2E9E57'),-40+20*math.sin(a),6,0) for i,a in enumerate([2*math.pi*i/12 for i in range(12)])]
    [drop(64+16*math.cos(a),91,6,10,mat('#FF7AC0' if i%2 else '#FF9FD2'),-40+13*math.sin(a),4) for i,a in enumerate([2*math.pi*i/9 for i in range(9)])]
    cyl(64,81,2.400,2.400,16,mat('#FFF3D6'),-46);drop(64,69,3.200,6,mat('#FF9416',.3,emit=1.5),-46);sph(64,107,38,3,mat('#35B8FF',.05,coat=1),-38,22);moon(101,22,1.05)
def lantern(x,y,k=1): r=mat('#FF3131',.3);sph(x,y,13*k,11*k,r,-14);cyl(x,y-11*k,6*k,6*k,3*k,G(),-14);cyl(x,y+11*k,6*k,6*k,3*k,G(),-14);[T([(x+a*k,y+12*k),(x+a*k,y+20*k)],.9*k,mat('#FFC21A'),-14) for a in(-3,0,3)]
def cny(): lantern(15,24);lantern(113,24);box(64,93,30,34,mat('#FF3131',.3),-40,4,3);disc(64,89,7,4,G(),-43);T([(50,80,-43),(64,87,-43),(78,80,-43)],1,G())
def tree(x=108,y=40):
    for i,(r,d) in enumerate(((17,16),(14,2),(10.500,-12))): cyl(x,y+d,r,1.5,20,mat('#1FA855',.4),4)
    cyl(x,y+31,4,4,10,mat('#8A4B22'),4);star(x,y-25,7,yy=2);[sph(x+a,y+b,2.700,2.700,mat(c,.15),yy) for a,b,c,yy in((-8,22,'#FF3D57',-10),(4,20,'#FFD43B',-12),(7,8,'#5CF2FF',-8),(-4,7,'#FF4B8B',-9),(1,-5,'#FFD43B',-5))]
def xmas(): tree();gift(64,95,.9,'#FF3D57')
def rose(): bouquet()
def bouquet(): ext([(46,84),(82,84),(68,110),(60,110)],mat('#FFD6E6',.4),-38,14,3);[flower(*p) for p in((52,80,'#FF3D74',1.1,-44),(66,75,'#FF7AA8',1.200,-46),(78,81,'#FF3D74',1.1,-44))];hearts((16,28,8),(112,26,9))
