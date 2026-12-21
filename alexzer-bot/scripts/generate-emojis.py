#!/usr/bin/env python3
"""AlexZer animated emoji pack generator.

Every emoji is drawn procedurally (Pillow only) as a 128x128 looping GIF on a
100x100 design grid, so the whole pack can be restyled by editing this file.

    pip install pillow
    python3 scripts/generate-emojis.py [out_dir] [--preview sheet.png]
"""
import math
import os
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

SIZE, SS, FRAMES, DELAY = 128, 4, 20, 55
C = SIZE * SS
G = C / 100.0

WHITE = (244, 246, 255)
INK = (18, 20, 30)
SLATE = (96, 104, 140)
RED = (255, 71, 87)
GREEN = (46, 204, 113)
AMBER = (255, 176, 32)
BLUE = (61, 165, 255)
VIOLET = (124, 92, 255)
CYAN = (0, 209, 255)
ORANGE = (255, 120, 73)
PINK = (255, 92, 174)
GOLD = (255, 210, 63)


def px(v): return v * G
def tau(t): return 2 * math.pi * t
def pulse(t, ph=0.0): return 0.5 + 0.5 * math.sin(tau(t) - math.pi / 2 + ph)
def ease(x): return x * x * (3 - 2 * x)
def mix(a, b, k): return tuple(int(a[i] * (1 - k) + b[i] * k) for i in range(3))
def rgba(c, a=255): return (c[0], c[1], c[2], int(max(0, min(255, a))))
def lerp(a, b, k): return (a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k)
def bbox(cx, cy, r): return [px(cx - r), px(cy - r), px(cx + r), px(cy + r)]


def rotp(pts, deg, cx=50, cy=50):
    a = math.radians(deg)
    ca, sa = math.cos(a), math.sin(a)
    return [(cx + (x - cx) * ca - (y - cy) * sa, cy + (x - cx) * sa + (y - cy) * ca) for x, y in pts]


def scl(pts, s, cx=50, cy=50): return [(cx + (x - cx) * s, cy + (y - cy) * s) for x, y in pts]
def shift(pts, dx, dy): return [(x + dx, y + dy) for x, y in pts]


def arc_pts(cx, cy, r, a0, a1, n=28):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def wedge_pts(cx, cy, r, a0, a1):
    return [(cx, cy)] + arc_pts(cx, cy, r, a0, a1, max(2, int(abs(a1 - a0) / 4) + 1))


def star(cx, cy, ro, ri, n, rot=0.0):
    pts = []
    for i in range(n * 2):
        r = ro if i % 2 == 0 else ri
        a = rot + math.pi * i / n - math.pi / 2
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def spark(cx, cy, r, rot=0.0): return star(cx, cy, r, r * 0.26, 4, rot)


def gear(cx, cy, ro, ri, teeth, rot):
    pts, step = [], 2 * math.pi / teeth
    for i in range(teeth):
        a = i * step + rot
        for off, r in ((-.30, ri), (-.17, ro), (.17, ro), (.30, ri)):
            pts.append((cx + r * math.cos(a + off * step), cy + r * math.sin(a + off * step)))
    return pts


def partial(pts, frac):
    segs = [math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]
    target, acc, out = sum(segs) * frac, 0.0, [pts[0]]
    for i, s in enumerate(segs):
        if acc + s <= target:
            out.append(pts[i + 1]); acc += s
        else:
            out.append(lerp(pts[i], pts[i + 1], (target - acc) / s if s else 0)); break
    return out


class Pen:
    def __init__(self):
        self.im = Image.new('RGBA', (C, C), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.im)

    def circle(self, cx, cy, r, fill=None, outline=None, w=0):
        self.d.ellipse(bbox(cx, cy, r), fill=fill, outline=outline, width=max(1, int(px(w))) if w else 0)

    def poly(self, pts, fill): self.d.polygon([(px(x), px(y)) for x, y in pts], fill=fill)

    def line(self, pts, w, fill, cap=True):
        if len(pts) < 2: return
        P = [(px(x), px(y)) for x, y in pts]
        self.d.line(P, fill=fill, width=int(px(w)), joint='curve')
        if cap:
            r = px(w) / 2
            for x, y in (P[0], P[-1]): self.d.ellipse([x - r, y - r, x + r, y + r], fill=fill)

    def rrect(self, x0, y0, x1, y1, r, fill=None, outline=None, w=0):
        self.d.rounded_rectangle([px(x0), px(y0), px(x1), px(y1)], radius=px(r), fill=fill, outline=outline,
                                 width=max(1, int(px(w))) if w else 0)

    def overlay(self, layer):
        self.im = Image.alpha_composite(self.im, layer)
        self.d = ImageDraw.Draw(self.im)


def person(p, cx, cy, s, col):
    p.circle(cx, cy - 11 * s, 8 * s, fill=col)
    p.poly(wedge_pts(cx, cy + 16 * s, 19 * s, 180, 360), col)


def sheen(p, poly, t, width=12):
    x = -30 + 150 * t
    layer = Image.new('RGBA', (C, C), (0, 0, 0, 0))
    ImageDraw.Draw(layer).polygon([(px(x), 0), (px(x + width), 0), (px(x + width - 34), C), (px(x - 34), C)],
                                  fill=(255, 255, 255, 80))
    m = Image.new('L', (C, C), 0)
    ImageDraw.Draw(m).polygon([(px(a), px(b)) for a, b in poly], fill=255)
    layer.putalpha(ImageChops.multiply(layer.getchannel('A'), m))
    p.overlay(layer)


# ---------------------------------------------------------------- glyphs
def g_success(p, t): p.line(partial([(29, 52), (43, 66), (72, 35)], min(1.0, t / 0.45)), 9.5, WHITE)


def g_error(p, t):
    sh = 3.2 * math.sin(tau(t) * 4) * max(0.0, 1 - t * 1.7)
    p.line([(34 + sh, 34), (66 + sh, 66)], 9.5, WHITE)
    p.line([(66 + sh, 34), (34 + sh, 66)], 9.5, WHITE)


def g_warning(p, t):
    s = 1 + 0.05 * math.sin(tau(t))
    p.poly(scl([(50, 22), (79, 73), (21, 73)], s, 50, 56), AMBER)
    p.line([(50, 40), (50, 57)], 7, INK)
    p.circle(50, 65.5, 3.8, fill=INK)


def g_info(p, t):
    p.circle(50, 32, 5.2, fill=WHITE)
    p.line([(50, 45), (50, 69)], 8.5, WHITE)
    p.circle(50, 50, 14 + 22 * t, outline=rgba(BLUE, 210 * (1 - t)), w=2.4)


def g_loading(p, t):
    n = 12
    for i in range(n):
        a = tau(i / n) - math.pi / 2
        k = ((i / n) - t) % 1.0
        p.circle(50 + 26 * math.cos(a), 50 + 26 * math.sin(a), 3.0 + 2.4 * (1 - k),
                 fill=rgba((190, 172, 255), 255 * (0.12 + 0.88 * (1 - k))))


SHIELD = [(50, 17), (77, 27), (77, 52), (69, 69), (50, 83), (31, 69), (23, 52), (23, 27)]


def g_shield(p, t):
    p.poly(SHIELD, mix(CYAN, INK, 0.30))
    p.poly(scl(SHIELD, 0.80), mix(CYAN, INK, 0.12))
    p.line([(38, 50), (47, 59), (63, 40)], 7, WHITE)
    sheen(p, SHIELD, t)


def g_lock(p, t):
    sh = 1.8 * math.sin(tau(t) * 3) * max(0.0, 1 - t * 2.2)
    p.line([(37 + sh, 49), (37 + sh, 40)], 6.5, WHITE, cap=False)
    p.line([(63 + sh, 49), (63 + sh, 40)], 6.5, WHITE, cap=False)
    p.line(arc_pts(50 + sh, 40, 13, 180, 360), 6.5, WHITE)
    p.rrect(30 + sh, 47, 70 + sh, 79, 7, fill=AMBER)
    p.circle(50 + sh, 61, 4.6, fill=INK)
    p.line([(50 + sh, 63), (50 + sh, 71)], 4, INK)


def g_unlock(p, t):
    up = 5 * pulse(t)
    p.line(arc_pts(58, 40 - up, 13, 180, 360), 6.5, WHITE)
    p.line([(71, 40 - up), (71, 49)], 6.5, WHITE, cap=False)
    p.line([(45, 40 - up), (45, 44 - up)], 6.5, WHITE, cap=False)
    p.rrect(30, 47, 70, 79, 7, fill=GREEN)
    p.circle(50, 61, 4.6, fill=INK)
    p.line([(50, 63), (50, 71)], 4, INK)


def g_siren(p, t):
    c = RED if t < 0.5 else BLUE
    a = 0.35 + 0.65 * pulse(t * 2)
    for ang in (-150, -120, -90, -60, -30):
        r = math.radians(ang)
        p.line([(50 + 24 * math.cos(r), 62 + 24 * math.sin(r)), (50 + 31 * math.cos(r), 62 + 31 * math.sin(r))],
               3.4, rgba(mix(c, WHITE, .3), 255 * a))
    p.poly(wedge_pts(50, 62, 17, 180, 360), rgba(c))
    p.rrect(30, 62, 70, 72, 3, fill=rgba(SLATE))
    p.rrect(26, 72, 74, 80, 3, fill=rgba(mix(SLATE, INK, .3)))


def g_ban(p, t):
    sw = abs(math.sin(math.pi * t))
    ang = -38 + 62 * ease(sw)
    p.poly(rotp([(47, 40), (53, 40), (53, 82), (47, 82)], ang, 50, 82), (205, 160, 104))
    p.poly(rotp([(33, 20), (67, 20), (67, 38), (33, 38)], ang, 50, 82), WHITE)
    for x0 in (33, 60):
        p.poly(rotp([(x0, 20), (x0 + 7, 20), (x0 + 7, 38), (x0, 38)], ang, 50, 82), RED)


def g_kick(p, t):
    p.rrect(28, 26, 52, 74, 3, outline=WHITE, w=4)
    p.circle(46, 52, 2.2, fill=WHITE)
    dx = 7 * pulse(t)
    p.line([(46 + dx, 50), (76 + dx, 50)], 7, ORANGE)
    p.line([(66 + dx, 38), (78 + dx, 50), (66 + dx, 62)], 7, ORANGE)


def g_timeout(p, t):
    p.line([(32, 24), (68, 24)], 5, WHITE)
    p.line([(32, 76), (68, 76)], 5, WHITE)
    f = 1 - t
    p.poly([lerp((36, 28), (50, 50), 1 - f), lerp((64, 28), (50, 50), 1 - f), (50, 50)], AMBER)
    h, hw = 22 * t, 14 * (0.3 + 0.7 * t)
    p.poly([(50 - hw, 72), (50 + hw, 72), (50, 72 - h)], AMBER)
    if t < 0.96: p.line([(50, 50), (50, 72 - h)], 2, AMBER, cap=False)
    p.line([(36, 28), (50, 50), (64, 28)], 3, WHITE)
    p.line([(36, 72), (50, 50), (64, 72)], 3, WHITE)


def g_warn(p, t):
    p.line([(33, 22), (33, 80)], 5, WHITE)
    top = [(36 + i * 3.4, 26 + 3 * math.sin(tau(t) - i * 0.55)) for i in range(11)]
    p.poly(top + [(x, y + 26) for x, y in reversed(top)], ORANGE)


def g_scan(p, t):
    for r in (11, 22, 34): p.circle(50, 50, r, outline=rgba(CYAN, 150), w=1.8)
    p.line([(50, 16), (50, 84)], 1.2, rgba(CYAN, 80), cap=False)
    p.line([(16, 50), (84, 50)], 1.2, rgba(CYAN, 80), cap=False)
    a0 = 360 * t
    for k in range(16):
        p.poly(wedge_pts(50, 50, 34, a0 - 5 * (k + 1), a0 - 5 * k), rgba(CYAN, 200 * (1 - k / 16)))
    ba = math.radians(35)
    lit = ((a0 - 35) % 360) / 360
    p.circle(50 + 22 * math.cos(ba), 50 + 22 * math.sin(ba), 3.6, fill=rgba(WHITE, 255 * max(0, 1 - lit * 2.2)))


def g_nuke(p, t):
    for i in range(3):
        s = -90 + 120 * t + i * 120
        p.poly(wedge_pts(50, 50, 33, s - 30, s + 30), GOLD)
    p.circle(50, 50, 12, fill=(30, 32, 46))
    p.circle(50, 50, 6, fill=GOLD)


def g_raid(p, t):
    for i in range(3):
        x = 24 + i * 17
        p.line([(x, 32), (x + 14, 50), (x, 68)], 7.5, rgba(RED, 255 * (0.25 + 0.75 * pulse(t, -i * 2.1))))


def g_spam(p, t):
    p.rrect(25, 35, 75, 67, 5, fill=rgba(mix(ORANGE, INK, .25)), outline=WHITE, w=3.4)
    p.line([(28, 38), (50, 55), (72, 38)], 3.6, WHITE)
    p.circle(72, 32, 9 * (1 + 0.18 * pulse(t)), fill=RED)
    p.line([(72, 27.5), (72, 33)], 3, WHITE)
    p.circle(72, 37, 1.7, fill=WHITE)


def g_scam(p, t):
    dy = 3 * math.sin(tau(t))
    p.line([(56, 20 + dy), (56, 54 + dy)], 5.5, WHITE)
    p.line(arc_pts(46, 54 + dy, 10, 0, 180), 5.5, WHITE)
    p.line([(36, 54 + dy), (31, 47 + dy)], 5.5, WHITE)
    p.circle(56, 20 + dy, 4.5, outline=WHITE, w=2.6)
    p.circle(46, 69 + dy, 3.6, fill=PINK)


def g_alt(p, t):
    person(p, 61, 47, 0.85, rgba(mix(VIOLET, WHITE, .2), 140 + 90 * pulse(t, math.pi)))
    person(p, 42 + 2.5 * math.sin(tau(t)), 52, 1.0, rgba(WHITE))


def g_verified(p, t):
    p.poly(star(50, 50, 33, 27, 12, math.radians(30 * t)), GREEN)
    p.line([(35, 51), (46, 62), (66, 39)], 7.5, WHITE)


def g_automod(p, t):
    p.poly(gear(50, 50, 33, 26, 8, math.radians(45 * t)), mix(CYAN, WHITE, .55))
    p.circle(50, 50, 13, fill=(26, 30, 44))
    p.circle(50, 50, 6, fill=rgba(CYAN))


def g_logs(p, t):
    p.rrect(29, 22, 71, 79, 6, fill=rgba(mix(BLUE, INK, .6)), outline=WHITE, w=3.2)
    for i in range(4):
        prog = min(1.0, max(0.0, t * 4.4 - i * 0.9))
        p.line([(37, 36 + i * 10), (37 + (14 if i == 3 else 26) * prog, 36 + i * 10)], 3.6, WHITE)


def g_ticket(p, t):
    p.rrect(22, 35, 78, 65, 5, fill=rgba(PINK))
    p.circle(22, 50, 6.5, fill=(26, 28, 42))
    p.circle(78, 50, 6.5, fill=(26, 28, 42))
    for y in range(39, 63, 6): p.line([(60, y), (60, y + 2.6)], 2.4, rgba(WHITE, 230), cap=False)
    p.line([(31, 45), (50, 45)], 3, WHITE)
    p.line([(31, 54), (46, 54)], 3, rgba(WHITE, 190))
    sheen(p, [(22, 35), (78, 35), (78, 65), (22, 65)], t, 8)


def g_role(p, t):
    ang = 8 * math.sin(tau(t))
    p.poly(rotp([(28, 32), (58, 32), (76, 50), (58, 68), (28, 68)], ang), mix(VIOLET, WHITE, .35))
    hx, hy = rotp([(38, 50)], ang)[0]
    p.circle(hx, hy, 5, fill=(26, 28, 42))


def g_recover(p, t):
    base = 360 * t
    for k in range(2):
        a0 = base + 180 * k + 20
        a1 = a0 + 120
        p.line(arc_pts(50, 50, 23, a0, a1), 7.5, GREEN)
        e = math.radians(a1)
        tip = (50 + 23 * math.cos(e), 50 + 23 * math.sin(e))
        tan, rad = (-math.sin(e), math.cos(e)), (math.cos(e), math.sin(e))
        p.poly([(tip[0] + tan[0] * 11, tip[1] + tan[1] * 11), (tip[0] + rad[0] * 10, tip[1] + rad[1] * 10),
                (tip[0] - rad[0] * 10, tip[1] - rad[1] * 10)], GREEN)


def g_setup(p, t):
    p.line([(30, 74), (60, 44)], 7, WHITE)
    p.poly(spark(66, 38, 11 + 3 * pulse(t), math.radians(20 * t)), GOLD)
    for x, y, ph, r in ((38, 34, 0.0, 5), (74, 62, 2.1, 5), (50, 24, 4.2, 4)):
        k = pulse(t, ph)
        p.poly(spark(x, y, r * (0.4 + k)), rgba(WHITE, 120 + 135 * k))


def g_bolt(p, t):
    p.poly(scl([(57, 17), (33, 55), (47, 55), (41, 83), (68, 43), (53, 43)], 1 + 0.07 * pulse(t)), GOLD)


def g_crown(p, t):
    dy = 1.6 * math.sin(tau(t))
    pts = [(26, 68), (74, 68), (79, 38), (63, 52), (50, 30), (37, 52), (21, 38)]
    p.poly(shift(pts, 0, dy), GOLD)
    p.rrect(26, 68 + dy, 74, 75 + dy, 2.5, fill=rgba(mix(GOLD, INK, .25)))
    for x, y in ((21, 38), (50, 30), (79, 38)): p.circle(x, y + dy, 3.6, fill=WHITE)
    sheen(p, shift(pts, 0, dy), t, 8)


def g_sparkle(p, t):
    p.poly(spark(50, 50, 28 + 4 * pulse(t), math.radians(90 * t)), WHITE)
    p.poly(spark(70, 32, 9 * (0.5 + pulse(t, 2.0))), rgba(mix(VIOLET, WHITE, .5), 230))
    p.poly(spark(31, 70, 7 * (0.5 + pulse(t, 4.0))), rgba(CYAN, 230))


def dot(col):
    def f(p, t):
        p.circle(50, 50, 15, fill=col)
        p.circle(50, 50, 15 + 18 * t, outline=rgba(col, 220 * (1 - t)), w=3)
    return f


def g_arrow(p, t):
    dx = 5 * math.sin(tau(t))
    p.line([(40 + dx, 28), (64 + dx, 50), (40 + dx, 72)], 10, WHITE)


def g_user(p, t): person(p, 50, 54, 1.25 * (1.0 + .03 * math.sin(tau(t))), rgba(WHITE))


def g_channel(p, t):
    col = mix(WHITE, BLUE, 0.4 * pulse(t))
    p.line([(42, 28), (36, 72)], 6.5, col)
    p.line([(62, 28), (56, 72)], 6.5, col)
    p.line([(28, 43), (72, 43)], 6.5, col)
    p.line([(26, 58), (70, 58)], 6.5, col)


def g_clock(p, t):
    p.circle(50, 50, 27, outline=WHITE, w=5)
    p.line([(50, 50), (50, 34)], 5.5, WHITE)
    a = tau(t) - math.pi / 2
    p.line([(50, 50), (50 + 19 * math.cos(a), 50 + 19 * math.sin(a))], 4.2, rgba(AMBER))
    p.circle(50, 50, 3.4, fill=WHITE)


def g_ping(p, t):
    active = int(t * 5)
    for i in range(4):
        h, x = 12 + i * 10, 30 + i * 14
        p.rrect(x, 76 - h, x + 9, 76, 2.4, fill=rgba(GREEN if i < active else SLATE))


def g_trash(p, t):
    p.poly([(32, 40), (68, 40), (64, 78), (36, 78)], (225, 228, 240))
    for x in (42, 50, 58): p.line([(x, 47), (x, 71)], 3, INK)
    p.poly(rotp([(28, 31), (72, 31), (72, 37), (28, 37)], 16 * pulse(t), 72, 37), WHITE)



def g_unnsfw(p, t):
    p.line([(30, 42), (36, 36), (36, 64)], 5.2, WHITE)
    p.circle(55, 43.5, 7, outline=WHITE, w=4.2)
    p.circle(55, 58.5, 8.4, outline=WHITE, w=4.2)
    k = 0.6 + 0.4 * pulse(t)
    p.line([(26, 72), (74, 28)], 8, rgba(INK))
    p.line([(26, 72), (74, 28)], 4.8, rgba(RED, 255 * k))


def g_vault(p, t):
    p.rrect(26, 28, 74, 74, 7, fill=rgba(mix(CYAN, INK, .55)), outline=WHITE, w=3.4)
    p.rrect(31, 33, 69, 69, 4, outline=rgba(mix(CYAN, WHITE, .2), 180), w=1.6)
    p.circle(50, 51, 11, fill=rgba(mix(INK, SLATE, .3)), outline=WHITE, w=3)
    for i in range(6):
        a = tau(t) + i * math.pi / 3
        p.line([(50 + 3 * math.cos(a), 51 + 3 * math.sin(a)), (50 + 8.5 * math.cos(a), 51 + 8.5 * math.sin(a))], 2.6, WHITE)
    p.circle(50, 51, 2.8, fill=rgba(CYAN))
    p.rrect(33, 74, 41, 79, 1.5, fill=WHITE)
    p.rrect(59, 74, 67, 79, 1.5, fill=WHITE)


EMOJIS = {
    'success': (GREEN, g_success), 'error': (RED, g_error), 'warning': (AMBER, g_warning), 'info': (BLUE, g_info),
    'loading': (VIOLET, g_loading), 'shield': (CYAN, g_shield), 'lock': (AMBER, g_lock), 'unlock': (GREEN, g_unlock),
    'siren': (RED, g_siren), 'ban': (RED, g_ban), 'kick': (ORANGE, g_kick), 'timeout': (AMBER, g_timeout),
    'warn': (ORANGE, g_warn), 'scan': (CYAN, g_scan), 'nuke': (GOLD, g_nuke), 'raid': (RED, g_raid),
    'spam': (ORANGE, g_spam), 'scam': (PINK, g_scam), 'alt': (VIOLET, g_alt), 'verified': (GREEN, g_verified),
    'automod': (CYAN, g_automod), 'logs': (BLUE, g_logs), 'ticket': (PINK, g_ticket), 'role': (VIOLET, g_role),
    'recover': (GREEN, g_recover), 'setup': (VIOLET, g_setup), 'bolt': (GOLD, g_bolt), 'crown': (GOLD, g_crown),
    'sparkle': (VIOLET, g_sparkle), 'online': (GREEN, dot(GREEN)), 'offline': (RED, dot(RED)),
    'idle': (AMBER, dot(AMBER)), 'arrow': (BLUE, g_arrow), 'user': (BLUE, g_user), 'channel': (BLUE, g_channel),
    'clock': (AMBER, g_clock), 'ping': (GREEN, g_ping), 'trash': (RED, g_trash),
    'unnsfw': (RED, g_unnsfw), 'vault': (CYAN, g_vault),
}

_orb = None


def orb():
    global _orb
    if _orb is None:
        g = Image.radial_gradient('L').resize((C, C))
        base = Image.composite(Image.new('RGB', (C, C), (14, 16, 26)), Image.new('RGB', (C, C), (46, 50, 72)), g)
        mask = Image.new('L', (C, C), 0)
        ImageDraw.Draw(mask).ellipse([px(2), px(2), px(98), px(98)], fill=255)
        _orb = (base.convert('RGBA'), mask)
    return _orb


def render(accent, glyph, t):
    base, mask = orb()
    k = pulse(t)
    glow = Image.new('RGBA', (C, C), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse(bbox(50, 50, 28), fill=rgba(accent, 55 + 70 * k))
    im = Image.alpha_composite(base.copy(), glow.filter(ImageFilter.GaussianBlur(px(9))))
    ring = Image.new('RGBA', (C, C), (0, 0, 0, 0))
    ImageDraw.Draw(ring).ellipse(bbox(50, 50, 46.5), outline=rgba(mix(accent, WHITE, 0.25 * k)), width=int(px(3.2)))
    im = Image.alpha_composite(im, ring)
    pen = Pen()
    glyph(pen, t)
    im = Image.alpha_composite(im, pen.im)
    im.putalpha(ImageChops.multiply(im.getchannel('A'), mask))
    return im.resize((SIZE, SIZE), Image.LANCZOS)


def save_gif(frames, path, accent):
    matte = mix(accent, INK, 0.45)
    rgbs, alphas = [], []
    for f in frames:
        alphas.append(f.getchannel('A'))
        rgbs.append(Image.alpha_composite(Image.new('RGBA', f.size, matte + (255,)), f).convert('RGB'))
    sheet = Image.new('RGB', (SIZE, SIZE * len(rgbs)))
    for i, r in enumerate(rgbs): sheet.paste(r, (0, i * SIZE))
    pal = sheet.quantize(colors=62, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    palette = pal.getpalette()[:62 * 3]
    palette += [0] * (768 - len(palette))
    out = []
    for r, a in zip(rgbs, alphas):
        q = r.quantize(palette=pal, dither=Image.Dither.NONE)
        q.paste(63, a.point(lambda v: 255 if v < 128 else 0))
        q.putpalette(palette)
        out.append(q)
    out[0].save(path, save_all=True, append_images=out[1:], duration=DELAY, loop=0, transparency=63, disposal=2,
                optimize=False)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    out_dir = args[0] if args else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'emojis')
    os.makedirs(out_dir, exist_ok=True)
    sheets = {0.3: [], 0.75: []}
    biggest = 0
    for name, (accent, fn) in EMOJIS.items():
        frames = [render(accent, fn, i / FRAMES) for i in range(FRAMES)]
        path = os.path.join(out_dir, f'{name}.gif')
        save_gif(frames, path, accent)
        biggest = max(biggest, os.path.getsize(path))
        for t in sheets: sheets[t].append((name, frames[int(t * FRAMES)]))
    print(f'{len(EMOJIS)} emojis written to {os.path.abspath(out_dir)} (largest {biggest // 1024} KB, limit 256 KB)')
    if '--preview' in sys.argv:
        base = sys.argv[sys.argv.index('--preview') + 1]
        for t, items in sheets.items():
            cols, cell = 10, 96
            sheet = Image.new('RGBA', (cols * cell, ((len(items) + cols - 1) // cols) * cell), (49, 51, 56, 255))
            for i, (_, fr) in enumerate(items):
                sheet.alpha_composite(fr.resize((cell - 8, cell - 8), Image.LANCZOS), ((i % cols) * cell + 4, (i // cols) * cell + 4))
            sheet.save(base.replace('.png', f'_{int(t * 100)}.png'))


if __name__ == '__main__':
    main()
