#!/usr/bin/env python3
"""Builds the AlexZer animated icon: your demon coin, un-warped from the original art and spun 360 degrees in 3D
(perspective, real edge thickness, lighting, twinkling sparkle) over a rotating crimson swirl. Seamless loop.

    pip install pillow numpy opencv-python-headless
    python3 scripts/make-icon.py path/to/original.jpg
"""
import math, sys, os
import cv2, numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

SRC = sys.argv[1] if len(sys.argv) > 1 else '/mnt/user-data/uploads/IMG_20261213_110255_449.jpg'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'brand')
os.makedirs(OUT, exist_ok=True)
C, FINAL, FRAMES, DELAY = 1024, 512, 72, 40
TEX = 768
EXTRA_ROT = float(os.environ.get('EXTRA_ROT', '0'))   # fine-tune emblem uprightness (degrees)

# ------------------------------------------------------------------ 1. un-warp the coin face
img = cv2.imread(SRC)
cx, cy, major, minor, ang = 350.0, 362.0, 522.0, 336.0, -31.0
phi = math.radians(ang)
Rm = lambda a: np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]])
L = Rm(-phi - math.radians(EXTRA_ROT) * 0) @ np.diag([TEX / major, TEX / minor]) @ Rm(phi)
L = Rm(math.radians(EXTRA_ROT)) @ L
M = np.hstack([L, (np.array([TEX / 2, TEX / 2]) - L @ np.array([cx, cy]))[:, None]])
tex = cv2.warpAffine(img, M, (TEX, TEX), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
tex = cv2.cvtColor(tex, cv2.COLOR_BGR2RGB)
yy, xx = np.mgrid[0:TEX, 0:TEX]
rr = np.hypot(xx - TEX / 2, yy - TEX / 2) / (TEX / 2)
alpha = np.clip((0.985 - rr) / 0.012, 0, 1)
tex_rgba = np.dstack([tex, (alpha * 255).astype(np.uint8)])
Image.fromarray(tex_rgba).save('/tmp/coin_face.png')

# ------------------------------------------------------------------ 2. background (rounded-square icon look)
def background(phase):
    g = np.mgrid[0:C, 0:C].astype(np.float32) / C
    d = np.hypot(g[1] - 0.5, g[0] - 0.52)
    t = np.clip(d / 0.72, 0, 1)[..., None]
    inner, outer = np.array([214, 22, 54], np.float32), np.array([62, 5, 22], np.float32)
    base = inner * (1 - t) + outer * t
    gloss = np.clip(1 - g[0] / 0.55, 0, 1)[..., None] * 0.28
    base = base * (1 - gloss) + np.array([120, 70, 78], np.float32) * gloss
    im = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8)).convert('RGBA')
    sw = Image.new('RGBA', (C, C), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(sw)
    for k in range(8):
        a0 = k * math.pi / 4 + phase
        dark = k % 2 == 0
        pts_o, pts_i = [], []
        for i in range(40):
            t = i / 39
            r = 120 + t * 560
            a = a0 + t * 1.9
            w = (0.20 if dark else 0.08) * (1 - t) ** 0.8
            pts_o.append((C / 2 + r * math.cos(a + w), C / 2 + r * math.sin(a + w)))
            pts_i.append((C / 2 + r * math.cos(a - w), C / 2 + r * math.sin(a - w)))
        d2.polygon(pts_o + pts_i[::-1], fill=(96, 6, 28, 150) if dark else (240, 70, 92, 85))
    sw = sw.filter(ImageFilter.GaussianBlur(3))
    return Image.alpha_composite(im, sw)

# ------------------------------------------------------------------ 3. 3D coin
R_PX, DIST, THICK, PITCH = 0.30 * C, 4.2, 0.17, math.radians(14)
FOC = R_PX * DIST

def proj(x, y, z, th):
    x1, z1 = x * math.cos(th) + z * math.sin(th), -x * math.sin(th) + z * math.cos(th)
    y2, z2 = y * math.cos(PITCH) - z1 * math.sin(PITCH), y * math.sin(PITCH) + z1 * math.cos(PITCH)
    k = FOC / (DIST - z2)
    return C / 2 + x1 * k, C / 2 - y2 * k + 0.02 * C, z2

def coeffs(out_pts, in_pts):
    A, B = [], []
    for (X, Y), (x, y) in zip(out_pts, in_pts):
        A += [[X, Y, 1, 0, 0, 0, -x * X, -x * Y], [0, 0, 0, X, Y, 1, -y * X, -y * Y]]
        B += [x, y]
    return np.linalg.solve(np.array(A, float), np.array(B, float))

def face_layer(th, back):
    s = -THICK / 2 if back else THICK / 2
    out = [proj(x, y, s, th)[:2] for x, y in [(-1, 1), (1, 1), (1, -1), (-1, -1)]]
    src = [(TEX, 0), (0, 0), (0, TEX), (TEX, TEX)] if back else [(0, 0), (TEX, 0), (TEX, TEX), (0, TEX)]
    nz = math.cos(th) * math.cos(PITCH) * (-1 if back else 1)
    k = 0.58 + 0.42 * max(0.0, abs(nz)) ** 0.7
    t = tex_rgba.astype(np.float32)
    u, v = np.meshgrid(np.linspace(-1, 1, TEX), np.linspace(-1, 1, TEX))
    pos = -1.5 + 3.0 * ((th / math.pi) % 1.0)
    band = np.exp(-(((u * 0.8 + v * 0.6) - pos) / 0.16) ** 2) * 105 * max(0.0, abs(nz))
    t[..., :3] = np.clip(t[..., :3] * k + band[..., None], 0, 255)
    t[..., :3] *= (0.9 + 0.1 * (1 - (v + 1) / 2))[..., None]
    im = Image.fromarray(np.clip(t, 0, 255).astype(np.uint8), 'RGBA')
    return im.transform((C, C), Image.PERSPECTIVE, coeffs(out, src), Image.BICUBIC), nz

def coin_layer(th):
    layer = Image.new('RGBA', (C, C), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    face, nz = face_layer(th, back=math.cos(th) < 0)
    back = math.cos(th) < 0
    slices = np.linspace(-THICK / 2, THICK / 2, 18)
    order = sorted(slices, key=lambda s: s * (1 if not back else -1))
    ring = [(math.cos(a), math.sin(a)) for a in np.linspace(0, 2 * math.pi, 120, endpoint=False)]
    shade = 0.55 + 0.45 * abs(math.cos(th))
    for s in order[:-1] if len(order) > 1 else order:
        pts = [proj(x, y, s, th)[:2] for x, y in ring]
        mid = 1 - abs(s) / (THICK / 2)
        c = int((120 + 70 * mid) * (0.7 + 0.3 * shade))
        d.polygon(pts, fill=(c, c + 2, c + 10, 255))
    outline = layer.getchannel('A').filter(ImageFilter.MaxFilter(15))
    ol = Image.new('RGBA', (C, C), (8, 4, 8, 255)); ol.putalpha(outline)
    face_a = face.getchannel('A')
    full = Image.alpha_composite(ol, Image.alpha_composite(layer, face))
    # dark outline around the face edge too
    fo = face_a.filter(ImageFilter.MaxFilter(15)); fol = Image.new('RGBA', (C, C), (8, 4, 8, 255)); fol.putalpha(fo)
    return Image.alpha_composite(fol, Image.alpha_composite(layer, face)) if True else full

def sparkle(img, th):
    k = max(0.0, abs(math.cos(th))) ** 10
    for (x, y, r, ph) in [(0.745 * C, 0.30 * C, 96, 0.0), (0.27 * C, 0.70 * C, 40, 0.5), (0.80 * C, 0.62 * C, 30, 0.25)]:
        s = r * (0.15 + 0.85 * (k if ph == 0 else (0.5 + 0.5 * math.sin(th * 2 + ph * 6))))
        if s < 3: continue
        L = Image.new('RGBA', (C, C), (0, 0, 0, 0)); d = ImageDraw.Draw(L)
        pts = []
        for i in range(8):
            rr_ = s if i % 2 == 0 else s * 0.2
            a = math.pi * i / 4 - math.pi / 2
            pts.append((x + rr_ * math.cos(a) * 0.62, y + rr_ * math.sin(a)))
        d.polygon(pts, fill=(255, 255, 255, 245))
        img = Image.alpha_composite(img, L.filter(ImageFilter.GaussianBlur(1.2)))
    return img

def frame(i):
    th = 2 * math.pi * i / FRAMES
    bg = background(math.pi / 2 * i / FRAMES)
    glow = Image.new('RGBA', (C, C), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse([C * 0.14, C * 0.18, C * 0.86, C * 0.86], fill=(255, 40, 70, int(70 + 30 * abs(math.cos(th)))))
    bg = Image.alpha_composite(bg, glow.filter(ImageFilter.GaussianBlur(70)))
    shadow = Image.new('RGBA', (C, C), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).ellipse([C * 0.30, C * 0.80, C * 0.70, C * 0.88], fill=(0, 0, 0, 90))
    bg = Image.alpha_composite(bg, shadow.filter(ImageFilter.GaussianBlur(26)))
    out = Image.alpha_composite(bg, coin_layer(th))
    return sparkle(out, th).convert('RGB').resize((FINAL, FINAL), Image.LANCZOS)

frames = [frame(i) for i in range(FRAMES)]
frames[0].save('/tmp/frame0.png'); frames[FRAMES // 8].save('/tmp/frame1.png'); frames[FRAMES // 4].save('/tmp/frame2.png'); frames[3 * FRAMES // 8].save('/tmp/frame3.png')
sheet = Image.new('RGB', (FINAL * 4, FINAL))
for n, i in enumerate([0, FRAMES // 8, FRAMES // 4, 3 * FRAMES // 8]): sheet.paste(frames[i], (n * FINAL, 0))
sheet.resize((FINAL * 2, FINAL // 2)).save('/tmp/sheet.png')

def save(fs, path):
    pal_src = Image.new('RGB', (fs[0].width, fs[0].height * 6))
    for n, i in enumerate(range(0, len(fs), max(1, len(fs) // 6))[:6]): pal_src.paste(fs[i], (0, n * fs[0].height))
    pal = pal_src.quantize(colors=255, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    q = [f.quantize(palette=pal, dither=Image.Dither.FLOYDSTEINBERG) for f in fs]
    q[0].save(path, save_all=True, append_images=q[1:], duration=DELAY, loop=0, optimize=False, disposal=1)
    print(path, round(os.path.getsize(path) / 1024 / 1024, 2), 'MB')

save(frames, os.path.join(OUT, 'alexzer-icon.gif'))
save([f.resize((256, 256), Image.LANCZOS) for f in frames], os.path.join(OUT, 'alexzer-icon-256.gif'))
crop = Image.open(SRC).convert('RGB').crop((18, 18, 718, 718)).resize((512, 512), Image.LANCZOS)
crop.save(os.path.join(OUT, 'alexzer-icon.png'))
