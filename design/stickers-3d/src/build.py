# ประกอบ art/*.png + คำ 6 ภาษา → svg/<ชุด>/<ภาษา>/<ชื่อ>.svg (ภาพ webp ฝังในไฟล์ + คำเป็นเส้น + CSS ขยับ 3 รอบ) และ still
import io,base64,pathlib,json,os
from PIL import Image
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.svgLib.path import parse_path
from packs import PACKS
FD='/tmp/fnt/node_modules/@fontsource/'
LANG=('th','lo','en','zh','ko','vi')
ML=['mali/files/mali-latin-700-normal.woff2','mali/files/mali-vietnamese-700-normal.woff2','mali/files/mali-thai-700-normal.woff2']
FF={'th':[ML[2],ML[0]],'en':ML[:1],'vi':ML[:2],'lo':['noto-sans-lao-looped/files/noto-sans-lao-looped-lao-800-normal.woff2',ML[0]],'zh':['noto-sans-sc/files/noto-sans-sc-chinese-simplified-800-normal.woff2',ML[0]],'ko':['noto-sans-kr/files/noto-sans-kr-korean-800-normal.woff2',ML[0]]}
C={}
def font(p):
    if p not in C:
        t=TTFont(FD+p);t.flavor=None;b=io.BytesIO();t.save(b);C[p]=(hb.Font(hb.Face(b.getvalue())),t.getBestCmap(),t.getGlyphSet(),t['head'].unitsPerEm,t)
    return C[p]
def path(tx,lang,size):
    fs=[font(p) for p in FF[lang]];runs=[]
    for ch in tx:
        i=next((k for k,f in enumerate(fs) if ord(ch) in f[1]),None);assert i is not None,(lang,tx,ch)
        if runs and (runs[-1][0]==i or ch==' '):runs[-1][1]+=ch
        else:runs.append([i,ch])
    x=0;o=[]
    for i,t in runs:
        f,_,g,u,tt=fs[i];k=size/u;b=hb.Buffer();b.add_str(t);b.guess_segment_properties();hb.shape(f,b)
        for a,q in zip(b.glyph_infos,b.glyph_positions):
            pen=SVGPathPen(g,ntos=lambda v:('%.1f'%v).rstrip('0').rstrip('.'));g[tt.getGlyphName(a.codepoint)].draw(TransformPen(pen,(k,0,0,-k,x+q.x_offset*k,-q.y_offset*k)));o.append(pen.getCommands());x+=q.x_advance*k
    return ''.join(o),x
small=[]
def label(tx,lang,col):
    s=26
    while path(tx,lang,s)[1]>116:s-=.5
    if s<14.5:small.append((lang,tx,s))
    d,w=path(tx,lang,s);p=BoundsPen(None);parse_path(d,p);y=124-p.bounds[3]
    return f'<path transform="translate({64-w/2:.1f} {y:.1f})" d="{d}" fill="{col}" stroke="#fff" stroke-width="7" stroke-linejoin="round" paint-order="stroke"/>'
KF={'bob':'0%,100%{transform:none}50%{transform:translateY(-5px)}','hop':'0%,100%{transform:none}20%{transform:scale(1.05,.94)}50%{transform:translateY(-9px) scale(.97,1.04)}75%{transform:scale(1.03,.97)}','sway':'0%,100%{transform:rotate(-5deg)}50%{transform:rotate(5deg)}','nod':'0%,100%{transform:none}40%{transform:translateY(4px) rotate(4deg)}','ride':'0%,100%{transform:translateX(-4px)}50%{transform:translate(4px,-2px)}','float':'0%,100%{transform:rotate(-4deg)}50%{transform:translateY(-6px) rotate(4deg)}','pop':'0%,100%{transform:none}50%{transform:scale(1.07)}'}
def layer(k,l,anim,still):
    f=f'art/{k}-{l}.png'
    if not os.path.exists(f):return ''
    im=Image.open(f).convert('RGBA');bb=im.getbbox();im=im.crop(bb);q=128/384*.86;ox=64-64*.86;oy=1
    m=im.resize((max(1,round(im.width*.75)),max(1,round(im.height*.75))),Image.LANCZOS);b=io.BytesIO();m.save(b,'WEBP',quality=80,method=6)
    a='' if still else f' class="{l.lower()}"'
    return f'<image{a} x="{bb[0]*q+ox:.1f}" y="{bb[1]*q+oy:.1f}" width="{im.width*q:.1f}" height="{im.height*q:.1f}" href="data:image/webp;base64,{base64.b64encode(b.getvalue()).decode()}"/>'
if __name__=='__main__':
    O=pathlib.Path('svg');tot=0;mx=0;meta=[]
    for slug,name,col,it in PACKS:
        meta.append(dict(slug=slug,name_th=name,stickers=[dict(name=n,anim=an,**dict(zip(LANG,tx))) for n,_,_,an,tx in it]))
        for n,_,_,an,tx in it:
            k=f'{slug}-{n}';order='BA' if k=='bloom-happy' else 'AB';pop='ride' if an=='ride' else 'pop'
            css=f'<style>@keyframes a{{{KF[an]}}}@keyframes b{{{KF[pop]}}}image{{transform-box:fill-box}}.a{{transform-origin:50% 100%;animation:a 1.6s ease-in-out 3 both}}.b{{transform-origin:50% 50%;animation:b 1.6s ease-in-out .1s 3 both}}@media(prefers-reduced-motion:reduce){{image{{animation:none!important}}}}</style>'
            for st in(0,1):
                art=''.join(layer(k,l,an,st) for l in order)
                for lg,t in zip(LANG,tx):
                    s=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" role="img" aria-label="{t}">{"" if st else css}{art}{label(t,lg,col)}</svg>'
                    p=O/slug/lg/('still' if st else '')/f'{n}.svg';p.parent.mkdir(parents=True,exist_ok=True);p.write_text(s);tot+=len(s.encode());mx=max(mx,len(s.encode()))
    pathlib.Path('stickers.json').write_text(json.dumps(meta,ensure_ascii=False,indent=1));print('files',len(list(O.rglob('*.svg'))),'MB',tot/1e6,'max',mx);print(sorted(set(small)))
