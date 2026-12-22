"""A&S brand assets (Part 7, 0.10.0): the turquoise "&" coin on graphite (colours 0.12.0).
Writes every SVG (app/public/brand), the Android vector icons, and jobs.json for the PNGs.
Run from the repo: pip install fonttools brotli; python3 docs/brand/make_brand.py; node docs/brand/render.cjs
The "&", "A" and "S" are Lalezar glyphs (OFL), turned into plain paths so the files need no font."""
import os
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))+'/'
import json, os
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
f=TTFont(ROOT+'app/node_modules/@fontsource/lalezar/files/lalezar-latin-400-normal.woff2')
gs=f.getGlyphSet(); cmap=f.getBestCmap()
def glyph(ch, k, tx, ty):
    """path of a glyph scaled by k, flipped (y down), its origin moved to tx,ty (baseline)."""
    pen=SVGPathPen(gs, ntos=lambda v: ('%.2f' % v).rstrip('0').rstrip('.'))
    gs[cmap[ord(ch)]].draw(TransformPen(pen,(k,0,0,-k,tx,ty)))
    return pen.getCommands(), gs[cmap[ord(ch)]].width*k
# The & centred on (cx, cy) at scale k: glyph box centre is (349.5, 282) in font units.
def amp(k, cx, cy): return glyph('&', k, cx-349.5*k, cy+282*k)[0]

GRAPHITE='#171c1f'; DEEP='#171c1f'; ACCENT='#2fdccc'; RIM='#17a89b'
def coin(cx, cy, r, rim=True, ink=GRAPHITE, fill=ACCENT):
    s=f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{fill}"/>'
    if rim: s+=f'<circle cx="{cx}" cy="{cy}" r="{r*0.855:.2f}" fill="none" stroke="{ink}" stroke-width="{r*0.052:.2f}" stroke-dasharray="{r*0.071:.2f} {r*0.084:.2f}" stroke-linecap="round"/>'
    s+=f'<path d="{amp(r*(0.052/31 if rim else 0.06/31), cx, cy)}" fill="{ink}"/>'
    return s
def mono(cx, cy, r, color):
    """one colour: the coin with the & cut out (a hole), for stamps and themed icons."""
    a=amp(r*0.06/31, cx, cy)
    return f'<path fill-rule="evenodd" fill="{color}" d="M{cx-r},{cy} a{r},{r} 0 1,0 {2*r},0 a{r},{r} 0 1,0 {-2*r},0 Z {a}"/>'
def svg(w,h,inner): return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{inner}</svg>\n'
def word(color, x, base, k):
    out=''; 
    for ch in 'A&S':
        d,adv=glyph(ch,k,x,base); out+=f'<path d="{d}" fill="{color}"/>'; x+=adv+ (8 if ch!='S' else 0)
    return out, x
B=ROOT+'app/public/brand/'
files={}
files['mark.svg']=svg(108,108,coin(54,54,52))
files['mark-mono-dark.svg']=svg(108,108,mono(54,54,52,DEEP))
files['mark-mono-light.svg']=svg(108,108,mono(54,54,52,'#ffffff'))
tile=lambda: f'<rect width="108" height="108" rx="26" fill="{GRAPHITE}"/>'
files['app-icon.svg']=svg(108,108,tile()+coin(54,54,32))
files['favicon.svg']=svg(108,108,tile()+coin(54,54,36,rim=False))
for name,color in (('logo-horizontal-light.svg',DEEP),('logo-horizontal-dark.svg','#ffffff')):
    w,x=word(color,124,82,0.105)
    files[name]=svg(int(x)+6,108,coin(54,54,46)+w)
w,x=word(DEEP,124,82,0.105); files['logo-horizontal-mono.svg']=svg(int(x)+6,108,mono(54,54,46,DEEP)+w)
for n,s in files.items(): open(B+n,'w').write(s)
# Android vector drawables (108dp canvas, content inside the 66dp safe circle)
def avd(paths): return '<?xml version="1.0" encoding="utf-8"?>\n<!-- A&S mark (Part 7): the turquoise "&" coin. Made by docs/brand/make_brand.py (see docs/DESIGN.md). -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">\n'+paths+'</vector>\n'
r=27; cx=cy=54
fg=f'    <path android:fillColor="{ACCENT}" android:pathData="M{cx-r},{cy} a{r},{r} 0 1,0 {2*r},0 a{r},{r} 0 1,0 {-2*r},0 Z"/>\n'
fg+=f'    <path android:fillColor="{GRAPHITE}" android:pathData="{amp(r*0.06/31,cx,cy)}"/>\n'
mn=f'    <path android:fillColor="#FFFFFFFF" android:fillType="evenOdd" android:pathData="M{cx-r},{cy} a{r},{r} 0 1,0 {2*r},0 a{r},{r} 0 1,0 {-2*r},0 Z {amp(r*0.06/31,cx,cy)}"/>\n'
json.dump({'fg':avd(fg),'mono':avd(mn)},open(ROOT+'docs/brand/android.json','w'))
print(sorted(files))

# ---------- Android icons as files ----------
a=json.load(open(ROOT+'docs/brand/android.json')); os.remove(ROOT+'docs/brand/android.json')
RES=ROOT+'app/android/app/src/main/res/'
open(RES+'drawable-v24/ic_launcher_foreground.xml','w').write(a['fg'])
open(RES+'drawable/ic_launcher_monochrome.xml','w').write(a['mono'])

# ---------- PNG jobs (rendered by render.cjs with the preinstalled Playwright) ----------
import struct
jobs=[]
def sq(path,size,inner): jobs.append({'path':path,'w':size,'h':size,'svg':f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 108 108">{inner}</svg>'})
full=f'<rect width="108" height="108" fill="{GRAPHITE}"/>'
P=ROOT+'app/'
sq(P+'public/icon-192.png',192,tile()+coin(54,54,32))
sq(P+'public/icon-512.png',512,tile()+coin(54,54,32))
sq(P+'public/icon-maskable-512.png',512,full+coin(54,54,30))
sq(P+'public/apple-touch-icon.png',180,full+coin(54,54,32))
for d,k in {'mdpi':1,'hdpi':1.5,'xhdpi':2,'xxhdpi':3,'xxxhdpi':4}.items():
    sq(RES+f'mipmap-{d}/ic_launcher.png',int(48*k),tile()+coin(54,54,32))
    sq(RES+f'mipmap-{d}/ic_launcher_round.png',int(48*k),f'<circle cx="54" cy="54" r="54" fill="{GRAPHITE}"/>'+coin(54,54,32))
    sq(RES+f'mipmap-{d}/ic_launcher_foreground.png',int(108*k),coin(54,54,27,rim=False))
for dirn in sorted(os.listdir(RES)):
    f=RES+dirn+'/splash.png'
    if not dirn.startswith('drawable') or not os.path.exists(f): continue
    w,h=struct.unpack('>II',open(f,'rb').read(24)[16:24]); m=min(w,h)
    r=m*0.13; cx=w/2; cy=h/2-m*0.04
    k=m*0.00017; _,x=word('#ffffff',0,0,k)
    wd,_=word('#ffffff',cx-x/2,cy+r+m*0.06+570*k,k)
    defs='<defs><radialGradient id="g" cx="80%" cy="10%" r="90%"><stop offset="0" stop-color="#0f6f6a"/><stop offset=".6" stop-color="#0f6f6a" stop-opacity="0"/></radialGradient></defs>'
    jobs.append({'path':f,'w':w,'h':h,'opaque':True,'svg':f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{defs}<rect width="{w}" height="{h}" fill="{GRAPHITE}"/><rect width="{w}" height="{h}" fill="url(#g)"/>{coin(cx,cy,r)}{wd}</svg>'})
json.dump(jobs,open(ROOT+'docs/brand/jobs.json','w'))
print('svgs', len(files), 'pngs to render', len(jobs))
