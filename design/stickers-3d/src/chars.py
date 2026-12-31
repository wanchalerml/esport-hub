from lib import *
def cat(pose='down',eye='dot',mouth='cat',hat=None):
    c=mat('#FFA23A');d=mat('#E8741A');cr=mat('#FFF0D6',.5);pk='#FF8FA8'
    T(bez((78,99,8),(100,102,10),(108,88,10),(100,76,10),(113,70,10),n=22),4.6,c)
    sph(64,92,23,19,c,0,17);bs=ell_surf(64,92,23,19,17);decal(ellP(64,95,12,12),cr,bs)
    for s in(-1,1):
        drop(64+s*21,25,13,17,c,0,8,s*14);drop(64+s*21,27,7.5,11,mat(pk,.5),-5.5,4,s*14)
    sph(64,50,34,29,c,0,28);h=ell_surf(64,50,34,29,28)
    for x,l in((57,8),(64,10),(71,8)): tube([(X(x),h(x,24+i*l/5)-.2,Z(24+i*l/5)) for i in range(6)],1.9,d)
    for s in(-1,1):
        for y,k in((58,-2),(64,2)): tube([(X(64+s*30),h(64+s*30,y)-1,Z(y)),(X(64+s*41),h(64+s*30,y)-2,Z(y+k))],.7,mat('#7A4A2A'))
    face(h,eye,mouth,64,51,14);sph(64,59.500,2.9,2,mat('#F0567A',.2),h(64,59.500)-1,1.6);arms(pose,c)
def ele(pose='down',eye='dot',mouth='smile',trunk='down'):
    c=mat('#6DB8FF');pk=mat('#FFA6C0',.5)
    sph(64,93,24,19,c,2,18);decal(ellP(64,96,13,11),mat('#DDF0FF',.5),ell_surf(64,93,24,19,18,2))
    for s in(-1,1): sph(64+s*37,47,18,22,c,6,6,s*8);sph(64+s*37,48,11.5,15.500,pk,1.5,4,s*8)
    sph(64,48,31,30,c,0,28);h=ell_surf(64,48,31,30,28)
    T([(62,20,-2),(60,13,-3),(64,9,-3)],1.3,mat('#3E86D6'));T([(66,20,-2),(69,13,-3),(74,12,-3)],1.3,mat('#3E86D6'))
    face(h,eye,'none',64,46,17)
    if mouth=='open':
        decal([(64+dx*1.0,dy) for dx,dy in[(-11,62),(-4,62),(4,62),(11,62),(9,68),(5,72),(0,73.500),(-5,72),(-9,68)]],mat('#8E1F41',.5),h,.6)
    P=[(64,54,-28),(64,60,-34),(64,67,-37),(65,74,-37),(69,78,-38),(74,76,-39)] if trunk=='down' else [(64,54,-28),(65,61,-35),(72,65,-40),(81,61,-42),(84,52,-42),(82,45,-42)]
    P=[tuple(q) for q in P]
    n=16;pp=[]
    for i in range(n+1):
        t=i/n*(len(P)-1);a=int(min(t,len(P)-2));f=t-a;f=f*f*(3-2*f)*.35+f*.65;pp.append(tuple(P[a][j]*(1-f)+P[a+1][j]*f for j in range(3)))
    for i,q in enumerate(pp): r=8.2-3.2*i/n;sph(q[0],q[1],r,r,c,q[2],r,seg=24)
    arms(pose,c,87)
def flo(pose='down',eye='happy',mouth='smile',pet='#FFC21A',pet2='#FFD95E'):
    g=mat('#38B764');st=mat('#2E9E57');T([(64,74,4),(63,90,4),(64,108,4)],3.6,st)
    def leaf(a,b,rot,l): return sph(a,b,6.5,l,g,-2,3.5,rot)
    if pose=='up': leaf(48,86,-42,14);leaf(80,86,42,14)
    elif pose=='hold': layer('B');leaf(45,93,-62,13).location[1]=-26;leaf(83,93,62,13).location[1]=-26;layer('A')
    else: leaf(46,95,-66,15);leaf(82,95,66,15)
    for i in range(12):
        a=math.radians(i*30);sph(64+27*math.sin(a),47-27*math.cos(a),8.8,14,mat(pet if i%2 else pet2),2 if i%2 else -1,5,i*30)
    sph(64,47,25,24,mat('#FFF1CF',.5),-3,15);face(ell_surf(64,47,25,24,15,-3),eye,mouth,64,46,11)
def bear(pose='down',eye='dot',mouth='smile'):
    c=mat('#4FD1B5');cr=mat('#F0FFFA',.5)
    sph(64,93,25,19,c,2,18);decal(ellP(64,97,13,10),cr,ell_surf(64,93,25,19,18,2))
    for s in(-1,1): sph(64+s*25,25,11.5,11.5,c,2,7);sph(64+s*25,26,6.500,6.500,mat('#FFB3C6',.5),-3,4)
    sph(64,49,34,30,c,0,28);h=ell_surf(64,49,34,30,28);sph(64,61,14.5,11,cr,-21,10);mz=ell_surf(64,61,14.500,11,10,-21)
    face(h,eye,'none',64,47,17);sph(64,56,4.6,3.2,mat(INK,.12,coat=1),mz(64,56)-.6,2.4)
    q=lambda a,b:mz(a,b)
    m=mat(INK,.2)
    if mouth=='smile': tube([(X(58+12*i/10),q(58+12*i/10,62+3.5*math.sin(math.pi*i/10))-.6,Z(62+3.5*math.sin(math.pi*i/10))) for i in range(11)],1.4,m)
    elif mouth=='open': decal([(57,61.5),(61,61.500),(67,61.500),(71,61.500),(70,66),(67,69),(64,70),(61,69),(58,66)],mat('#8E1F41',.5),q,.6);decal(ellP(64,67.500,3.6,1.8),mat('#FF7E97'),q,1)
    else: sph(64,65,2.8,3.4,mat('#8E1F41'),q(64,65)-.2,1.2)
    n=30;tube([(math.cos(2*math.pi*i/n)*23,math.sin(2*math.pi*i/n)*19+1,Z(80)) for i in range(n)],4,mat('#FF6A3D'),cyc=True);arms(pose,c,88)
def bot(pose='down',eye='dot',mouth='smile',ink='#5CF2FF'):   # น้องบิต
    w=mat('#F4F6FF',.25,coat=.8);p=mat('#7C4DFF',.3);k=mat('#17123A',.12,coat=1);g=mat(ink,.4,emit=2.2)
    T([(64,24,0),(64,13,0)],1.8,mat('#B9C0DD',.3,.6));sph(64,10,5.5,5.5,mat('#FFC21A',.2,emit=.5),0)
    sph(64,78,10,8,p,2,10);box(64,93,40,30,w,2,28,12);disc(64,95,6,3,p,-13);star(64,95,4,'#5CF2FF',-15)
    for s in(-1,1): disc(64+s*36,50,10,8,p,0,(0,90));sph(64+s*41,50,4,4,mat('#5CF2FF',.3,emit=.8))
    box(64,50,70,52,w,0,42,19,seg=8);box(64,50,56,38,k,-14,18,14,seg=8)
    face(lambda a,b:-23.4,eye,mouth,64,47,13,cheek='#FF5C9A' ,ink=g,my=57);arms(pose,p,88)
def astro(pose='down',eye='dot',mouth='smile'):   # นักบินตัวจิ๋ว
    w=mat('#F7F8FF',.3);o=mat('#FF7A2F');b=mat('#2E6BFF',.3);sk=mat('#FFD2A8',.5)
    box(64,88,44,34,mat('#C9D1EA',.35),14,16,7);box(64,93,38,30,w,0,28,12,seg=6);box(64,95,18,11,b,-13,5,2.5)
    for i,c in enumerate(('#FF3D74','#FFC21A','#3DDC84')): sph(58.500+i*5.5,95,1.7,1.7,mat(c,.2,emit=.5),-16)
    sph(64,48,35,32,w,3,30)
    for s in(-1,1): disc(64+s*34,50,8.500,7,o,3,(0,90))
    n=40;tube([(27*math.cos(2*math.pi*i/n),-17+0*i,Z(49)+24*math.sin(2*math.pi*i/n)) for i in range(n)],3.4,o,cyc=True)
    sph(64,49,26.5,23.5,mat('#2B3F9E',.15),-9,14);sph(64,51,24,21,sk,-13,16);h=ell_surf(64,51,24,21,16,-13)
    hr=mat('#5A2E16',.5);sph(56,34,13,6.5,hr,-19,9,-14);sph(72,34,13,6.5,hr,-19,9,14);face(h,eye,mouth,64,49,11,scale=.98,my=58)
    arms(pose,w,88)
def pig(pose='down',eye='dot',mouth='smile'):   # หมูออมสิน
    c=mat('#FF8DB4');d=mat('#F0568C');sph(64,93,25,19,c,2,19);decal(ellP(64,96,13,11),mat('#FFE0EB',.5),ell_surf(64,93,25,19,19,2))
    for s in(-1,1): drop(64+s*27,27,11,14,c,-6,5,s*62,.5);drop(64+s*27,28,6.5,9,d,-10,3,s*62,.5)
    sph(64,49,34,30,c,0,28);h=ell_surf(64,49,34,30,28);box(64,20,18,3.4,mat('#7A1E42',.6),-2,5,1.4)
    face(h,eye,'none',64,46,17);sph(64,58,10.5,7.8,d,h(64,58)-1.5,5)
    for s in(-1,1): sph(64+s*4,58,1.9,2.9,mat('#8E1F41',.4),h(64,58)-6.200,1)
    q=lambda a,b:h(a,b)
    if mouth=='smile': tube([(X(57+14*i/10),q(57+14*i/10,68)-.8,Z(68+3*math.sin(math.pi*i/10))) for i in range(11)],1.4,mat(INK,.2))
    elif mouth=='open': decal([(56,67.500),(61,67.500),(67,67.500),(72,67.500),(70,72),(67,75),(64,75.500),(61,75),(58,72)],mat('#8E1F41',.5),q,.8)
    elif mouth=='o': sph(64,70,2.8,3.2,mat('#8E1F41'),q(64,70)-.5,1.4)
    elif mouth=='sad': tube([(X(58+12*i/10),q(58+12*i/10,70)-.8,Z(72-3.5*math.sin(math.pi*i/10))) for i in range(11)],1.4,mat(INK,.2))
    arms(pose,c,88)
