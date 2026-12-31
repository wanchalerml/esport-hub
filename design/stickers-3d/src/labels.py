# คำ 6 ภาษา (src/stickers/stickers-3d.json) → เส้น SVG + กรอบภาพ → design/stickers-3d/labels.json · รูปแท็บ → public/stickers/3d-tab/
# รันใหม่เมื่อแก้คำหรือภาพเท่านั้น (ไม่ต้องรันใน CI): npm i @fontsource/{mali,noto-sans-lao-looped,noto-sans-sc,noto-sans-kr} (OFL) · pip install uharfbuzz fonttools brotli pillow
# ใช้: FONTS=<โฟลเดอร์ node_modules/@fontsource> python3 design/stickers-3d/src/labels.py · แล้วเพิ่ม VERSION ใน scripts/stickers-3d.mjs + src/stickers/three-d.ts
import io,json,os,pathlib,re
from PIL import Image
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.svgLib.path import parse_path
R=pathlib.Path(__file__).resolve().parents[3];D=R/'design/stickers-3d';FD=os.environ['FONTS'].rstrip('/')+'/'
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
            assert a.codepoint,(lang,tx,'notdef')
            pen=SVGPathPen(g,ntos=lambda v:('%.1f'%v).rstrip('0').rstrip('.'));g[tt.getGlyphName(a.codepoint)].draw(TransformPen(pen,(k,0,0,-k,x+q.x_offset*k,-q.y_offset*k)));o.append(pen.getCommands());x+=q.x_advance*k
    return ''.join(o),x
def rel(d):
    # พิกัดสัมบูรณ์ .1 px → สัมพัทธ์ จำนวนเต็มหน่วย .1 px (ไฟล์เล็กลงราวครึ่ง · ตอนประกอบใช้ scale(.1))
    o=[];x=y=sx=sy=0;last=''
    for c,a in re.findall(r'([A-Za-z])([^A-Za-z]*)',d):
        if c=='Z':o.append('z');x,y=sx,sy;last='z';continue
        v=[round(float(n)*10) for n in re.findall(r'-?(?:\d+\.?\d*|\.\d+)',a)];m={'M':2,'L':2,'H':1,'V':1,'Q':4,'C':6}[c]
        assert v and len(v)%m==0,(c,a)
        for j in range(0,len(v),m):
            w=v[j:j+m]
            if c=='H':r=[w[0]-x];x=w[0]
            elif c=='V':r=[w[0]-y];y=w[0]
            else:
                r=[n-(y if i%2 else x) for i,n in enumerate(w)];x,y=w[-2:]
                if c=='M' and j==0:sx,sy=x,y # คู่ถัดไปหลัง M = เส้นตรง (L ที่ละไว้)
            t=''.join(('' if n<0 or i==0 else ' ')+str(n) for i,n in enumerate(r));k=c.lower()
            o.append((k if k!=last else ('' if t[0]=='-' else ' '))+t);last=k
    return ''.join(o)
small=[]
def label(tx,lang,s=26):
    while path(tx,lang,s)[1]>116:s-=.5
    if s<14.5:small.append((lang,tx,s))
    d,w=path(tx,lang,s);p=BoundsPen(None);parse_path(d,p)
    return [round(64-w/2,1),round(124-p.bounds[3],1),rel(d)]
out={}
(R/'public/stickers/3d-tab').mkdir(parents=True,exist_ok=True)
for pk in json.loads((R/'src/stickers/stickers-3d.json').read_text()):
    for i,s in enumerate(pk['stickers']):
        k=f"{pk['slug']}-{s['name']}";box={}
        for l in 'AB':
            f=D/f'art/{k}-{l}.webp'
            if f.exists():box[l]=Image.open(f).convert('RGBA').getbbox()
        out[k]=dict(box=box,label={g:label(s['words'][g],g,pk.get('font',26)) for g in LANG})
        if i==0:
            im=Image.open(D/f'art/{k}-A.webp').convert('RGBA');im=im.crop(im.getbbox());im.thumbnail((72,72),Image.LANCZOS);im.save(R/f"public/stickers/3d-tab/{pk['slug']}.webp",quality=82,method=6)
(D/'labels.json').write_text('{\n'+',\n'.join(f'{json.dumps(k)}:{json.dumps(v,ensure_ascii=False,separators=(",",":"))}' for k,v in out.items())+'\n}\n')
print(len(out),(D/'labels.json').stat().st_size,'คำที่เล็ก',small)
