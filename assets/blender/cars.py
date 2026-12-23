"""City vehicles, all invented: sedan, SUV, hatchback, taxi, van, box truck, bus. blender -b -P cars.py -- <out dir> [type numbers]
Three levels each: 0 with a cabin behind clear glass (near), 1 with the same outline and opaque glass, 2 a few hundred triangles. ONLY and AO shorten test runs."""
import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from street import *

out = sys.argv[sys.argv.index('--') + 1]
only = [int(x) for x in sys.argv[sys.argv.index('--') + 2:]]
t0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
lerp = lambda a, b, t: a + (b - a) * t
hm = lambda P, x: float(hermite([p[0] for p in P], [p[1] for p in P], np.array([x]))[0])


# ---------------------------------------------------------------- the two skins of a car
def hull(rows, nu, nv):
    """rows tail to nose: (z, half width, bottom, shoulder, crown, lean of the top)."""
    def sec(z, w, yb, ys, yc, ln, k=1, x=1):
        P = [(0, yb), (.70, yb), (.90, yb + .008), (.968, yb + .09), (1, lerp(yb, ys, .46)), (.996, lerp(yb, ys, .74)), (.972, ys - .032), (.915, ys + .002), (.80, lerp(ys, yc, .45)), (.45, yc - .004), (0, yc)]
        m = lerp(yb, yc, .5)
        return [(a * w * x, lerp(m, y, k), z + ln * (y - yb) / (yc - yb) - .10 * (a * x)**2 * bow(z)) for a, y in P]
    bow = lambda z: np.sign(z) * max(0, (abs(z) - 1.5) / .8)  # nose and tail are curved in plan
    a, b = rows[0], rows[-1]
    C = [sec(a[0] - .020, *a[1:], k=0, x=0), sec(a[0] - .020, *a[1:], k=.55, x=.6), sec(a[0] - .012, *a[1:], k=.93, x=.95)] + [sec(*r) for r in rows] + [sec(b[0] + .012, *b[1:], k=.93, x=.95), sec(b[0] + .020, *b[1:], k=.55, x=.6), sec(b[0] + .020, *b[1:], k=0, x=0)]
    return skin(C, nu, nv, 'paint')


def cabin(rows, nu, nv, off=0.0, mat='paint', top=True):
    """rows upwards: (y, rear z, front z, half width). The last row is the edge of the roof, which then closes over the middle."""
    def sec(y, zr, zf, w, k=1):
        P = [(0, zf + .035), (.45, zf + .025), (.84, zf - .035), (.955, zf - .10), (1, zf - .20), (1, lerp(zr, zf, .5)), (1, zr + .20), (.955, zr + .09), (.84, zr + .025), (.45, zr - .012), (0, zr - .02)]
        m = (zr + zf) / 2
        return [(x * (w - off) * k, y, m + (z - m) * k * (1 - 2 * off / (zf - zr))) for x, z in P]
    y, zr, zf, w = rows[-1]
    b = rows[0]
    C = [sec(*b, k=0), sec(*b, k=.6)] + [sec(*r) for r in rows] + [sec(y + .018, zr + .10, zf - .10, w * .93), sec(y + .034, zr + .25, zf - .25, w * .70), sec(y + .040, zr + .3, zf - .3, w * .4, k=.7), sec(y + .040, zr, zf, w, k=0)]
    if off:
        C = [[(x, yy - off * (yy > y - .02), z) for x, yy, z in r] for r in C]
    return skin(C, nu, nv, mat)


def far(rows, *ys):
    """Cabin for the distance: rings exactly at the given heights, so glass and paint meet in a clean line."""
    t = np.linspace(0, 1, 400)
    y = basis(len(rows) + 6, t) @ np.array([rows[0][0]] * 2 + [r[0] for r in rows] + [rows[-1][0] + d for d in (.018, .034, .040, .040)])
    pick = [t[np.argmin(np.abs(y - q))] for q in (rows[0][0] + .02, *ys, rows[-1][0] + .030)]
    return cabin(rows, [0, *pick, 1], [0, .16, .30, .42, .58, .72, .86, 1])


def wheel(x, r, z, w=.215, lod=0, spokes=5, steel=False):
    """Axle along +X, face outwards; mirrored by the caller."""
    M = T(x, r, z) @ Matrix.Rotation(R(-90), 4, 'Z')
    seg, R_ = [28, 14, 8][lod], r * .70
    ty = [(R_ - .012, -w * .42), (R_ + .012, -w * .50), (r - .030, -w * .52), (r - .006, -w * .43), (r, -w * .30), (r, w * .30), (r - .006, w * .43), (r - .030, w * .52), (R_ + .012, w * .50), (R_ - .008, w * .42)]
    if lod == 2:
        return [lathe([(0, w * .42), (R_, w * .44)], seg, 'steel' if steel else 'alloy', M), lathe([(R_, w * .44), (r, w * .44), (r, -w * .4)], seg, 'rubber', M)]
    if lod == 1:  # tyre, dark dish, plain spokes
        P = [lathe([(R_, w * .40), (r - .02, w * .50), (r, w * .3), (r, -w * .4)], seg, 'rubber', M), lathe([(0, w * .16), (R_ * .98, w * .10), (R_, w * .40)], seg, 'steel', M)]
        for i in range(0 if steel else spokes):
            a = 2 * math.pi * i / spokes
            c, d = np.array([math.cos(a), math.sin(a)]), np.array([-math.sin(a), math.cos(a)]) * .030
            v = np.array([[q[0], w * .34, q[1]] for q in (c * .02 - d, c * .02 + d, c * R_ * .97 + d, c * R_ * .97 - d)])
            P.append(Part(v, [(0, 1, 2), (0, 2, 3)], 'alloy').xf(M))
        return P
    P = [lathe(ty, seg, 'rubber', M), lathe([(R_ + .004, w * .46), (R_ - .010, w * .44), (R_ - .022, w * .30), (R_ - .03, -w * .3)], seg, 'steel' if steel else 'alloy', M)]
    if steel:
        return P + [lathe([(R_ - .02, w * .30), (R_ * .72, w * .10), (R_ * .5, w * .34), (R_ * .2, w * .36), (0, w * .36)], seg, 'steel', M)] + ([disc(.012, .016, 'steel', M @ T(R_ * .36 * math.cos(a), w * .355, R_ * .36 * math.sin(a)), .003, 6) for a in np.linspace(0, 2 * math.pi, 9)[:-1]] if lod == 0 else [])
    P += [disc(R_ * .80, .012, 'steel', M @ T(0, w * .02), .002, seg)]
    for i in range(spokes):
        a = i / spokes * 360
        for q in ((-1, 1) if lod == 0 else (0,)):
            h = .030 if lod == 0 else .06
            P.append(prism([(-h * .5, .03), (h * .5, .03), (h * .42 + q * .022, R_ - .012), (-h * .42 + q * .022, R_ - .012)], .022, .003 if lod == 0 else 0, 'alloy', M @ T(0, w * .31, 0, ry=a) @ Matrix.Rotation(R(90), 4, 'X') @ T(0, 0, 0), seg=1))
    P += [disc(.052, .030, 'alloy', M @ T(0, w * .30), .006, 16), disc(.028, .004, 'trim', M @ T(0, w * .30 + .030), .001, 14)]
    return P


def seat(x, z, y, w=.5, mat='seat', h=.62, head=True):
    M = T(x, y, z)
    P = [rbox(w, .15, .50, .05, mat, M @ T(0, .0, .02), 2), rbox(w * .96, h, .13, .05, mat, M @ T(0, h / 2, -.27, rx=-14), 2)]
    return P + ([rbox(w * .5, .17, .09, .035, mat, M @ T(0, h + .12, -.375, rx=-8), 2)] if head else [])


def driver(x, z, y):
    """Seen only through tinted glass; hidden in parked cars by the shader (axle code -1)."""
    c = lambda p, q, r0, r1, m, n=8: lathe([(0, -r0 * .6), (r0, 0), (r1, float(np.linalg.norm(np.subtract(q, p)))), (0, float(np.linalg.norm(np.subtract(q, p))) + r1 * .6)], n, m, aim(p, q))
    P = [c((x, y, z - .10), (x, y + .42, z - .20), .15, .17, 'cabin', 12), lathe([(0, -.13), (.07, -.09), (.082, 0), (.078, .06), (.05, .11), (0, .125)], 14, 'seat', T(x, y + .70, z - .16)), c((x, y + .46, z - .19), (x, y + .60, z - .17), .05, .05, 'seat')]
    for k in (-1, 1):
        P += [c((x + k * .19, y + .42, z - .18), (x + k * .24, y + .18, z + .02), .052, .045, 'cabin'), c((x + k * .24, y + .18, z + .02), (x + k * .13, y + .30, z + .28), .042, .034, 'cabin')]
    P[1].mat = 'driver'
    return P


# ---------------------------------------------------------------- cars and van
SEDAN = dict(L=4.7, wb=(-1.40, 1.42), r=.33, W=.92,
    hull=[(-2.30, .80, .40, .90, .945, .07), (-2.17, .872, .30, .945, .995, .05), (-1.75, .905, .22, .965, 1.02, .02), (-1.0, .918, .19, .955, 1.01, 0), (0, .92, .18, .940, .99, 0), (.9, .918, .18, .925, .975, 0), (1.35, .912, .19, .895, .955, 0), (1.80, .888, .20, .825, .885, -.01), (2.10, .845, .22, .745, .800, -.03), (2.26, .775, .25, .665, .705, -.06)],
    cab=[(.86, -2.02, 1.22, .872), (.94, -1.93, 1.10, .862), (1.08, -1.66, .80, .826), (1.24, -1.28, .40, .762), (1.345, -.98, .10, .708)], belt=.965, top=1.318, split=[-.36], rear=.30, tub=(-1.55, .95), seats=[(.36, .15), (-.36, .15)], bench=-.95,
    hood=(.98, 1.98, .70), trunk=-1.92, lamp=(.66, .600, .52, .115), tail=(.62, .80, .46, .125), grille=(.40, .50, .56, .12), low=(.30, .62), spokes=5)
SUV = dict(L=4.75, wb=(-1.42, 1.44), r=.375, W=.97, clad=True,
    hull=[(-2.32, .86, .48, 1.02, 1.08, .05), (-2.20, .925, .38, 1.08, 1.13, .03), (-1.75, .955, .30, 1.10, 1.15, 0), (-1.0, .968, .27, 1.09, 1.14, 0), (0, .97, .26, 1.075, 1.125, 0), (.9, .968, .26, 1.06, 1.115, 0), (1.35, .960, .27, 1.045, 1.10, 0), (1.80, .938, .28, .985, 1.045, -.01), (2.10, .895, .30, .90, .955, -.03), (2.28, .82, .34, .80, .85, -.05)],
    cab=[(1.0, -2.30, 1.26, .918), (1.08, -2.27, 1.13, .910), (1.26, -2.17, .84, .876), (1.48, -2.00, .48, .820), (1.62, -1.84, .22, .772)], belt=1.105, top=1.585, split=[-.34, -1.28], rear=.30, tub=(-2.05, 1.0), seats=[(.38, .15), (-.38, .15)], bench=-.92,
    hood=(1.02, 2.02, .72), gate=True, lamp=(.70, .815, .50, .10), tail=(.735, 1.00, .30, .30), grille=(.46, .665, .70, .20), low=(.42, .74), spokes=6, rails=True)
HATCH = dict(L=4.15, wb=(-1.28, 1.30), r=.315, W=.89,
    hull=[(-2.02, .79, .38, .92, .97, .05), (-1.90, .85, .29, .965, 1.02, .03), (-1.5, .878, .22, .975, 1.03, 0), (-.8, .888, .19, .960, 1.01, 0), (0, .89, .18, .945, .995, 0), (.8, .888, .18, .930, .985, 0), (1.2, .878, .19, .900, .965, 0), (1.58, .852, .20, .835, .90, -.01), (1.86, .805, .22, .745, .805, -.03), (1.99, .735, .25, .655, .70, -.05)],
    cab=[(.88, -1.99, 1.10, .845), (.96, -1.95, .98, .836), (1.12, -1.80, .70, .800), (1.30, -1.60, .34, .742), (1.40, -1.44, .10, .692)], belt=.975, top=1.372, split=[-.36], rear=.34, tub=(-1.75, .85), seats=[(.35, .12), (-.35, .12)], bench=-.88,
    hood=(.88, 1.74, .66), gate=True, lamp=(.60, .63, .46, .14), tail=(.62, .86, .28, .22), grille=(.36, .43, .60, .13), low=(.30, .56), spokes=5)
VAN = dict(L=5.6, wb=(-1.75, 1.80), r=.36, W=1.01, van=True,
    hull=[(-2.74, .94, .46, 1.20, 1.26, 0), (-2.66, .985, .38, 1.24, 1.30, 0), (-2.0, 1.0, .33, 1.24, 1.30, 0), (-1.0, 1.01, .32, 1.235, 1.295, 0), (0, 1.01, .31, 1.23, 1.29, 0), (1.0, 1.005, .31, 1.215, 1.28, 0), (1.6, .995, .32, 1.17, 1.235, 0), (2.15, .965, .33, 1.06, 1.125, -.01), (2.52, .915, .35, .93, .99, -.03), (2.72, .84, .39, .80, .85, -.05)],
    cab=[(1.10, -2.755, 1.98, .992), (1.24, -2.75, 1.84, .984), (1.55, -2.74, 1.50, .955), (1.95, -2.72, 1.06, .915), (2.27, -2.68, .72, .885)], belt=1.275, top=1.90, split=[], rear=0, tub=(.10, 1.6), seats=[(.42, .72), (-.42, .72)], bench=None,
    hood=(1.68, 2.42, .74), lamp=(.72, .86, .46, .20), tail=(.90, .97, .13, .40), grille=(.44, .66, .80, .20), low=(.44, .74), spokes=6, steel=True)
TAXI = SEDAN | dict(taxi=True)


def car(s, lod):
    H = hull(s['hull'], [46, 19, 10][lod], [24, 10, 6][lod])
    G = cabin(s['cab'], [20, 10][lod], [34, 14][lod]) if lod < 2 else far(s['cab'], s['belt'] - .03, s['top'] + .02)
    r, W, van = s['r'], s['W'], s.get('van')
    zf = lambda y: hm([(c[0], c[2]) for c in s['cab']], y)
    zr = lambda y: hm([(c[0], c[1]) for c in s['cab']], y)
    gw = lambda y: hm([(c[0], c[3]) for c in s['cab']], y)
    nose, tail = s['hull'][-1][0], s['hull'][0][0]
    # openings of the cabin, side view (z, y) then front view (x, y)
    ys = np.linspace(s['belt'], s['top'], 6)
    a_ = [(zf(y) - .185 - .02 * (y - s['belt']), y) for y in ys]
    stop = -.02 if van else None
    b_ = [((zr(y) + s['rear'] + .10 * (y - s['belt'])) if stop is None else stop + .25, y) for y in ys]
    sides, zs = [], sorted([z for z in s['split']], reverse=True)
    front = a_
    for z in zs + [None]:
        back = b_ if z is None else [(z + .05, y) for y in ys]
        sides.append(front + back[::-1])
        front = None if z is None else [(z - .05, y) for y in ys]
    ws = lambda k, lo, hi: [(gw(y) * k, y) for y in (lo, (lo + hi) / 2, hi)] + [(-gw(y) * k, y) for y in (hi, (lo + hi) / 2, lo)]
    wind, back = ws(.90, s['belt'] + .035, s['top'] + .008), ws(.86, s['belt'] + .06, s['top'] - .02)
    zm = zf(s['top']) - .45
    if lod == 2:
        P = [H, G]
        y, c = G.v[G.f][:, :, 1], G.v[G.f].mean(1)
        gl = (y.min(1) > s['belt'] - .06) & (y.max(1) < s['top'] + .05) & ((c[:, 2] > .2) | (not van))
        P = [H, Part(G.v, G.f[~gl], 'paint'), Part(G.v, G.f[gl], 'glass')]
        for z in s['wb']:
            P += both(wheel(W - .10, r, z, .2, 2))
        lx, ly, lw, lh = s['lamp']
        tx, ty, tw, th = s['tail']
        q = lambda x, y, w, h, z, k, m, d=.16: Part([(x - w / 2, y - h / 2, z - (0 if x < 0 else 0) - d * (x - w / 2 < -.4)), (x + w / 2, y - h / 2, z - d * (x + w / 2 > .4)), (x + w / 2, y + h / 2, z - d * (x + w / 2 > .4)), (x - w / 2, y + h / 2, z - d * (x - w / 2 < -.4))], [(0, 1, 2), (0, 2, 3)] if k > 0 else [(0, 2, 1), (0, 3, 2)], m)
        for k in (-1, 1):
            P += [q(k * (lx - .05), ly, lw * .7, lh, nose + .03, 1, 'head', .1), q(k * (tx - .03), ty, tw * .8, th, tail - .03, -1, 'tail', -.06)]
        P += [q(0, s['grille'][1], s['grille'][0] * 2, .16, nose + .035, 1, 'gap', 0)]
        return P, [Proj(H), Proj(G)]
    hi = lod == 0
    # ---- lower body
    tools = []
    for z in s['wb']:
        for k in (1, -1):
            tools.append(lathe([(0, 0), (r * 1.17, 0), (r * 1.17, .5), (0, .5)], 40 if hi else 18, 'gap', T(k * (W - .27), r * 1.03, z) @ Matrix.Rotation(R(-90 * k), 4, 'Z')))
    gx, gy, gl, gh = s['grille']
    lo_y, lo_x = s['low']
    lx, ly, lw, lh = s['lamp']
    tx, ty, tw, th = s['tail']
    grille = [(-gx, gy - gh / 2 + .01), (-gx * .9, gy - gh / 2), (gx * .9, gy - gh / 2), (gx, gy - gh / 2 + .01), (gx * 1.04, gy + gh / 2), (-gx * 1.04, gy + gh / 2)]
    low = [(-lo_x, lo_y - .035), (lo_x, lo_y - .035), (lo_x * .92, lo_y + .055), (-lo_x * .92, lo_y + .055)]
    tools += [extrude(grille, nose - .10, nose + .3, 'z', 'gap'), extrude(low, nose - .12, nose + .3, 'z', 'gap')]
    if hi:
        lampP = [(lx - lw / 2, ly - lh * .30), (lx + lw / 2, ly - lh * .10), (lx + lw / 2 + .02, ly + lh * .62), (lx, ly + lh * .55), (lx - lw / 2, ly + lh * .22)]
        for k in (1, -1):
            tools.append(extrude([(k * x, y) for x, y in lampP], nose - .52, nose + .3, 'z', 'housing', .012))
        tu, tw_ = s['tub'], W * .80
        tools.append(extrude([(tu[0], .40), (tu[1] + .10, .40), (tu[1], s['belt'] + .3), (tu[0], s['belt'] + .3)], -tw_, tw_, 'x', 'cabin'))
        # shut lines: narrow slots with dark walls
        g, X0 = .007, W * .84
        yb, belt = s['hull'][4][2] + .10, s['belt'] + .04
        z1, z2 = s['cab'][1][2] - .10, (zs[0] if zs else .20)
        L = [[(z1 + .02, yb), (z1 + .03, yb + .35), (z1 - .03, belt)], [(z2 - .01, yb), (z2, belt)], [(z1 + .02, yb), (z2 - .01, yb)]]
        if zs:
            aw, wz = r * 1.24, s['wb'][0]
            arc = [(wz + aw * math.cos(q), r * 1.03 + aw * math.sin(q)) for q in np.linspace(R(12), R(62), 6)]
            L += [[(z2 - .01, yb), (wz + aw + .02, yb), *[p for p in arc if p[1] > yb + .03], (arc[-1][0] - .06, belt)]]
        if van:
            L += [[(.14, yb), (.14, belt)], [(-1.12, yb), (-1.12, belt)], [(.14, yb), (-1.12, yb)]]
        for q in L:
            for k in (1, -1):
                tools.append(extrude(ribbon(q, g), k * X0, k * (W + .3), 'x', 'gap'))
        h0, h1, hw = s['hood']
        for k in (1, -1):
            tools.append(extrude(ribbon([(k * hw * 1.05, h0 - .1), (k * hw * 1.02, h0 + .3), (k * hw * .98, h1 - .25), (k * hw * .86, h1)], g), hm([(q[0], q[4]) for q in s['hull']], h0 + .5) - .13, 2, 'y', 'gap'))
        tools.append(extrude(ribbon([(-hw * .86, h1), (0, h1 + .055), (hw * .86, h1)], g), .60, 2, 'y', 'gap'))
        if s.get('trunk'):
            tw2 = W * .74
            tools += [extrude(ribbon([(k * tw2, s['trunk'] + .28), (k * tw2, tail - .4)], g), ty - .12, 2, 'y', 'gap') for k in (1, -1)]
            tools.append(extrude(ribbon([(-tw2, ty - .11), (tw2, ty - .11)], g), tail - .4, tail + .10, 'z', 'gap'))
        elif s.get('gate') or van:
            q = [(-W * .80, belt), (-W * .80, .60), (W * .80, .60), (W * .80, belt)]
            tools.append(extrude(ribbon(q, g), tail - .4, tail + .12, 'z', 'gap'))
            if van:
                tools.append(extrude(ribbon([(0, .60), (0, belt)], g), tail - .4, tail + .12, 'z', 'gap'))
        bx = [(nose - .34, .56 if not s.get('clad') else .70), (nose - .05, .56 if not s.get('clad') else .70)]
        for k in (1, -1):  # bumper corners
            tools.append(extrude(ribbon(bx, g), k * W * .70, k * (W + .3), 'x', 'gap'))
            tools.append(extrude(ribbon([(tail - .1, .62), (tail + .46, .62)], g), k * W * .72, k * (W + .3), 'x', 'gap'))
    P = cut(H, tools)
    # ---- cabin
    if hi:
        inner = cabin([(s['cab'][0][0] - .02, *s['cab'][0][1:])] + s['cab'][1:], 14, 26, .038, 'cabin')
        t2 = [inner] + [extrude(q, -2, 2, 'x', 'trim', .022) for q in sides] + [extrude(wind, zm, 6, 'z', 'trim', .03)]
        if van:
            for k in (1, -1):
                t2 += [extrude(ribbon([(k * .001, 1.0), (k * .001, 2.2)], .006), -4, tail + .06, 'z', 'gap')] if k > 0 else []
                t2 += [extrude([(k * .10, 1.42), (k * .74, 1.42), (k * .72, 1.88), (k * .10, 1.88)], -4, -2.3, 'z', 'trim', .03)]
            for z in (.14, -1.12):
                t2 += [extrude(ribbon([(z, 1.2), (z, 2.12)], .0055), k * .80, k * 2, 'x', 'gap') for k in (1, -1)]
        else:
            t2.append(extrude(back, -6, -.9, 'z', 'trim', .03))
        P += cut(G, t2)
        gls = cabin(s['cab'], 18, 32, .010, 'glass')
        c = gls.v[gls.f].mean(1)
        k = (c[:, 1] > s['belt'] - .04) & (c[:, 1] < s['top'] + .05) & ((c[:, 2] > .1) | (c[:, 2] < -2.4) | (not van))
        P.append(Part(gls.v, gls.f[k], 'glass'))
    else:
        P.append(G)
        gs = G
        for poly, ax in [(q, 'x') for q in sides] + [(wind, 'f')] + ([] if van else [(back, 'b')]):
            pr = {'x': [Proj(gs, 90), Proj(gs, -90)], 'f': [Proj(gs)], 'b': [Proj(gs, 180)]}[ax]
            for i, S in enumerate(pr):
                sg = {'x': (-1, 1)[i], 'f': 1, 'b': -1}[ax]
                P += chip(S, [(x * 100 * sg, y) for x, y in poly], .017, 0, .002, .03, 'glass', grid=.17)  # raised by more than a flat facet sags under the curve
    SF, SB, SL, SR = Proj(H, 0), Proj(H, 180), Proj(H, 90), Proj(H, -90)
    HG = Part(np.concatenate([H.v, G.v]), np.concatenate([H.f, G.f + len(H.v)]), 'paint')
    TOP = Proj(HG, 0, 90)  # from above: second coordinate is -z
    gd = .05 if hi else .30
    # ---- wheels, arches, sills
    for z in s['wb']:
        P += both(wheel(W - .125, r, z, .22 if not van else .20, lod, s['spokes'], s.get('steel', False)))
        lip = [(z + r * 1.20 * math.cos(q), r * 1.03 + r * 1.20 * math.sin(q)) for q in np.linspace(R(-14), R(194), 26 if hi else 11)]
        for S, sg in ((SL, -1), (SR, 1)):
            w_ = .075 if s.get('clad') else .022
            P += chip(S, [(sg * p[0] * 100, p[1]) for p in ribbon([(z + (r * 1.17 + w_ / 2 + .001) * math.cos(q), r * 1.03 + (r * 1.17 + w_ / 2 + .001) * math.sin(q)) for q in np.linspace(R(-14), R(194), 24 if hi else 10)], w_)], .012 if s.get('clad') else .007, -.001, .004, .002, 'trim' if s.get('clad') else 'paint', grid=gd)
    zb0, zb1 = s['wb'][0] + r * 1.3, s['wb'][1] - r * 1.3
    ysill = s['hull'][4][2] + .055
    for S, sg in ((SL, -1), (SR, 1)):
        h_ = .11 if s.get('clad') else .055
        P += chip(S, [(sg * 100 * zb0, ysill - h_ / 2), (sg * 100 * zb1, ysill - h_ / 2), (sg * 100 * zb1, ysill + h_ / 2), (sg * 100 * zb0, ysill + h_ / 2)], .010, -.001, .003, .01, 'trim', grid=gd * 2)
    P.append(rbox(W * 1.55, .06, (s['L'] - .6), .02, 'under', T(0, s['hull'][4][2] + .02, 0), 1))
    # ---- face
    for i in range(4 if hi else 2):
        n = 4 if hi else 2
        y = gy - gh / 2 + (i + .5) * gh / n
        P.append(sweep_bar(SF, gx * .97, y, .012 if hi else .02, -.022, 'chrome' if s.get('grille_c') else 'trim'))
    P += chip(SF, [(-gx * 100 * 1.06, gy + gh / 2 - .002), (gx * 106, gy + gh / 2 - .002), (gx * 107, gy + gh / 2 + .014), (-gx * 107, gy + gh / 2 + .014)], .006, 0, .002, .003, 'chrome', grid=gd)
    P += chip(SF, [(-lo_x * 100, lo_y - .055), (lo_x * 100, lo_y - .055), (lo_x * 104, lo_y - .032), (-lo_x * 104, lo_y - .032)], .010, 0, .003, .004, 'trim', grid=gd)
    if hi:
        P += [disc(.036, .008, 'chrome', SF.at(0, gy + gh / 2 + .055, 0), .002, 20), rbox(.030, .006, .030, .002, 'trim', SF.at(0, gy + gh / 2 + .055, .008) @ T(ry=45), 1)]  # an invented badge
    P += [rbox(.50, .11, .012, .003, 'plate', T(0, (lo_y + gy) / 2 + .0, float(SF.pn(0, (lo_y + gy) / 2)[0][0, 2]) + .010), 1)]
    for k in (1, -1):
        S = Proj(H, 34 * k)
        ca, sa = math.cos(R(34)), math.sin(R(34))
        def on(x, y):  # front-view point to the turned view of the corner
            p = SF.pn(k * x * 100, y)[0][0] if x < W * .86 else (SL if k > 0 else SR).pn((-k) * 100 * (nose - .42), y)[0][0]
            return float(p @ S.u) * 100, y
        if hi:
            Lp = [on(x, y) for x, y in [(lx - lw / 2, ly - lh * .30), (lx + lw * .28, ly - lh * .16), (lx + lw * .30, ly + lh * .58), (lx, ly + lh * .55), (lx - lw / 2, ly + lh * .22)]]
            P += chip(S, Lp, .003, -.002, .001, .012, 'clear', grid=.03)
            for j, x in enumerate((lx - lw * .26, lx + lw * .02)):
                p = SF.pn(k * x * 100, ly + lh * .10)[0][0]
                R_ = min(.042, lh * .42)
                P += [lathe([(R_ * 1.25, .02), (R_ * 1.1, -.01), (R_ * .9, -.012), (R_ * .86, .0)], 20, 'chrome', T(p[0], p[1], p[2] - .055, rx=90)), lathe([(R_ * .86, 0), (R_ * .7, .018), (R_ * .36, .028), (0, .031)], 18, 'head', T(p[0], p[1], p[2] - .055, rx=90))]
            y0 = ly - lh * .20
            pts = [SF.pn(k * x * 100, y0 + .1 * lh * i / 6)[0][0] - A(0, 0, .028) for i, x in enumerate(np.linspace(lx - lw * .44, lx + lw * .22, 7))]
            P.append(tube(pts, .006, 'head', 6))
        else:
            P += chip(S, [on(x, y) for x, y in [(lx - lw / 2, ly - lh * .30), (lx + lw * .28, ly - lh * .16), (lx + lw * .30, ly + lh * .58), (lx, ly + lh * .55), (lx - lw / 2, ly + lh * .22)]], .016, 0, .003, 0, 'head', grid=.07)
        amb = 'amberL' if k > 0 else 'amberR'
        P += chip(SL if k > 0 else SR, [(-k * 100 * (nose - .47), ly + lh * .1), (-k * 100 * (nose - .60), ly + lh * .16), (-k * 100 * (nose - .60), ly + lh * .16 + .022), (-k * 100 * (nose - .47), ly + lh * .1 + .028)], .004, 0, .001, .003, amb, grid=.05)
        # tail lamp, wrapped round the corner
        S = Proj(H, 180 - 30 * k)
        def ob(x, y):
            p = SB.pn(-k * x * 100, y)[0][0] if x < W * .88 else (SL if k > 0 else SR).pn((-k) * 100 * (tail + .22), y)[0][0]
            return float(p @ S.u) * 100, y
        Q = [ob(x, y) for x, y in [(tx - tw / 2, ty - th * .42), (tx + tw * .30, ty - th / 2), (min(tx + tw * .5, W), ty - th * .3), (min(tx + tw * .5, W), ty + th / 2), (tx - tw / 2, ty + th * .42)]]
        c_ = np.mean(Q, 0)
        sh = lambda k_, q=Q: [tuple(c_ + (np.array(p) - c_) * k_) for p in q]
        P += plate(S, Q, .012, -.003, .005, .018, 'red', grid=.06, steps=[(sh(.74), -.004, 'tail', .012)]) if hi else chip(S, Q, .022, -.003, .003, .0, 'red', grid=.08)
        if not hi:
            P += chip(S, sh(.74), .026, 0, .002, .0, 'tail', grid=.08)
        P += chip(S, [tuple(c_ + (np.array(p) - c_) * (.62, .20)) for p in Q], .013 if hi else .029, -.002, .002, .004, amb, grid=.06)
    P += [rbox(.50, .11, .012, .003, 'plate', T(0, ty - (.0 if s.get('trunk') else .10) if not van else .74, float(SB.pn(0, ty - (0 if s.get('trunk') else .10) if not van else .74)[0][0, 2]) - .012), 1)]
    P += chip(SB, [(-W * 74, .30), (W * 74, .30), (W * 78, .42), (-W * 78, .42)], .008, 0, .003, .02, 'trim', grid=gd)
    if van:  # rub strip over the joint between the lower and the upper body
        for S, sg in ((Proj(HG, 90), -1), (Proj(HG, -90), 1)):
            P += chip(S, [(sg * 100 * (tail + .10), 1.145), (sg * 100 * 1.52, 1.145), (sg * 100 * 1.50, 1.205), (sg * 100 * (tail + .10), 1.205)], .014, -.004, .005, .006, 'trim', grid=gd * 2)
        P += chip(Proj(HG, 180), [(-W * 90, 1.145), (W * 90, 1.145), (W * 90, 1.205), (-W * 90, 1.205)], .014, -.004, .005, .006, 'trim', grid=gd * 2)
    # ---- mirrors
    zm_, ym = s['cab'][1][2] - .34, s['belt'] + .10
    for k in (1, -1):
        x0 = gw(ym)
        P += [rbox(.17, .125 if not van else .22, .085, .035, 'paint' if not van else 'trim', T(k * (x0 + .125), ym + .02, zm_, ry=k * 8), 3 if hi else 1), rbox(.10, .03, .05, .01, 'trim', T(k * (x0 + .02), ym - .02, zm_), 1), rbox(.14, .10 if not van else .19, .006, .002, 'mirror', T(k * (x0 + .125), ym + .02, zm_ - .043, ry=k * 8), 1)]
    if s.get('rails'):
        for k in (1, -1):
            P.append(tube([TOP.pn(k * 63, z, h)[0][0] for z, h in ((.02, -.01), (.10, .035), (.45, .045), (.85, .045), (1.25, .045), (1.58, .035), (1.68, -.01))], .013, 'silver', 8 if hi else 5, .12))
    if s.get('taxi'):
        P += [rbox(.66, .15, .22, .04, 'sign', T(0, 1.475, -.42), 2), rbox(.70, .03, .26, .01, 'trim', T(0, 1.398, -.42), 1)]
        for S, sg in ((SL, -1), (SR, 1)):
            for i in range(-7, 7):
                for j in range(2):
                    if (i + j) % 2 == 0:
                        z = i * .065 - .10
                        P += chip(S, [(sg * 100 * z, .70 + j * .045), (sg * 100 * (z + .065), .70 + j * .045), (sg * 100 * (z + .065), .745 + j * .045), (sg * 100 * z, .745 + j * .045)], .003, -.0005, .0005, 0, 'trim', grid=.034) if hi else []
        if not hi:
            for S, sg in ((SL, -1), (SR, 1)):
                P += chip(S, [(sg * -56, .70), (sg * 35, .70), (sg * 35, .745), (sg * -56, .745)], .002, 0, .0005, 0, 'trim', grid=.3)
    if not hi:
        return P, [Proj(H), Proj(G)]
    # ---- near only: handles, trims, wipers, cabin
    GL_, GR_, GF = Proj(G, 90), Proj(G, -90), Proj(G)
    for S, Sg, sg in ((SL, GL_, -1), (SR, GR_, 1)):
        for z in [z2 + .13] + ([zs[0] - (1.0 if len(zs) == 1 else .82)] if zs else ([-1.0] if van else [])):
            yh = s['belt'] - .10
            P += chip(S, [(sg * 100 * (z - .02), yh - .017), (sg * 100 * (z + .17), yh - .013), (sg * 100 * (z + .17), yh + .013), (sg * 100 * (z - .02), yh + .017)], .016, .006, .006, .010, 'chrome' if s['spokes'] == 6 else 'paint', grid=.03)
        if not van:
            y = s['belt'] - .012
            za, zb = zf(y) - .19, zr(y) + s['rear'] - .02
            P += chip(Sg, [(sg * 100 * za, y - .007), (sg * 100 * zb, y - .007), (sg * 100 * zb, y + .007), (sg * 100 * za, y + .007)], .006, 0, .002, .002, 'chrome', grid=.12)
            for z in zs:  # black pillar covers
                P += chip(Sg, [(sg * 100 * (z - .052), s['belt'] - .002), (sg * 100 * (z + .052), s['belt'] - .002), (sg * 100 * (z + .052), s['top'] + .002), (sg * 100 * (z - .052), s['top'] + .002)], .003, 0, .001, .002, 'gloss', grid=.08)
    for x0, x1 in ((.62, .06), (-.02, -.58)):
        yb_ = s['belt'] + .045
        q = [GF.pn(lerp(x0, x1, t) * 100, yb_ + .035 * t, .012)[0][0] for t in np.linspace(0, 1, 7)]
        P.append(tube(q, .006, 'trim', 6, .1))
    zc = s['cab'][1][2]
    P += chip(TOP, [(-W * 70, -zc - .10), (W * 70, -zc - .10), (W * 74, -zc + .02), (-W * 74, -zc + .02)], .004, 0, .001, .01, 'trim', grid=.08)  # cowl
    P.append(prism([(-.09, 0), (.08, 0), (-.05, .055), (-.085, .055)], .022, .004, 'gloss', T(0, s['cab'][-1][0] + .036, s['cab'][-1][1] + .30, ry=-90)))
    fy = .52 if not van else .78
    if s.get('clad'):
        fy = .64
    dz = s['cab'][1][2]
    P += [rbox(W * 1.56, .20, .42, .06, 'cabin', T(0, s['belt'] - .10, dz - .22), 2), rbox(.32, .11, .20, .04, 'gloss', T(.36, s['belt'] - .005, dz - .36), 2)]
    for x, z in s['seats']:
        P += seat(x, z, fy - .02, .50)
    if s['bench'] is not None:
        P += seat(0, s['bench'], fy, 1.24, h=.56, head=False) + [rbox(.24, .15, .09, .035, 'seat', T(x, fy + .64, s['bench'] - .34), 2) for x in (.36, -.36)]
    sx, sz = s['seats'][0]
    MS = T(sx, fy + .28, sz + .40, rx=62)
    P += [tube([(.185 * math.cos(q), 0, .185 * math.sin(q)) for q in np.linspace(0, 2 * math.pi, 25)[:-1]] + [(.185, 0, -.001)], .013, 'cabin', 7, .06).xf(MS), disc(.06, .03, 'cabin', MS @ T(0, -.015), .008, 14), rbox(.34, .012, .04, .004, 'cabin', MS, 1)]
    P += driver(sx, sz, fy - .09)
    for x in ((.46,) if not s.get('clad') else (.5, -.5)):
        P.append(lathe([(.036, 0), (.036, .07), (.031, .075), (.028, .02)], 16, 'chrome', T(x, s['hull'][0][2] - .035, tail + .02, rx=-90)))
    return P, [Proj(H), Proj(G)]


def sweep_bar(S, x, y, h, off, mat):
    """Horizontal slat following the plan curve of the nose."""
    q = np.linspace(-x, x, 9)
    p = S.pn(q * 100, np.full(9, y), 0)[0]
    p[:, 2] += off
    V = np.concatenate([p + d for d in ([0, h / 2, 0], [0, -h / 2, 0], [0, -h / 2, -.03], [0, h / 2, -.03])])
    F = [t for i in range(8) for a, b in ((0, 1), (1, 2), (3, 0)) for t in ((a * 9 + i, b * 9 + i, b * 9 + i + 1), (a * 9 + i, b * 9 + i + 1, a * 9 + i + 1))]
    return Part(V, F, mat)


# ---------------------------------------------------------------- truck and bus
def box_side(P, z0, z1, y0, y1, x, n, mat, w=.03, d=.012):
    for z in np.linspace(z0, z1, n):
        P += both([rbox(d, y1 - y0, w, .003, mat, T(x + d / 2, (y0 + y1) / 2, z), 1)])


def truck(lod):
    hi, r = lod == 0, .48
    rows = [(.50, 2.02, 4.02, 1.08), (.62, 2.0, 4.10, 1.12), (1.2, 2.0, 4.13, 1.125), (1.7, 2.0, 4.10, 1.12), (2.3, 2.04, 3.92, 1.085), (2.68, 2.12, 3.70, 1.04)]
    G = cabin(rows, [22, 12][lod], [36, 18][lod]) if lod < 2 else far(rows, 1.55, 2.5)
    B = rbox(2.44, 2.50, 5.95, [.03, .03, 0][lod], 'white', T(0, 2.25, -1.18), 2 if hi else 1) if lod < 2 else Part(*boxpart(2.44, 2.50, 5.95, 0, 2.25, -1.18), 'white')
    side, wind = [(2.62, 1.66), (3.62, 1.50), (3.66, 1.72), (3.44, 2.46), (2.62, 2.46)], [(-1.0, 1.60), (1.0, 1.60), (.94, 2.50), (-.94, 2.50)]
    P = [B]
    if lod == 2:
        y, c = G.v[G.f][:, :, 1], G.v[G.f].mean(1)
        gl = (y.min(1) > 1.5) & (y.max(1) < 2.55) & (c[:, 2] > 2.6)
        P += [Part(G.v, G.f[~gl], 'paint'), Part(G.v, G.f[gl], 'glass'), Part(*boxpart(1.0, .3, 7.6, 0, .75, -.2), 'under')]
    else:
        tools = [lathe([(0, 0), (r * 1.18, 0), (r * 1.18, .6), (0, .6)], 32 if hi else 16, 'gap', T(k * .80, r, 2.95) @ Matrix.Rotation(R(-90 * k), 4, 'Z')) for k in (1, -1)]
        if hi:
            tools += [cabin([(y, a + .0, b, w) for y, a, b, w in rows[1:]], 18, 34, .05, 'cabin'), extrude(side, -2, 2, 'x', 'trim', .04), extrude(wind, 3.2, 6, 'z', 'trim', .05), extrude([(-.80, .98), (.80, .98), (.80, 1.30), (-.80, 1.30)], 3.9, 6, 'z', 'gap', .03)]
            tools += [extrude(ribbon(q, .007), k * .9, k * 2, 'x', 'gap') for k in (1, -1) for q in ([(2.50, 1.08), (2.50, 2.56), (3.42, 2.56), (3.72, 1.5), (3.72, 1.22)], [(2.50, 1.08), (3.44, 1.08), (3.55, 1.15), (3.72, 1.22)])]
            g = cabin(rows, 22, 40, .014, 'glass')
            c = g.v[g.f].mean(1)
            P += [Part(g.v, g.f[(c[:, 1] > 1.45) & (c[:, 1] < 2.58) & (c[:, 2] > 2.5)], 'glass')]
            P += [q for x in (.52, -.52) for q in seat(x, 2.75, 1.25, .52)] + [rbox(1.9, .25, .5, .06, 'cabin', T(0, 1.42, 3.70), 2), tube([(.52 + .21 * math.cos(q), 1.62 + .1 * math.sin(q), 3.26 + .18 * math.sin(q)) for q in np.linspace(0, 2 * math.pi, 22)], .014, 'cabin', 7, .08)] + driver(.52, 2.80, 1.32)
        P += cut(G, tools)
        SF, SL, SR = Proj(G), Proj(G, 90), Proj(G, -90)
        gd = .08 if hi else .2
        if not hi:
            P += chip(SF, [(x * 100, y) for x, y in wind], .004, 0, .001, .05, 'glass', grid=.2) + chip(SL, [(-z * 100, y) for z, y in side], .004, 0, .001, .04, 'glass', grid=.2) + chip(SR, [(z * 100, y) for z, y in side], .004, 0, .001, .04, 'glass', grid=.2) + chip(SF, [(-80, .98), (80, .98), (80, 1.30), (-80, 1.30)], .003, 0, .001, .03, 'gap', grid=.2)
        P += [sweep_bar(SF, .78, y, .022, -.01, 'silver') for y in ((1.03, 1.10, 1.17, 1.24) if hi else (1.08, 1.2))]
        P += chip(SF, [(-104, .56), (104, .56), (104, .84), (-104, .84)], .03, .0, .012, .04, 'trim', grid=gd)
        for k in (1, -1):
            P += chip(SF, [(k * 62, .62), (k * 98, .62), (k * 98, .80), (k * 66, .80)], .036, .0, .006, .02, 'head', grid=gd) + chip(SF, [(k * 90, .88), (k * 100, .88), (k * 100, .95), (k * 90, .95)], .012, 0, .003, .008, 'amberL' if k > 0 else 'amberR', grid=gd)
            P += [rbox(.10, .42, .20, .04, 'trim', T(k * 1.33, 2.02, 3.78), 2), rbox(.006, .36, .15, .002, 'mirror', T(k * 1.33 - .0, 2.02, 3.675, ry=90), 1), tube([(k * 1.06, 2.30, 3.70), (k * 1.33, 2.30, 3.78)], .014, 'trim', 6, .1), tube([(k * 1.09, 1.78, 3.80), (k * 1.33, 1.80, 3.78)], .014, 'trim', 6, .1), rbox(.10, .05, .42, .01, 'silver', T(k * 1.07, .62, 2.40), 1), rbox(.38, .42, .85, .05, 'silver', T(k * .98, .62, .70), 2), rbox(.05, .30, 1.6, .01, 'silver', T(k * 1.10, .72, -.9), 1)]
        box_side(P, -4.0, 1.66, 1.08, 3.44, 1.22, 11 if hi else 5, 'silver', .035, .008)
        P += [rbox(.10, .24, 7.5, .01, 'under', T(k * .42, .82, -.3), 1) for k in (1, -1)] + [rbox(2.46, .10, 6.0, .02, 'silver', T(0, 1.0, -1.18), 1), rbox(2.3, .10, .10, .02, 'trim', T(0, .56, -4.10), 1)]
        P += [rbox(1.17, 2.36, .02, .006, 'white', T(k * .595, 2.25, -4.165), 1) for k in (1, -1)] + ([tube([(k * .30, 1.12, -4.20), (k * .30, 3.40, -4.20)], .013, 'silver', 6, .4) for k in (1, -1)] if hi else [])
        P += [rbox(.5, .11, .012, .003, 'plate', T(0, .70, -4.17), 1), rbox(.5, .11, .012, .003, 'plate', T(0, .70, 4.18), 1), extrude([(3.34, 2.66), (3.20, 2.80), (2.36, 3.42), (2.12, 3.47), (2.02, 3.40), (2.02, 2.60), (3.30, 2.60)], -.92, .92, 'x', 'paint', .05)]
    for k in (1, -1):
        P += [rbox(.26, .13, .03, .006, 'tail', T(k * .98, .80, -4.17), 1) if lod < 2 else Part(*boxpart(.3, .14, .03, k * .98, .80, -4.17), 'tail')] + ([rbox(.12, .13, .032, .006, 'amberL' if k > 0 else 'amberR', T(k * .77, .80, -4.17), 1)] if lod < 2 else [Part(*boxpart(.36, .16, .03, k * .8, .71, 4.12), 'head')])
    P += both(wheel(1.0, r, 2.95, .27, lod, steel=True)) + both(wheel(1.04, r, -2.7, .26, lod, steel=True)) + (both(wheel(.74, r, -2.7, .24, 1 if hi else 2, steel=True)) if lod < 2 else [])
    return P, [Proj(G)]


def boxpart(x, y, z, cx, cy, cz):
    p = extrude([(-x / 2, -y / 2), (x / 2, -y / 2), (x / 2, y / 2), (-x / 2, y / 2)], -z / 2, z / 2, 'z', 'white')
    return p.v + [cx, cy, cz], p.f


def bus(lod):
    hi, r, h = lod == 0, .48, 5.9
    rows = [(.30, -h + .06, h - .06, 1.20), (.42, -h, h, 1.255), (1.0, -h - .01, h + .015, 1.262), (1.8, -h, h, 1.258), (2.6, -h + .02, h - .06, 1.248), (2.98, -h + .08, h - .16, 1.20)]
    G = cabin(rows, [22, 12][lod], [44, 22][lod]) if lod < 2 else far(rows, 1.32, 2.52)
    axles = (-3.1, 3.05)
    win = [(z - .74, z + .74) for z in np.arange(-4.98, 4.2, 1.56)]
    doorsL, doorsR = [], [(4.12, 5.32), (-.42, .98)]  # the kerb side is -X
    P = []
    sideP = lambda a, b, y0=1.32, y1=2.52: [(a, y0), (b, y0), (b, y1), (a, y1)]
    wind = [(-1.10, .98), (1.10, .98), (1.07, 2.50), (-1.07, 2.50)]
    if lod == 2:
        y = G.v[G.f][:, :, 1]
        gl = (y.min(1) > 1.27) & (y.max(1) < 2.57)
        P += [Part(G.v, G.f[~gl], 'paint'), Part(G.v, G.f[gl], 'glass')]
        for k in (1, -1):
            P += [Part(*boxpart(.36, .16, .03, k * .92, .72, h - .02), 'head'), Part(*boxpart(.18, .5, .03, k * 1.08, 1.1, -h + .02), 'tail')]
        P += [Part(*boxpart(2.0, .28, 5.5, 0, 3.16, -1), 'white'), Part(*boxpart(1.6, .22, .03, 0, 2.76, h - .05), 'dest')]
    else:
        arch = [lathe([(0, 0), (r * 1.16, 0), (r * 1.16, .7), (0, .7)], 32 if hi else 14, 'gap', T(k * .90, r, z) @ Matrix.Rotation(R(-90 * k), 4, 'Z')) for k in (1, -1) for z in axles]
        SF, SB, SL, SR = Proj(G), Proj(G, 180), Proj(G, 90), Proj(G, -90)
        gd = .15 if hi else .4
        dr = lambda a, b: [[(a + .03, .46), ((a + b) / 2 - .02, .46), ((a + b) / 2 - .02, 2.52), (a + .03, 2.52)], [((a + b) / 2 + .02, .46), (b - .03, .46), (b - .03, 2.52), ((a + b) / 2 + .02, 2.52)]]
        clear = lambda a, b: all(b < q[0] - .02 or a > q[1] + .02 for q in doorsR)
        if hi:
            t = arch + [cabin([(.95 if False else rows[1][0] + .06, *rows[1][1:])] + rows[2:], 20, 40, .06, 'cabin')]
            t += [extrude(sideP(*w), 0, 2, 'x', 'trim', .05) for w in win] + [extrude(sideP(*w), -2, 0, 'x', 'trim', .05) for w in win if clear(*w)]
            t += [extrude(q, -2, 0, 'x', 'trim', .03) for d in doorsR for q in dr(*d)] + [extrude(wind, 5, 7, 'z', 'trim', .06), extrude([(-1.0, 1.5), (1.0, 1.5), (1.0, 2.5), (-1.0, 2.5)], -7, -5, 'z', 'trim', .06), extrude([(-.82, 2.60), (.82, 2.60), (.82, 2.88), (-.82, 2.88)], 5.2, 7, 'z', 'gap', .02)]
            P += cut(G, t)
            g = cabin(rows, 24, 56, .016, 'glass')
            c = g.v[g.f].mean(1)
            P.append(Part(g.v, g.f[(c[:, 1] > .44) & (c[:, 1] < 2.60) & ((c[:, 1] > .9) | (c[:, 0] < -.9))], 'glass'))
            # cabin: floor, seats in rows, poles, lights, driver
            P += [rbox(2.36, .05, 11.4, .01, 'cabin', T(0, .44, 0), 1), rbox(2.2, .5, .5, .06, 'cabin', T(0, .95, 5.42), 2)]
            for z in np.arange(-5.0, 3.2, .86):
                for x in (.92, .48, -.92, -.48):
                    if x > 0 or clear(z - .3, z + .3):
                        P += [rbox(.42, .06, .42, .02, 'seatb', T(x, .92, z), 1), rbox(.42, .62, .05, .02, 'seatb', T(x, 1.24, z - .22, rx=-10), 1)]
            P += [tube([(x, .46, z), (x, 2.75, z)], .017, 'pole', 6, .9) for x in (.26, -.26) for z in np.arange(-4.2, 4.0, 1.72)] + [tube([(x, 2.25, -5.2), (x, 2.25, 4.2)], .015, 'pole', 6, 1.5) for x in (.26, -.26)] + [rbox(.14, .03, 10.2, .008, 'strip', T(x, 2.88, -.2), 1) for x in (.62, -.62)]
            P += seat(.70, 4.55, 1.0, .5) + driver(.70, 4.58, 1.08) + [tube([(.70 + .24 * math.cos(q), 1.32 + .07 * math.sin(q), 5.0 + .22 * math.sin(q)) for q in np.linspace(0, 2 * math.pi, 22)], .015, 'cabin', 7, .09)]
            P += [rbox(1.62, .26, .02, .004, 'dest', T(0, 2.74, h - .22), 1)]
        else:
            P += cut(G, arch)
            for w in win:
                P += chip(SL, [(-z * 100, y) for z, y in sideP(*w)], .004, 0, .001, .05, 'glass', grid=.5) + (chip(SR, [(z * 100, y) for z, y in sideP(*w)], .004, 0, .001, .05, 'glass', grid=.5) if clear(*w) else [])
            for d in doorsR:
                for q in dr(*d):
                    P += chip(SR, [(z * 100, y) for z, y in q], .004, 0, .001, .03, 'glass', grid=.6)
            P += chip(SF, [(x * 100, y) for x, y in wind], .004, 0, .001, .06, 'glass', grid=.4) + chip(SB, [(-100, 1.5), (100, 1.5), (100, 2.5), (-100, 2.5)], .004, 0, .001, .05, 'glass', grid=.5) + chip(SF, [(-82, 2.60), (82, 2.60), (82, 2.88), (-82, 2.88)], .005, 0, .001, .02, 'dest', grid=.4)
        # black band between the windows, skirt line, lamps, vents, mirrors, roof units
        for S, sg in ((SL, -1), (SR, 1)):
            for a, b in zip(win[:-1], win[1:]):
                z = (a[1] + b[0]) / 2
                if sg < 0 or clear(z - .1, z + .1):
                    P += chip(S, [(sg * 100 * (z - .038), 1.33), (sg * 100 * (z + .038), 1.33), (sg * 100 * (z + .038), 2.51), (sg * 100 * (z - .038), 2.51)], .004, 0, .001, .003, 'gloss', grid=gd * 2)
            for a, b in ((-5.6, -3.75), (-2.45, 2.40), (3.70, 4.05)):
                P += chip(S, [(sg * 100 * a, .36), (sg * 100 * b, .36), (sg * 100 * b, .60), (sg * 100 * a, .60)], .008, 0, .003, .01, 'silver', grid=gd * 2)
            if hi:
                for z in np.arange(-2.4, 2.41, 1.2):
                    if sg < 0 or clear(z - .02, z + .02):
                        P += chip(S, [(sg * 100 * (z - .004), .37), (sg * 100 * (z + .004), .37), (sg * 100 * (z + .004), 1.20), (sg * 100 * (z - .004), 1.20)], .002, .001, .0005, .001, 'gap', grid=.3)
        for k in (1, -1):
            P += chip(SF, [(k * 66, .62), (k * 112, .64), (k * 114, .86), (k * 72, .80)], .014, 0, .005, .03, 'head', grid=gd) + chip(SF, [(k * 92, .90), (k * 112, .92), (k * 112, .955), (k * 92, .935)], .010, 0, .002, .008, 'amberL' if k > 0 else 'amberR', grid=gd)
            P += chip(SB, [(-k * 100, .78), (-k * 116, .78), (-k * 116, 1.22), (-k * 100, 1.22)], .012, 0, .004, .02, 'tail', grid=gd) + chip(SB, [(-k * 100, 1.26), (-k * 116, 1.26), (-k * 116, 1.42), (-k * 100, 1.42)], .012, 0, .004, .02, 'amberL' if k > 0 else 'amberR', grid=gd)
            P += [rbox(.20, .40, .12, .04, 'trim', T(k * 1.44, 2.12, h - .06), 2), rbox(.16, .34, .006, .002, 'mirror', T(k * 1.44, 2.12, h - .122), 1), tube([(k * 1.14, 2.62, h - .12), (k * 1.36, 2.56, h + .02), (k * 1.44, 2.30, h - .04)], .018, 'trim', 6, .08)]
        P += plate(SB, [(-80, .62), (80, .62), (80, 1.38), (-80, 1.38)], .010, 0, .004, .04, 'trim', grid=gd, grooves=[([(-74, y), (74, y)], .02, .008) for y in np.arange(.72, 1.34, .09)]) if hi else chip(SB, [(-80, .62), (80, .62), (80, 1.38), (-80, 1.38)], .010, 0, .004, .04, 'trim', grid=.5)
        P += chip(SF, [(-60, .44), (60, .44), (66, .58), (-66, .58)], .008, 0, .003, .02, 'trim', grid=gd)
        P += [rbox(1.9, .30, 3.2, .09, 'white', T(0, 3.16, -2.6), 2), rbox(1.7, .22, 1.9, .08, 'white', T(0, 3.12, 1.6), 2), rbox(.5, .11, .012, .003, 'plate', T(0, .51, h + .02), 1), rbox(.5, .11, .012, .003, 'plate', T(0, .50, -h - .012), 1), rbox(2.0, .08, 11.2, .02, 'under', T(0, .36, 0), 1)]
        if hi:
            P += [disc(.26, .02, 'trim', T(0, 3.31, z), .004, 24) for z in (-3.5, -2.6, -1.7)]
            for x0, x1 in ((1.0, .1), (0, -.9)):
                P.append(tube([SF.pn(lerp(x0, x1, t) * 100, 1.03 + .05 * t, .012)[0][0] for t in np.linspace(0, 1, 8)], .008, 'trim', 6, .12))
    for z in axles:
        P += both(wheel(1.09, r, z, .28, lod, steel=True))
    return P, [Proj(G)]


TYPES = [lambda l: car(SEDAN, l), lambda l: car(SUV, l), lambda l: car(HATCH, l), lambda l: car(TAXI, l), lambda l: car(VAN, l), truck, bus]
NAMES = ['sedan', 'suv', 'hatch', 'taxi', 'van', 'truck', 'bus']
AX = dict(sedan=(SEDAN['wb'], .33), suv=(SUV['wb'], .375), hatch=(HATCH['wb'], .315), taxi=(SEDAN['wb'], .33), van=(VAN['wb'], .36), truck=((-2.7, 2.95), .48), bus=((-3.1, 3.05), .48))


def axle(P, name):
    """Per part: (axle z in mm, wheel radius in mm) for whatever turns, (0, -1) for the driver."""
    MAT['driver'] = MAT['skin'][:4] + (0,)
    MAT['driver'] = (0x7a5240, .6, 0, 0, 0)
    wb, r = AX[name]
    res = []
    for p in P:
        c, e = (p.v.min(0) + p.v.max(0)) / 2, p.v.max(0) - p.v.min(0)
        z = min(wb, key=lambda q: abs(q - c[2]))
        turn = abs(c[2] - z) < .30 and p.mat in ('rubber', 'alloy', 'steel', 'chrome', 'trim') and np.linalg.norm((p.v - [0, r, z])[:, 1:], axis=1).max() < r * 1.01 and abs(c[0]) > .55
        res.append((round(z * 1000), round(r * 1000)) if turn else (0, 0))
    return res


jobs, meshes = [], {}
for i, n in enumerate(NAMES):
    if only and i not in only:
        continue
    for lod in range(3):
        P, guide = TYPES[i](lod)
        ax = axle(P, n)
        d0 = next((j for j, p in enumerate(P) if p.mat == 'driver'), None)
        if d0 is not None:  # the driver is one run of parts round the head
            for j in range(d0 - 1, d0 + 6):
                ax[j] = (0, -1)
        for glass in ((False, True) if lod == 0 else (None,)):
            sel = [j for j, p in enumerate(P) if glass is None or (p.mat in GLASS) == glass]
            V, N, M, X, Q = [], [], [], [], []
            for j in sel:
                try:
                    v, nn, m = corner_normals([P[j]], guide if P[j].mat == 'paint' and lod < 2 else None)
                except ValueError:
                    continue
                V.append(v), N.append(nn), M.append(m), X.append(np.tile(np.array(ax[j], np.int16), (len(v), 1))), Q.append(np.full(len(v), np.ptp(P[j].v, axis=0).max() < .55 and ax[j][1] == 0))
            jobs.append((f'{n}{lod}' + ('g' if glass else ''), np.concatenate(V), np.concatenate(N), np.concatenate(M), np.concatenate(X), np.concatenate(Q)))
    print(n, round(time.time() - t0, 1), 's', flush=True)
q = [j for j in jobs if not j[0].endswith('g')]
occ = ao_big([j[1:4] for j in q], [j[5] for j in q], dist=.6)
def sky(V, N):
    """What the road hides from a panel. A formula, not a bake: samples taken on the edges of shut lines would smear dark spikes over the doors."""
    return 1 - .5 * (1 - N[:, 1]) * .9 * np.clip(1 - V[:, 1] / .75, 0, 1)


body = [list(MAT).index(m) for m in ('paint', 'white')]
occ = iter([np.where(np.isin(j[3], body), sky(j[1], j[2]), a) for j, a in zip(q, occ)])
for k, V, N, M, X, _ in jobs:
    meshes[k] = pack(V, N, M, np.ones(len(V)) if k.endswith('g') else next(occ), X)
os.makedirs(out, exist_ok=True)
save(os.path.join(out, 'cars.bin'), meshes)
print('DONE', round(time.time() - t0, 1), 's')
