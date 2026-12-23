"""Hard-surface modelling kit: armour plates that follow a guide surface, plus lathe / tube / prism / piston helpers.
Everything returns Part objects (triangles, per-vertex UV in metres, one material each). Units: metres, Y up, +Z forward."""
import math
import numpy as np
import bmesh
import bpy
from mathutils import Matrix, Vector, geometry

R = math.radians


class Part:
    def __init__(s, v, f, mat, uv=None):
        s.v = np.asarray(v, float).reshape(-1, 3)
        s.f = np.asarray(f, int).reshape(-1, 3)
        s.mat = mat
        s.uv = np.zeros((len(s.v), 2)) if uv is None else np.asarray(uv, float)
        s.vol = None  # set when the part is only one skin of a closed plate
        used = np.unique(s.f)
        if len(used) < len(s.v) * .98:  # an inlay carries only its own vertices
            m = np.zeros(len(s.v), int)
            m[used] = np.arange(len(used))
            s.v, s.f, s.uv = s.v[used], m[s.f], s.uv[used]

    def xf(s, M):
        M = np.array(M)
        v = s.v @ M[:3, :3].T + M[:3, 3]
        f = s.f[:, ::-1] if np.linalg.det(M[:3, :3]) < 0 else s.f
        q = Part(v, f, s.mat, s.uv.copy())
        q.vol = None if s.vol is None else s.vol * abs(np.linalg.det(M[:3, :3]))
        return q

    def mir(s):
        return s.xf(np.diag([-1.0, 1, 1, 1]))


def T(x=0, y=0, z=0, rx=0, ry=0, rz=0, s=1):
    m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(R(ry), 4, 'Y') @ Matrix.Rotation(R(rx), 4, 'X') @ Matrix.Rotation(R(rz), 4, 'Z')
    return m @ (Matrix.Diagonal((s, s, s, 1)) if np.isscalar(s) else Matrix.Diagonal((*s, 1)))


def aim(p0, p1):
    """Transform taking the local +Y axis onto p0 -> p1 with origin at p0."""
    p0, p1 = Vector(p0), Vector(p1)
    return Matrix.Translation(p0) @ (p1 - p0).to_track_quat('Y', 'Z').to_matrix().to_4x4()


def both(parts):
    return parts + [p.mir() for p in parts]


# ---------------------------------------------------------------- guide surfaces
def hermite(xs, ys, x):
    xs, ys = np.asarray(xs, float), np.asarray(ys, float)
    d = np.gradient(ys, xs, axis=0)
    i = np.clip(np.searchsorted(xs, x) - 1, 0, len(xs) - 2)
    h = (xs[i + 1] - xs[i])
    t = np.clip((x - xs[i]) / h, 0, 1)
    if ys.ndim > 1:
        t, h = t[:, None], h[:, None]
    return (2 * t**3 - 3 * t**2 + 1) * ys[i] + (t**3 - 2 * t**2 + t) * h * d[i] + (-2 * t**3 + 3 * t**2) * ys[i + 1] + (t**3 - t**2) * h * d[i + 1]


class Loft:
    """Closed surface around the Y axis. rows: (y, cx, cz, half width, front depth, back depth). Angle 0 = +Z, 90 = +X."""

    def __init__(s, rows, n=2.3, bumps=(), M=None):
        r = np.array(sorted(rows), float)
        s.y, s.d, s.n, s.b, s.M = r[:, 0], r[:, 1:], n, bumps, None if M is None else np.array(M)

    def rad(s, a, y):
        a, y = np.asarray(a, float), np.asarray(y, float)
        c = hermite(s.y, s.d, y)
        sn, cs = np.sin(np.radians(a)), np.cos(np.radians(a))
        rz = np.where(cs > 0, c[:, 3], c[:, 4])
        rad = (np.abs(sn / np.maximum(c[:, 2], 1e-4))**s.n + np.abs(cs / np.maximum(rz, 1e-4))**s.n)**(-1 / s.n)
        for a0, y0, sa, sy, h in s.b:
            da = (a - a0 + 180) % 360 - 180
            rad = rad + h * np.exp(-(da / sa)**2 - ((y - y0) / sy)**2)
        return c, rad

    def raw(s, a, y):
        a, y = np.asarray(a, float), np.asarray(y, float)
        c, r = s.rad(a, y)
        return np.stack([c[:, 0] + r * np.sin(np.radians(a)), y, c[:, 1] + r * np.cos(np.radians(a))], 1)

    def pn(s, a, y, off=0.0):
        a, y = np.atleast_1d(np.asarray(a, float)), np.atleast_1d(np.asarray(y, float))
        p = s.raw(a, y)
        du = s.raw(a + .6, y) - s.raw(a - .6, y)
        dv = s.raw(a, y + .002) - s.raw(a, y - .002)
        n = np.cross(du, dv)
        n /= np.linalg.norm(n, axis=1)[:, None] + 1e-12
        q = p + n * np.reshape(off, (-1, 1))
        if s.M is not None:
            q, n = q @ s.M[:3, :3].T + s.M[:3, 3], n @ s.M[:3, :3].T
        return q, n

    def at(s, a, y, off=0.0):
        """Frame on the surface: local +Y = outward normal, +Z roughly along the angular direction."""
        p, n = s.pn(a, y, off)
        p2, _ = s.pn(np.asarray(a) + 1, y, off)
        N, X = Vector(n[0]), Vector(p2[0] - p[0]).normalized()
        Z = X.cross(N).normalized()
        X = N.cross(Z)
        m = Matrix((X, N, Z)).transposed().to_4x4()
        m.translation = Vector(p[0])
        return m


sym = lambda *a: [x for q in a for x in ({q, -q} if q % 180 else {q})]  # corner angles on both sides of the centre line


class Facet(Loft):
    """Loft L cut into flat planes: straight between the corner angles `at`, each corner rolled over `w` degrees."""

    def __init__(s, L, at, w=1.1, grow=1.012):  # grow: gives back the room the straight cuts take from the wearer
        s.y, s.d, s.n, s.b, s.M, s.w, s.g = L.y, L.d, L.n, L.b, L.M, w, grow
        s.c = np.sort(np.array(at, float) % 360)

    def rad(s, a, y):
        a, y = np.broadcast_arrays(np.asarray(a, float), np.asarray(y, float))
        sn, out = lambda d: np.sin(np.radians(d)), 0
        for t in (-1, -.5, 0, .5, 1):
            q = (a + t * s.w) % 360
            i = np.searchsorted(s.c, q, side='right') - 1
            a0, a1 = s.c[i], s.c[(i + 1) % len(s.c)]
            (c, r0), (_, r1) = super().rad(a0, y), super().rad(a1, y)
            out = out + r0 * r1 * sn(a1 - a0) / (r0 * sn(q - a0) + r1 * sn(a1 - q)) / 5
        return c, out * s.g


class Arch(Loft):
    """The surface of loft L walked front - top - back: angle 0 = +Z, 90 = up, 180 = back; second coordinate = x. No pole on top."""

    def __init__(s, L, cy, cz=0.0, r=.3):
        s.L, s.cy, s.cz, s.r, s.M = L, cy, cz, r, None

    def raw(s, a, x):
        L = s.L
        a, x = np.asarray(a, float), np.asarray(x, float)
        sn, cs = np.sin(np.radians(a)), np.cos(np.radians(a))
        lo, hi = np.zeros(len(a)), np.full(len(a), s.r)
        top, bot = L.y[-1] - 5e-4, L.y[0] + 5e-4
        for _ in range(26):
            r = (lo + hi) / 2
            y, z = s.cy + r * sn, s.cz + r * cs
            yc = np.clip(y, bot, top)
            c = hermite(L.y, L.d, yc)
            dz, dx = z - c[:, 1], x - c[:, 0]
            out_ = (np.hypot(dx, dz) > L.rad(np.degrees(np.arctan2(dx, dz)), yc)[1]) | (y > top) | (y < bot)
            hi, lo = np.where(out_, r, hi), np.where(out_, lo, r)
        return np.stack([x, s.cy + r * sn, s.cz + r * cs], 1)

    def pn(s, a, x, off=0.0):  # walking up and over turns the other way round, so the outward normal needs the opposite sign
        a, x = np.atleast_1d(np.asarray(a, float)), np.atleast_1d(np.asarray(x, float))
        p = s.raw(a, x)
        n = np.cross(s.raw(a, x + .003) - s.raw(a, x - .003), s.raw(a + 1, x) - s.raw(a - 1, x))
        n /= np.linalg.norm(n, axis=1)[:, None] + 1e-12
        n *= np.sign(np.sum(n * (p - [0, s.cy, s.cz]), 1))[:, None]
        return p + n * np.reshape(off, (-1, 1)), n


# ---------------------------------------------------------------- 2D polygon tools
def area(P):
    x, y = P[:, 0], P[:, 1]
    return .5 * np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y)


def fillet(P, r):
    out = []
    n = len(P)
    r = np.broadcast_to(r, (n,))
    for i in range(n):
        p, a, b = P[i], P[i - 1], P[(i + 1) % n]
        u, w = a - p, b - p
        lu, lw = np.linalg.norm(u), np.linalg.norm(w)
        u, w = u / lu, w / lw
        th = math.acos(np.clip(u @ w, -1, 1))
        if th > R(172) or r[i] < 1e-5:
            out.append(p)
            continue
        t = min(r[i] / math.tan(th / 2), .46 * lu, .46 * lw)
        rr = t * math.tan(th / 2)
        c = p + (u + w) / np.linalg.norm(u + w) * (rr / math.sin(th / 2))
        s, e = p + u * t - c, p + w * t - c
        a0 = math.atan2(s[1], s[0])
        da = (math.atan2(e[1], e[0]) - a0 + math.pi) % (2 * math.pi) - math.pi
        k = max(2, int(abs(da) / R(18)))
        out += [c + rr * np.array([math.cos(a0 + da * j / k), math.sin(a0 + da * j / k)]) for j in range(k + 1)]
    return np.array(out)


def resample(P, sp, closed=True):
    out = []
    n = len(P)
    for i in range(n if closed else n - 1):
        a, b = P[i], P[(i + 1) % n]
        k = max(1, int(math.ceil(np.linalg.norm(b - a) / sp)))
        out += [a + (b - a) * j / k for j in range(k)]
    if not closed:
        out.append(P[-1])
    return np.array(out)


def inset(P, d):
    e = np.roll(P, -1, 0) - P
    e /= np.linalg.norm(e, axis=1)[:, None] + 1e-12
    nr = np.stack([-e[:, 1], e[:, 0]], 1)
    m = nr + np.roll(nr, 1, 0)
    m /= np.linalg.norm(m, axis=1)[:, None] + 1e-12
    c = np.clip(np.sum(m * nr, 1), .55, 1)
    return P + m * (d / c)[:, None]


def inside(P, Q):
    x, y = Q[:, 0:1], Q[:, 1:2]
    a, b = P, np.roll(P, -1, 0)
    c = ((a[:, 1] > y) != (b[:, 1] > y)) & (x < (b[:, 0] - a[:, 0]) * (y - a[:, 1]) / (b[:, 1] - a[:, 1] + 1e-15) + a[:, 0])
    return np.sum(c, 1) % 2 == 1


def dist(P, Q, closed=True):
    a = P if closed else P[:-1]
    b = np.roll(P, -1, 0) if closed else P[1:]
    ab = b - a
    t = np.clip(np.einsum('nmk,mk->nm', Q[:, None] - a[None], ab) / (np.sum(ab * ab, 1) + 1e-15), 0, 1)
    return np.min(np.linalg.norm(Q[:, None] - (a[None] + t[..., None] * ab[None]), axis=2), 1)


# ---------------------------------------------------------------- armour plate
CREASE_R = .0012  # edge radius of pressed folds
def plate(S, outline, th=.006, off=.004, bevel=.0018, corner=.008, mat='primary', grooves=(), creases=(), holes=(), bolts=(), crown=0.0, grid=.011, shape=None, boltmat='frame', inner=None, gap=0, steps=()):
    """Curved plate with real thickness on guide surface S. outline/grooves/holes in (degrees, y). Returns [Part, ...].
    gap: seam width, so neighbours can share the same corner points. steps: (polygon, height, material or None, corner radius):
    machined pads (height > 0), pockets (< 0) and inlays (own material) cut into the plate itself."""
    O = np.array([o[:2] for o in outline], float)
    rr = [o[2] if len(o) > 2 else corner for o in outline]
    ym, am = O[:, 1].mean(), O[:, 0].mean()
    p0, _ = S.pn([am - 5, am + 5], [ym, ym])
    k = max(np.linalg.norm(p0[1] - p0[0]) / 10.0, 1e-4)  # metres per degree at the plate centre
    U = lambda q: np.stack([np.asarray(q, float)[:, 0] * k, np.asarray(q, float)[:, 1]], 1)
    P = U(O)
    if area(P) < 0:
        P, rr = P[::-1], rr[::-1]
    if gap:
        P = inset(P, gap / 2)
    loops = [resample(fillet(P, rr), grid * .62)]
    ST = []
    for st in steps:
        H = U(np.array(st[0], float))
        if area(H) < 0:
            H = H[::-1]
        ST.append((resample(fillet(H, st[3] if len(st) > 3 else .004), grid * .6), st[1], st[2] if len(st) > 2 else None))
    STEP = .0007  # half width of a machined flank
    sd = lambda poly, q: np.where(inside(poly, q), 1, -1) * dist(poly, q)
    for h in holes:
        H = U(np.array(h, float))
        if area(H) > 0:
            H = H[::-1]
        loops.append(resample(fillet(H, min(corner, .004)), grid * .5))
    G = [(resample(U(np.array(g[0], float)), grid * .7, False), g[1], g[2]) for g in grooves]
    C = [(resample(U(np.array(c[0], float)), grid * .7, False), c[1], c[2]) for c in creases]

    ed = lambda q: np.min([dist(l, q) for l in loops], 0)

    def height(q):
        h = np.full(len(q), th)
        for line, w, d in G:
            x = dist(line, q, False)
            h -= d * np.clip((w * .5 - x) / (w * .28), 0, 1)
        for line, d, w in C:  # (line, height, half width); rounded ridge, straight flank, soft foot: no dihedral ever sits near the smooth/sharp limit
            x = dist(line, q, False)
            t = (np.sqrt(x * x + CREASE_R**2) - CREASE_R) / w
            h += d * np.where(t < .7, 1 - t, np.clip(1.3 - t, 0, 1)**2 / 1.2)
        if crown:
            h += crown * (1 - np.exp(-(ed(q) / .02)**2))
        if shape:
            h += shape(q[:, 0] / k, q[:, 1])
        for poly, d, _ in ST:
            h += d * np.clip(sd(poly, q) / STEP * .5 + .5, 0, 1)
        return h

    def surf(q, h):
        return S.pn(q[:, 0] / k, q[:, 1], off + h)[0]

    V, F, UVs = [], [], []
    base = 0

    def add(v, uv):
        nonlocal base
        V.append(v), UVs.append(uv)
        base += len(v)
        return np.arange(base - len(v), base)

    def stitch(A, B):
        A2, B2 = np.roll(A, -1), np.roll(B, -1)
        F.append(np.stack([A, A2, B], 1)), F.append(np.stack([A2, B2, B], 1))

    inner_rings, bottom_rings = [], []
    for L in loops:
        be = min(bevel, th * .7)
        zb = np.zeros(len(L))
        low = add(surf(inset(L, .0006), zb), L)
        h0 = height(L)
        prev = add(surf(L, np.minimum(.0008, h0 * .2)), L)
        stitch(low, prev)
        for j in range(4):
            t = j / 3 * math.pi / 2
            q = inset(L, be * (1 - math.cos(t)))
            cur = add(surf(q, height(q) - be + be * math.sin(t)), q)
            stitch(prev, cur)
            prev = cur
        q = inset(L, be + .0011)  # guard ring: keeps baked edge wear hugging the bevel instead of bleeding across big triangles
        cur = add(surf(q, height(q)), q)
        stitch(prev, cur)
        inner_rings.append((q, cur)), bottom_rings.append((inset(L, .0006), low))

    def fill(rings, spacing, lines, top):
        pts, idx, edges = [], [], []
        n = 0
        for q, ids in rings:
            pts.append(q), idx.append(ids)
            edges += [(n + i, n + (i + 1) % len(q)) for i in range(len(q))]
            n += len(q)
        nb = n
        lo, hi = rings[0][0].min(0), rings[0][0].max(0)
        gx, gy = np.meshgrid(np.arange(lo[0], hi[0] + spacing, spacing), np.arange(lo[1], hi[1] + spacing, spacing * .87))
        gx[1::2] += spacing * .5
        q = np.stack([gx.ravel(), gy.ravel()], 1)

        def ok(q, m):
            w = inside(rings[0][0], q) & (dist(rings[0][0], q) > m)
            for r, _ in rings[1:]:
                w &= ~inside(r, q) & (dist(r, q) > m)
            return w

        q = q[ok(q, spacing * .45)]
        for ln in lines:
            if len(q):
                q = q[dist(ln, q, False) > spacing * .38]
        extra = [q]
        n += len(q)
        for ln in lines:
            w = ok(ln, .0022)
            extra.append(ln)
            edges += [(n + i, n + i + 1) for i in range(len(ln) - 1) if w[i] and w[i + 1]]
            bad = ~w
            extra[-1] = np.where(bad[:, None], rings[0][0][0], ln)  # parked on the boundary: merged by the CDT
            n += len(ln)
        allp = np.concatenate(pts + extra)
        vo, _, fo, ov, _, _ = geometry.delaunay_2d_cdt([Vector(p) for p in allp], edges, [], 0, 1e-7, True)
        vo = np.array([(v[0], v[1]) for v in vo])
        ids = np.concatenate(idx)
        m = np.full(len(vo), -1)
        for i, o in enumerate(ov):
            b = [x for x in o if x < nb]
            if b:
                m[i] = ids[b[0]]
        new = np.where(m < 0)[0]
        if len(new):
            qn = vo[new]
            m[new] = add(surf(qn, height(qn) if top else np.zeros(len(qn))), qn)
        f = np.array([t for t in fo if len(t) == 3], int)
        ce = vo[f].mean(1)
        w = inside(rings[0][0], ce)
        for r, _ in rings[1:]:
            w &= ~inside(r, ce)
        f = f[w]
        a, b, c = vo[f[:, 0]], vo[f[:, 1]], vo[f[:, 2]]
        ar = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
        f = f[np.abs(ar) > 1e-10]
        f = np.where((ar[np.abs(ar) > 1e-10] < 0)[:, None], f[:, ::-1], f)
        f = m[f]
        F.append(f if top else f[:, ::-1])

    lines = []
    for line, w, _ in G:
        e = np.gradient(line, axis=0)
        e /= np.linalg.norm(e, axis=1)[:, None] + 1e-12
        nn = np.stack([-e[:, 1], e[:, 0]], 1)
        lines += [line + nn * (w * x + np.sign(x) * o) for x, o in ((-.5, .001), (-.5, 0), (-.2, 0), (.2, 0), (.5, 0), (.5, .001))]
    for line, _, w in C:
        e = np.gradient(line, axis=0)
        e /= np.linalg.norm(e, axis=1)[:, None] + 1e-12
        nn = np.stack([-e[:, 1], e[:, 0]], 1)
        lines += [line + nn * o for o in (-.003, -.0014, 0, .0014, .003)]
    for c in getattr(S, 'c', ()):  # mesh lines along the facet corners, or the fold would zigzag between grid points
        for x in ((c + t * S.w + turn) * k for t in (-1, 0, 1) for turn in (-360, 0, 360)):
            if P[:, 0].min() < x < P[:, 0].max():
                lines.append(resample(np.array([[x, P[:, 1].min()], [x, P[:, 1].max()]]), grid * .7, False))
    for poly, _, _ in ST:
        lines += [np.concatenate([q, q[:1]]) for q in (inset(poly, -STEP), inset(poly, STEP), inset(poly, STEP + .0012))]
    fill(inner_rings, grid, lines, True)
    nf = len(F)
    FQ = np.concatenate(UVs)  # flat coordinates of every vertex so far, to sort faces into inlays
    fill(bottom_rings, grid * 2.2, [], False)
    v, uv = np.concatenate(V), np.concatenate(UVs)
    # orientation: outward normal must match the guide surface
    f = np.concatenate(F)
    q, nrm = S.pn([am], [ym])
    ftop = F[nf - 1]
    a, b, c = v[ftop[:, 0]], v[ftop[:, 1]], v[ftop[:, 2]]
    ctr = (a + b + c) / 3
    fn = np.cross(b - a, c - a)
    j = np.argmin(np.linalg.norm(ctr - q[0], axis=1))
    if fn[j] @ nrm[0] < 0:
        f = f[:, ::-1]
    nin = len(F[-1])
    ntop = len(F[nf - 1])
    fo, ft, fi = f[:-nin - ntop], f[-nin - ntop:-nin], f[-nin:]
    vol = volume(Part(v, f, mat))
    parts = []
    ce = FQ[ft].mean(1)
    for poly, _, m in ST[::-1]:  # the last step lies on top; each takes its whole flank, so its edge follows the drawn line
        w = sd(poly, ce) > -STEP * .98
        parts.append(Part(v, ft[w], m or mat, uv))
        ft, ce = ft[~w], ce[~w]
    parts = [Part(v, np.concatenate([fo, ft] + ([] if inner else [fi])), mat, uv)] + parts + ([Part(v, fi, inner, uv)] if inner else [])
    for i, q in enumerate(parts):
        q.vol = 0 if i else vol
    for b in bolts:
        a0, y0 = b[0], b[1]
        h = height(U(np.array([[a0, y0]])))[0]
        parts += [p.xf(S.at(a0, y0, off + h - .0004)) for p in bolt(b[2] if len(b) > 2 else .0032, boltmat)]
    return parts


def slots(a0, a1, y0, y1, n, gap=.42, slant=0):
    """n parallel louvre openings stacked along y."""
    d = (y1 - y0) / n
    return [[(a0, y0 + d * i + slant), (a1, y0 + d * i), (a1, y0 + d * (i + 1 - gap)), (a0, y0 + d * (i + 1 - gap) + slant)] for i in range(n)]


# ---------------------------------------------------------------- mechanical primitives
def lathe(prof, seg=40, mat='frame', M=None, arc=360):
    """Revolve (radius, y) profile around Y. Repeat a point to force a hard edge."""
    prof = np.array(prof, float)
    full = arc == 360
    a = np.radians(np.linspace(0, arc, seg + 1))
    m = len(prof)
    v = np.stack([np.outer(np.sin(a), prof[:, 0]), np.tile(prof[:, 1], (seg + 1, 1)), np.outer(np.cos(a), prof[:, 0])], 2).reshape(-1, 3)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(prof, axis=0), axis=1))])
    uv = np.stack([np.repeat(a * max(prof[:, 0].max(), 1e-3), m), np.tile(L, seg + 1)], 1)
    f = []
    for i in range(seg):
        for j in range(m - 1):
            p, q, r_, s_ = i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1
            if prof[j, 0] > 1e-6:
                f.append((p, q, r_ if prof[j + 1, 0] > 1e-6 else s_))
            if prof[j + 1, 0] > 1e-6:
                f.append((p, r_, s_))
    P = Part(v, f, mat, uv)
    if np.sum(np.diff(prof[:, 1]) * prof[:-1, 0]) < 0:
        P.f = P.f[:, ::-1]
    return P if M is None else P.xf(M)


def disc(r, h, mat, M=None, ch=.0012, seg=32, y0=0):
    return lathe([(0, y0), (r - ch, y0), (r, y0 + ch), (r, y0 + h - ch), (r - ch, y0 + h), (0, y0 + h)], seg, mat, M)


def ring(ri, ro, h, mat, M=None, ch=.001, seg=40, y0=0):
    p = [(ri, y0 + ch), (ri + ch, y0), (ro - ch, y0), (ro, y0 + ch), (ro, y0 + h - ch), (ro - ch, y0 + h), (ri + ch, y0 + h), (ri, y0 + h - ch), (ri, y0 + ch)]
    P = lathe(p, seg, mat)
    a, b, c = P.v[P.f[:, 0]], P.v[P.f[:, 1]], P.v[P.f[:, 2]]
    if np.sum(np.einsum('ij,ij->i', a, np.cross(b, c))) < 0:
        P.f = P.f[:, ::-1]
    return P if M is None else P.xf(M)


def bolt(r=.0032, mat='frame'):
    """Socket-head screw seated in a washer: a real hex recess, visible in close-up."""
    n = 18
    a = np.radians(np.arange(n) * 20)
    hx = np.radians(np.arange(n) * 20)
    hr = r * .5 / np.cos((hx + R(30)) % R(60) - R(30))
    rows = [(np.full(n, r * 1.35), 0), (np.full(n, r * 1.35), r * .16), (np.full(n, r * 1.02), r * .2), (np.full(n, r), r * .24), (np.full(n, r), r * .55), (np.full(n, r * .86), r * .7), (hr, r * .7), (hr, r * .22)]
    v = np.concatenate([np.stack([np.sin(a) * q, np.full(n, h), np.cos(a) * q], 1) for q, h in rows] + [np.array([[0, r * .22, 0]])])
    f = []
    for j in range(len(rows) - 1):
        for i in range(n):
            p, q = j * n + i, j * n + (i + 1) % n
            f += [(p, q, q + n), (p, q + n, p + n)]
    c = len(v) - 1
    f += [((len(rows) - 1) * n + i, (len(rows) - 1) * n + (i + 1) % n, c) for i in range(n)]
    return [Part(v, f, mat, v[:, [0, 2]])]


def _bm(bm, mat, M=None):
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.verts.index_update()
    v = np.array([x.co[:] for x in bm.verts])
    f = np.array([[x.index for x in t.verts] for t in bm.faces])
    bm.free()
    n = np.abs(v).max(0)
    P = Part(v, f, mat, v[:, [0, 1]] if n[2] < max(n[0], n[1]) else v[:, [2, 1]])
    return P if M is None else P.xf(M)


def rbox(x, y, z, b=.002, mat='frame', M=None, seg=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(x, y, z), verts=bm.verts[:])
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(b, min(x, y, z) * .45), segments=seg, profile=.6, affect='EDGES')
    return _bm(bm, mat, M)


def prism(poly, depth, b=.0015, mat='frame', M=None, corner=0, seg=2, taper=1.0):
    """Extrude a polygon (x, y) along +Z by depth, both rims bevelled."""
    P = np.array(poly, float)
    if area(P) < 0:
        P = P[::-1]
    if corner:
        P = fillet(P, corner)
    bm = bmesh.new()
    c = P.mean(0)
    lo = [bm.verts.new((p[0], p[1], 0)) for p in P]
    hi = [bm.verts.new((*(c + (p - c) * taper), depth)) for p in P]
    n = len(P)
    f0, f1 = bm.faces.new(lo[::-1]), bm.faces.new(hi)
    for i in range(n):
        bm.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i]))
    rim = list(set(f0.edges[:] + f1.edges[:]))
    bmesh.ops.bevel(bm, geom=rim, offset=min(b, depth * .4), segments=seg, profile=.6, affect='EDGES', clamp_overlap=True)
    return _bm(bm, mat, M)


def curve(pts, sp=.006):
    P = np.array(pts, float)
    if len(P) < 3:
        return resample(P, sp, False)
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    return hermite(d, P, np.linspace(0, d[-1], max(4, int(d[-1] / sp))))


def tube(pts, r, mat='wireA', seg=10, sp=.006, rib=None, closed=False):
    """Cable / hose along a smooth path. rib=(pitch, depth) makes corrugated hose or braided sleeve."""
    P = curve(pts, min(sp, rib[0] / 4) if rib else sp)
    if closed:
        P = P[:-1]
    n = len(P)
    t = np.roll(P, -1, 0) - np.roll(P, 1, 0) if closed else np.gradient(P, axis=0)
    t /= np.linalg.norm(t, axis=1)[:, None] + 1e-12
    u = np.cross(t[0], [.3, 1, .2])
    u /= np.linalg.norm(u)
    V, UV = [], []
    a = np.linspace(0, 2 * math.pi, seg, endpoint=False)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    for i in range(n):
        u = u - t[i] * (u @ t[i])
        u /= np.linalg.norm(u) + 1e-12
        w = np.cross(t[i], u)
        q = r if rib is None else r - rib[1] * (.5 + .5 * math.cos(2 * math.pi * L[i] / rib[0]))
        V.append(P[i] + q * (np.outer(np.cos(a), u) + np.outer(np.sin(a), w)))
        UV.append(np.stack([a * r, np.full(seg, L[i])], 1))
    V, UV = np.concatenate(V), np.concatenate(UV)
    f = []
    for i in range(n if closed else n - 1):
        for j in range(seg):
            p, q = i * seg + j, i * seg + (j + 1) % seg
            p2, q2 = (p + seg) % (n * seg), (q + seg) % (n * seg)
            f += [(p, q, q2), (p, q2, p2)]
    if not closed:
        f += [(0, j + 1, j) for j in range(1, seg - 1)] + [((n - 1) * seg, (n - 1) * seg + j, (n - 1) * seg + j + 1) for j in range(1, seg - 1)]
    return Part(V, f, mat, UV)


def piston(p0, p1, r=.008, ext=.45, body='frame', rod='chrome', cap='accent'):
    """Hydraulic actuator between two clevis pins."""
    L = (Vector(p1) - Vector(p0)).length
    M = aim(p0, p1)
    b = L * (1 - ext)
    o = [lathe([(0, 0), (r * .8, .001), (r * .8, r * .7), (r, r * .9), (r, b - r * .9), (r * 1.18, b - r * .8), (r * 1.18, b - r * .15), (r * .9, b), (0, b)], 20, body, M),
         ring(r * .98, r * 1.14, r * .5, cap, M @ T(0, r * 1.4), .0005, 20), ring(r * .98, r * 1.1, r * .3, 'rubber', M @ T(0, b - r * 1.7), .0004, 20),
         lathe([(r * .5, b - .002), (r * .5, L - r * .5), (r * .62, L - r * .5), (r * .62, L), (0, L)], 16, rod, M)]
    for y in (0, L):
        o += [disc(r * .95, r * 1.5, cap, M @ T(-r * .75, y, 0, rz=-90), .0006, 18), disc(r * .45, r * 1.9, 'chrome', M @ T(-r * .95, y, 0, rz=-90), .0004, 12)]
    o += [tube([M @ Vector((r * .9, b * .3, 0)), M @ Vector((r * 2.2, b * .45, r * .5)), M @ Vector((r * 1.1, b * .8, 0))], r * .2, 'wireB', 7)]
    return o


def sweep(path, sect, mat, cap=True):
    """Loft a 2D section (n,2) scaled by sect(t)->(w,h) along a path in the YZ plane; +x is width, +y is the path normal."""
    P = curve(path, .007)
    n = len(P)
    t = np.gradient(P, axis=0)
    t /= np.linalg.norm(t, axis=1)[:, None]
    V, UV = [], []
    for i in range(n):
        q = sect(i / (n - 1))
        N = np.cross([1, 0, 0], t[i])
        V.append(P[i] + np.outer(q[:, 0], [1, 0, 0]) + np.outer(q[:, 1], N))
        UV.append(np.stack([q[:, 0], np.full(len(q), i * .007)], 1))
    m = len(V[0])
    f = []
    for i in range(n - 1):
        for j in range(m):
            p, q = i * m + j, i * m + (j + 1) % m
            f += [(p, q, q + m), (p, q + m, p + m)]
    if cap:
        f += [(0, j + 1, j) for j in range(1, m - 1)] + [((n - 1) * m, (n - 1) * m + j, (n - 1) * m + j + 1) for j in range(1, m - 1)]
    P2 = Part(np.concatenate(V), f, mat, np.concatenate(UV))
    a, b, c = P2.v[P2.f[:, 0]], P2.v[P2.f[:, 1]], P2.v[P2.f[:, 2]]
    if np.sum(np.einsum('ij,ij->i', a - P2.v.mean(0), np.cross(b - a, c - a))) < 0:
        P2.f = P2.f[:, ::-1]
    return P2


def bellows(S, a0, a1, y0, y1, n, off=-.012, amp=.004, mat='rubber', seg=48):
    """Corrugated flexible sleeve following a guide surface."""
    m = n * 8
    ys = np.linspace(y0, y1, m + 1)
    A = np.linspace(a0, a1, seg + 1)
    V = np.concatenate([S.pn(A, np.full(seg + 1, y), off + amp * math.cos(i / 8 * 2 * math.pi))[0] for i, y in enumerate(ys)])
    f = []
    for i in range(m):
        for j in range(seg):
            p = i * (seg + 1) + j
            q = p + seg + 1
            f += [(p, p + 1, q + 1), (p, q + 1, q)]
    P = Part(V, f, mat, np.stack([np.tile(A * .001, m + 1), np.repeat(ys, seg + 1)], 1))
    c = P.v.mean(0)
    a, b, d = P.v[P.f[:, 0]], P.v[P.f[:, 1]], P.v[P.f[:, 2]]
    n_ = np.cross(b - a, d - a)
    r_ = a - c
    r_[:, 1] = 0
    if np.sum(n_ * r_) < 0:
        P.f = P.f[:, ::-1]
    return P


def volume(p):
    if p.vol is not None:
        return p.vol
    a, b, c = p.v[p.f[:, 0]], p.v[p.f[:, 1]], p.v[p.f[:, 2]]
    return abs(np.einsum('ij,ij->i', a, np.cross(b, c)).sum() / 6)


# ---------------------------------------------------------------- bodies
A = lambda *p: np.array(p, float)


def cone(p0, r0, p1, r1, sx=1, sz=1, n=28):
    """Closed rounded cone from p0 to p1; sx/sz flatten its section."""
    p0, p1 = A(*p0), A(*p1)
    L = np.linalg.norm(p1 - p0)
    pr = [(r0 * math.cos(t), r0 * math.sin(t)) for t in np.linspace(-math.pi / 2, 0, 7)] + [(r1 * math.cos(t), L + r1 * math.sin(t)) for t in np.linspace(0, math.pi / 2, 7)]
    M = np.array(aim(p0, p1))
    V = [M[:3, :3] @ A(r * math.cos(a) * sx, y, r * math.sin(a) * sz) + M[:3, 3] for r, y in pr for a in np.linspace(0, 2 * math.pi, n, endpoint=False)]
    F = []
    for i in range(len(pr) - 1):
        for j in range(n):
            a, b, c, d = i * n + j, i * n + (j + 1) % n, (i + 1) * n + j, (i + 1) * n + (j + 1) % n
            F += [(a, c, b), (b, c, d)]
    return Part(V, F, 'knit')


def closed(L, y0, y1, k=36, n=64):
    a, y = np.linspace(0, 360, n, endpoint=False), np.linspace(y0, y1, k)
    V = np.concatenate([L.pn(a, np.full(n, t))[0] for t in y] + [[[0, y0, 0]], [[0, y1, 0]]])
    F = [q for i in range(k - 1) for j in range(n) for q in ((i * n + j, i * n + (j + 1) % n, (i + 1) * n + j), (i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j))]
    F += [(k * n, (j + 1) % n, j) for j in range(n)] + [(k * n + 1, (k - 1) * n + j, (k - 1) * n + (j + 1) % n) for j in range(n)]
    return Part(V, F, 'knit')


def fuse(parts, voxel, tris, smooth, mat='knit'):
    """Melts overlapping closed parts into one smooth skin of about `tris` triangles."""
    me = bpy.data.meshes.new('b')
    n, V, F = 0, [], []
    for p in parts:
        V.append(p.v), F.append(p.f + n)
        n += len(p.v)
    me.from_pydata(np.concatenate(V).tolist(), [], np.concatenate(F).tolist())
    o = bpy.data.objects.new('b', me)
    bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    m = o.modifiers.new('r', 'REMESH')
    m.mode, m.voxel_size = 'VOXEL', voxel
    m = o.modifiers.new('s', 'SMOOTH')
    m.factor, m.iterations = .5, smooth
    m = o.modifiers.new('d', 'DECIMATE')
    m.ratio = 1
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    m.ratio = min(1, tris / max(1, sum(len(p.vertices) - 2 for p in ev.polygons)))
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    ev.calc_loop_triangles()
    v = np.array([q.co[:] for q in ev.vertices])
    f = np.array([t.vertices[:] for t in ev.loop_triangles])
    bpy.data.objects.remove(o)
    uv = np.stack([np.arctan2(v[:, 0], v[:, 2]) * .12, v[:, 1]], 1)
    return Part(v, f, mat, uv)
