import sys,os,pathlib
from packs import *
only=sys.argv[1:]; O=pathlib.Path('art');O.mkdir(exist_ok=True)
i=0;m=int(os.environ.get('M','1'));r=int(os.environ.get('R','0'))
for slug,_,_,it in PACKS:
    for n,ch,pr,an,_ in it:
        k=f'{slug}-{n}';i+=1
        if only and not any(k.startswith(o) for o in only): continue
        if i%m!=r: continue
        try:
            reset();ch();layer('B');pr and pr()
            obs=[o for o in bpy.data.objects if 'layer' in o]
            for l in 'AB':
                if not any(o['layer']==l for o in obs): continue
                for o in obs: o.hide_render=o['layer']!=l
                bpy.context.scene.render.filepath=str((O/f'{k}-{l}.png').resolve());bpy.ops.render.render(write_still=True)
            print('OK',k,flush=True)
        except Exception as e:
            import traceback;print('ERR',k,repr(e),traceback.format_exc()[-400:],flush=True)
