"""TraWealth brand assets (0.36.0). The logo is Shahab's own set of files, kept as they came in docs/brand/logo (30 Dec 2026): never redraw them.
This puts each file in its place in the app and makes from them the few that the set doesn't have: the icon Android cuts to any shape (web app), the older
Android icons, the notification icon and the start-up pictures. The start-up motion in app/index.html has the same shapes, one by one: change both.
Run from the repo: python3 docs/brand/make_brand.py; node docs/brand/render.cjs"""
import json, os, re, shutil, struct
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))+'/'
KIT=ROOT+'docs/brand/logo/'; APP=ROOT+'app/public/'; RES=ROOT+'app/android/app/src/main/res/'
NIGHT='#071A2B'   # the flat dark the set shows its logo for dark grounds on: start-up screen (also in index.html, manifest, styles.xml, MainActivity)
GHOST='#2F3F4D'   # the symbol before it lights up: 16% of white on NIGHT (index.html: .dim)
SPLASH=.34        # the symbol's width on the start-up screen, of the screen's short side; index.html has the same
read=lambda f: open(KIT+f,encoding='utf8').read()
def write(f,t): open(f,'w',encoding='utf8').write(t)

# ---------- as they came ----------
# New names in brand/ (not mark.svg, favicon.svg …): phones that keep the old logos then show the new ones at the first opening (0.24.2).
for to,src in {'brand/tile.svg':'3-app-icon/app-icon.svg','brand/tab-icon.svg':'4-web/favicon.svg','brand/name-on-dark.svg':'1-logo/horizontal-on-dark.svg','brand/name-on-light.svg':'1-logo/horizontal-on-light.svg',
               'icon.svg':'3-app-icon/app-icon.svg','favicon.ico':'4-web/favicon.ico','apple-touch-icon.png':'4-web/apple-touch-icon-180.png','icon-192.png':'4-web/web-app-192.png','icon-512.png':'4-web/web-app-512.png'}.items():
    shutil.copyfile(KIT+src,APP+to)

# ---------- the shapes, read from the set ----------
MARK=re.findall(r'<path d="([^"]+)"([^>]*)>',read('2-mark/mark-white.svg'))   # arrow, arrow with the leg's bar, leg of the T, W
assert len(MARK)==4
BOX=(83.2,85.3,432.9,443.0)   # what the symbol covers, lines included (measured)
CX,CY,WIDE=(BOX[0]+BOX[2])/2,(BOX[1]+BOX[3])/2,BOX[2]-BOX[0]
defs,ground=re.search(r'(<defs>.*?</defs>)(.*)</svg>',read('3-app-icon/android-background.svg'),re.S).groups()
glow=re.search(r'<linearGradient.*?</linearGradient>',read('3-app-icon/android-foreground.svg'),re.S).group(0)
def mark(cx,cy,w,color=None):
    """the symbol, w wide, in the middle of cx,cy; in one colour, or white with the set's shade."""
    k=w/WIDE; c=color or 'url(#m)'; inner=''.join(f'<path d="{d}"{a}>' for d,a in MARK)
    inner=re.sub(r'(fill|stroke)="(?!none)#?\w+"',lambda m:f'{m[1]}="{c}"',inner)
    return ('' if color else f'<defs>{glow}</defs>')+f'<g transform="translate({cx-CX*k:.3f} {cy-CY*k:.3f}) scale({k:.5f})">{inner}</g>'
GROUND=defs+ground   # 512 x 512

# ---------- Android icons as vectors (108dp canvas; the launcher shows the middle 72dp) ----------
NOTE='<?xml version="1.0" encoding="utf-8"?>\n<!-- TraWealth logo. Made by docs/brand/make_brand.py from docs/brand/logo (see docs/DESIGN.md). -->\n'
stop=lambda o,c: f'<item android:offset="{o}" android:color="{c}"/>'
def linear(attr,x1,y1,x2,y2,*stops): return f'<aapt:attr name="android:{attr}"><gradient android:type="linear" android:startX="{x1}" android:startY="{y1}" android:endX="{x2}" android:endY="{y2}">{"".join(stop(*s) for s in stops)}</gradient></aapt:attr>'
def vector(inner,dp=108): return f'{NOTE}<vector xmlns:android="http://schemas.android.com/apk/res/android" xmlns:aapt="http://schemas.android.com/aapt"\n    android:width="{dp}dp" android:height="{dp}dp" android:viewportWidth="512" android:viewportHeight="512">\n{inner}\n</vector>\n'
def symbol(w,color=None):
    """the symbol, w of 512 wide, in the middle."""
    k=w/WIDE; out=[]
    for d,a in MARK:
        line=re.search(r'stroke-width="(\d+)"',a)[1]; filled='fill="none"' not in a
        shade=lambda attr: linear(attr,150,80,350,440,(0,'#FFFFFF'),(.55,'#FFFFFF'),(1,'#CFE2FF'))
        flat=(f' android:fillColor="{color}"' if filled else '')+f' android:strokeColor="{color}"' if color else ''
        body='' if color else (shade('fillColor') if filled else '')+shade('strokeColor')
        out.append(f'        <path android:pathData="{d}" android:strokeWidth="{line}" android:strokeLineCap="round" android:strokeLineJoin="round"{flat}'+(f'>{body}</path>' if body else '/>'))
    return f'    <group android:scaleX="{k:.5f}" android:scaleY="{k:.5f}" android:translateX="{256-CX*k:.3f}" android:translateY="{256-CY*k:.3f}">\n'+'\n'.join(out)+'\n    </group>'
FORE=WIDE*.68     # as in the set's android-foreground.svg
full='android:pathData="M0,0h512v512h-512z"'
write(RES+'drawable-v24/ic_launcher_foreground.xml',vector(symbol(FORE)))
write(RES+'drawable-v24/ic_launcher_ground.xml',vector(
    f'    <path {full}>{linear("fillColor",51.2,0,384,512,(0,"#0B5674"),(.55,"#06294A"),(1,"#020A1C"))}</path>\n'
    f'    <path {full}><aapt:attr name="android:fillColor"><gradient android:type="radial" android:centerX="112.64" android:centerY="0" android:gradientRadius="435.2">{stop(0,"#1AFFFFFF")}{stop(1,"#00FFFFFF")}</gradient></aapt:attr></path>'))
write(RES+'drawable/ic_launcher_monochrome.xml',vector(symbol(FORE,'#FFFFFFFF')))
write(RES+'drawable/ic_splash.xml',vector(symbol(512*.425,GHOST)))   # 42.5% of Android 12's 288dp box = 34% of a 360dp phone
write(RES+'drawable/ic_stat_as.xml',vector(symbol(464,'#FFFFFFFF'),24))

# ---------- PNG jobs (rendered by render.cjs with the preinstalled Playwright) ----------
jobs=[]
def sq(path,size,inner): jobs.append({'path':path,'w':size,'h':size,'svg':f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 512 512">{inner}</svg>'})
def cut(shape,inner): return f'<clipPath id="cut">{shape}</clipPath><g clip-path="url(#cut)">{inner}</g>'
sq(APP+'brand/badge.png',96,mark(256,256,464,'#ffffff'))   # the small sign Android puts on a notification of the web app: only its shape counts
sq(APP+'icon-maskable-512.png',512,GROUND+mark(256,256,WIDE*.84))
for d,k in {'mdpi':1,'hdpi':1.5,'xhdpi':2,'xxhdpi':3,'xxxhdpi':4}.items():
    sq(RES+f'mipmap-{d}/ic_launcher.png',int(48*k),cut('<rect x="19" y="19" width="474" height="474" rx="96"/>',GROUND+mark(256,256,WIDE*.96)))
    sq(RES+f'mipmap-{d}/ic_launcher_round.png',int(48*k),cut('<circle cx="256" cy="256" r="246"/>',GROUND+mark(256,256,WIDE*.84)))
    sq(RES+f'mipmap-{d}/ic_launcher_foreground.png',int(108*k),mark(256,256,FORE))
# The picture of a shared link: the set's own, as a JPEG (a quarter of the size).
import base64
jobs.append({'path':APP+'link-preview.jpg','w':1200,'h':630,'opaque':True,'svg':f'<img style="display:block" src="data:image/png;base64,{base64.b64encode(open(KIT+"5-social/link-preview-1200x630.png","rb").read()).decode()}">'})
# The long-press menu of the installed web app (manifest.webmanifest): lucide shapes, like ic_sc_*.xml.
for name,ds in {'add':['M5 12h14','M12 5v14'],'invest':['M16 7h6v6','m22 7-8.5 8.5-5-5L2 17'],'budget':['m12 14 4-4','M3.34 19a10 10 0 1 1 17.32 0']}.items():
    jobs.append({'path':APP+f'brand/shortcut-{name}.png','w':96,'h':96,'svg':'<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 108 108"><circle cx="54" cy="54" r="54" fill="#e6f4f2"/><g transform="translate(27 27) scale(2.25)" fill="none" stroke="#0a7672" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'+''.join(f'<path d="{d}"/>' for d in ds)+'</g></svg>'})
for dirn in sorted(os.listdir(RES)):
    f=RES+dirn+'/splash.png'
    if not dirn.startswith('drawable') or not os.path.exists(f): continue
    w,h=struct.unpack('>II',open(f,'rb').read(24)[16:24]); m=min(w,h)
    # The same symbol, place and size as the start-up motion in index.html begins with, so one follows the other without a jump.
    jobs.append({'path':f,'w':w,'h':h,'opaque':True,'svg':f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}"><rect width="{w}" height="{h}" fill="{NIGHT}"/>{mark(w/2,h/2,m*SPLASH,GHOST)}</svg>'})
json.dump(jobs,open(ROOT+'docs/brand/jobs.json','w'))
print('pngs to render', len(jobs))
