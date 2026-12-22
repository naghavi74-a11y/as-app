"""A&S brand assets: the M with a check mark (Shahab's picture, 0.14.0), redrawn as clean shapes.
Writes every SVG (app/public/brand), the Android vector icons, and jobs.json for the PNGs.
Run from the repo: pip install fonttools brotli shapely; python3 docs/brand/make_brand.py; node docs/brand/render.cjs
"A&S" are Lalezar glyphs (OFL), turned into plain paths so the files need no font."""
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

# ---------- the mark (Shahab's picture, 22 Dec 2026): an "M" with a check mark woven through it ----------
# Drawn in the picture's own pixels: the tile is 102..921, the strokes are 40 wide with round ends.
from shapely.geometry import LineString
from shapely.geometry.polygon import orient
TILE='#4892ab'; INK='#0b2035'; GRAPHITE='#171c1f'; DEEP='#171c1f'
W=40; GAP=80   # the M is cut where the check passes: 20 of air on both sides of it
D=(0.5105,0.8599)  # the direction of every slanted line
M_PATH='M320 701V415A54 54 0 0 1 420.4 387.4L512 541.7L603.6 387.4A54 54 0 0 1 704 415V701'
CHECK_PATH='M387 543L464.7 674A55 55 0 0 0 559.3 674L746 361'
def arc(cx,cy,r,a0,a1,n=24):
    import math
    return [(cx+r*math.cos(math.radians(a0+(a1-a0)*i/n)), cy+r*math.sin(math.radians(a0+(a1-a0)*i/n))) for i in range(n+1)]
m_line=[(320,701)]+arc(374,415,54,180,329.3)+[(512,541.7)]+arc(650,415,54,210.7,360)+[(704,701)]
c_line=[(387,543)]+arc(512,646,55,149.3,30.7)+[(746,361)]
far=lambda k: (746-D[0]*k, 361+D[1]*k)
cut=LineString([far(-120),far(300)]).buffer(GAP/2,cap_style=2)
m_shape=LineString(m_line).buffer(W/2,join_style=1).difference(cut)
c_shape=LineString(c_line).buffer(W/2,join_style=1)
def outline(shape,k,tx,ty):
    """the filled outline of a shape, scaled by k around the tile's centre and moved to tx,ty."""
    out=''
    for g in (shape.geoms if hasattr(shape,'geoms') else [shape]):
        for ring in [orient(g.simplify(0.15)).exterior,*g.simplify(0.15).interiors]:
            pts=[(tx+(x-511.5)*k, ty+(y-511.5)*k) for x,y in ring.coords[:-1]]
            out+='M'+'L'.join(f'{x:.2f},{y:.2f}' for x,y in pts)+'Z'
    return out
def mark(cx,cy,size): 
    """the M and the check; `size` = the side of the tile they belong to."""
    k=size/819; return outline(m_shape,k,cx,cy)+outline(c_shape,k,cx,cy)
def rounded(cx,cy,size): r=size*143/819; h=size/2; return f'M{cx-h+r:.2f},{cy-h:.2f}h{size-2*r:.2f}a{r:.2f},{r:.2f} 0 0 1 {r:.2f},{r:.2f}v{size-2*r:.2f}a{r:.2f},{r:.2f} 0 0 1 {-r:.2f},{r:.2f}h{-(size-2*r):.2f}a{r:.2f},{r:.2f} 0 0 1 {-r:.2f},{-r:.2f}v{-(size-2*r):.2f}a{r:.2f},{r:.2f} 0 0 1 {r:.2f},{-r:.2f}Z'
def tiled(cx,cy,size): return f'<path d="{rounded(cx,cy,size)}" fill="{TILE}"/><path d="{mark(cx,cy,size)}" fill="{INK}"/>'
def mono(cx,cy,size,color): return f'<path d="{mark(cx,cy,size)}" fill="{color}"/>'
def svg(w,h,inner): return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{inner}</svg>\n'
def word(color, x, base, k):
    out=''; 
    for ch in 'A&S':
        d,adv=glyph(ch,k,x,base); out+=f'<path d="{d}" fill="{color}"/>'; x+=adv+ (8 if ch!='S' else 0)
    return out, x
B=ROOT+'app/public/brand/'
files={}
files['mark.svg']=svg(108,108,tiled(54,54,104))
files['mark-mono-dark.svg']=svg(108,108,mono(54,54,170,DEEP))
files['mark-mono-light.svg']=svg(108,108,mono(54,54,170,'#ffffff'))
files['app-icon.svg']=svg(108,108,tiled(54,54,108))
files['favicon.svg']=files['app-icon.svg']
for name,color in (('logo-horizontal-light.svg',DEEP),('logo-horizontal-dark.svg','#ffffff')):
    w,x=word(color,124,82,0.105)
    files[name]=svg(int(x)+6,108,tiled(54,54,92)+w)
w,x=word(DEEP,124,82,0.105); files['logo-horizontal-mono.svg']=svg(int(x)+6,108,mono(54,54,160,DEEP)+w)
for n,t in files.items(): open(B+n,'w').write(t)
open(ROOT+'app/public/icon.svg','w').write(files['app-icon.svg'])
# Android vector drawables (108dp canvas; the launcher shows the middle 72dp, which is the picture's tile)
def avd(paths): return '<?xml version="1.0" encoding="utf-8"?>\n<!-- A&amp;S mark: the M with a check. Made by docs/brand/make_brand.py (see docs/DESIGN.md). -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">\n'+paths+'</vector>\n'
layer=lambda d,color: f'    <path android:fillColor="{color}" android:pathData="{d}"/>\n'
json.dump({'fg':avd(layer(mark(54,54,72),INK)),'mono':avd(layer(mark(54,54,72),'#FFFFFFFF')),'splash':avd(layer(rounded(54,54,46),TILE)+layer(mark(54,54,46),INK))},open(ROOT+'docs/brand/android.json','w'))
print(sorted(files))

# ---------- Android icons as files ----------
a=json.load(open(ROOT+'docs/brand/android.json')); os.remove(ROOT+'docs/brand/android.json')
RES=ROOT+'app/android/app/src/main/res/'
open(RES+'drawable-v24/ic_launcher_foreground.xml','w').write(a['fg'])
open(RES+'drawable/ic_launcher_monochrome.xml','w').write(a['mono'])
open(RES+'drawable/ic_splash.xml','w').write(a['splash'])
open(RES+'drawable/ic_stat_as.xml','w').write(avd(layer(mark(54,54,170),'#FFFFFFFF')).replace('108dp','24dp'))

# ---------- PNG jobs (rendered by render.cjs with the preinstalled Playwright) ----------
import struct
jobs=[]
def sq(path,size,inner): jobs.append({'path':path,'w':size,'h':size,'svg':f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 108 108">{inner}</svg>'})
full=f'<rect width="108" height="108" fill="{TILE}"/>'
P=ROOT+'app/'
sq(P+'public/icon-192.png',192,tiled(54,54,108))
sq(P+'public/icon-512.png',512,tiled(54,54,108))
sq(P+'public/icon-maskable-512.png',512,full+mono(54,54,100,INK))
sq(P+'public/apple-touch-icon.png',180,full+mono(54,54,108,INK))
for d,k in {'mdpi':1,'hdpi':1.5,'xhdpi':2,'xxhdpi':3,'xxxhdpi':4}.items():
    sq(RES+f'mipmap-{d}/ic_launcher.png',int(48*k),tiled(54,54,100))
    sq(RES+f'mipmap-{d}/ic_launcher_round.png',int(48*k),f'<circle cx="54" cy="54" r="52" fill="{TILE}"/>'+mono(54,54,100,INK))
    sq(RES+f'mipmap-{d}/ic_launcher_foreground.png',int(108*k),mono(54,54,72,INK))
# The long-press menu of the installed web app (manifest.webmanifest): lucide shapes, like ic_sc_*.xml.
for name,ds in {'add':['M5 12h14','M12 5v14'],'invest':['M16 7h6v6','m22 7-8.5 8.5-5-5L2 17'],'budget':['m12 14 4-4','M3.34 19a10 10 0 1 1 17.32 0']}.items():
    sq(P+f'public/brand/shortcut-{name}.png',96,'<circle cx="54" cy="54" r="54" fill="#e6f4f2"/><g transform="translate(27 27) scale(2.25)" fill="none" stroke="#0a7672" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'+''.join(f'<path d="{d}"/>' for d in ds)+'</g>')
for dirn in sorted(os.listdir(RES)):
    f=RES+dirn+'/splash.png'
    if not dirn.startswith('drawable') or not os.path.exists(f): continue
    w,h=struct.unpack('>II',open(f,'rb').read(24)[16:24]); m=min(w,h)
    # The same tile, place and size as the start-up motion in index.html, so one follows the other without a jump.
    jobs.append({'path':f,'w':w,'h':h,'opaque':True,'svg':f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}"><rect width="{w}" height="{h}" fill="{GRAPHITE}"/>{tiled(w/2,h/2,m*0.3)}</svg>'})
json.dump(jobs,open(ROOT+'docs/brand/jobs.json','w'))
print('svgs', len(files), 'pngs to render', len(jobs))
