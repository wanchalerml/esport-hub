import sys;from guide import *
def go(k,ch,pr,n=720,sm=64):
    reset();ch();pr and pr();s=bpy.context.scene;s.cycles.samples=sm;s.render.resolution_x=s.render.resolution_y=n;s.render.filepath=f'ui/{k}.png';bpy.ops.render.render(write_still=True);print('OK',k,flush=True)
A=lambda *a,**k:(lambda:aixy(*a,**k))
def service(): small(L(p.car,'#FF6A3D'),.84)();p.food(107,30)
def chatcall(): chat()
def bigstar(): star(64,90,17,yy=-44)
J=[('tour-hello',A('wave','happy','open'),L(p.stars,(14,28,8),(9,54,5),(116,24,8))),('tour-chat',A('wave','dot','open'),chatcall),('tour-go',A('up','happy','open',up=9),service),('tour-bell',A('hold','dot','smile',up=9),bell2),
('empty-friends',A('hold','dot','open',up=9),small(qr,.78)),('empty-group',A('up','happy','open'),group),('empty-timeline',A('hold','happy','smile',up=9),photo),('empty-star',A('hold','star','open',up=9),bigstar)]
import os;m=int(os.environ['R'])
for i,j in enumerate(J):
    if i%2==m: go(*j)
