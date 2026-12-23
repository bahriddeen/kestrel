"""Pilot: a hooded technical undersuit on the armour's own joints. blender -b -P pilot.py -- <out dir>"""
import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from kit import *
from armor import J, W, FN, FL

out = sys.argv[sys.argv.index('--') + 1]
t0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


TB = Loft([(.93, 0, -.01, .120, .080, .095), (1.0, 0, -.01, .140, .088, .108), (1.08, 0, -.008, .132, .086, .094), (1.18, 0, -.006, .118, .084, .082), (1.28, 0, -.006, .128, .094, .088), (1.38, 0, -.008, .148, .110, .100), (1.46, 0, -.010, .160, .112, .108), (1.53, 0, -.014, .150, .084, .104), (1.575, 0, -.018, .098, .062, .084), (1.62, 0, -.016, .060, .056, .066), (1.70, 0, -.010, .055, .056, .060), (1.76, 0, 0, .055, .058, .060)], 2.2,
          [(34, 1.45, 24, .05, .010), (-34, 1.45, 24, .05, .010), (156, 1.47, 24, .07, .010), (-156, 1.47, 24, .07, .010), (150, 1.0, 30, .06, .012), (-150, 1.0, 30, .06, .012)])
HB = Loft([(1.700, 0, .040, .020, .030, .025), (1.722, 0, .024, .050, .062, .055), (1.76, 0, .008, .066, .080, .078), (1.81, 0, .002, .073, .089, .092), (1.86, 0, 0, .073, .087, .096), (1.90, 0, -.006, .063, .072, .086), (1.93, 0, -.012, .042, .046, .058), (1.943, 0, -.014, .012, .013, .016)], 2.15)
x, y, z = W['upperarm']
kx = W['thigh'][0]
side = [cone((.034, 1.625, -.024), .040, (.150, 1.535, -.022), .050), cone((.03, 1.665, -.016), .044, (.03, 1.60, -.018), .052), cone((.160, 1.505, -.016), .064, (x - .022, 1.500, z), .052), cone((x - .006, 1.49, z), .049, (x, 1.235, z), .037), cone((x + .002, 1.40, z + .004), .046, (x, 1.33, z), .041), cone((x, 1.232, z), .036, (x, .985, z), .027), cone((x + .002, 1.17, z), .042, (x, 1.08, z), .035),
        cone((.088, .985, -.006), .080, (kx, .60, -.002), .053), cone((kx + .002, .86, 0), .077, (kx, .70, 0), .062), cone((kx, .60, -.001), .050, (kx, .50, -.004), .047), cone((kx, .47, -.012), .051, (kx, .33, -.010), .044), cone((kx, .33, -.008), .042, (kx, .13, -.006), .033),
        cone((kx, .058, -.040), .034, (kx, .046, .100), .031), cone((kx, .080, -.010), .036, (kx, .046, .090), .030), cone((kx, .036, .09), .028, (kx + .002, .032, .140), .022)]
body = fuse([closed(TB, .93, 1.76), closed(HB, 1.700, 1.943)] + both(side), .0065, 46000, 6)
body.uv = np.stack([np.where(np.abs(body.v[:, 0]) > .19, np.arctan2(body.v[:, 0] - np.sign(body.v[:, 0]) * x, body.v[:, 2] - z) * .045, np.arctan2(body.v[:, 0], body.v[:, 2]) * .12), body.v[:, 1]], 1)
hy = W['hand'][1]
hd = [cone((x, hy - .004, z), .025, (x, hy - .05, z), .029, .62, 1.25), cone((x, hy - .04, z), .030, (x, hy - .088, z), .030, .50, 1.35)]
for i, f in enumerate(FN):
    p = [W[f'{f}{k + 1}'] for k in range(3)]
    e = p[2] - A(0, FL[i][2] * .72, 0)
    r = [.0092, .0095, .0092, .0082][i]
    hd += [cone(p[0] + A(0, .012, 0), r, p[1], r * .95, n=16), cone(p[1], r * .95, p[2], r * .88, n=16), cone(p[2], r * .88, e, r * .80, n=16)]
t = [W[f'thumb{k + 1}'] for k in range(3)]
hd += [cone(t[0] + A(.004, .006, -.012), .013, t[1], .0108, n=16), cone(t[1], .0108, t[2], .0098, n=16), cone(t[2], .0098, t[2] - A(0, .020, 0), .0086, n=16)]
hand = fuse(hd, .0026, 9000, 3)
hand.mat = 'glove'
P = [body] + both([hand])
# trim: seams, pads, ports. Plates sit on the body lofts; limb pieces use small lofts round the bones.
arm = lambda y0, y1, r0, r1: Loft([(y0, x, z, r0, r0, r0), ((y0 + y1) / 2, x, z, (r0 + r1) / 2, (r0 + r1) / 2, (r0 + r1) / 2), (y1, x, z, r1, r1, r1)], 2)
leg = lambda y0, y1, r0, r1, cz=0: Loft([(y0, kx, cz, r0, r0, r0), ((y0 + y1) / 2, kx, cz, (r0 + r1) / 2, (r0 + r1) / 2, (r0 + r1) / 2), (y1, kx, cz, r1, r1, r1)], 2)
S_ = []
S_ += plate(TB, [(3, 1.36), (3, 1.545), (26, 1.552), (52, 1.52), (60, 1.44), (46, 1.38)], .004, .001, .0016, .012, 'panel', grooves=[([(12, 1.40), (40, 1.42), (50, 1.46)], .002, .0014)], grid=.012)
S_ += plate(TB, [(16, 1.10), (14, 1.31), (44, 1.335), (52, 1.24), (48, 1.12)], .003, .001, .0014, .012, 'panel', grooves=[([(18, y_), (46, y_ + .012)], .0022, .0014) for y_ in (1.15, 1.19, 1.23, 1.27)], grid=.012)
S_ += plate(TB, [(118, 1.36), (124, 1.53), (164, 1.545), (170, 1.36), (164, 1.22), (136, 1.22)], .004, .001, .0016, .014, 'panel', grooves=[([(130, 1.32), (164, 1.30)], .002, .0014)], grid=.012)
S_ += plate(HB, [(10, 1.798), (16, 1.832), (44, 1.846), (66, 1.838), (70, 1.808), (52, 1.788), (24, 1.782)], .007, .002, .003, .010, 'goggle', grid=.008)
S_ += plate(HB, [(74, 1.80), (74, 1.848), (108, 1.852), (110, 1.80)], .004, .001, .0014, .006, 'panel', grid=.01)
S_ += [disc(.016, .007, 'trim', HB.at(92, 1.826, .003), .002, 28), ring(.0085, .0125, .009, 'rub', HB.at(92, 1.826, .003), .0008, 24)]
S_ += plate(arm(1.33, 1.47, .047, .053), [(30, 1.345), (30, 1.44), (90, 1.462), (150, 1.44), (150, 1.345), (90, 1.335)], .0035, 0, .0014, .010, 'panel', grid=.012)
S_ += plate(arm(1.18, 1.28, .041, .041), [(130, 1.185), (130, 1.27), (180, 1.278), (230, 1.27), (230, 1.185)], .006, -.001, .003, .010, 'rub', grooves=[([(140, y_), (220, y_)], .002, .0016) for y_ in (1.21, 1.232, 1.254)], grid=.010)
S_ += plate(leg(.50, .62, .053, .054), [(-46, .512), (-50, .61), (0, .622), (50, .61), (46, .512), (0, .500)], .008, -.001, .003, .012, 'rub', grooves=[([(-38, y_), (38, y_)], .0022, .002) for y_ in (.535, .561, .587)], grid=.011)
S_ += plate(leg(.70, .92, .067, .080), [(24, .72), (24, .90), (88, .93), (140, .90), (140, .72), (88, .70)], .0035, 0, .0014, .014, 'panel', grooves=[([(34, .80), (130, .80)], .002, .0014)], grid=.013)
S_ += plate(leg(.20, .46, .040, .053, -.010), [(-40, .22), (-40, .44), (40, .44), (40, .22)], .0035, 0, .0014, .010, 'panel', grooves=[([(0, .24), (0, .42)], .002, .0014)], grid=.012)
cuff = [tube([(x + .034 * math.sin(a), .972, z + .034 * math.cos(a)) for a in np.linspace(0, 2 * math.pi, 33)[:-1].tolist() + [2 * math.pi - 1e-4]], .0055, 'trim', 10)]
sole = [prism([(-.030, -.072), (.030, -.072), (.035, .02), (.039, .10), (.029, .150), (0, .166), (-.026, .152), (-.034, .10), (-.030, .02)], .016, .004, 'rub', T(kx, .013, 0, rx=-90).copy() @ Matrix.Diagonal((1, -1, 1, 1)), corner=.02)]
S_ += cuff + sole
P += both(S_)
P += plate(HB, [(-17, 1.724), (-22, 1.752), (-14, 1.776), (14, 1.776), (22, 1.752), (17, 1.724)], .010, .001, .004, .008, 'rub', grooves=[([(-13, y_), (13, y_)], .0024, .003) for y_ in (1.738, 1.75, 1.762)], grid=.007)
P += plate(HB, [(-13, 1.800), (-13, 1.830), (13, 1.830), (13, 1.800)], .006, .002, .002, .004, 'goggle', grid=.008)
P += [tube([HB.pn(0 if q_ < 30 else 180, y_, .002)[0][0] for q_, y_ in enumerate(np.concatenate([np.linspace(1.862, 1.9405, 30), np.linspace(1.9405, 1.745, 40)]))], .0026, 'rub', 8)] + both([tube([HB.pn(a, 1.853 + .02 * math.sin(R(a)), .001)[0][0] for a in np.linspace(4, 176, 40)], .0018, 'trim', 7)])
P += [tube([TB.pn(a, 1.045, .003)[0][0] for a in np.linspace(0, 359.9, 80)], .008, 'rub', 10), rbox(.040, .026, .010, .003, 'trim', T(0, 1.045, .082)), tube([TB.pn(0, y_, .002)[0][0] for y_ in np.linspace(1.08, 1.60, 30)], .0026, 'trim', 8)]
P += [disc(.012, .008, 'trim', TB.at(180, y_, .001), .002, 20) for y_ in (1.12, 1.20, 1.28, 1.36, 1.44, 1.52)] + [tube([TB.pn(180, y_, .003)[0][0] for y_ in np.linspace(1.09, 1.60, 30)], .005, 'rub', 10, rib=(.009, .0014))]

V, F, UV, MI, used, n = [], [], [], [], [], 0
for p in P:
    if p.mat not in used:
        used.append(p.mat)
    V.append(p.v), F.append(p.f + n), UV.append(p.uv), MI.append(np.full(len(p.f), used.index(p.mat)))
    n += len(p.v)
V, F, UV, MI = map(np.concatenate, (V, F, UV, MI))
a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
ok = np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-12
F, MI = F[ok], MI[ok]
me = bpy.data.meshes.new('pilot')
me.from_pydata(V.tolist(), [], F.tolist())
for m in used:
    me.materials.append(bpy.data.materials.new(m))
me.polygons.foreach_set('material_index', MI.astype(np.int32))
li = np.empty(len(me.loops), np.int32)
me.loops.foreach_get('vertex_index', li)
me.uv_layers.new(name='UVMap').data.foreach_set('uv', UV[li].astype(np.float32).ravel())
me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
me.set_sharp_from_angle(angle=R(40))
o = bpy.data.objects.new('pilot', me)
sc.collection.objects.link(o)
sc.render.engine = 'CYCLES'
sc.cycles.samples = 32
sc.world = bpy.data.worlds.new('w')
sc.world.light_settings.distance = .12
me.color_attributes.active_color = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
o.select_set(True)
bpy.context.view_layer.objects.active = o
bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'pilot.glb'), export_format='GLB', export_yup=False, use_selection=True, export_materials='EXPORT', export_vertex_color='NAME', export_vertex_color_name='Color', export_all_vertex_colors=False, export_animations=False)
print('PILOT', len(F), 'tris', used, round(time.time() - t0, 1), 's')
