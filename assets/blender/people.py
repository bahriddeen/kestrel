"""Passers-by: eight dressed people, all invented, on thirteen joints. blender -b -P people.py -- <out dir> [numbers]
Clothes are melted from simple volumes, creased where cloth creases, then reduced to three levels that keep the fine surface's normals.
The walk itself is made in the browser from the armour's gait (src/world/city/walk.ts); joints here must match it."""
import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from street import *

out = sys.argv[sys.argv.index('--') + 1]
only = [int(x) for x in sys.argv[sys.argv.index('--') + 2:]]
t0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
PELVIS, CHEST, HEAD, THIGH, SHIN, FOOT, ARM, FORE = 0, 1, 2, 3, 4, 5, 9, 10  # right side: +3 for the leg, +2 for the arm
SHO, ELB, WRI = A(.170, 1.396, -.012), A(.250, 1.135, -.018), A(.304, .902, .012)
HIP, KNEE, ANK = A(.088, .920, 0), A(.092, .5106, .004), A(.094, .1012, -.010)


# ---------------------------------------------------------------- which joint moves what
def weights(p, kind):
    """(joint, joint, share of the first) per point."""
    x, y, z = p.T
    L = x >= 0
    if kind == 'head':
        w = sm(1.455, 1.535, y)
        return np.full(len(p), HEAD), np.full(len(p), CHEST), w
    if kind in ('foot', 'leg'):
        s = np.where(L, 0, 3)
        a, b, w = np.full(len(p), PELVIS), THIGH + s, 1 - sm(.99, .80, y) * sm(-.02, .05, np.abs(x) + (.9 - y).clip(0))
        k = y < .66
        a, b, w = np.where(k, THIGH + s, a), np.where(k, SHIN + s, b), np.where(k, sm(.45, .57, y), w)
        k = y < .20
        return np.where(k, SHIN + s, a), np.where(k, FOOT + s, b), np.where(k, sm(.085, .135, y), w)
    if kind == 'skirt':
        k = y > .84
        return np.where(k, PELVIS, THIGH), np.where(k, np.where(L, THIGH, THIGH + 3), THIGH + 3), np.where(k, 1 - .5 * sm(.97, .84, y), sm(-.11, .11, x))
    if isinstance(kind, int):
        return np.full(len(p), kind), np.full(len(p), kind), np.ones(len(p))
    s = np.where(L, 0, 2)  # torso with sleeves
    q = np.stack([np.abs(x), y, z], 1)
    lo = .140 + .23 * (1.36 - y).clip(0)  # the sleeve hangs away from the body, so the border moves out with it
    arm = sm(lo, lo + .072 - .035 * sm(1.36, 1.2, y), np.abs(x))
    d = (q - ELB) @ ((WRI - SHO) / np.linalg.norm(WRI - SHO))
    a, b, w = np.full(len(p), PELVIS), np.full(len(p), CHEST), 1 - sm(1.00, 1.20, y)
    k = y < .99
    a, b, w = np.where(k, PELVIS, a), np.where(k, np.where(L, THIGH, THIGH + 3), b), np.where(k, 1 - sm(.99, .80, y) * sm(-.05, .05, np.abs(x)), w)
    k = (arm > 0) & (y > .8)
    a, b, w = np.where(k, CHEST, a), np.where(k, ARM + s, b), np.where(k, 1 - arm, w)
    k &= (arm > .99) & (d > -.07)
    return np.where(k, ARM + s, a), np.where(k, FORE + s, b), np.where(k, 1 - sm(-.055, .055, d), w)


# ---------------------------------------------------------------- cloth
RN = np.random.default_rng(5)
WAVE = [(RN.normal(0, 1, 3) * [26, 70, 26] + [0, RN.choice([-1, 1]) * 60, 0], RN.uniform(0, 6.28)) for _ in range(9)]


def crease(p, amount, at):
    """Soft ridges, mostly across the limb, strongest round the given (centre, reach, height) spots."""
    n = sum(np.abs(np.sin(p @ k * .5 + f + 1.7 * np.sin(p[:, 0] * 31 + p[:, 2] * 23 + f))) for k, f in WAVE) / len(WAVE) - .64
    m = np.full(len(p), amount)
    q = np.stack([np.abs(p[:, 0]), p[:, 1], p[:, 2]], 1)
    for c, r, h in at:
        m = m + h * np.exp(-(((q - np.array(c)) / np.array(r))**2).sum(1))
    return n * m * 2.6


def vnormals(p):
    n = np.zeros_like(p.v)
    fn = np.cross(p.v[p.f[:, 1]] - p.v[p.f[:, 0]], p.v[p.f[:, 2]] - p.v[p.f[:, 0]])
    for k in range(3):
        np.add.at(n, p.f[:, k], fn)
    return n / (np.linalg.norm(n, axis=1)[:, None] + 1e-12)


def cloth(parts, mat, voxel=.0075, smooth=5, amount=.0012, at=(), quilt=None):
    p = fuse(parts, voxel, 60000, smooth, mat)
    d = crease(p.v, amount, at)
    if quilt:  # stitched channels of a down jacket
        k = sm(1.47, 1.42, p.v[:, 1])
        along = np.where(np.abs(p.v[:, 0]) > .205, (np.stack([np.abs(p.v[:, 0]), p.v[:, 1], p.v[:, 2]], 1) - SHO) @ ((WRI - SHO) / np.linalg.norm(WRI - SHO)), p.v[:, 1])
        d = d + k * .011 * (np.abs(np.sin(along / quilt * math.pi))**.6 - .7)
    p.v = p.v + vnormals(p) * d[:, None]
    return p


def fewer(p, tris):
    if len(p.f) <= tris:
        return p
    o = obj([p])
    m = o.modifiers.new('d', 'DECIMATE')
    m.ratio = tris / len(p.f)
    r = parts_of(o)[0]
    bpy.data.meshes.remove(o.data)
    return r


# ---------------------------------------------------------------- heads
HC = A(0, 1.632, .004)


def skull(d, w):
    """Point of the face in direction d (unit vectors). w: female share, softens brow, nose, jaw."""
    x, y, z = d.T
    f = sm(-.05, .55, z)
    jaw = sm(-.15, -.95, y)
    e = np.stack([x * (.0745 - .0035 * w) * (1 - (.10 + .10 * w) * jaw * sm(-.4, .3, z)), y * np.where(y > 0, .122, .124 - .008 * w), z * np.where(z > 0, .094, .099)], 1)
    e[:, 2] -= .030 * sm(-.25, -.9, y) * sm(.2, -.6, z) * -1  # nape
    X, Y = np.abs(e[:, 0]), e[:, 1]
    g = lambda cx, cy, sx, sy: np.exp(-((X - cx) / sx)**2 - ((Y - cy) / sy)**2)
    dz = -.006 * g(0, .0, .06, .05) + (.0045 - .003 * w) * g(.026, .029, .022, .008) - .0135 * g(.032, .008, .0150, .0105) + (.004 + .001 * w) * g(.047, -.018, .016, .016) - .004 * g(.050, -.052, .014, .020)
    t = np.clip((.020 - Y) / .052, 0, 1)
    dz += (.021 - .003 * w) * t**1.25 * np.exp(-(X / (.0075 + .0055 * t))**2) * sm(-.0385, -.0310, Y) * sm(.024, .012, Y)
    dz += .0050 * g(.0125, -.029, .0055, .0060) + (.0052 + .0012 * w) * np.exp(-(X / .021)**2) * (np.exp(-((Y + .0515) / .0055)**2) + 1.05 * np.exp(-((Y + .0625) / .006)**2)) - .0042 * np.exp(-(X / .023)**4 - ((Y + .0565) / .0018)**2) - .003 * g(0, -.074, .02, .006) + (.0085 - .002 * w) * g(0, -.093, .017, .013)
    e[:, 2] += dz * f
    return HC + e


def grid_dirs(nu, nv):
    """Directions, denser on the face."""
    a = np.linspace(0, 1, nu + 1)[:-1]
    a = a - .105 * np.sin(2 * math.pi * a) - .008 * np.sin(4 * math.pi * a)  # crowd towards the front (a = 0) without folding over
    b = np.linspace(0, 1, nv)
    th = math.pi * (b + .045 * np.sin(2 * math.pi * b))
    A_, B_ = np.meshgrid(2 * math.pi * a, th)
    D = np.stack([np.sin(A_) * np.sin(B_), -np.cos(B_), np.cos(A_) * np.sin(B_)], -1)
    i, j = np.meshgrid(np.arange(nv - 1), np.arange(nu), indexing='ij')
    q = lambda i, j: i * nu + j % nu
    F = np.concatenate([np.stack([q(i, j), q(i, j + 1), q(i + 1, j)], -1).reshape(-1, 3), np.stack([q(i, j + 1), q(i + 1, j + 1), q(i + 1, j)], -1).reshape(-1, 3)])
    return D.reshape(-1, 3), F


def hairdo(style, w):
    """Height of the hair above the skin as a function of direction; negative = bare."""
    def h(d):
        x, y, z = d.T
        az = np.degrees(np.arctan2(np.abs(x), z))
        line = np.interp(az, [0, 28, 48, 62, 78, 95, 120, 180], dict(short=[.60, .60, .50, .28, .02, -.02, -.52, -.62], bald=[2, 2, 2, .5, .04, -.02, -.5, -.6], long=[.56, .54, .38, .10, -.20, -.60, -.95, -1.1], up=[.58, .56, .44, .24, .06, .02, -.50, -.58], cap=[.40, .40, .36, .28, .16, .02, -.16, -.22])[style])
        k = sm(line - .05, line + .16, y)
        if style == 'bald':
            k = k * (1 - sm(.30, .62, y))
        top = dict(short=.017, bald=.004, long=.019, up=.011, cap=.013)[style]
        tex = .0 if style == 'cap' else .0035 * np.sin(np.arctan2(x, z) * (17 if style != 'long' else 23) + 3 * np.sin(y * 9)) * k + .002 * np.sin(x * 71 + y * 53)
        part = -.007 * np.exp(-((x - .25) / .06)**2) * sm(.2, .8, y) if style in ('long', 'short') else 0
        return -.006 + k * (top + .006) + (tex + part) * k
    return h


def head(s, lod):
    w, st = s['f'], s['hair']
    nu, nv = [(44, 38), (15, 13), (9, 8)][lod]
    D, F = grid_dirs(nu, nv)
    H = Part(skull(D, w), F, 'skin')
    P = [H]
    D2, F2 = grid_dirs(*[(56, 30), (14, 10), (9, 7)][lod])
    hh = hairdo(st, w)(D2)
    v = skull(D2, w)
    n = D2 / [.075, .12, .095]
    n /= np.linalg.norm(n, axis=1)[:, None]
    k = (hh[F2] > -.0055).any(1)
    P.append(Part(v + n * hh[:, None], F2[k], 'bag' if st == 'cap' else 'hair'))
    P.append(Part(*[getattr(cone((0, 1.42, -.030), .060 - .010 * w, (0, 1.575, -.014), .052 - .009 * w, n=[18, 10][lod]), q) for q in 'vf'], 'skin') if lod < 2 else stub((0, 1.44, -.03), .055, (0, 1.56, -.014), .05, 'skin'))
    if s.get('beard'):
        x, y, z = D2.T
        edge = np.interp(np.degrees(np.arctan2(np.abs(x), z)), [0, 14, 30, 52, 70, 82, 96, 112], [-.33, -.37, -.47, -.42, -.14, .12, .10, -.9])  # meets the hair in front of the ear
        b = -.004 + .0072 * sm(edge + .07, edge - .12, y) * (1 - .9 * np.exp(-(x / .20)**4 - ((y + .47) / .055)**2))
        k = (b[F2] > -.0035).any(1)
        P.append(Part(v + n * b[:, None], F2[k], 'hair'))
    if lod == 2:
        return P
    S = Proj(H)
    for q in (1, -1):
        ez = float(S.pn(3.2 * q, HC[1] + .0075)[0][0, 2])
        if lod == 0:
            c = A(q * .0318, HC[1] + .0072, ez - .0062)
            ball = lambda r, m, dz, kx=1.0: lathe([(r * math.sin(t), -r * math.cos(t)) for t in np.linspace(0, math.pi, 9)], 12, m, T(*(c + A(0, 0, dz)), rx=90))
            P += [ball(.0118, 'eye', 0), lathe([(.0058, .0098), (.0045, .0112), (0, .0121)], 10, 'iris', T(*c, rx=90))]
            lid = lambda y0, sgn, m, r: tube([(q * (.0318 + .0150 * math.cos(t)), HC[1] + y0 + sgn * .0060 * math.sin(t), ez + .0060 * math.sin(t) - .0016) for t in np.linspace(.15, math.pi - .15, 7)], r, m, 5)
            P += [lid(.0072, 1, 'brow', .0014), lid(.0062, -.8, 'skin', .0016)]
            ear = lathe([(0, -.004), (.011, -.003), (.0165, .001), (.0155, .0045), (.0105, .0030), (0, .0012)], 14, 'skin', T(q * .0735, HC[1] - .006, -.010) @ Matrix.Rotation(R(-90 * q), 4, 'Z') @ Matrix.Rotation(R(18), 4, 'X') @ Matrix.Diagonal((1.75, 1, 1, 1)))
            P.append(ear)
        else:
            P += [rbox(.006, .034, .020, .002, 'skin', T(q * .0745, HC[1] - .006, -.010), 1), rbox(.013, .008, .004, .001, 'iris', T(q * .032, HC[1] + .0075, ez + .001), 1)]
        br = [(q * 100 * x, HC[1] + y) for x, y in [(.013, .0225), (.030, .0285), (.047, .0225), (.030, .0245 + .002 * w)]]
        P += chip(S, br, .0016, 0, .0004, 0, 'brow', .02)
    lip = [(-2.2, -.0560), (-1.0, -.0508), (-.4, -.0492), (0, -.0505), (.4, -.0492), (1.0, -.0508), (2.2, -.0560), (1.0, -.0645), (0, -.0665), (-1.0, -.0645)]
    P += chip(S, [(x * (1.22 - .10 * w), HC[1] + y) for x, y in lip], .0013, 0, .0005, 0, 'lip', .009 if lod == 0 else .03)
    if st == 'up':
        P.append(fuse([cone((0, HC[1] + .055, -.100), .030, (0, HC[1] + .062, -.118), .032)] + [cone((.02 * math.cos(a), HC[1] + .06 + .02 * math.sin(a), -.098), .012, (.022 * math.cos(a + 1.2), HC[1] + .062 + .022 * math.sin(a + 1.2), -.142), .012) for a in np.linspace(0, 6.28, 6)[:-1]], .004, [500, 90][lod], 2, 'hair'))
    if s.get('tail'):
        P.append(fuse([cone((0, HC[1] + .062, -.098), .016, (0, HC[1] + .050, -.135), .022), cone((0, HC[1] + .050, -.135), .024, (0, HC[1] - .050, -.150), .027), cone((0, HC[1] - .050, -.150), .026, (.006, HC[1] - .170, -.125), .010)], .004, [600, 100][lod], 3, 'hair'))
    return P


def stub(p, r0, q, r1, mat, n=5):
    """Open tube for the far level."""
    M, L = np.array(aim(p, q)), float(np.linalg.norm(np.subtract(q, p)))
    return lathe([(r0, 0), (r1, L)], n, mat, Matrix(M))


def curtain(s, lod):
    """Hair that falls on the shoulders."""
    if not s.get('fall') or lod == 2:
        return []
    n = 15
    a = np.linspace(-118, 118, n)
    bot = s['fall']
    c = [cone((.070 * math.sin(R(180 + q)), HC[1] + .035, .078 * math.cos(R(180 + q)) - .004), .021, (.088 * math.sin(R(180 + q)) * (1 + .1 * math.sin(q)), bot + .035 * abs(q) / 118 * -1 + .02 * math.sin(i * 2.4), .080 * math.cos(R(180 + q)) - .028 + (.035 if abs(q) > 80 else 0)), .017, n=10) for i, q in enumerate(a)]
    p = fuse(c, .005, 20000, 2, 'hair')
    p.v = p.v + vnormals(p) * (.0022 * np.sin(np.arctan2(p.v[:, 0], -p.v[:, 2]) * 34 + p.v[:, 1] * 22))[:, None]
    return [p]


# ---------------------------------------------------------------- hands, shoes, bags
def hand(lod):
    d = (WRI - ELB) / np.linalg.norm(WRI - ELB)
    x = np.cross([0, 0, 1], d)
    M = np.column_stack([x / np.linalg.norm(x), -d, np.cross(x / np.linalg.norm(x), -d)])
    q = lambda *p: WRI + M @ A(*p)
    c = [cone(q(0, .03, 0), .026, q(0, -.02, .002), .025, .8, 1.1, 12), cone(q(0, -.02, .002), .024, q(.002, -.082, .004), .030, .55, 1.25, 12)]
    for i, z in enumerate((.030, .011, -.009, -.027)):
        l = [.062, .070, .065, .050][i]
        c += [cone(q(.002, -.085, z), .0092, q(-.008, -.085 - l * .55, z * .95), .0085, n=8), cone(q(-.008, -.085 - l * .55, z * .95), .0085, q(-.026, -.085 - l, z * .9), .0072, n=8)]
    c += [cone(q(-.004, -.022, .026), .012, q(-.014, -.062, .046), .0105, n=8), cone(q(-.014, -.062, .046), .0105, q(-.022, -.092, .044), .0085, n=8)]
    return fuse(c, .0036, [420, 90, 24][lod], 2, 'skin') if lod < 2 else stub(q(0, .03, 0), .026, q(-.006, -.14, .004), .022, 'skin')


def shoe(kind, lod):
    x = ANK[0]
    c = [cone((x, .052, -.052), .036, (x + .002, .046, .060), .038), cone((x, .044, .05), .037, (x + .006, .034, .135), .029), cone((x, .10, -.022), .040, (x, .055, .03), .038)]
    if kind == 'boot':
        c.append(cone((x, .07, -.02), .044, (x, .30, -.018), .058))
    if kind == 'pump':
        c = [cone((x, .070, -.050), .030, (x + .002, .046, .050), .032), cone((x, .042, .05), .031, (x + .005, .026, .130), .020), cone((x, .050, -.066), .013, (x, .008, -.068), .008)]
    p = fuse(c, .0055, [560, 130, 30][lod], 3, 'shoe')
    p.v[:, 1] = np.maximum(p.v[:, 1], .004)
    P = [p]
    if lod < 2 and kind != 'pump':
        th = .026 if kind == 'sneaker' else .016
        P.append(prism([(-.034, -.088), (.030, -.088), (.036, 0), (.044, .085), (.030, .150), (.006, .168), (-.022, .152), (-.036, .085), (-.036, 0)], th, .003, 'inner' if kind == 'sneaker' else 'rubber', T(x + .002, th / 2 + .001, 0, rx=-90).copy() @ Matrix.Diagonal((1, -1, 1, 1)), corner=.02 if lod == 0 else .0, seg=1))
    return P


# ---------------------------------------------------------------- eight people
def torso(rows):
    return Loft([(y, 0, z, w, f, b) for y, z, w, f, b in rows], 2.35)


SLEEVE = lambda r0, r1, r2, sh=.046, cut=0: [cone((.045, 1.446, -.014), sh, tuple(SHO + A(-.004, -.004, 0)), r0 * 1.04), cone(tuple(SHO), r0, tuple(ELB), r1), cone(tuple(ELB), r1, tuple(WRI + (ELB - WRI) * cut), r2)]
LEGS = lambda r0, r1, r2, y=.095: [cone((HIP[0] - .004, .895, -.004), r0, tuple(KNEE), r1), cone(tuple(KNEE), r1, (ANK[0], y, ANK[2]), r2)]
MAN = [(.985, -.004, .160, .105, .108), (1.08, 0, .152, .108, .096), (1.20, .002, .162, .114, .098), (1.31, 0, .176, .118, .106), (1.40, -.006, .166, .104, .102), (1.46, -.012, .110, .076, .082), (1.505, -.016, .064, .056, .058)]
WOM = [(.985, -.004, .158, .100, .112), (1.08, 0, .128, .092, .086), (1.20, .002, .138, .104, .086), (1.285, .004, .150, .128, .092), (1.38, -.006, .144, .098, .092), (1.45, -.012, .098, .068, .074), (1.50, -.016, .056, .048, .050)]
fat = lambda rows, k, hem=(): [(y, z, w + k, f + k, b + k) for y, z, w, f, b in list(hem) + rows]
ELBOW, KNEES, ARMPIT, HEMS, CROTCH = (ELB, (.07, .06, .07), .0045), (KNEE + A(0, .01, .02), (.09, .07, .09), .0045), (A(.15, 1.36, .05), (.05, .07, .07), .0040), (ANK + A(0, .06, 0), (.09, .055, .09), .0060), (A(.05, .86, .06), (.08, .07, .07), .0040)
WAIST = (A(0, 1.04, 0), (.25, .07, .2), .0032)

PEOPLE = [
    dict(f=0, hair='short', legs=(.094, .070, .062), shoes='sneaker', top=dict(rows=fat(MAN, .012, [(.88, 0, .181, .126, .130)]), sl=(.066, .054, .044)), open=True),
    dict(f=0, hair='short', legs=(.092, .066, .060), shoes='leather', top=dict(rows=fat(MAN, .012, [(.80, 0, .184, .130, .134), (.88, 0, .180, .124, .130)]), sl=(.064, .052, .043), crease=.6), suit=True, case=True),
    dict(f=0, hair='cap', legs=(.096, .074, .066), shoes='sneaker', top=dict(rows=fat(MAN, .018, [(.93, 0, .172, .118, .124)]), sl=(.070, .058, .046)), hoodie=True, pack=True),
    dict(f=0, hair='bald', beard=True, legs=(.104, .076, .068), shoes='leather', top=dict(rows=[(y, z + (.018 if 1 < y < 1.3 else 0), w, f + (.030 if 1 < y < 1.3 else .012), b) for y, z, w, f, b in fat(MAN, .030, [(.90, 0, .165, .115, .115)])], sl=(.082, .070, .054), quilt=.062)),
    dict(f=1, hair='long', fall=1.33, legs=(.084, .056, .046), shoes='boot', top=dict(rows=fat(WOM, .016, []), sl=(.060, .049, .042)), coat=.52),
    dict(f=1, hair='up', legs=None, shoes='pump', top=dict(rows=fat(WOM, .008, []), sl=(.054, .044, .036), cut=.35), skirt=.56, purse=True),
    dict(f=1, hair='up', tail=True, legs=(.086, .056, .043), tight=True, shoes='sneaker', top=dict(rows=fat(WOM, .007, [(.93, 0, .172, .112, .128)]), sl=(.054, .044, .036)), zip=True),
    dict(f=1, hair='long', fall=1.45, legs=(.092, .076, .078), shoes='leather', top=dict(rows=fat(WOM, .014, [(.78, 0, .192, .136, .142), (.88, 0, .184, .126, .134)]), sl=(.060, .052, .050)), scarf=True, purse=True),
]


def person(s):
    """[(fine part, kind of skinning, share of triangles)], plus the pieces that have their own levels."""
    P, w = [], s['f']
    t = s['top']
    c = t.get('crease', 1)
    k = A(.94, 1, 1) if w else A(1, 1, 1)
    L = torso(t['rows'])
    y0, y1 = t['rows'][0][0], t['rows'][-1][0]
    sl = both([q.xf(np.diag([*k, 1])) for q in SLEEVE(*t['sl'], cut=t.get('cut', 0))])
    if s.get('coat'):
        C = torso(t['rows'] + [(s['coat'], 0, .215, .170, .185), (.70, 0, .196, .148, .160), (.90, 0, .180, .118, .132)])
        y0 = s['coat']
        L = C
    tp = cloth([closed(L, y0, y1, 44, 56)] + sl, 'top', at=[(c_, r, h * c) for c_, r, h in (ELBOW, ARMPIT, WAIST)], amount=.0012 * c, quilt=t.get('quilt'))
    if s.get('coat'):  # below the hip the cloth hangs between both thighs
        lo = tp.v[tp.f][:, :, 1].max(1) < .97
        P += [(Part(tp.v, tp.f[~lo], 'top'), 'top', .30), (Part(tp.v, tp.f[lo], 'top'), 'skirt', .12)]
    else:
        P.append((tp, 'top', .40))
    S, B_ = Proj(tp), Proj(tp, 180)
    front = lambda o, th, m, g=.05: chip(S, o, th, 0, min(.002, th * .5), 0, m, g)
    extra = []
    if s['legs']:
        hipr = [(.86, 0, .150, .100, .112), (.93, 0, .162, .104, .118), (.99, 0, .152, .098, .104), (1.03, 0, .140, .094, .094)] if w else [(.86, 0, .150, .100, .108), (.93, 0, .158, .104, .110), (.99, 0, .152, .102, .102), (1.03, 0, .146, .100, .096)]
        q = .35 if s.get('tight') else c
        P.append((cloth([closed(torso(hipr), .86, 1.03, 14, 48)] + both(LEGS(*s['legs'])), 'leg', at=[(c_, r, h * q) for c_, r, h in (KNEES, HEMS, CROTCH)], amount=.001 * q), 'leg', .28))
    else:
        P.append((fuse(both([cone((.082, .80, -.004), .080, (.088, .5106, .002), .050), cone((.088, .5106, .002), .049, (.092, .36, -.014), .050), cone((.092, .36, -.014), .050, (.094, .085, -.012), .031)]), .007, 40000, 5, 'skin'), 'leg', .18))
        sk = closed(torso([(s['skirt'], 0, .172, .128, .140), (.72, 0, .176, .124, .144), (.88, 0, .170, .108, .128), (.96, 0, .154, .098, .112), (1.05, 0, .128, .090, .088)]), s['skirt'], 1.05, 26, 48)
        P.append((cloth([sk], 'leg', amount=.0012), 'skirt', .12))
    if s.get('open') or s.get('zip'):
        if s.get('open'):
            extra += [(front([(-3.2, y0 + .02), (3.2, y0 + .02), (3.6, 1.30), (5.2, 1.455), (-5.2, 1.455), (-3.6, 1.30)], .0025, 'inner'), 'top')]
            for q in (1, -1):
                extra += [(front([(q * 3.0, y0 + .015), (q * 4.4, y0 + .015), (q * 5.0, 1.30), (q * 6.8, 1.45), (q * 5.2, 1.46), (q * 3.5, 1.30)], .007, 'top'), 'top'), (front([(q * 8.5, .985), (q * 13.5, 1.02), (q * 13.2, 1.035), (q * 8.2, 1.00)], .003, 'shoe'), 'top')]
        else:
            extra += [(front([(-.35, y0 + .02), (.35, y0 + .02), (.35, 1.46), (-.35, 1.46)], .003, 'inner'), 'top')] + [(front([(q * 7, 1.25), (q * 13, 1.33), (q * 13, 1.345), (q * 7, 1.265)], .002, 'inner'), 'top') for q in (1, -1)]
        extra.append(([tube([(.066 * math.sin(a), 1.475 + .012 * math.cos(a) * -1, .062 * math.cos(a) - .018) for a in np.linspace(.5, 5.78, 18)], .015, 'top', 8)], 'head2'))
    if s.get('suit'):
        extra += [(front([(0, 1.13), (4.4, 1.36), (4.2, 1.47), (-4.2, 1.47), (-4.4, 1.36)], .003, 'inner'), 'top'), (front([(0, 1.12), (1.9, 1.16), (1.2, 1.43), (1.7, 1.462), (-1.7, 1.462), (-1.2, 1.43), (-1.9, 1.16)], .0065, 'bag'), 'top'), (front([(-.12, .86), (.12, .86), (.12, 1.13), (-.12, 1.13)], .001, 'gap'), 'top')]
        for q in (1, -1):
            extra += [(front([(q * .1, 1.115), (q * 6.6, 1.33), (q * 7.6, 1.345), (q * 6.4, 1.37), (q * 7.0, 1.43), (q * 4.6, 1.475), (q * 4.0, 1.36)], .008, 'top'), 'top'), (front([(q * 9, .975), (q * 15, .985), (q * 15, 1.005), (q * 9, .995)], .004, 'top'), 'top')]
        extra += [([disc(.007, .003, 'shoe', S.at(1.6, y, .002), .001, 10) for y in (1.10, 1.01)], 'top'), ([tube([(.060 * math.sin(a), 1.492 - .006 * math.cos(a), .056 * math.cos(a) - .018) for a in np.linspace(.35, 5.93, 18)], .013, 'inner', 8)], 'head2')]
    if s.get('hoodie'):
        extra += [(front([(-9, .98), (9, .98), (10, 1.02), (6.5, 1.13), (-6.5, 1.13), (-10, 1.02)], .006, 'top'), 'top')] + [([tube([S.pn(q * 2.2, y, .006)[0][0] for y in np.linspace(1.44, 1.28, 6)], .0026, 'inner', 5)], 'top') for q in (1, -1)]
        P.append((cloth([cone((q * .055, 1.475, .040), .026, (q * .092, 1.480, -.050), .036) for q in (1, -1)] + [cone((-.085, 1.480, -.060), .038, (.085, 1.480, -.060), .038), cone((0, 1.47, -.10), .045, (0, 1.40, -.125), .045)], 'top', .006, 4, .002), CHEST, .05))
    if s.get('pack'):
        P.append((cloth([rbox(.29, .40, .13, .05, 'bag', T(0, 1.25, -.185), 3), rbox(.24, .20, .07, .03, 'bag', T(0, 1.16, -.265), 3)], 'bag', .008, 4, .0016), CHEST, .07))
        extra += [(chip(S, [(q * 7.6, 1.02), (q * 10.8, 1.02), (q * 12.2, 1.30), (q * 11.0, 1.455), (q * 7.6, 1.462), (q * 8.8, 1.30)], .010, 0, .003, 0, 'bag', .06), 'top') for q in (1, -1)]
    if s.get('coat'):
        extra += [(front([(-.2, .56), (.2, .56), (.2, 1.24), (-.2, 1.24)], .001, 'gap'), 'mix'), (front([(0, 1.22), (3.6, 1.38), (3.4, 1.455), (-3.4, 1.455), (-3.6, 1.38)], .003, 'inner'), 'top')]
        for q in (1, -1):
            extra += [(front([(q * .1, 1.21), (q * 7.0, 1.33), (q * 8.0, 1.40), (q * 4.4, 1.468), (q * 3.4, 1.37)], .010, 'top'), 'top')]
        extra += [([sash(tp, 1.055, .040)], 'top'), ([disc(.007, .004, 'shoe', S.at(q * 3.6, y, .001), .001, 10) for q in (1, -1) for y in (1.17, .98, .88)], 'top')]
    if s.get('scarf'):
        P.append((cloth([cone((.068 * math.sin(a), 1.472 + .012 * math.sin(2 * a), .064 * math.cos(a) - .014), .030, (.068 * math.sin(a + .7), 1.472 + .012 * math.sin(2 * a + 1.4), .064 * math.cos(a + .7) - .014), .030) for a in np.linspace(0, 6.28, 10)[:-1]] + [cone((.03, 1.45, .078), .028, (.042, 1.31, .146), .032, 1.3, .6), cone((.042, 1.31, .146), .032, (.050, 1.15, .134), .034, 1.3, .6)], 'inner', .006, 3, .0035), 'scarf', .08))
    if s.get('purse'):
        M = T(-.262, .80, .0)
        extra.append(([rbox(.075, .20, .27, .022, 'bag', M, 3), rbox(.080, .10, .275, .012, 'bag', M @ T(0, .055), 2), rbox(.004, .018, .030, .001, 'metal', M @ T(-.042, .010), 1)], PELVIS))
        extra.append(([tube([(-.262, .895, .115), (-.225, 1.12, .125), (-.155, 1.36, .06), (-.115, 1.475, -.02), (-.150, 1.36, -.095), (-.225, 1.12, -.12), (-.262, .895, -.115)], .006, 'bag', 6, .05)], 'strap'))
    if s.get('case'):
        M = T(-.352, .60, .030)
        extra.append(([rbox(.085, .29, .40, .018, 'bag', M, 2), rbox(.090, .035, .405, .008, 'bag', M @ T(0, .06), 1), tube([(-.352, .745, -.03), (-.352, .775, -.022), (-.352, .780, .03), (-.352, .775, .082), (-.352, .745, .09)], .008, 'bag', 7, .02)] + [rbox(.092, .03, .02, .002, 'metal', M @ T(0, .06, z), 1) for z in (-.12, .12)], FORE + 2))
    return P, extra, tp


def sash(p, y, h):
    """Belt lying on the garment."""
    a = np.linspace(0, 2 * math.pi, 33)[:-1]
    t = BVHTree.FromPolygons(p.v.tolist(), p.f.tolist())
    V = []
    for dy, o in ((-h / 2, -.002), (-h / 2, .004), (h / 2, .004), (h / 2, -.002)):
        for q in a:
            d = Vector((math.sin(q), 0, math.cos(q)))
            hit = t.ray_cast(d * .19 + Vector((0, y + dy, 0)), -d)[0]  # from inside the arms
            V.append(np.array(hit or d * .14 + Vector((0, y + dy, 0))) + np.array(d) * o)
    n = len(a)
    F = [f for r in range(3) for i in range(n) for f in ((r * n + i, r * n + (i + 1) % n, (r + 1) * n + (i + 1) % n), (r * n + i, (r + 1) * n + (i + 1) % n, (r + 1) * n + i))]
    return Part(V, F, 'top')


def wt(v, kind):
    if kind == 'mix':
        kind = 'skirt' if v[:, 1].mean() < .9 else 'top'
    if kind in ('head2', 'scarf'):  # collars turn half as far as the head
        a, b, w = weights(v, 'head')
        return a, b, w * .5
    if kind == 'strap':
        return np.full(len(v), CHEST), np.full(len(v), PELVIS), sm(.85, 1.15, v[:, 1])
    return weights(v, kind)


jobs, NAMES = [], []
for i, s in enumerate(PEOPLE):
    if only and i not in only:
        continue
    fine, extra, tp = person(s)
    guides = [(Proj(p), p.mat) for p, _, _ in fine]
    for lod, budget in enumerate((8800, 1100, 210)):
        soup = []

        def put(p, kind, g=None, lay=None):
            v, f = p.v, p.f
            a_, b_, c_ = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
            f = f[np.linalg.norm(np.cross(b_ - a_, c_ - a_), axis=1) > 1e-10]
            if g is not None:
                n = np.zeros_like(v)
                for q in range(len(v)):
                    h, _, t, _ = g.t.find_nearest(Vector(v[q]))
                    n[q] = g.smooth(np.array(h), t)
                V, N = v[f].reshape(-1, 3), n[f].reshape(-1, 3)
            else:
                V, N, _ = corner_normals([Part(v, f, p.mat)], soft=60)
                if lay is not None:  # a panel lying on the cloth is shaded like the cloth
                    for q in range(len(V)):
                        h, _, t, _ = lay.t.find_nearest(Vector(V[q]), .03)
                        if h is not None:
                            m = lay.smooth(np.array(h), t)
                            N[q] = m if m @ N[q] > .6 else N[q]
            j0, j1, w = wt(V, kind)
            X = np.stack([j0.astype(int) | j1.astype(int) << 4, np.round(w * 255).astype(int)], 1).astype(np.int16)
            tiny = p.mat == 'hair' or lay is not None or np.ptp(p.v, axis=0).max() < .06
            soup.append((V, N, np.full(len(V), list(MAT).index(p.mat)), X, np.full(len(V), tiny)))

        for (p, kind, share), (g, _) in zip(fine, guides):
            put(fewer(p, budget * share), kind, g)
        for p in head(s, lod):
            put(p, 'head')
        for p in curtain(s, lod):
            put(fewer(p, [900, 160][lod]), 'head', Proj(p))
        for p in both([hand(lod)]):
            put(p.xf(np.diag([.94, 1, 1, 1])) if s['f'] else p, FORE if p.v[:, 0].mean() > 0 else FORE + 2)
        for p in both(shoe(s['shoes'], lod)):
            put(p, 'foot')
        if lod < 2:
            for ps, kind in extra:
                for p in ps:
                    if lod == 0 or np.ptp(p.v, axis=0).max() > .12:
                        put(p if lod == 0 else fewer(p, max(16, len(p.f) * .3)), kind, lay=guides[0][0] if kind in ('top', 'mix') and p.mat != 'gap' else None)
        jobs.append((f'p{i}{lod}', *[np.concatenate(q) for q in zip(*soup)]))
    print('person', i, round(time.time() - t0, 1), 's', flush=True)
occ = ao_big([j[1:4] for j in jobs], [j[5] for j in jobs], dist=.25)
os.makedirs(out, exist_ok=True)
save(os.path.join(out, 'people.bin'), {k: pack(V, N, M, a, X) for (k, V, N, M, X, _), a in zip(jobs, [np.maximum(q, .5) for q in occ])})  # not darker: cloth that is covered now may show in mid-stride
print('DONE', round(time.time() - t0, 1), 's')
