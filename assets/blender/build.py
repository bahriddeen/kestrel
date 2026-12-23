"""Blender entry point: blender -b -P build.py -- <out dir> [only ids...]
Builds every component, bakes ambient occlusion (own + assembled) and edge wear to vertex colours, exports GLB + JSON manifest."""
import sys, os, json, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from kit import *
import armor
from armor import COMPS, J, W

out = sys.argv[sys.argv.index('--') + 1]
t0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
DENS = dict(shade=4500, ceramic=3200, visor=2500, primary=4500, secondary=3100, accent=8300, copper=8900, frame=4450, titan=4430, carbon=1600, rubber=1150, chrome=7800, wireA=5200, wireB=5200, glow=2600, eyes=2500, nozzle=8200, jet=0, pad=240, led=1200, glass=3980, coreglass=2650, lens=2600, heat=6000, board=1900)
FILL = .62  # panels are sandwich structures, not solid billets
mats = {m: bpy.data.materials.new(m) for m in DENS}
SIDED = ('chest', 'eye', 'sensor_pod', 'underbust', 'ribs', 'back_upper', 'collar', 'flank', 'glute', 'tasset', 'back_thruster')
objs, man = [], []
for c in COMPS:
    V, F, UV, MI = [], [], [], []
    used = []
    n = 0
    mass = 0
    for p in c['parts']:
        if p.mat not in used:
            used.append(p.mat)
        V.append(p.v), F.append(p.f + n), UV.append(p.uv), MI.append(np.full(len(p.f), used.index(p.mat)))
        n += len(p.v)
        mass += volume(p) * DENS[p.mat] * (FILL if p.mat in ('primary', 'secondary', 'ceramic', 'shade', 'frame', 'titan', 'chrome', 'accent') else 1)
    V, F, UV, MI = np.concatenate(V), np.concatenate(F), np.concatenate(UV), np.concatenate(MI)
    a, b, d = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    ok = (np.linalg.norm(np.cross(b - a, d - a), axis=1) > 1e-11)
    F, MI = F[ok], MI[ok]
    me = bpy.data.meshes.new(c['id'])
    me.from_pydata(V.tolist(), [], F.tolist())
    me.validate()
    for m in used:
        me.materials.append(mats[m])
    if len(me.polygons) == len(MI):
        me.polygons.foreach_set('material_index', MI.astype(np.int32))
    uvl = me.uv_layers.new(name='UVMap')
    li = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get('vertex_index', li)
    uvl.data.foreach_set('uv', UV[li].astype(np.float32).ravel())
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    me.set_sharp_from_angle(angle=R(36))
    # edge wear: mean convexity of the one-ring
    nr = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('normal', nr)
    nr = nr.reshape(-1, 3)
    e = np.empty(len(me.edges) * 2, np.int32)
    me.edges.foreach_get('vertices', e)
    e = e.reshape(-1, 2)
    d = V[e[:, 1]] - V[e[:, 0]]
    d /= np.linalg.norm(d, axis=1)[:, None] + 1e-9
    acc, cnt = np.zeros(len(V)), np.zeros(len(V)) + 1e-6
    np.add.at(acc, e[:, 0], -np.einsum('ij,ij->i', d, nr[e[:, 0]])), np.add.at(acc, e[:, 1], np.einsum('ij,ij->i', d, nr[e[:, 1]]))
    np.add.at(cnt, e[:, 0], 1), np.add.at(cnt, e[:, 1], 1)
    edge = np.clip(acc / cnt * 3.2, 0, 1)
    ob = bpy.data.objects.new(c['id'], me)
    sc.collection.objects.link(ob)
    objs.append((ob, c, edge))
    man.append({k: c[k] for k in ('id', 'label', 'joint', 'layer', 'ex', 'seq', 'fn', 'links', 'hinge', 'group', 'power')} | dict(mass=round(mass, 3), mats=used, tris=int(len(F)), sided=bool(abs(W[c['joint']][0]) > 1e-4 or c['id'] in SIDED), center=[round(float(x), 4) for x in (V.min(0) + V.max(0)) / 2], size=[round(float(x), 4) for x in V.max(0) - V.min(0)]))
print('BUILT', len(COMPS), 'components', sum(m['tris'] for m in man), 'tris', round(time.time() - t0, 1), 's')

# ---- ambient occlusion with Cycles (Embree/Metal): once with parts spread apart, once assembled (with a mirrored half as occluder)
sc.render.engine = 'CYCLES'
sc.cycles.samples = int(os.environ.get("AO", 24))  # AO=6 for quick drafts
sc.cycles.device = 'CPU'
sc.world = bpy.data.worlds.new('w')


def bake(dist):
    sc.world.light_settings.distance = dist
    for o, _, _ in objs:
        at = o.data.color_attributes.get('bake') or o.data.color_attributes.new('bake', 'FLOAT_COLOR', 'POINT')
        o.data.color_attributes.active_color = at
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0][0]
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    r = []
    for o, _, _ in objs:
        x = np.empty(len(o.data.vertices) * 4, np.float32)
        o.data.color_attributes['bake'].data.foreach_get('color', x)
        r.append(x.reshape(-1, 4)[:, 0])
    return r


for i, (o, c, _) in enumerate(objs):
    o.location = (i % 12 * 3, 0, i // 12 * 3)
ao1 = bake(.06)
occ = []
for o, c, _ in objs:
    o.location = W[c['joint']]
    if abs(W[c['joint']][0]) > 1e-4 or c['id'] in SIDED:
        m = bpy.data.objects.new('occ', o.data.copy())
        m.location = (-o.location[0], o.location[1], o.location[2])
        m.scale = (-1, 1, 1)
        sc.collection.objects.link(m)
        occ.append(m)
ao2 = bake(.10)
for m in occ:
    bpy.data.objects.remove(m)
for i, (o, c, edge) in enumerate(objs):
    o.data.color_attributes.remove(o.data.color_attributes['bake'])
    col = o.data.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    k = np.stack([ao1[i], edge, np.minimum(ao1[i], ao2[i]), np.ones(len(edge))], 1).astype(np.float32)
    col.data.foreach_set('color', k.ravel())
    o.data.color_attributes.active_color = col
    o.location = (0, 0, 0)
print('AO', round(time.time() - t0, 1), 's')
os.makedirs(out, exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'kestrel.glb'), export_format='GLB', export_yup=False, export_apply=False, export_materials='EXPORT', export_vertex_color='NAME', export_vertex_color_name='Color', export_all_vertex_colors=False, export_normals=True, export_tangents=False, export_animations=False)
json.dump(dict(joints={k: dict(parent=v[0], pos=[round(float(x), 5) for x in W[k]]) for k, v in J.items()}, components=man, mass=round(sum(m['mass'] for m in man), 2)), open(os.path.join(out, 'kestrel.json'), 'w'), indent=0)
print('DONE', round(time.time() - t0, 1), 's')
