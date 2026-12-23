"""Shared by cars.py and people.py: spline skins, clean cuts, level-of-detail helpers and the compact binary the city loads.
File: u32 header length, JSON header, then one block of typed arrays per mesh. Units: metres, Y up, nose / face towards +Z."""
import json, os, struct
import bpy, bmesh
import numpy as np
from mathutils.bvhtree import BVHTree
from kit import *

# colour, roughness, metalness, emission 0..1, flag (see the kit shader in src/world/city/mats.ts)
MAT = dict(
    paint=(0xffffff, .30, .22, 0, 1), gap=(0x050607, .95, 0, 0, 0), under=(0x0c0d0e, .92, 0, 0, 0), trim=(0x131517, .50, 0, 0, 0), gloss=(0x0a0b0c, .10, 0, 0, 0), rubber=(0x101112, .88, 0, 0, 0),
    chrome=(0xc4c9cd, .16, 1, 0, 0), alloy=(0x9ba1a5, .30, .85, 0, 0), steel=(0x6d7276, .42, .9, 0, 0), housing=(0x3a3e42, .25, .8, 0, 0), plate=(0xd8d8d2, .5, 0, 0, 0), white=(0xd9dad6, .55, .05, 0, 0), silver=(0x8b9093, .45, .5, 0, 0),
    glass=(0x11171a, .05, 0, 0, 8), clear=(0x20262a, .04, 0, 0, 17), mirror=(0x7d8a92, .03, 1, 0, 0), cabin=(0x1a1b1d, .80, 0, 0, 0), seat=(0x2b2825, .88, 0, 0, 0), seatb=(0x23404a, .90, 0, 0, 0), pole=(0xd9a531, .35, .2, 0, 0),
    head=(0xfff0d8, .12, 0, .75, 5), tail=(0xc01208, .16, 0, .35, 6), red=(0x7a0c08, .20, 0, 0, 0), amberL=(0xffa21a, .25, 0, .6, 15), amberR=(0xffa21a, .25, 0, .6, 16), sign=(0xfff1c8, .4, 0, .3, 2), dest=(0xffb84a, .4, 0, .35, 2), strip=(0xfff3de, .5, 0, .16, 2),
    skin=(0xffffff, .55, 0, 0, 20), top=(0xffffff, .85, 0, 0, 21), leg=(0xffffff, .85, 0, 0, 22), hair=(0xffffff, .62, 0, 0, 23), inner=(0xffffff, .80, 0, 0, 24), shoe=(0xffffff, .50, 0, 0, 25), bag=(0xffffff, .60, 0, 0, 26), eye=(0xa8a29a, .35, 0, 0, 0), iris=(0x140d09, .30, 0, 0, 0), lip=(0xf0d0c8, .45, 0, 0, 20), brow=(0xffffff, .8, 0, 0, 23), metal=(0xb0a890, .3, .9, 0, 0))
GLASS = ('glass', 'clear')


def basis(k, t):
    """Weights of k control points for a clamped uniform cubic B-spline, t in 0..1."""
    idx = np.clip(np.arange(-2, k + 2), 0, k - 1)
    s = np.asarray(t, float) * (k + 1)
    i = np.minimum(s.astype(int), k)
    u = s - i
    w = np.stack([(1 - u)**3, 3 * u**3 - 6 * u**2 + 4, -3 * u**3 + 3 * u**2 + 3 * u + 1, u**3], 1) / 6
    B = np.zeros((len(s), k))
    for j in range(4):
        np.add.at(B, (np.arange(len(s)), idx[i + j]), w[:, j])
    return B


def skin(C, nu, nv, mat):
    """Closed smooth solid from a net of half sections C[row][point] = (x, y, z); points run from the lower or front centre line to the upper or rear one, the first and last rows are single points."""
    C = np.asarray(C, float)
    tu, tv = (np.linspace(0, 1, n) if np.isscalar(n) else np.asarray(n) for n in (nu, nv))  # a list picks its own rows
    P = np.einsum('ai,ijk,bj->abk', basis(len(C), tu), C, basis(C.shape[1], tv))
    P[:, 0, 0] = P[:, -1, 0] = 0
    ring = np.concatenate([P, (P * [-1, 1, 1])[:, -2:0:-1]], 1)[1:-1]
    n, m = ring.shape[:2]
    V = np.concatenate([ring.reshape(-1, 3), [P[0, 0], P[-1, 0]]])
    i, j = np.meshgrid(np.arange(n - 1), np.arange(m), indexing='ij')
    a, b, c, d = i * m + j, i * m + (j + 1) % m, (i + 1) * m + j, (i + 1) * m + (j + 1) % m
    F = np.concatenate([np.stack([a, b, c], -1).reshape(-1, 3), np.stack([b, d, c], -1).reshape(-1, 3)])
    j = np.arange(m)
    F = np.concatenate([F, np.stack([np.full(m, n * m), (j + 1) % m, j], 1), np.stack([np.full(m, n * m + 1), (n - 1) * m + j, (n - 1) * m + (j + 1) % m], 1)])
    return outward(Part(V, F, mat))


def outward(p):
    """Turns a closed solid right side out (kit.volume has no sign)."""
    a, b, c = p.v[p.f[:, 0]], p.v[p.f[:, 1]], p.v[p.f[:, 2]]
    if np.einsum('ij,ij->', a, np.cross(b, c)) < 0:
        p.f = p.f[:, ::-1]
    return p


def obj(parts, name='o'):
    me = bpy.data.meshes.new(name)
    V, F, M, used, n = [], [], [], [], 0
    for p in parts:
        if p.mat not in used:
            used.append(p.mat)
        V.append(p.v), F.append(p.f + n), M.append(np.full(len(p.f), used.index(p.mat)))
        n += len(p.v)
    me.from_pydata(np.concatenate(V).tolist(), [], np.concatenate(F).tolist())
    for m in used:
        me.materials.append(bpy.data.materials.get(m) or bpy.data.materials.new(m))
    me.polygons.foreach_set('material_index', np.concatenate(M).astype(np.int32))
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def parts_of(o):
    """Mesh of an object with modifiers applied, one Part per material."""
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    me.calc_loop_triangles()
    v = np.array([q.co[:] for q in me.vertices]).reshape(-1, 3)
    f = np.array([t.vertices[:] for t in me.loop_triangles], int).reshape(-1, 3)
    m = np.array([t.material_index for t in me.loop_triangles], int)
    names = [s.material.name if s.material else 'gap' for s in o.material_slots] or ['gap']
    ev.to_mesh_clear()
    return [Part(v, f[m == i], n) for i, n in enumerate(names) if (m == i).any()]


def cut(part, tools):
    """part minus every tool (closed solids); the fresh faces keep the tool's material."""
    a = obj([part], 'cut')
    made = [a]
    for t in tools:
        w, inv = np.unique(np.round(t.v, 6), axis=0, return_inverse=True)
        t = outward(Part(w, inv.reshape(-1)[t.f], t.mat))
        t.f = t.f[(t.f[:, 0] != t.f[:, 1]) & (t.f[:, 1] != t.f[:, 2]) & (t.f[:, 0] != t.f[:, 2])]
        e = np.sort(np.concatenate([t.f[:, [0, 1]], t.f[:, [1, 2]], t.f[:, [2, 0]]]), 1)
        assert (np.unique(e, axis=0, return_counts=True)[1] == 2).all(), f'open tool {t.mat} {t.v.min(0).round(2)} {t.v.max(0).round(2)}'
        b = obj([t], 'tool')
        made.append(b)
        for s in b.material_slots:
            if s.material.name not in [q.name for q in a.data.materials]:
                a.data.materials.append(s.material)
        m = a.modifiers.new('b', 'BOOLEAN')
        m.operation, m.object, m.solver, m.material_mode = 'DIFFERENCE', b, 'MANIFOLD', 'TRANSFER'
    r = parts_of(a)
    for o in made:
        bpy.data.meshes.remove(o.data)
    return r


def extrude(poly, d0, d1, ax, mat, corner=0.0):
    """Prism over a polygon. ax 'x': polygon in (z, y); 'z': in (x, y); 'y': in (x, z)."""
    P = np.asarray(poly, float)
    if corner:
        P = P[::-1] if area(P) < 0 else P
        P = resample(fillet(P, [corner] * len(P)), .02) if corner > .03 else fillet(P, [corner] * len(P))
    P = P[::-1] if area(P) < 0 else P
    n = len(P)
    tri = np.array(geometry.tessellate_polygon([[Vector((*p, 0)) for p in P]]))
    q = P[tri]
    s = (q[:, 1, 0] - q[:, 0, 0]) * (q[:, 2, 1] - q[:, 0, 1]) - (q[:, 1, 1] - q[:, 0, 1]) * (q[:, 2, 0] - q[:, 0, 0])
    tri = np.where((s < 0)[:, None], tri[:, ::-1], tri)
    j = np.arange(n)
    k = (j + 1) % n
    F = np.concatenate([tri[:, ::-1], tri + n, np.stack([j, k, k + n], 1), np.stack([j, k + n, j + n], 1)])
    V = np.concatenate([np.column_stack([P, np.full(n, d)]) for d in (d0, d1)])
    V = V[:, dict(x=[2, 1, 0], z=[0, 1, 2], y=[0, 2, 1])[ax]]
    return outward(Part(V, F, mat))


def ribbon(line, w):
    """Polygon of constant width around an open line."""
    L = np.asarray(line, float)
    e = np.diff(L, axis=0)
    e /= np.linalg.norm(e, axis=1)[:, None]
    n = np.stack([-e[:, 1], e[:, 0]], 1)
    m = np.concatenate([n[:1], n[:-1] + n[1:], n[-1:]])
    m /= np.linalg.norm(m, axis=1)[:, None]
    m /= np.concatenate([[1], np.maximum(.5, (m[1:-1] * n[1:]).sum(1)), [1]])[:, None]
    return np.concatenate([L + m * w / 2, (L - m * w / 2)[::-1]])


class Proj:
    """Guide surface for kit.plate: looks at a finished solid along one direction. First coordinate in centimetres sideways, second = metres up."""

    def __init__(s, part, yaw=0, pitch=0):
        s.t = BVHTree.FromPolygons(part.v.tolist(), part.f.tolist())
        n = np.zeros_like(part.v)
        a, b, c = part.v[part.f[:, 0]], part.v[part.f[:, 1]], part.v[part.f[:, 2]]
        fn = np.cross(b - a, c - a)
        for k in range(3):
            np.add.at(n, part.f[:, k], fn)
        s.p, s.n = part, n / (np.linalg.norm(n, axis=1)[:, None] + 1e-12)
        M = np.array((Matrix.Rotation(R(yaw), 3, 'Y') @ Matrix.Rotation(-R(pitch), 3, 'X')))
        s.u, s.w, s.d = M @ [1, 0, 0], M @ [0, 1, 0], M @ [0, 0, 1]

    def pn(s, a, y, off=0.0):
        a, y = np.atleast_1d(np.asarray(a, float)), np.atleast_1d(np.asarray(y, float))
        Q, N = np.zeros((len(a), 3)), np.zeros((len(a), 3))
        for i in range(len(a)):
            o = s.u * a[i] * .01 + s.w * y[i]
            h, _, f, _ = s.t.ray_cast(Vector(o + s.d * 20), Vector(-s.d))
            if h is None:
                h, _, f, _ = s.t.find_nearest(Vector(o + s.d * 1.5))
            Q[i], N[i] = h, s.smooth(np.array(h), f)
        return Q + N * np.reshape(off, (-1, 1)), N

    def smooth(s, h, f):
        i = s.p.f[f]
        A, B, C = s.p.v[i]
        t = np.linalg.lstsq(np.stack([A - C, B - C], 1), h - C, rcond=None)[0]
        n = t[0] * s.n[i[0]] + t[1] * s.n[i[1]] + (1 - t[0] - t[1]) * s.n[i[2]]
        return n / (np.linalg.norm(n) + 1e-12)

    def at(s, a, y, off=0.0):
        p, n = s.pn(a, y, off)
        N, U_ = Vector(n[0]), Vector(s.u)
        Z = U_.cross(N).normalized()
        m = Matrix((N.cross(Z), N, Z)).transposed().to_4x4()
        m.translation = Vector(p[0])
        return m


def chip(S, outline, th=.006, off=.0, bevel=.002, corner=.004, mat='trim', grid=.05):
    """Thin panel laid on a surface like kit.plate, but with a single chamfer: a tenth of the triangles."""
    k = .01
    P = np.array([o[:2] for o in outline], float) * [k, 1]
    if area(P) < 0:
        P = P[::-1]
    if corner:
        P = fillet(P, [corner] * len(P))
        P = P[np.linalg.norm(P - np.roll(P, 1, 0), axis=1) > min(corner * .45, grid * .3)]  # a round corner keeps two or three points
    n = [max(1, int(np.ceil(d / grid))) for d in np.linalg.norm(np.roll(P, -1, 0) - P, axis=1)]
    P = np.concatenate([P[i] + (P[(i + 1) % len(P)] - P[i]) * np.linspace(0, 1, m + 1)[:-1, None] for i, m in enumerate(n)])
    q = inset(P, min(bevel, .3 * np.sqrt(abs(area(P)))))
    lo, hi = q.min(0), q.max(0)
    gx, gy = np.meshgrid(np.arange(lo[0] + grid / 2, hi[0], grid), np.arange(lo[1] + grid / 2, hi[1], grid))
    g = np.stack([gx.ravel(), gy.ravel()], 1)
    g = g[inside(q, g) & (dist(q, g) > grid * .4)] if len(g) else g
    m = len(P)
    vo, _, fo, ov, _, _ = geometry.delaunay_2d_cdt([Vector(x) for x in np.concatenate([q, g])], [(i, (i + 1) % m) for i in range(m)], [], 1, 1e-7, True)
    vo = np.array([(x[0], x[1]) for x in vo])
    f = np.array([x for x in fo if len(x) == 3], int)
    e = vo[f]
    f = np.where(((e[:, 1, 0] - e[:, 0, 0]) * (e[:, 2, 1] - e[:, 0, 1]) - (e[:, 1, 1] - e[:, 0, 1]) * (e[:, 2, 0] - e[:, 0, 0]) < 0)[:, None], f[:, ::-1], f)
    rim = np.empty(m, int)
    for i, o in enumerate(ov):
        for x in o:
            if x < m:
                rim[x] = i
    a = S.pn(vo[:, 0] / k, vo[:, 1], off + th)[0]
    b = S.pn(P[:, 0] / k, P[:, 1], off + th - bevel)[0]
    c = S.pn(P[:, 0] / k, P[:, 1], off - .002)[0]
    j, n = np.arange(m), len(vo)
    k2 = (j + 1) % m
    F = [f] + [np.stack(x, 1) for x in ((n + j, n + k2, rim[k2]), (n + j, rim[k2], rim[j]), (n + m + j, n + m + k2, n + k2), (n + m + j, n + k2, n + j))]
    return [Part(np.concatenate([a, b, c]), np.concatenate(F), mat)]


def corner_normals(parts, guide=None, soft=36):
    """Flat triangle soup with corner normals; paint follows the uncut guide surfaces, so cuts leave no dents in the reflections."""
    V, N, M = [], [], []
    for p in parts:
        w, inv = np.unique(np.round(p.v, 5), axis=0, return_inverse=True)
        f = inv.reshape(-1)[p.f]
        f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
        if not len(f):
            continue
        a, b, c = w[f[:, 0]], w[f[:, 1]], w[f[:, 2]]
        fn = np.cross(b - a, c - a)
        ar = np.linalg.norm(fn, axis=1)
        f, fn, ar = f[ar > 1e-10], fn[ar > 1e-10], ar[ar > 1e-10]
        un = fn / ar[:, None]
        # corner normal: area-weighted mean of the faces round the vertex that turn less than `soft` degrees away
        order = np.argsort(f.ravel(), kind='stable')
        vid, face = f.ravel()[order], np.repeat(np.arange(len(f)), 3)[order]
        st = np.searchsorted(vid, np.arange(len(w) + 1))
        cs = math.cos(R(soft))
        nn = np.zeros((len(f), 3, 3))
        for vi in range(len(w)):
            fs = face[st[vi]:st[vi + 1]]
            if len(fs):
                k = un[fs] @ un[fs].T > cs
                m = k @ fn[fs]
                m /= np.linalg.norm(m, axis=1)[:, None] + 1e-12
                for q, r in zip(fs, m):
                    nn[q, f[q] == vi] = r
        if guide and p.mat in ('paint', 'skin', 'top', 'leg', 'hair', 'inner', 'shoe', 'bag'):
            P = w[f]
            for i in range(len(f)):
                for j in range(3):
                    best = None
                    for g in guide:
                        h, _, q, d = g.t.find_nearest(Vector(P[i, j]), .02)
                        if h is not None and (best is None or d < best[0]):
                            best = (d, g, np.array(h), q)
                    if best and best[0] < .004:
                        n = best[1].smooth(best[2], best[3])
                        if n @ un[i] > .75:
                            nn[i, j] = n
        V.append(w[f].reshape(-1, 3)), N.append(nn.reshape(-1, 3)), M.append(np.full(len(f) * 3, list(MAT).index(p.mat)))
    return np.concatenate(V), np.concatenate(N), np.concatenate(M)


def ao(meshes, dist=.5, samples=12, floor=True):
    """Ambient occlusion per corner for a list of (V, N, M) soups, all in one Cycles run."""
    sc = bpy.context.scene
    sc.render.engine, sc.cycles.samples, sc.cycles.device = 'CYCLES', int(os.environ.get('AO', samples)), 'CPU'
    sc.world = sc.world or bpy.data.worlds.new('w')
    sc.world.light_settings.distance = dist
    os_ = []
    for i, (V, N, M) in enumerate(meshes):
        me = bpy.data.meshes.new('ao')
        me.from_pydata(V.tolist(), [], np.arange(len(V)).reshape(-1, 3).tolist())
        me.color_attributes.active_color = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
        me.normals_split_custom_set_from_vertices(N.tolist())
        o = bpy.data.objects.new('ao', me)
        o.location = (i * 40, 0, 0)
        sc.collection.objects.link(o)
        os_.append(o)
        if floor:
            q = obj([Part([(-6, 0, -9), (6, 0, -9), (6, 0, 9), (-6, 0, 9)], [(0, 2, 1), (0, 3, 2)], 'gap')], 'floor')
            q.location = (i * 40, 0, 0)
    bpy.ops.object.select_all(action='DESELECT')
    for o in os_:
        o.select_set(True)
    bpy.context.view_layer.objects.active = os_[0]
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    r = []
    for o in os_:
        x = np.empty(len(o.data.vertices) * 4, np.float32)
        o.data.color_attributes['Color'].data.foreach_get('color', x)
        r.append(x.reshape(-1, 4)[:, 0])
    for o in list(sc.objects):
        if o.name.startswith(('ao', 'floor')):
            bpy.data.objects.remove(o)
    return r


def ao_big(jobs, small, **k):
    """ao() for soups split by a mask: only the large shapes are baked, small pieces lying on them take the value beneath, so they leave no dark triangles around themselves."""
    big = ao([(V[~m], N[~m], M[~m]) for (V, N, M), m in zip(jobs, small)], **k)
    res = []
    for (V, N, M), m, a in zip(jobs, small, big):
        r = np.empty(len(V), np.float32)
        r[~m] = a
        if m.any():
            v = V[~m]
            t = BVHTree.FromPolygons(v.tolist(), np.arange(len(v)).reshape(-1, 3).tolist())
            w, inv = np.unique(np.round(V[m], 4), axis=0, return_inverse=True)
            q = [t.find_nearest(Vector(p))[2] for p in w]
            r[m] = np.maximum(a.reshape(-1, 3)[q].max(1), .35)[inv.reshape(-1)]
        res.append(r)
    return res


def pack(V, N, M, A, extra=None):
    """Indexed, quantised mesh. Occlusion darkens the colour itself, so the shader needs nothing extra; lamps are left alone."""
    T_ = np.array([[c >> 16, c >> 8 & 255, c & 255, r * 255, m * 255, e * 255, f] for c, r, m, e, f in MAT.values()])[M]
    A = np.where((T_[:, 4] > 150) & (T_[:, 6] == 0), .45 + .55 * A, A)  # bare metal lives from reflections, not from sky light
    k = np.where(T_[:, 5] > 0, 1, np.clip(A, .06, 1)**(1 / 2.2))[:, None]
    col = np.column_stack([T_[:, :3] * k, np.full(len(V), 255)]).round().astype(np.uint8)
    nor = np.column_stack([N * 127, np.zeros(len(V))]).round().astype(np.int8)
    a = T_[:, 3:].round().astype(np.uint8)
    ex = np.zeros((len(V), 2), np.int16) if extra is None else extra
    pos = np.round(V, 4).astype(np.float32)
    raw = np.concatenate([pos.view(np.uint8).reshape(len(V), -1), nor.view(np.uint8), col & 0xfc, a, ex.view(np.uint8).reshape(len(V), -1)], 1)
    _, i, inv = np.unique(raw, axis=0, return_index=True, return_inverse=True)
    f = inv.reshape(-1, 3)
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
    return dict(position=pos[i], normal=nor[i], aCol=col[i], aA=a[i], aX=ex[i], index=f.astype(np.uint32).ravel())


def save(path, meshes, info=None):
    head, blobs, at = {}, [], 0
    for k, m in meshes.items():
        head[k] = {}
        for n, x in m.items():
            b = x.tobytes()
            b += b'\0' * (-len(b) % 4)
            head[k][n] = [at, int(x.size), x.dtype.name, int(x.shape[1]) if x.ndim > 1 else 1]
            blobs.append(b)
            at += len(b)
    h = json.dumps(dict(meshes=head, info=info or {}), separators=(',', ':')).encode()
    h += b' ' * (-len(h) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<I', len(h)) + h + b''.join(blobs))
    print('SAVED', os.path.basename(path), round((4 + len(h) + at) / 1e6, 2), 'MB', {k: len(m['index']) // 3 for k, m in meshes.items()})
