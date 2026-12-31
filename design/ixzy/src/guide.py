from mascot import *
import props as p
def qr():
    box(64,92,40,40,mat('#FFFFFF',.3),-42,5,5);k=mat('#0A1020',.4);yy=-45.2
    for x,y in((53,81),(75,81),(53,103)): box(x,y,11,11,k,yy,1.6,1.6);box(x,y,6.5,6.5,mat('#FFFFFF',.4),yy-1,1.2,.9);box(x,y,3.4,3.4,mat('#119BCC'),yy-1.8,1,.6)
    for x,y in((64,79),(64,85),(64,92),(58,92),(51,92),(70,92),(77,92),(64,99),(70,98),(76,99),(71,104),(77,106),(64,106)): box(x,y,3.8,3.8,k,yy,1.6,.8)
def chat(): 
    p.bubble(107,26,'#D9CFFF',kind='dots');box(20,34,28,20,mat('#6ED78B',.25,emit=.15),-20,8,7);drop(27,45,3.6,6,mat('#6ED78B',.25,emit=.15),-20,3,160);heart(20,34,5.5,'#FFFFFF',-26)
def group():
    for x,c in((36,'#FF7AA8'),(64,'#FFC933'),(92,'#7C4DFF')):
        yy=-46;m=mat(c,.28);drop(x,92,13,14,m,yy,10,0,.42);h=lambda a,b,x=x:ell_surf(x,92,13,14,10,yy)(a,b)-1.5;decal(ellP(x,94,8.5,6.5),mat('#FFFFFF',.4,emit=.1),h,.4);face(lambda a,b:h(a,b)-.8,'dot','smile',x,93,4,scale=.36,cheek=None)
def phone(x=64,y=90,yy=-42):
    box(x,y,25,38,mat('#17123A',.2,coat=1),yy,5,5);box(x,y,21.5,33,mat('#22C45E',.25,emit=.35),yy-2,3,3.5);handset(x,y-1,.62,yy-5)
def handset(x,y,k,yy):
    w=mat('#FFFFFF',.25,emit=.2);T(bez((x-9*k,y-9*k,yy),(x-9*k,y+9*k,yy),(x+9*k,y+9*k,yy)),3*k,w)
    sph(x-9*k,y-8*k,4.6*k,5.4*k,w,yy,3.6*k,18);sph(x+8*k,y+9*k,5.4*k,4.6*k,w,yy,3.6*k,18)
def waves(x,y,s,c='#22C45E',yy=-20):
    for r in(9,16): T([(x+s*r*math.cos(t),y-r*math.sin(t)) for t in[math.radians(-38+i*76/9) for i in range(10)]],1.9,mat(c,.3,emit=.2),yy)
def call(): small(phone,.86)();waves(101,24,1);waves(27,24,-1)
def bell(x=64,y=90,yy=-42):
    g=p.G();sph(x,y+13,4.6,4.6,mat('#FF6A3D',.2),yy-2);sph(x,y-3,13,14,g,yy);cyl(x,y+5,17.5,12.5,12,g,yy);sph(x,y-18,3.6,3.6,g,yy);disc(x+15,y-13,6.5,5,mat('#FF3D57',.2,emit=.2),yy-10)
def bell2():
    small(bell,.84)();waves(103,28,1,'#FF9416');waves(25,28,-1,'#FF9416')
def pic():
    box(64,91,48,36,mat('#FFFFFF',.35),-42,4,4);box(64,88,42,25,mat('#7FD0FF',.3,emit=.25),-43.5,3,2);sph(78,82,4,4,mat('#FFC933',.3,emit=.5),-46,1.5)
    ext([(44,100),(55,86),(63,94),(71,87),(84,100)],mat('#38B764',.4),-46,2,.6);heart(49,104.5,3.2,yy=-46);T([(56,104.5),(72,104.5)],1.1,mat('#AEB9D6'),-45.5)
def photo():
    small(pic,.78)();p.hearts((16,30,8),(111,24,10),(118,50,5.5))
def pd():
    c=mat('#7C4DFF',.25);d=mat('#FFFFFF',.25);box(64,88,46,20,c,-42,11,9)
    for s in(-1,1): sph(64+s*21,95,10.5,14,c,-42,7,-s*22)
    box(48,88,11,3.8,d,-49,4,1.2);box(48,88,3.8,11,d,-49,4,1.2)
    for x,y,k in((80,83,'#FFC933'),(80,93,'#22C45E'),(75,88,'#FF4B8B'),(85,88,'#35B8FF')): sph(x,y,2.7,2.7,mat(k,.2,emit=.35),-49,2)
def pad():
    small(pd,.86)();p.stars((16,30,8),(112,26,9),(118,50,5))
def az():
    for x,c,r in((44,'#1E6BE8',-7),(84,'#35C27A',7)): box(x,92,29,29,mat(c,.25,emit=.12),-44,20,6,(0,r,0))
    w=mat('#FFFFFF',.3,emit=.25);yy=-55.5
    T([(36.5,100.5),(43,84),(51,99)],2.5,w,yy);T([(39.5,95),(48,94.5)],2.1,w,yy)
    T([(79,84),(91,85.5),(77.5,98.5),(89.5,100)],2.5,w,yy)
def food(): small(p.bag,.72)();p.food(105,30)
L=lambda f,*a,**k:(lambda:f(*a,**k))
PACKS=[('guide','อิ๊กซี่ พาใช้ AaiixZ','#0B5FA8',[
('welcome',L(aixy,'wave','happy','open'),L(p.stars,(14,28,8),(9,54,5),(116,24,8)),'sway',('ยินดีต้อนรับ','ຍິນດີຕ້ອນຮັບ','Welcome!','欢迎你','환영해요','Chào mừng bạn')),
('addfriend',L(aixy,'hold','dot','open',up=9),small(qr,.78),'bob',('แอดเพื่อนกัน','ມາເປັນໝູ່ກັນ','Add me!','加个好友','친구 추가해요','Kết bạn nhé')),
('chat',L(aixy,'wave','wink','open'),chat,'bob',('ทักมาได้เลย','ທັກມາໄດ້ເລີຍ','Chat with me','来聊天吧','채팅해요','Nhắn mình nhé')),
('group',L(aixy,'up','happy','open'),group,'hop',('ตั้งกลุ่มกัน','ຕັ້ງກຸ່ມກັນ','Let\'s group up','一起建群吧','그룹 만들자','Lập nhóm nào')),
('call',L(aixy,'hold','happy','open',up=9),call,'sway',('โทรคุยกันฟรี','ໂທຫາກັນຟຣີ','Call for free','免费通话','무료 통화해요','Gọi miễn phí')),
('ask',L(aixy,'show','dot','open'),L(p.bubble,107,28,'#D9CFFF'),'nod',('ถามผู้ช่วย AI','ຖາມຜູ້ຊ່ວຍ AI','Ask the AI','问问AI助手','AI에게 물어봐','Hỏi trợ lý AI')),
('bell',L(aixy,'hold','dot','smile',up=9),bell2,'sway',('เปิดแจ้งเตือนนะ','ເປີດແຈ້ງເຕືອນເດີ້','Turn on alerts','打开通知哦','알림을 켜요','Bật thông báo')),
('ride',L(aixy,'up','happy','open',up=9),small(L(p.car,'#FF6A3D'),.84),'ride',('เรียกรถได้เลย','ເອີ້ນລົດໄດ້ເລີຍ','Get a ride','叫车出发','차를 불러요','Gọi xe thôi')),
('food',L(aixy,'hold','star','open',up=9),food,'bob',('สั่งอาหารกัน','ສັ່ງອາຫານກັນ','Order food','点外卖吧','음식 주문해요','Đặt món nào')),
('timeline',L(aixy,'hold','heart','smile',up=9),photo,'bob',('ดูไทม์ไลน์สิ','ເບິ່ງທາມລາຍແມ້','See my timeline','看看动态','타임라인 봐요','Xem bảng tin')),
('game',L(aixy,'wide','laugh','open',up=9),pad,'hop',('มาเล่นเกมกัน','ມາຫຼິ້ນເກມກັນ','Let\'s play','一起玩游戏','같이 게임해요','Chơi game nào')),
('atoz',L(aixy,'wide','wink','open',up=9),small(az,.84),'hop',('ครบ A ถึง Z','ຄົບ A ເຖິງ Z','From A to Z','从A到Z都有','A부터 Z까지','Đủ từ A đến Z'))])]
