"""KESTREL exoframe: every component, authored from code. Left side and centre only; the game mirrors the right side.
Limb parts are authored in joint space (bone runs along -Y, +Z forward, +X outward). Torso parts are authored in body space."""
import math
import numpy as np
from mathutils import Vector
from kit import *

J = {  # joint name: (parent, world position)
    'pelvis': (None, (0, 1.05, 0)), 'spine1': ('pelvis', (0, 1.15, -.01)), 'spine2': ('spine1', (0, 1.32, -.01)), 'neck': ('spine2', (0, 1.635, -.018)), 'head': ('neck', (0, 1.72, -.005)),
    'clavicle': ('spine2', (.07, 1.53, -.015)), 'shoulder': ('clavicle', (.252, 1.525, -.018)), 'upperarm': ('clavicle', (.252, 1.525, -.018)), 'forearm': ('upperarm', (.252, 1.225, -.018)), 'hand': ('forearm', (.252, .95, -.018)),
    'thigh': ('pelvis', (.112, 1.0, 0)), 'shin': ('thigh', (.112, .555, 0)), 'foot': ('shin', (.112, .11, 0)), 'toe': ('foot', (.112, .035, .115)),
    'vane1': ('spine2', (.062, 1.50, -.205)), 'vane2': ('spine2', (.062, 1.485, -.222)), 'vane3': ('spine2', (.062, 1.47, -.239)),
    'fin1': ('forearm', (.252 + .058, 1.225 - .055, -.03)), 'fin2': ('forearm', (.252 + .062, 1.225 - .07, -.045)),
    'flapO': ('shin', (.112 + .056, .555 - .1, -.05)), 'flapI': ('shin', (.112 - .056, .555 - .1, -.05)),
}
FN = ['index', 'middle', 'ring', 'pinky']
FZ = [.0335, .0112, -.0112, -.0325]
FL = [(.043, .028, .023), (.047, .031, .024), (.043, .029, .023), (.034, .022, .021)]
FY = [-.098, -.101, -.098, -.092]
for i, n in enumerate(FN):
    x, y, z = .252, .95 + FY[i], -.018 + FZ[i]
    par = 'hand'
    for k in range(3):
        J[f'{n}{k + 1}'] = (par, (x, y, z))
        par, y = f'{n}{k + 1}', y - FL[i][k]
J['thumb1'] = ('hand', (.252 - .012, .95 - .032, -.018 + .043))
J['thumb2'] = ('thumb1', (.252 - .012, .95 - .032 - .040, -.018 + .043))
J['thumb3'] = ('thumb2', (.252 - .012, .95 - .032 - .070, -.018 + .043))
W = {k: np.array(v[1], float) for k, v in J.items()}
COMPS = []


def comp(id, label, joint, parts, layer, ex, seq, fn, links='', world=False, hinge=None, group=None, power=0):
    if world:
        parts = [p.xf(T(*-W[joint])) for p in parts]
    COMPS.append(dict(id=id, label=label, joint=joint, parts=parts, layer=layer, ex=ex, seq=seq, fn=fn, links=links.split(), hinge=hinge, group=group, power=power))


G = .0024  # seam between neighbouring shells, everywhere the same
STR = lambda a0, y0, a1, y1, w: [(a0, y0 - w / 2), (a1, y1 - w / 2), (a1, y1 + w / 2), (a0, y0 + w / 2)]  # a straight band
OCT = lambda a, y, ra, ry, n=12: [(a + ra * math.sin(2 * math.pi * i / n), y + ry * math.cos(2 * math.pi * i / n)) for i in range(n)]
gills = lambda a0, a1, y0, dy, n, w=.0042, sl=.006: [(STR(a0, y0 + i * dy, a1, y0 + i * dy + sl, w), -.0040, 'frame', .0012) for i in range(n)]
ERR = lambda y, y0, w: np.exp(-((y - y0) / w)**2)

# ================================================================ HEAD (head-joint space)
HR = [(-.090, 0, .046, .026, .050, .036), (-.074, 0, .030, .050, .077, .058), (-.034, 0, .012, .0745, .101, .084), (.015, 0, .002, .0875, .113, .103), (.065, 0, 0, .0945, .118, .116), (.115, 0, -.002, .0965, .117, .123),
      (.155, 0, -.006, .0925, .108, .122), (.187, 0, -.012, .079, .089, .109), (.211, 0, -.020, .057, .060, .085), (.224, 0, -.026, .030, .031, .048), (.229, 0, -.028, .010, .010, .015)]
H = Loft(HR, 2.35)
H = Facet(H, sym(0, 24, 58, 96, 132, 180))
HA = Arch(H, .07, -.004)


def hp(a, x):  # a point on the skull walked over the top, given back as (degrees, y) of H, so side shells can share the crown's edge
    p = HA.raw([a], [x])[0]
    c = hermite(H.y, H.d, np.array([min(p[1], .228)]))[0]
    return (math.degrees(math.atan2(p[0], p[2] - c[1])), p[1])


# the face of a kestrel: a slate hood running down into a beak, one dark visor, pale cheeks with the dark stripe under the eye
LINE = lambda P: [(-a, y) for a, y in P[::-1] if a] + P  # half a line, centre outwards -> the whole line, left to right
VT = [(0, .054), (11, .078), (25, .0945), (44, .1045), (57.5, .1085)]  # lower edge of the hood
VB = [(0, .040), (15, .0505), (36, .0655), (56, .0850)]  # upper edge of the cheeks


def hood(a, y):
    q = np.abs(a)
    beak = .0150 * np.exp(-(q / 9)**2) * np.clip((.140 - y) / .070, 0, 1)**1.4
    brow = .0060 * np.exp(-((y - np.interp(q, *zip(*VT)) - .0060) / .0075)**2) * np.clip((q - 5) / 9, 0, 1)
    return beak + brow


def cheeks(a, y):
    q = np.abs(a)
    keel = .0095 * np.exp(-(q / 8)**2) * np.clip((y + .070) / .045, 0, 1)
    bone = .0060 * np.exp(-((y - .046 - .0007 * (q - 30)) / .013)**2) * np.exp(-((q - 38) / 15)**2)
    return keel + bone - .0045 * np.exp(-((y + .012) / .024)**2) * np.exp(-((q - 27) / 8)**2)


fp = plate(H, LINE(VT) + LINE([(0, .150), (20, .1535), (41, .146), (52, .131)])[::-1], .0066, .0064, .0022, .0030, 'shade', gap=G, grid=.0052, shape=hood, inner='carbon',
           grooves=[([(s * 7, .150), (s * 9, .116), (s * 26, .112), (s * 52, .122)], .0018, .0014) for s in (-1, 1)], steps=[([(s * a, y) for a, y in [(14, .1235), (38, .1240), (35, .1385), (15, .1420)]], -.0016, 'secondary', .002) for s in (-1, 1)])
fp += plate(H, LINE([(0, .034), (15, .0445), (36, .0600), (56.5, .0800)]) + LINE([(0, .086), (30, .108), (56.5, .114)])[::-1], .0036, -.0010, .0010, .003, 'visor', grid=.0060, inner='carbon', shape=lambda a, y: .0060 * np.exp(-(np.abs(a) / 14)**2))
fp += plate(H, LINE([(0, -.0665), (14, -.0665), (29, -.051), (38, -.026), (43.5, .012), (47, .040), (55, .066)]) + LINE(VB)[::-1], .0062, .0052, .0022, .005, 'ceramic', gap=G, grid=.0052, shape=cheeks, inner='carbon',
            grooves=[([(s * 9, .044), (s * 10, -.020), (s * 13, -.064)], .0017, .0013) for s in (-1, 1)],
            steps=[([(s * a, y) for a, y in [(27, .0540), (38, .0615), (35, .0150), (30, -.0300), (25, -.0420), (25, -.0050)]], -.0018, 'carbon', .0025) for s in (-1, 1)] + [([(s * a, y) for a, y in STR(13.5, -.026 - i * .0085, 21, -.0215 - i * .0085, .0034)], -.0042, 'frame', .001) for i in range(4) for s in (-1, 1)])
comp('faceplate', 'Visor mask', 'head', fp, 0, (0, .05, 1), 96, 'Beaked hood, sapphire visor and ceramic cheek guards on one carbon liner. Swings up on twin temple servos and seals at 1.4 bar.', 'helmet_shell eye_L eye_R helmet_liner jaw', hinge=dict(p=(0, .105, -.01), axis=(1, 0, 0), a=-72, lift=(0, .004, .018)), group='head', power=22)

# crown: one unbroken shell from the brow over the top to the nape
def ha(a, y):  # the other way round: a point of H as (degrees over the top, x)
    p = H.raw([a], [y])[0]
    return (math.degrees(math.atan2(p[1] - HA.cy, p[2] - HA.cz)), p[0])


BR = [ha(20, .1535), ha(41, .146)]
XC = [(62, .052), (82, .055), (112, .056), (140, .052), (158, .045), (170, .036)]
sh = plate(HA, [ha(0, .150)] + BR + XC + [(172.5, 0)] + [(a, -x) for a, x in XC[::-1] + BR[::-1]], .0058, .0058, .0022, .006, 'primary', gap=G, grid=.0075, inner='carbon',
           shape=lambda a, x: .0042 * np.exp(-(x / .009)**2) * np.clip((a - 36) / 25, 0, 1) * np.clip((170 - a) / 30, 0, 1) + .0022 * np.exp(-((np.abs(x) - .034) / .006)**2) * np.clip((a - 38) / 14, 0, 1) * np.clip((150 - a) / 40, 0, 1),
           grooves=[([(38, s * .021), (74, s * .025), (112, s * .025), (150, s * .020), (170, s * .014)], .0017, .0013) for s in (-1, 1)] + [([(118, s * .025), (124, s * .055)], .0016, .0012) for s in (-1, 1)],
           steps=[([(126, s * .029), (150, s * .025), (147, s * .041), (128, s * .047)], -.0014, None, .003) for s in (-1, 1)])
E1 = [(41, .146)] + [hp(a, x) for a, x in XC]
sd_ = plate(H, E1 + [(178.6, .118), (178.6, -.004), (150, -.012), (122, -.004), (107, .004), (93, .012), (82, .030), (70, .034), (57, .044), (55.5, .074), (57.5, .104), (52.5, .131)], .0060, .0055, .0022, .006, 'primary', gap=G, grid=.0085, inner='carbon',
            shape=lambda a, y: .0030 * np.exp(-((y - .150 + .0003 * (a - 50)) / .010)**2) * np.clip((a - 52) / 14, 0, 1) * np.clip((160 - a) / 40, 0, 1),
            grooves=[([(62, .126), (92, .122), (126, .108), (176, .100)], .0018, .0014), ([(66, .040), (74, .078), (62, .100)], .0016, .0012), ([(126, .108), (130, .018)], .0016, .0012), ([(152, .103), (150, .150), (146, .172)], .0016, .0012)],
            steps=[([(136, .040), (172, .044), (172, .082), (136, .088)], -.0016, None, .004), *gills(140, 168, .050, .0095, 4, .0042, .0012), (OCT(97, .072, 16.5, .029, 20), -.0022, None, .001)],
            bolts=[(110, .140, .0016), (122, .030, .0016), (174, .110, .0016), (88, .110, .0014)])
sh += both(sd_)
comp('helmet_shell', 'Helmet shell', 'head', sh + [tube([H.pn(a, .016, .006)[0][0] for a in np.linspace(108, 252, 40)], .0030, 'rubber', 8)], 0, (0, 1, -.25), 90,
     'Crown and temple shells in one bonded piece. Spreads impact load into the neck ring; the nape grille exhausts the helmet cooling loop.', 'helmet_liner helmet_crest neck_bellows', group='head', power=0)

cr = plate(HA, [(58, -.0030), (58, .0030), (100, .0064), (140, .0060), (168, .0030), (172, 0), (168, -.0030), (140, -.0060), (100, -.0064)], .0040, .0120, .0014, .002, 'secondary', grid=.0042, shape=lambda a, x: .0130 * np.clip((a - 58) / 85, 0, 1)**1.5 * np.clip((174 - a) / 14, 0, 1) * np.exp(-(x / .0042)**2))
comp('helmet_crest', 'Crest antenna', 'head', cr, 0, (0, 1, -.6), 91, 'Flush antenna blade along the crown: wideband data link and the primary air-data probe.', 'helmet_shell helmet_liner', group='head', power=60)

EL_ = [(10, .0585), (24, .0715), (41, .0850), (55, .0965)]  # one swept blade of light in the visor
ey = plate(H, [(a, y - .0013) for a, y in EL_] + [(a, y + .0013 + .0010 * i) for i, (a, y) in enumerate(EL_)][::-1], .0014, .0034, .0004, .0008, 'eyes', grid=.0030, shape=lambda a, y: .0060 * np.exp(-(np.abs(a) / 14)**2))
ey += [rbox(.022, .012, .016, .002, 'frame', H.at(28, .086, -.020)), tube([H.pn(40, .092, -.018)[0][0], Vector((.074, .118, .052)), Vector((.074, .132, .015))], .0016, 'wireA', 7), tube([H.pn(38, .088, -.018)[0][0], Vector((.071, .112, .050)), Vector((.072, .126, .015))], .0016, 'wireB', 7)]
comp('eye', 'Eye assembly', 'head', ey, 1, (.35, .1, 1.1), 94, 'Light-field strip behind the eye slit: visible, thermal and ranging sensors share one window.', 'faceplate helmet_liner', hinge=dict(p=(0, .105, -.01), axis=(1, 0, 0), a=-72, lift=(0, .004, .018)), group='head', power=48)

JO = [(0, -.0665), (14, -.0665), (29, -.051), (38, -.026), (43.5, .012), (47, .044), (57, .044), (70, .034), (82, .030), (93, .012), (107, .004), (110, -.016), (96, -.040), (70, -.060), (40, -.079), (18, -.086), (0, -.087)]
JO = JO + [(-a, y) for a, y in JO[-2:0:-1]]
jw = plate(H, JO, .0060, .0050, .0021, .005, 'shade', gap=G, grid=.0085, inner='pad', shape=lambda a, y: .0040 * np.exp(-((y - (-.030 + .0007 * (np.abs(a) - 40))) / .014)**2) * np.clip((np.abs(a) - 36) / 14, 0, 1) * np.clip((104 - np.abs(a)) / 20, 0, 1),
           grooves=[([(s * 46, .020), (s * 60, .008), (s * 82, .012)], .0017, .0013) for s in (-1, 1)] + [([(s * 33, -.052), (s * 58, -.046), (s * 92, -.022)], .0017, .0013) for s in (-1, 1)],
           steps=sum([[([(s * a, y) for a, y in [(50, .000), (66, -.004), (62, -.034), (46, -.036)]], -.0020, None, .003)] + [([(s * a, y) for a, y in STR(51 - i * 1.3, -.008 - i * .0078, 62.5 - i * 1.0, -.0095 - i * .0078, .0038)], -.0062, 'frame', .001) for i in range(3)] for s in (-1, 1)], []), bolts=[(74, -.040, .0016), (-74, -.040, .0016), (100, -.010, .0016), (-100, -.010, .0016)])
comp('jaw', 'Jaw guard', 'head', jw, 0, (0, -.75, .8), 88, 'Lower face guard with the air intake manifold, voice pickup and oxygen buffer line.', 'helmet_shell faceplate neck_ring', group='head', power=12)

ea = [disc(.0265, .0062, 'primary', T(rz=-90), .0022, 48), ring(.0195, .0215, .0068, 'secondary', T(rz=-90), .0006, 48), disc(.0180, .0052, 'frame', T(.0004, 0, 0, rz=-90), .0008, 40), ring(.0085, .0165, .0066, 'primary', T(rz=-90), .0014, 40), disc(.0060, .0070, 'frame', T(rz=-90), .001, 28), ring(.0062, .0076, .0066, 'led', T(rz=-90), .0003, 28)]
for q in range(5):
    ea += [p.xf(T(.0060, math.cos(q * 1.2566 + .3) * .0236, math.sin(q * 1.2566 + .3) * .0236, rz=-90)) for p in bolt(.0013, 'frame')]
q_, n_ = H.pn(97, .072)
comp('sensor_pod', 'Temple sensor pod', 'head', [p.xf(T(float(q_[0][0]) + .0072, .072, float(q_[0][2]), ry=5)) for p in ea], 0, (1, .1, -.1), 93, 'Side-looking radar tile and bone-conduction audio; also caps the faceplate hinge.', 'helmet_shell faceplate helmet_liner', group='head', power=85)

HI = Loft([(y, cx, cz, rx - .013, zf - .013, zb - .013) for y, cx, cz, rx, zf, zb in HR[2:9]], 2.2)
ln = plate(HI, [(66, .02), (66, .175), (179.2, .200), (179.2, .0), (110, .0)], .0025, .003, .0008, .012, 'carbon', holes=[[(84, .10), (100, .10), (100, .13), (84, .13)], [(130, .140), (160, .140), (160, .17), (130, .17)]], grid=.013)
for a, y, w, h in [(78, .055, 24, .06), (118, .075, 26, .10), (156, .065, 30, .10), (128, .160, 40, .04), (74, .150, 24, .034)]:
    ln += plate(HI, [(a - w / 2, y - h / 2), (a + w / 2, y - h / 2), (a + w / 2, y + h / 2), (a - w / 2, y + h / 2)], .009, -.008, .004, .010, 'pad', crown=.004, grid=.010)
ln += [rbox(.016, .018, .026, .003, 'frame', T(.066, .146, .056, ry=30)), disc(.005, .010, 'lens', T(.060, .136, .072, rx=115)), rbox(.020, .012, .018, .002, 'accent', T(.050, .172, .012, rz=-30)), rbox(.008, .030, .020, .002, 'led', T(.0790, .10, .020, ry=6))]
for k in range(4):
    ln += [tube([(.064, .138 + k * .004, .05), (.078, .120 + k * .003, .012), (.081, .06 + k * .004, -.030), (.062, .012 + k * .003, -.070), (.022, -.014, -.084 - k * .003)], .0015, ['wireA', 'wireB', 'accent', 'rubber'][k], 7)]
ln += [piston((.082, .104, .008), (.079, .068, .050), .0040, .5)[i] for i in range(4)]
comp('helmet_liner', 'Helmet internal structure', 'head', both(ln) + [tube([HI.pn(a, .012, -.002)[0][0] for a in np.linspace(75, 285, 40)], .0045, 'pad', 10), tube([HI.pn(a, .138, .0)[0][0] for a in np.linspace(-66, 66, 24)], .004, 'frame', 8)], 3, (0, 1.4, -.1), 86,
     'Carbon inner cradle with viscoelastic pads, HUD projector pair, hinge actuators and the neural pickup harness.', 'helmet_shell faceplate eye_L eye_R neck_bellows', group='head', power=140)

# ================================================================ NECK + TORSO (body space)
TR = Loft([(1.00, 0, -.005, .146, .104, .116), (1.08, 0, -.005, .137, .101, .110), (1.15, 0, -.005, .130, .102, .104), (1.22, 0, -.005, .137, .112, .107), (1.30, 0, -.005, .157, .134, .119), (1.38, 0, -.005, .180, .154, .134), (1.46, 0, -.005, .193, .160, .146),
           (1.53, 0, -.008, .184, .143, .146), (1.585, 0, -.012, .148, .106, .124), (1.63, 0, -.016, .098, .083, .094), (1.67, 0, -.018, .080, .073, .079)], 2.4,
          [(33, 1.462, 26, .046, .008), (-33, 1.462, 26, .046, .008), (0, 1.45, 9, .10, -.007), (105, 1.42, 26, .08, .008), (-105, 1.42, 26, .08, .008), (150, 1.50, 22, .055, .010), (-150, 1.50, 22, .055, .010), (180, 1.36, 12, .22, -.008), (0, 1.16, 14, .10, -.003), (20, 1.16, 11, .10, .003), (-20, 1.16, 11, .10, .003)])
TR = Facet(TR, sym(0, 22, 52, 84, 118, 150, 180))
nb = [bellows(Loft([(-.03, 0, 0, .066, .066, .066), (.02, 0, .002, .060, .062, .062), (.075, 0, .008, .062, .066, .064)], 2), -180, 180, -.028, .074, 7, 0, .0035)]
for a in (35, 145, 215, 325):
    s, c = math.sin(R(a)), math.cos(R(a))
    nb += piston((s * .071, -.022, c * .071), (s * .070, .064, c * .070 + .006), .0055, .5)
comp('neck_bellows', 'Neck actuator column', 'neck', nb, 2, (0, 1, -.4), 80, 'Flexible pressure sleeve with four linear actuators that carry the helmet mass so the pilot does not.', 'neck_ring helmet_shell helmet_liner', group='torso', power=90)

g = plate(TR, [(.4, 1.563), (9, 1.562), (24, 1.571), (36, 1.577), (44, 1.601), (80, 1.605), (150, 1.605), (179.4, 1.603), (179.4, 1.641), (120, 1.644), (70, 1.640), (36, 1.628), (14, 1.612), (.4, 1.606)], .0070, .0085, .0024, .005, 'primary', gap=G, grid=.0085, inner='frame',
          grooves=[([(10, 1.596), (40, 1.614), (80, 1.623), (140, 1.624), (176, 1.622)], .0018, .0014)], bolts=[(60, 1.612, .0016), (110, 1.612, .0016), (160, 1.612, .0016)])
for i, (y0, y1, m) in enumerate([(1.634, 1.647, 'secondary'), (1.645, 1.658, 'frame'), (1.656, 1.669, 'primary')]):
    g += plate(TR, [(.4, y0 - .026 + i * .003), (30, y0 - .012), (80, y0 + .004), (179.4, y0 + .006), (179.4, y1 + .004), (80, y1 + .002), (30, y1 - .012), (.4, y1 - .026 + i * .003)], .0040, .0040 - .0022 * i, .0014, .003, m, grid=.008)
g += [tube([TR.pn(a, 1.672, .003)[0][0] for a in np.linspace(0, 180, 40)], .0038, 'rubber', 10)]
comp('neck_ring', 'Gorget ring', 'spine2', both(g), 0, (0, 1, .35), 70, 'Load ring that locks the helmet to the torso frame. Three sliding collars keep the throat covered as the head turns.', 'helmet_shell jaw neck_bellows chest_frame', True, group='torso', power=18)

# pectoral shell: one large pressing with a sharp lower fold
PEC = [(15.5, 1.385), (12, 1.350), (32, 1.338), (54, 1.350), (71, 1.384), (81, 1.430), (83, 1.490), (76, 1.536), (60, 1.562), (36, 1.577), (24, 1.571), (9, 1.562), (15.5, 1.502)]


def pecs(a, y):
    fold = 1.398 - .010 * np.exp(-((a - 34) / 18)**2) + .00095 * np.clip(a - 46, 0, 40)
    d = y - fold
    return .0085 * np.where(d > 0, np.exp(-(d / .045)**2), np.exp(-(d / .0085)**2)) * np.clip((a - 14) / 10, 0, 1) * np.clip((84 - a) / 10, 0, 1)


pc = plate(TR, PEC, .0085, .0085, .0028, .008, 'primary', gap=G, grid=.0075, inner='carbon', shape=pecs,
           grooves=[([(15, 1.452), (26, 1.462), (52, 1.468), (82, 1.476)], .0019, .0015), ([(30, 1.464), (27, 1.520), (30, 1.572)], .0018, .0014), ([(60, 1.470), (64, 1.520), (61, 1.561)], .0018, .0014), ([(40, 1.341), (44, 1.386)], .0017, .0013), ([(66, 1.376), (62, 1.412)], .0017, .0013)],
           steps=[([(19.6, 1.3980), (25, 1.3960), (31.5, 1.4300), (28.5, 1.4900), (22.0, 1.5180), (19.6, 1.5060)], .0012, 'ceramic', .002), (OCT(70.5, 1.500, 3.4, .0088, 18), -.0016, 'secondary', .0005), (OCT(70.5, 1.500, 1.9, .0050, 14), -.0034, 'frame', .0004),
                  ([(22.0, 1.408), (24.6, 1.407), (25.2, 1.446), (22.2, 1.4450)], -.0008, 'secondary', .0012), *[(STR(47 + i * 4.6, 1.359 + i * .0075, 55 + i * 3.4, 1.3725 + i * .0082, .0040), -.0042, 'frame', .0012) for i in range(3)]],
           bolts=[(24, 1.556, .0017), (78, 1.446, .0017), (24, 1.352, .0017), (80, 1.500, .0017)])
pc += plate(TR, [(36, 1.492), (52, 1.482), (72, 1.492), (77, 1.516), (62, 1.549), (42, 1.560), (34, 1.540)], .0050, .0176, .0020, .003, 'primary', grid=.0072, inner='carbon', shape=pecs, grooves=[([(40, 1.522), (73, 1.512)], .0017, .0013)], steps=[([(45, 1.497), (53, 1.4925), (54, 1.4985), (46, 1.5030)], -.0026, 'carbon', .001), ([(56, 1.4920), (64, 1.4935), (65, 1.4990), (57, 1.4978)], -.0026, 'carbon', .001)], bolts=[(41, 1.548, .0016), (70, 1.520, .0016)])
comp('chest', 'Pectoral plate', 'spine2', pc, 0, (.55, .1, 1), 62, 'Primary frontal armour. Opens outward on a side hinge for entry and for access to the energy core.', 'sternum chest_frame core_housing pauldron', True, hinge=dict(p=(.178, 1.46, .045), axis=(0, 1, 0), a=88, lift=(.02, 0, .03)), group='torso', power=35)

ub = plate(TR, [(.5, 1.284), (34, 1.286), (56, 1.300), (71, 1.330), (75, 1.374), (71, 1.384), (54, 1.350), (32, 1.338), (12, 1.350), (12, 1.342), (.5, 1.342)], .0068, .0060, .0022, .006, 'shade', gap=G, grid=.0085, inner='carbon',
           grooves=[([(10, 1.286), (13, 1.336)], .0018, .0014), ([(44, 1.293), (48, 1.342)], .0018, .0014)],
           steps=[([(18, 1.297), (40, 1.300), (42, 1.326), (19, 1.324)], -.0018, None, .003), *gills(20, 39.5, 1.3025, .0070, 3, .0036, .0012), ([(53, 1.312), (66, 1.336), (68, 1.360), (56, 1.340)], -.0010, 'secondary', .003)], bolts=[(6, 1.330, .0016), (6, 1.294, .0016), (68, 1.340, .0016)])
comp('underbust', 'Core intake grille', 'spine2', ub, 0, (.35, -.35, 1), 60, 'Lower chest shell. Its louvres feed ram air to the core heat exchanger.', 'chest_frame core_housing abs_4', True, group='torso', power=22)

LZ = lambda w, h: [(0, -h), (w, -h * .62), (w, h * .62), (0, h), (-w, h * .62), (-w, -h * .62)]
st = plate(TR, [(-12, 1.342), (12, 1.342), (15.5, 1.385), (15.5, 1.502), (9, 1.562), (-9, 1.562), (-15.5, 1.502), (-15.5, 1.385)], .0092, .0100, .0026, .006, 'ceramic', gap=G, grid=.0062, inner='frame',
           holes=[[(0, 1.374), (8.6, 1.404), (8.6, 1.492), (0, 1.522), (-8.6, 1.492), (-8.6, 1.404)]], steps=[([(0, 1.3655), (11.2, 1.400), (11.2, 1.496), (0, 1.5305), (-11.2, 1.496), (-11.2, 1.400)], -.0018, 'secondary', .002), ([(-4.5, 1.542), (4.5, 1.542), (3.5, 1.550), (-3.5, 1.550)], -.0026, 'frame', .0015)],
           bolts=[(9.6, 1.360, .0017), (-9.6, 1.360, .0017), (8.4, 1.545, .0017), (-8.4, 1.545, .0017)])
comp('sternum', 'Sternum bridge', 'spine2', st, 0, (0, .1, 1.25), 66, 'Bridge that clamps both pectoral shells and frames the core window.', 'chest_L chest_R core_housing', True, group='torso')

cz = .156
LZ = lambda w, h: [(0, -h), (w, -h * .62), (w, h * .62), (0, h), (-w, h * .62), (-w, -h * .62)]
hs = [prism(LZ(.031, .080), .010, .002, 'frame', T(0, 1.448, cz - .030)), prism(LZ(.027, .076), .003, .0008, 'accent', T(0, 1.448, cz - .020))]
for k in range(15):
    y = 1.448 + (k - 7) * .0094
    w = .0285 if abs(k - 7) < 5 else .0285 - (abs(k - 7) - 4) * .0065
    hs += [tube([(-w, y, cz - .022), (-w, y, cz - .004), (-w + .004, y, cz)], .0021, 'copper', 8), tube([(w, y, cz - .022), (w, y, cz - .004), (w - .004, y, cz)], .0021, 'copper', 8)]
hs += [tube([(x * .036, 1.448 + s_ * .05, cz - .030), (x * .052, 1.448 + s_ * .06, cz - .045), (x * .085, 1.43 + s_ * .05, cz - .075)], .0048, 'rubber', 10, rib=(.006, .0012)) for x in (-1, 1) for s_ in (-1, 1)]
hs += sum([[p.xf(T(x * .024, 1.448 + y, cz - .019, rx=90)) for p in bolt(.0026, 'chrome')] for x in (-1, 1) for y in (-.044, .044)], [])
comp('core_housing', 'Core containment frame', 'spine2', hs, 2, (0, 0, 1), 44, 'Copper field coils and coolant couplings that hold the lattice core in suspension.', 'core chest_frame sternum', True, group='torso', power=310)

co = [prism(LZ(.0205, .064), .004, .001, 'frame', T(0, 1.448, cz - .017))]
for k in range(5):
    y = 1.448 + (k - 2) * .0215
    w = .0155 if abs(k - 2) < 2 else .0105
    co += [prism([(-w, -.0082), (w, -.0082), (w + .002, 0), (w, .0082), (-w, .0082), (-w - .002, 0)], .0062, .0016, 'glow', T(0, y, cz - .0125)), rbox(w * 2 + .006, .0014, .009, .0004, 'chrome', T(0, y + .0107, cz - .0095))]
co += [rbox(.0014, .100, .009, .0004, 'chrome', T(0, 1.448, cz - .0085)), prism(LZ(.0215, .066), .0042, .0018, 'coreglass', T(0, 1.448, cz - .0035), taper=.93)]
co += [ring(.0032, .0052, .006, 'accent', T(0, 1.448 + s_ * .058, cz - .015, rx=90), .0006, 18) for s_ in (-1, 1)]
comp('core', 'Lattice energy core', 'spine2', co, 2, (0, 0, 1.9), 46, 'Five stacked solid-state lattice cells. Stores 1,000 kWh and feeds every system on the suit.', 'core_housing pack palm_thruster_L palm_thruster_R boot_thruster_L boot_thruster_R', True, group='torso', power=1200)
rb = plate(TR, [(71, 1.384), (75, 1.374), (71, 1.330), (56, 1.300), (74, 1.258), (112, 1.258), (122, 1.300), (128, 1.382), (128, 1.470), (118, 1.516), (92, 1.516), (83, 1.490), (81, 1.430)], .0065, .0060, .0022, .008, 'primary', gap=G, grid=.0085, inner='carbon',
           grooves=[([(84, 1.480), (100, 1.470), (126, 1.468)], .0019, .0015), ([(74, 1.330), (96, 1.322), (121, 1.302)], .0019, .0015), ([(100, 1.470), (102, 1.322)], .0018, .0014)],
           steps=[([(84, 1.345), (98, 1.342), (98, 1.440), (86, 1.442)], -.0018, None, .003), *gills(86.5, 96.5, 1.352, .0115, 7, .0058, -.0010), ([(107, 1.345), (121, 1.342), (123, 1.440), (107, 1.446)], .0014, None, .004), ([(72, 1.284), (104, 1.274), (112, 1.284), (108, 1.296), (74, 1.306)], -.0008, 'secondary', .002)], bolts=[(90, 1.504, .0017), (120, 1.500, .0017), (116, 1.272, .0017), (80, 1.270, .0017)])
comp('ribs', 'Lateral rib armour', 'spine2', rb, 0, (1, 0, .1), 54, 'Side impact armour with radiator slots for the chest coolant loop.', 'chest_frame chest back_upper', True, hinge=dict(p=(.10, 1.40, -.115), axis=(0, 1, 0), a=34, lift=(.03, 0, 0)), group='torso')

bk = plate(TR, [(118, 1.516), (128, 1.470), (128, 1.382), (122, 1.300), (150, 1.262), (179.4, 1.250), (179.4, 1.578), (146, 1.575), (124, 1.546), (112, 1.532)], .0075, .0070, .0026, .009, 'secondary', gap=G, grid=.0085, inner='carbon', shape=lambda a, y: .0050 * np.exp(-((y - (1.475 + .0011 * (a - 150))) / .020)**2) * np.clip((a - 122) / 14, 0, 1) * np.clip((172 - a) / 10, 0, 1),
           grooves=[([(129, 1.448), (150, 1.452), (178, 1.470)], .0019, .0015), ([(152, 1.572), (156, 1.500), (156, 1.310), (150, 1.264)], .0019, .0015), ([(126, 1.340), (155, 1.330)], .0018, .0014)],
           steps=[([(132, 1.504), (150, 1.512), (148, 1.556), (134, 1.540)], .0015, None, .005), ([(130, 1.358), (150, 1.352), (150, 1.432), (131, 1.432)], -.0016, None, .004), *gills(133, 147.5, 1.366, .0105, 6, .0048, -.0012)], bolts=[(124, 1.530, .0017), (152, 1.296, .0017), (128, 1.310, .0017)])
comp('back_upper', 'Dorsal plate', 'spine2', bk, 0, (.55, .1, -1), 52, 'Rear armour and hard point for the vector pack.', 'chest_frame pack spine_guard ribs', True, hinge=dict(p=(.155, 1.45, -.075), axis=(0, 1, 0), a=-46, lift=(.02, 0, -.03)), group='torso')

tz = plate(TR, [(36, 1.577), (60, 1.562), (76, 1.536), (83, 1.518), (92, 1.516), (112, 1.532), (124, 1.546), (146, 1.575), (152, 1.605), (80, 1.605), (44, 1.601)], .0080, .0095, .0024, .006, 'primary', gap=G, grid=.0078, inner='frame',
           grooves=[([(50, 1.584), (84, 1.575), (120, 1.578), (146, 1.592)], .0018, .0014)], steps=[([(66, 1.570), (80, 1.556), (100, 1.556), (108, 1.564), (100, 1.569), (80, 1.570)], -.0008, 'secondary', .002)], bolts=[(56, 1.572, .0017), (130, 1.564, .0017)])
comp('collar', 'Trapezius plate', 'spine2', tz, 0, (.7, 1, 0), 68, 'Bridges chest and back over the shoulder yoke; carries the pauldron rail.', 'chest back_upper pauldron neck_ring', True, group='torso')


fr = []
for y in (1.315, 1.365, 1.415, 1.465, 1.515):
    fr += [tube([TR.pn(a, y + .012 * math.sin(R(a)), -.014)[0][0] for a in range(18, 166, 6)], .0062, 'titan', 12)]
    fr += [rbox(.016, .014, .012, .002, 'frame', TR.at(a, y + .012 * math.sin(R(a)), -.012)) for a in (22, 62, 110, 158)]
for a in (24, 62, 112, 156):
    fr += [tube([TR.pn(a, y, -.018)[0][0] for y in np.linspace(1.245, 1.55, 14)], .0058, 'titan', 12)]
fr += [tube([TR.pn(a, 1.565, -.012)[0][0] for a in range(20, 162, 6)], .0085, 'titan', 14), rbox(.052, .020, .040, .004, 'titan', T(.150, 1.545, -.018)), disc(.030, .026, 'frame', T(.168, 1.53, -.018, rz=-90), .003), ring(.018, .025, .03, 'accent', T(.168, 1.53, -.018, rz=-90), .001)]
fr += piston((.045, 1.535, .055), (.150, 1.50, .035), .0085, .45) + piston((.050, 1.545, -.085), (.150, 1.505, -.060), .0085, .45) + piston((.095, 1.28, .045), (.120, 1.40, .070), .007, .4)
for k in range(5):
    fr += [tube([(.028 + k * .005, 1.50 - k * .006, .098), (.060 + k * .004, 1.44, .108), (.098, 1.38 - k * .008, .094), (.120, 1.30, .058 - k * .006), (.112, 1.26, .018)], .0021, ['wireA', 'wireB', 'accent', 'wireA', 'rubber'][k], 7)]
fr += [tube([(.03, 1.36, -.085), (.075, 1.40, -.095), (.12, 1.44, -.07), (.150, 1.49, -.03)], .0062, 'rubber', 10, rib=(.007, .0014)), tube([(.03, 1.33, -.080), (.09, 1.34, -.088), (.13, 1.38, -.05), (.142, 1.43, .02), (.10, 1.45, .085), (.05, 1.45, .105)], .0052, 'copper', 10)]
fr += [lathe([(0, 0), (.017, 0), (.019, .002), (.019, .072), (.017, .076), (.008, .080), (.008, .090), (0, .090)], 28, 'secondary', T(.098, 1.285, -.045)), ring(.0185, .0208, .006, 'accent', T(.098, 1.30, -.045)), ring(.0185, .0208, .006, 'accent', T(.098, 1.34, -.045))]
fr += [rbox(.030, .044, .016, .002, 'board', T(.070, 1.50, -.095, rx=6)), rbox(.012, .012, .005, .001, 'chrome', T(.066, 1.508, -.105)), rbox(.006, .020, .004, .001, 'led', T(.081, 1.496, -.105))]
comp('chest_frame', 'Thoracic frame', 'spine2', both(fr) + [rbox(.030, .30, .016, .004, 'titan', T(0, 1.42, -.108)), rbox(.022, .10, .010, .003, 'titan', T(0, 1.34, .098))], 3, (0, .15, -.15), 10,
     'Titanium rib cage: the structural heart of the exoskeleton. Distributes thrust and impact loads around the pilot.', 'core_housing neck_ring pack shoulder_joint_L shoulder_joint_R abdomen_frame', True, group='torso', power=260)
# ---- back pack: a slim spine fairing instead of a rucksack
PK = [(-.030, .150), (.030, .150), (.050, .118), (.054, .030), (.044, -.060), (.030, -.150), (.014, -.176), (-.014, -.176), (-.030, -.150), (-.044, -.060), (-.054, .030), (-.050, .118)]
pk = [prism(PK, .034, .007, 'primary', T(0, 1.42, -.148, ry=180), .010, 4, .80), prism([(x * .60, y * .86) for x, y in PK], .0080, .0022, 'frame', T(0, 1.42, -.1785, ry=180), .006, 3, .92), prism([(x * .42, y * .80) for x, y in PK], .0060, .0022, 'primary', T(0, 1.42, -.1845, ry=180), .005, 3, .88)]
pk += [prism([(-.0030, .070), (.0030, .070), (.0040, .0), (.0030, -.09), (-.0030, -.09), (-.0040, .0)], .0022, .0006, 'glow', T(0, 1.42, -.1896, ry=180), .001)]
for s_ in (-1, 1):
    for k in range(9):
        pk += [rbox(.0085, .0036, .0060, .0008, 'heat', T(s_ * (.0265 - abs(k - 3) * .0006), 1.470 - k * .0150, -.1845, rx=-20, rz=s_ * -10))]
    pk += [disc(.0105, .040, 'frame', T(s_ * .036, 1.520, -.150, rx=-90), .0015), ring(.0108, .0140, .010, 'secondary', T(s_ * .036, 1.520, -.176, rx=-90), .001), disc(.0050, .043, 'jet', T(s_ * .036, 1.520, -.150, rx=-90), .0008)]
    pk += sum([[p.xf(T(s_ * x, 1.42 + y, z, rx=-90)) for p in bolt(.0018, 'frame')] for x, y, z in [(.038, .060, -.1800), (.034, -.060, -.1800), (.020, -.140, -.1806)]], [])
    pk += [tube([(s_ * .040, 1.33, -.150), (s_ * .062, 1.31, -.146), (s_ * .070, 1.27, -.126), (s_ * .060, 1.235, -.108)], .005, 'rubber', 10, rib=(.006, .0012))]
comp('pack', 'Vector pack', 'spine2', pk, 0, (0, .2, -1.6), 50, 'Spine-mounted power conditioner, heat exchanger and vane drive. Hosts the two dorsal thrusters.', 'chest_frame core back_thruster_L back_thruster_R vane1_L vane1_R', True, group='torso', power=420)

def nozzle_parts(r, h, vanes=16, petals=0):
    """Exhaust nozzle along -Y with throat, turning vanes, cooling ring and heat-tinted bell."""
    o = [lathe([(r * .52, h * .30), (r * .60, 0), (r * .80, -h * .36), (r * .98, -h * .66), (r * 1.0, -h * .70), (r * 1.05, -h * .70), (r * 1.06, -h * .64), (r * .90, -h * .30), (r * .74, .0), (r * .74, h * .30)], 44, 'nozzle'),
         lathe([(0, h * .12), (r * .56, h * .12)], 32, 'jet'), lathe([(0, -h * .22), (r * .10, -h * .14), (r * .17, h * .10)], 24, 'nozzle'), ring(r * .74, r * 1.02, h * .34, 'frame', T(0, h * .02), .0012, 44), ring(r * .98, r * 1.10, h * .10, 'accent', T(0, h * .14), .0008, 44)]
    for k in range(vanes):
        o += [rbox(r * .40, h * .20, .0011, .0003, 'nozzle', T(ry=k * 360 / vanes) @ T(r * .37, h * .02, 0, rx=28))]
    for k in range(10):
        o += [rbox(r * .07, h * .30, r * .13, .0006, 'frame', T(ry=k * 36) @ T(r * 1.05, h * .19, 0))]
    for k in range(petals):
        o += [rbox(r * .10, h * .55, r * 1.9 * math.pi / petals * .92, .0008, 'heat', T(ry=k * 360 / petals) @ T(r * 1.08, -h * .42, 0, rz=8))]
    return o


bt = [p.xf(T(.052, 1.292, -.186, rx=26, rz=-6)) for p in nozzle_parts(.0235, .046, 14, 8)] + [p for p in piston((.030, 1.335, -.168), (.048, 1.300, -.158), .0042, .5)] + piston((.080, 1.335, -.166), (.066, 1.300, -.160), .0042, .5)
comp('back_thruster', 'Dorsal thruster', 'spine2', bt, 1, (.35, -.7, -1.3), 51, 'Gimballed trim thruster. Balances pitching moment from the boot units and adds cruise thrust.', 'pack core', True, group='torso', power=0)
# folded, the three vanes lie on the back like feathers; deployed they fan out
for i, (o, m) in enumerate([([(153, 1.532), (143, 1.548), (131, 1.512), (127, 1.420), (131, 1.320), (143, 1.232), (150, 1.246), (154, 1.340), (155, 1.450)], 'secondary'),
                            ([(154, 1.522), (147, 1.532), (137, 1.496), (134, 1.410), (137, 1.330), (146, 1.268), (152, 1.284), (155, 1.360), (156, 1.450)], 'primary'),
                            ([(155, 1.510), (150, 1.516), (143, 1.478), (141, 1.405), (143, 1.345), (149, 1.304), (153, 1.322), (156, 1.380), (157, 1.450)], 'primary')]):
    v = plate(TR, o, .0042, .0165 + .0056 * i, .0016, .010, m, grid=.0085, inner='frame', grooves=[([(o[0][0] - 2, o[0][1] - .02), (o[4][0] + 6, 1.42), (o[5][0] + 2, o[5][1] + .03)], .0016, .0011)], steps=[([(o[3][0] + 2, 1.440), (o[3][0] + 6.5, 1.446), (o[3][0] + 6.5, 1.380), (o[3][0] + 2.4, 1.384)], -.0010, 'frame', .002)] if i < 2 else [])
    q = TR.at(150, 1.505 - .010 * i, .0190 + .0056 * i)
    v += [disc(.0075, .0040, 'frame', q, .0010, 28), disc(.0038, .0052, 'secondary', q, .0008, 20)]
    comp(f'vane{i + 1}', f'Stabiliser vane {i + 1}', f'vane{i + 1}', v, 0, (.7 + .25 * i, .35, -.9 - .3 * i), 72 + i, 'Folding control surface. Deploys with airspeed to damp roll and yaw.', 'pack', True, group='torso', power=15)

# ---- abdomen (spine1): overlapping lamellae with a pressed centre panel
for i, y0 in enumerate([1.074, 1.126, 1.178, 1.230]):
    a = 39 + i * 1.5
    p = plate(TR, [(-a, y0 + .010), (-14, y0 - .002), (0, y0 - .006), (14, y0 - .002), (a, y0 + .010), (a + 2, y0 + .060), (14, y0 + .058), (0, y0 + .054), (-14, y0 + .058), (-a - 2, y0 + .060)], .0058, .0010 + .0024 * i, .0022, .005, 'shade', gap=.001, grid=.0078, inner='carbon',
              grooves=[([(-a + 2, y0 + .020), (-16, y0 + .008)], .0016, .0012), ([(a - 2, y0 + .020), (16, y0 + .008)], .0016, .0012)],
              steps=[([(-11, y0 + .0080), (0, y0 + .0045), (11, y0 + .0080), (12.5, y0 + .043), (0, y0 + .040), (-12.5, y0 + .043)], .0015, 'ceramic', .003), ([(21, y0 + .019), (33, y0 + .0245), (33.5, y0 + .0285), (21, y0 + .0235)], -.0026, 'frame', .0011), ([(-21, y0 + .019), (-33, y0 + .0245), (-33.5, y0 + .0285), (-21, y0 + .0235)], -.0026, 'frame', .0011)])
    comp(f'abs_{i + 1}', f'Abdominal lamella {i + 1}', 'spine1', p, 0, (0, -.25 + .1 * i, 1), 40 + i, 'Overlapping sliding plate. Four of them let the torso flex 34 degrees without opening a gap.', 'abdomen_frame flank_L flank_R', True, hinge=dict(p=(0, y0, .1), axis=(1, 0, 0), a=18 + 6 * i, lift=(0, -.01, .07)), group='torso')
fk = []
for i, y0 in enumerate([1.070, 1.118, 1.166, 1.214]):
    fk += plate(TR, [(40 + i, y0 + .008), (72, y0 + .002), (106, y0 + .010), (108, y0 + .058), (72, y0 + .054), (42 + i, y0 + .058)], .0055, .0004 + .0024 * i, .0020, .005, 'shade', gap=.001, grid=.0085, inner='carbon', grooves=[([(44, y0 + .020), (72, y0 + .014), (104, y0 + .021)], .0016, .0012)], steps=[([(56, y0 + .028), (92, y0 + .029), (92, y0 + .044), (58, y0 + .043)], -.0012, None, .003), ([(66, y0 + .034), (86, y0 + .0345), (86, y0 + .0385), (66, y0 + .038)], -.0030, 'frame', .0012)])
    fk += plate(TR, [(106, y0 + .010), (140, y0 + .002), (166, y0 + .004), (167, y0 + .054), (140, y0 + .054), (108, y0 + .058)], .0055, .0004 + .0024 * i, .0020, .005, 'primary', gap=.001, grid=.0095, inner='carbon', grooves=[([(112, y0 + .022), (140, y0 + .015), (162, y0 + .017)], .0016, .0012)])
comp('flank', 'Flank lamellae', 'spine1', fk, 0, (1, -.05, .35), 39, 'Side-bend armour, sliding over the waist actuators.', 'abs_1 abs_2 abs_3 abdomen_frame', True, group='torso')
af = [bellows(TR, -180, 180, 1.04, 1.30, 9, -.020, .0045)]
af += both(piston((.075, 1.055, .075), (.070, 1.255, .088), .008, .42) + piston((.118, 1.06, -.01), (.118, 1.25, -.01), .008, .42) + piston((.06, 1.06, -.092), (.055, 1.25, -.095), .008, .42))
af += both([tube([(.040 + k * .009, 1.05, .088 - k * .003), (.044 + k * .009, 1.12, .083 - k * .003), (.036 + k * .010, 1.20, .090 - k * .003), (.044 + k * .008, 1.28, .10 - k * .003)], .0024, ['wireA', 'wireB', 'copper'][k], 7) for k in range(3)])
comp('abdomen_frame', 'Abdominal actuator ring', 'spine1', af, 3, (0, -.1, 0), 12, 'Six linear actuators around a flexible pressure sleeve. Replaces the core muscles under load.', 'chest_frame pelvis_frame', True, group='torso', power=340)
for i in range(6):
    y = 1.095 + i * .049
    b = TR.pn(180, y, .010)[0][0]
    q = [prism([(-.026, -.012), (-.014, -.019), (.014, -.019), (.026, -.012), (.022, .012), (.010, .020), (-.010, .020), (-.022, .012)], .017, .003, 'primary', T(0, y, b[2] + .008, ry=180), .003), rbox(.012, .034, .010, .003, 'frame', T(0, y - .004, b[2] - .012, rx=12)),
         rbox(.062, .009, .011, .003, 'frame', T(0, y - .002, b[2] + .002)), disc(.0055, .070, 'frame', T(-.035, y - .002, b[2] + .002, rz=-90), .001, 18)]
    q += both(piston((.020, y - .002, b[2] - .003), (.020, y + .044, TR.pn(180, y + .049, .010)[0][0][2] - .003), .0036, .5)) if i < 5 else []
    q += [rbox(.0035, .018, .003, .0008, 'led', T(0, y - .002, b[2] - .0172, rx=12))]
    comp(f'vertebra_{i + 1}', f'Spine segment {i + 1}', 'spine1' if i < 3 else 'spine2', q, 2, (0, .06 * (i - 2.5), -1.15), 20 + i, 'Articulated load-bearing vertebra with paired micro-actuators and a strain gauge.', 'chest_frame pelvis_frame pack', True, group='torso', power=25)

# ================================================================ PELVIS
PV = Loft([(.880, 0, -.002, .028, .050, .060), (.92, 0, -.002, .062, .084, .096), (.96, 0, -.004, .112, .104, .122), (1.0, 0, -.005, .156, .112, .128), (1.05, 0, -.005, .152, .110, .121), (1.09, 0, -.005, .143, .106, .112)], 2.4)
PV = Facet(PV, sym(0, 30, 62, 98, 135, 180))
bl = plate(PV, [(.4, 1.028), (44, 1.036), (92, 1.040), (136, 1.036), (179.4, 1.034), (179.4, 1.078), (120, 1.080), (60, 1.078), (.4, 1.070)], .0070, .0075, .0024, .005, 'shade', gap=G, grid=.0085, inner='frame', grooves=[([(22, 1.034), (25, 1.072)], .0018, .0014), ([(62, 1.040), (62, 1.076)], .0018, .0014), ([(120, 1.040), (120, 1.077)], .0018, .0014)],
           steps=[([(30, 1.047), (56, 1.049), (56, 1.067), (31, 1.065)], -.0010, 'secondary', .003), ([(68, 1.050), (112, 1.050), (112, 1.069), (68, 1.068)], .0014, None, .004), ([(126, 1.047), (168, 1.047), (168, 1.066), (126, 1.067)], -.0016, None, .003)], bolts=[(14, 1.040, .0017), (14, 1.062, .0017), (117, 1.059, .0017), (174, 1.056, .0017)])
comp('belt', 'Load belt', 'pelvis', both(bl), 0, (0, .05, 1), 34, 'Closes the suit at the waist and transfers torso load into the leg frames.', 'pelvis_frame abs_1 tasset_L tasset_R', True, group='torso', power=20)
gg = plate(PV, [(-44, 1.036), (0, 1.028), (44, 1.036), (43, .996), (31, .955), (20, .912), (9, .890), (-9, .890), (-20, .912), (-31, .955), (-43, .996)], .0070, .0070, .0024, .007, 'primary', gap=G, grid=.0078, inner='carbon', shape=lambda a, y: .0065 * np.exp(-(a / 13)**2) * np.clip((1.02 - y) / .05, 0, 1),
           grooves=[([(s * 41, 1.010), (s * 20, .988), (s * 13, .940), (s * 9, .894)], .0018, .0014) for s in (-1, 1)], steps=[([(-10, 1.010), (10, 1.010), (6, .972), (0, .962), (-6, .972)], .0012, 'ceramic', .003), ([(24, 1.024), (38, 1.027), (37, 1.004), (25, .996)], -.0014, None, .003), ([(-24, 1.024), (-38, 1.027), (-37, 1.004), (-25, .996)], -.0014, None, .003)], bolts=[(15, 1.020, .0017), (-15, 1.020, .0017)])
comp('pelvis_guard', 'Pelvic guard', 'pelvis', gg, 0, (0, -.35, 1), 32, 'Keeled guard over the lower abdomen and femoral lines.', 'belt pelvis_frame', True, group='torso')
gt = plate(PV, [(118, 1.037), (136, 1.036), (179.4, 1.034), (179.4, .930), (170, .902), (152, .910), (132, .938), (118, .985)], .0070, .0070, .0024, .008, 'shade', gap=G, grid=.0085, inner='carbon', shape=lambda a, y: .0060 * np.exp(-((a - 148) / 18)**2 - ((y - .985) / .035)**2),
           grooves=[([(120, .995), (146, .962), (178, .955)], .0019, .0015), ([(158, 1.034), (160, .958)], .0018, .0014)], steps=[([(128, 1.022), (150, 1.024), (150, 1.000), (130, 1.002)], -.0014, None, .003)], bolts=[(170, 1.022, .0017), (165, .920, .0017)])
comp('glute', 'Rear hip plate', 'pelvis', gt, 0, (.45, -.1, -1), 31, 'Rear armour with seat actuator access.', 'belt pelvis_frame', True, group='torso')
pf = [tube([PV.pn(a, 1.045, -.012)[0][0] for a in range(0, 183, 6)], .0095, 'titan', 14), tube([PV.pn(a, .985, -.016)[0][0] for a in range(24, 160, 6)], .0075, 'titan', 12), lathe([(0, .030), (.018, .025), (.030, .008), (.032, -.004), (.026, -.018), (.014, -.024)], 32, 'chrome', T(.112, 1.0, 0)), ring(.032, .042, .024, 'frame', T(.112, .992, 0), .003), ring(.042, .046, .008, 'accent', T(.112, 1.0, 0), .001)]
pf += piston((.03, 1.03, .05), (.098, .985, .040), .008, .42) + piston((.03, 1.03, -.06), (.098, .985, -.045), .008, .42) + [disc(.020, .040, 'frame', T(.055, 1.0, -.04, rz=-90), .003), disc(.013, .046, 'accent', T(.055, 1.0, -.04, rz=-90), .002)]
comp('pelvis_frame', 'Pelvic frame', 'pelvis', both(pf) + [rbox(.090, .040, .050, .006, 'titan', T(0, 1.02, -.045)), rbox(.060, .030, .030, .005, 'frame', T(0, 1.02, .040))], 3, (0, -.2, 0), 8, 'Hip yoke with two 340 Nm rotary actuators; root of the leg load path.', 'abdomen_frame femur_frame_L femur_frame_R belt', True, group='torso', power=380)
TL = Loft([(.86, 0, -.002, .204, .100, .112), (.92, 0, -.002, .199, .106, .118), (.97, 0, -.003, .188, .110, .124), (1.01, 0, -.004, .173, .110, .124), (1.05, 0, -.005, .158, .109, .120)], 2.2)
TL = Facet(TL, sym(0, 48, 90, 132, 180))
ts = plate(TL, [(52, 1.030), (92, 1.038), (130, 1.030), (133, .985), (124, .925), (108, .892), (90, .880), (72, .892), (58, .925), (49, .985)], .0080, .0060, .0028, .012, 'primary', gap=G, grid=.0085, inner='carbon', crown=.002,
           grooves=[([(53, .960), (68, .930), (90, .918), (112, .930), (129, .960)], .0019, .0015)], steps=[(OCT(91, .996, 14.5, .031, 26), .0020, None, .0006), (OCT(91, .996, 11.0, .0235, 24), -.0008, 'secondary', .0006), (OCT(91, .996, 8.2, .0175, 22), .0014, 'primary', .0006), (OCT(91, .996, 3.0, .0064, 14), -.0018, 'frame', .0004)], bolts=[(64, 1.022, .0017), (118, 1.022, .0017), (90, .897, .0017)])
ts += [rbox(.028, .012, .046, .003, 'frame', T(.152, 1.022, 0))]
comp('tasset', 'Hip shield', 'pelvis', ts, 0, (1, -.05, 0), 36, 'Floating hip shield that swings with the thigh to keep the joint covered.', 'belt femur_frame thigh_outer', True, group='leg')

# ================================================================ ARM (joint space)
# shoulder dome: its axis leans towards the neck, so the pole hides under the trapezius and the lames wrap over the deltoid
PDM = np.array(T(-.006, -.002, 0, rz=30))
PD = Loft([(-.128, .000, 0, .080, .090, .090), (-.09, .001, 0, .094, .102, .104), (-.045, .001, 0, .103, .110, .113), (.0, 0, 0, .1035, .110, .113), (.04, -.001, 0, .093, .099, .102), (.068, -.003, 0, .074, .078, .081), (.088, -.005, 0, .050, .053, .055), (.099, -.006, 0, .028, .030, .031)], 2.15, M=PDM)
PD = Facet(PD, [90, 48, 132, 8, 172, -32, 212, -90])
pp = plate(PD, [(-44, .078), (0, .086), (90, .092), (180, .086), (224, .078), (218, .030), (198, -.006), (142, -.018), (90, -.036), (38, -.018), (-18, -.006), (-38, .030)], .0080, .0095, .0026, .004, 'primary', grid=.0076, inner='carbon', shape=lambda a, y: .0150 * np.exp(-((y - .034) / .015)**2) * np.exp(-((a - 90) / 84)**4),
           grooves=[([(-30, .060), (90, .068), (210, .060)], .0020, .0016), ([(20, .018), (36, -.016)], .0019, .0015), ([(160, .018), (144, -.016)], .0019, .0015)],
           steps=[([(52, .014), (128, .014), (120, -.010), (90, -.024), (60, -.010)], .0014, 'ceramic', .002), ([(80, .008), (100, .008), (97, -.004), (90, -.010), (83, -.004)], -.0016, 'carbon', .001), ([(-8, .016), (14, .014), (10, .006), (-8, .008)], -.0030, 'frame', .001), ([(188, .016), (166, .014), (170, .006), (188, .008)], -.0030, 'frame', .001)], bolts=[(44, .052, .0018), (136, .052, .0018), (0, .052, .0018), (180, .052, .0018)])
for i in range(3):  # feathers: each tucks under the one above, dark bars along the tips as on the wing of the bird
    y0, w = -.004 - .025 * i, 4 * i
    pp += plate(PD, [(6 + w, y0), (90, y0 - .010), (174 - w, y0), (182 - w, y0 - .026), (152 - w, y0 - .034), (120, y0 - .040), (90, y0 - .058), (60, y0 - .040), (28 + w, y0 - .034), (-2 + w, y0 - .026)], .0052, .0062 - .0044 * i, .0020, .0025, 'secondary', grid=.0080, inner='carbon', grooves=[([(12 + w, y0 - .021), (90, y0 - .036), (168 - w, y0 - .021)], .0017, .0013)],
                steps=[([(a - 5, y1), (a + 5, y1), (a + 3.4, y1 - .009), (a, y1 - .013), (a - 3.4, y1 - .009)], -.0010, 'carbon', .001) for a, y1 in ((90, y0 - .040), (68, y0 - .031), (112, y0 - .031), (44, y0 - .026), (136, y0 - .026))])
pp += [lathe([(0, .1040), (.020, .1030), (.034, .0995), (.047, .0920), (.0525, .0875), (.0520, .0840), (.030, .0860), (0, .0880)], 64, 'shade', M=T(-.006, -.002, 0, rz=30) @ T(-.0045, 0, 0))]
comp('pauldron', 'Pauldron', 'shoulder', pp, 0, (1, .75, 0), 64, 'A deltoid dome over two sliding lames, so the shoulder stays covered through its whole travel.', 'shoulder_joint collar chest', group='arm', power=30)
# annular bearing: the pilot's arm passes through it
sj = [ring(.055, .061, .024, 'chrome', T(.004, .006, 0, rz=62), .002, 56), ring(.060, .071, .016, 'frame', T(0, .004, 0, rz=62), .003, 56), ring(.071, .0745, .008, 'accent', T(-.003, .002, 0, rz=62), .001, 56), rbox(.030, .026, .040, .005, 'titan', T(-.040, .052, 0, rz=30))]
sj += sum([[p.xf(T(-.012, .010, 0, rz=62) @ T(math.sin(q * .5236) * .0655, .0165, math.cos(q * .5236) * .0655)) for p in bolt(.0024, 'chrome')] for q in range(12)], [])
sj += [tube([(-.06, .02, .03), (-.02, .045, .038), (.02, .030, .046), (.032, -.03, .038)], .0055, 'rubber', 10, rib=(.0065, .0013)), tube([(-.06, .02, -.03), (-.02, .045, -.038), (.02, .030, -.046), (.032, -.03, -.038)], .0055, 'rubber', 10, rib=(.0065, .0013)), disc(.016, .05, 'frame', T(-.075, -.02, 0, rz=-90), .003)]
comp('shoulder_joint', 'Shoulder gimbal', 'upperarm', sj, 2, (.8, .3, 0), 14, 'Three-axis spherical joint with integrated torque sensor. 280 Nm continuous.', 'chest_frame humerus_frame pauldron', group='arm', power=210)
UA = Loft([(0, 0, 0, .062, .064, .064), (-.06, .001, 0, .069, .074, .071), (-.13, .002, .002, .071, .079, .072), (-.20, .001, 0, .064, .068, .067), (-.265, 0, 0, .055, .058, .061), (-.30, 0, 0, .052, .054, .057)], 2.3)
UA = Facet(UA, [90, 45, 135, 0, 180, -45, -90, -135])
bo = plate(UA, [(8, -.066), (90, -.054), (172, -.066), (172, -.250), (150, -.266), (90, -.272), (36, -.250), (8, -.224)], .0068, .0030, .0024, .008, 'secondary', gap=G, grid=.0085, inner='carbon', shape=lambda a, y: .0035 * np.exp(-((a - 90) / 26)**2) * ERR(y, -.140, .07),
           grooves=[([(14, -.120), (60, -.112), (120, -.112), (168, -.120)], .0018, .0014), ([(58, -.113), (52, -.240)], .0018, .0014), ([(122, -.113), (128, -.246)], .0018, .0014)],
           steps=[([(68, -.126), (112, -.126), (108, -.206), (90, -.216), (72, -.206)], -.0016, None, .004), ([(80, -.140), (100, -.140), (98, -.186), (82, -.186)], .0016, None, .003), ([(18, -.140), (44, -.136), (42, -.200), (20, -.192)], .0013, None, .004), *gills(136, 164, -.200, .0095, 4, .0042, .0008)], bolts=[(20, -.082, .0017), (160, -.082, .0017), (74, -.234, .0017), (108, -.234, .0017)])
comp('arm_outer', 'Upper arm outer shell', 'upperarm', bo, 0, (1, 0, .1), 56, 'Outer biceps armour with a passive radiator panel.', 'humerus_frame pauldron', hinge=dict(p=(0, -.15, -.066), axis=(0, 1, 0), a=66, lift=(.03, 0, 0)), group='arm')
bi = plate(UA, [(172, -.084), (270, -.098), (368, -.084), (368, -.214), (330, -.232), (270, -.244), (210, -.262), (172, -.250)], .0058, .0030, .0022, .008, 'shade', gap=G, grid=.0095, inner='carbon', grooves=[([(178, -.130), (270, -.128), (362, -.130)], .0018, .0014), ([(236, -.129), (240, -.236)], .0018, .0014), ([(304, -.129), (300, -.230)], .0018, .0014)], steps=[([(250, -.150), (290, -.150), (286, -.206), (254, -.206)], -.0016, 'frame', .004)], bolts=[(184, -.206, .0017), (356, -.202, .0017)])
comp('arm_inner', 'Upper arm inner shell', 'upperarm', bi, 0, (-.9, 0, -.25), 55, 'Inner shell, shaped to clear the rib armour.', 'humerus_frame arm_outer', hinge=dict(p=(0, -.15, .066), axis=(0, 1, 0), a=40, lift=(-.02, 0, 0)), group='arm')
hf = [lathe([(0, -.03), (.019, -.032), (.021, -.045), (.014, -.062), (.0125, -.15), (.014, -.236), (.022, -.255), (.022, -.272), (0, -.274)], 28, 'titan'), rbox(.030, .018, .034, .004, 'titan', T(0, -.050, 0)), rbox(.034, .022, .036, .004, 'titan', T(0, -.256, 0))]
hf += piston((0, -.052, .034), (0, -.262, .036), .0098, .42) + piston((0, -.052, -.034), (0, -.262, -.036), .0098, .42) + piston((.032, -.066, .006), (.030, -.230, .006), .0062, .45)
hf += [tube([(-.026 + .003 * k, -.02, .018 - k * .010), (-.034, -.09, .016 - k * .010), (-.030, -.17, .018 - k * .010), (-.028, -.27, .014 - k * .009)], .0023, ['wireA', 'wireB', 'copper', 'accent'][k], 7) for k in range(4)] + [ring(.030, .038, .006, 'frame', T(0, -.074, 0)), ring(.028, .036, .006, 'frame', T(0, -.224, 0)), rbox(.012, .046, .024, .002, 'board', T(.030, -.150, -.012)), rbox(.004, .010, .010, .001, 'led', T(.0365, -.142, -.012))]
comp('humerus_frame', 'Humerus actuator frame', 'upperarm', hf, 3, (.25, 0, -.1), 15, 'Load strut with biceps and triceps hydraulic actuators and the arm data bus.', 'shoulder_joint elbow_joint', group='arm', power=190)
EL = Loft([(-.06, 0, 0, .046, .050, .062), (-.02, 0, 0, .050, .052, .070), (.02, 0, 0, .050, .052, .070), (.055, 0, 0, .046, .050, .060)], 2.2)
ej = [disc(0.029, 0.012, 'frame', T(-0.052, 0, 0, rz=-90), 0.002, 36), disc(0.029, 0.012, 'frame', T(0.04, 0, 0, rz=-90), 0.002, 36), ring(.024, .034, .010, 'frame', T(-.054, 0, 0, rz=-90), .002), ring(.024, .034, .010, 'frame', T(.044, 0, 0, rz=-90), .002), disc(0.013, 0.016, 'accent', T(-0.057, 0, 0, rz=-90), 0.002, 28), disc(0.013, 0.016, 'accent', T(0.041, 0, 0, rz=-90), 0.002, 28), disc(0.006, 0.019, 'frame', T(-0.06, 0, 0, rz=-90), 0.001, 18), disc(0.006, 0.019, 'frame', T(0.041, 0, 0, rz=-90), 0.001, 18), bellows(Loft([(-.06, 0, 0, .040, .042, .044), (.06, 0, 0, .040, .042, .044)], 2.2), -180, 180, -.05, .05, 9, 0, .0014)]
ej += sum([[p.xf(T(.0545, math.cos(q * 1.047) * .029, math.sin(q * 1.047) * .029, rz=-90)) for p in bolt(.0022, 'frame')] for q in range(6)], [])
comp('elbow_joint', 'Elbow drive', 'forearm', ej, 2, (.9, 0, 0), 16, 'Harmonic-drive hinge, 190 Nm, with an absolute encoder.', 'humerus_frame forearm_frame', group='arm', power=150)
# side caps over the elbow axle, in the suit's own metal
EC = Loft([(-.07, .001, 0, .0650, .062, .072), (-.02, 0, 0, .0620, .060, .073), (.02, 0, 0, .0600, .058, .072), (.07, 0, 0, .0590, .057, .068)], 2.3)
EC = Facet(EC, [90, 45, 135, 0, 180, -45, -90, -135])
ec = plate(EC, [(66, .020), (92, .040), (130, .056), (180, .064), (230, .056), (268, .040), (294, .020), (300, -.018), (284, -.040), (240, -.050), (180, -.066), (120, -.050), (76, -.040), (60, -.018)], .0068, .0062, .0026, .012, 'primary', grid=.0082, inner='carbon', shape=lambda a, y: .0070 * np.exp(-((a - 180) / 16)**2) * ERR(y, .006, .040),
           grooves=[([(116, .018), (150, .028), (210, .028), (244, .018)], .0018, .0014)], steps=[*[(OCT(a, -.002, 14.5, .0155, 22), .0018, None, .0005) for a in (90, 270)], *[(OCT(a, -.002, 10.5, .0112, 20), -.0012, 'secondary', .0005) for a in (90, 270)], *[(OCT(a, -.002, 6, .0064, 16), -.0016, 'frame', .0004) for a in (90, 270)], ([(158, .018), (202, .018), (198, -.030), (180, -.042), (162, -.030)], .0015, None, .004), ([(122, .004), (142, .008), (142, -.020), (126, -.018)], -.0014, 'secondary', .003), ([(238, .004), (218, .008), (218, -.020), (234, -.018)], -.0014, 'secondary', .003)], bolts=[(134, .038, .0017), (226, .038, .0017)])
for y0, rr in ((.026, .0535), (.002, .0550), (-.022, .0565)):  # crook of the elbow: thin sliding lames over the sleeve
    el = Loft([(y0 - .02, 0, 0, rr, rr - .003, rr), (y0 + .02, 0, 0, rr, rr - .003, rr)], 2.2)
    ec += plate(el, [(-58, y0 - .011), (0, y0 - .015), (58, y0 - .011), (58, y0 + .012), (0, y0 + .009), (-58, y0 + .012)], .0030, 0, .0013, .003, 'frame', grid=.009)
comp('elbow_cap', 'Elbow guard', 'forearm', ec, 0, (.1, 0, -1), 57, 'Guard that also stops hyperextension.', 'elbow_joint', group='arm')
FA = Loft([(.01, 0, 0, .053, .054, .058), (-.03, .001, 0, .0640, .066, .071), (-.075, .003, .001, .0725, .076, .078), (-.13, .002, .001, .0690, .072, .072), (-.19, .001, 0, .0590, .060, .060), (-.245, 0, 0, .0500, .051, .052), (-.285, 0, 0, .0465, .048, .048)], 2.45)
FA = Facet(FA, [20, 62, 104, 150, 196, 240, 290, 335])
fo = plate(FA, [(4, -.046), (40, -.028), (90, -.018), (140, -.022), (176, -.034), (176, -.248), (140, -.262), (90, -.266), (40, -.262), (4, -.248)], .0070, .0035, .0026, .008, 'shade', gap=G, grid=.0085, inner='carbon', shape=lambda a, y: .0050 * np.exp(-((a - 92 - (y + .13) * 120) / 9)**2) * np.clip((-y - .02) / .03, 0, 1),
           grooves=[([(10, -.074), (50, -.056), (76, -.050)], .0019, .0015), ([(108, -.050), (150, -.062), (172, -.072)], .0019, .0015), ([(8, -.206), (90, -.218), (172, -.206)], .0019, .0015), ([(48, -.057), (54, -.212)], .0018, .0014), ([(146, -.062), (138, -.212)], .0018, .0014)],
           steps=[([(16, -.092), (44, -.082), (48, -.180), (19, -.186)], -.0018, None, .005), *gills(21, 43, -.170, .0110, 7, .0052, .0016), ([(112, -.076), (136, -.080), (131, -.186), (110, -.186)], .0015, None, .005), ([(60, -.232), (120, -.232), (118, -.250), (62, -.250)], -.0010, 'secondary', .003), ([(60, -.092), (66, -.088), (70, -.186), (64, -.190)], -.0028, 'frame', .0015)], bolts=[(12, -.060, .0017), (168, -.056, .0017), (12, -.236, .0017), (168, -.236, .0017), (124, -.066, .0017)])
fo += plate(FA, [(50, -.066), (72, -.036), (112, -.036), (136, -.066), (130, -.172), (106, -.228), (76, -.228), (54, -.172)], .0056, .0106, .0022, .004, 'primary', grid=.0082, inner='carbon', shape=lambda a, y: .0080 * np.exp(-((a - 94) / 7)**2) * np.clip((-y - .03) / .03, 0, 1), grooves=[([(55, -.086), (94, -.070), (132, -.086)], .0019, .0015)],
            steps=[([(66, -.104), (82, -.098), (84, -.200), (74, -.196)], -.0016, 'ceramic', .002), ([(106, -.098), (122, -.104), (116, -.190), (106, -.200)], -.0016, None, .003)], bolts=[(62, -.070, .0017), (126, -.070, .0017), (94, -.216, .0017)])
fo += plate(FA, [(10, -.200), (46, -.200), (68, -.240), (112, -.240), (134, -.200), (170, -.200), (170, -.240), (90, -.262), (10, -.240)], .0046, .0108, .0018, .004, 'secondary', grid=.0086, inner='carbon')
comp('forearm_outer', 'Forearm outer shell', 'forearm', fo, 0, (1, 0, .15), 58, 'Outer gauntlet with the wrist coolant exhaust and vane rail.', 'forearm_frame fin1 wrist', hinge=dict(p=(0, -.14, -.062), axis=(0, 1, 0), a=70, lift=(.03, 0, 0)), group='arm')
fi = plate(FA, [(176, -.034), (220, -.026), (270, -.040), (320, -.044), (364, -.046), (364, -.248), (320, -.260), (270, -.264), (220, -.260), (176, -.248)], .0062, .0030, .0024, .008, 'shade', gap=G, grid=.0095, inner='carbon',
           grooves=[([(180, -.078), (270, -.070), (360, -.080)], .0019, .0015), ([(180, -.206), (270, -.216), (360, -.206)], .0019, .0015)], steps=[([(236, -.092), (304, -.092), (298, -.192), (242, -.192)], -.0016, 'secondary', .005), ([(248, -.104), (292, -.104), (288, -.180), (252, -.180)], .0014, 'primary', .004), ([(266, -.120), (274, -.120), (274, -.166), (266, -.166)], -.0020, 'led', .001)], bolts=[(188, -.060, .0017), (352, -.064, .0017), (188, -.236, .0017), (352, -.236, .0017)])
comp('forearm_inner', 'Forearm inner shell', 'forearm', fi, 0, (-1, 0, .15), 57, 'Inner gauntlet; houses the palm feed line and a status strip the pilot can read at a glance.', 'forearm_frame wrist', hinge=dict(p=(0, -.14, .062), axis=(0, 1, 0), a=48, lift=(-.02, 0, 0)), group='arm')
ff = [lathe([(.012, -.03), (.013, -.045), (.0085, -.06), (.0085, -.21), (.012, -.23), (.012, -.25), (0, -.25)], 22, 'titan', T(0, 0, .016)), lathe([(.012, -.03), (.013, -.045), (.0085, -.06), (.0085, -.21), (.012, -.23), (.012, -.25), (0, -.25)], 22, 'titan', T(0, 0, -.018)), rbox(.034, .016, .060, .004, 'titan', T(0, -.052, 0)), rbox(.030, .014, .054, .004, 'titan', T(0, -.232, 0)), rbox(.016, .010, .044, .002, 'frame', T(0, -.14, 0))]
ff += piston((.030, -.052, .014), (.026, -.224, .012), .0088, .42) + piston((.030, -.052, -.016), (.026, -.224, -.014), .0088, .42) + [disc(.016, .070, 'frame', T(-.026, -.125, 0), .003), ring(.0155, .018, .010, 'accent', T(-.026, -.115, 0)), ring(.0155, .018, .006, 'accent', T(-.026, -.070, 0)), tube([(-.02, -.02, 0), (-.034, -.06, .022), (-.034, -.14, .026), (-.026, -.21, .012), (-.02, -.262, 0)], .0068, 'copper', 12), tube([(.01, -.02, .034), (.004, -.09, .040), (.004, -.17, .036), (.0, -.25, .026)], .0024, 'wireA', 7), tube([(.014, -.02, .034), (.009, -.09, .041), (.009, -.17, .037), (.006, -.25, .026)], .0024, 'wireB', 7)]
comp('forearm_frame', 'Forearm actuator frame', 'forearm', ff, 3, (.2, 0, -.1), 17, 'Twin struts, grip hydraulics and the high-current line to the palm thruster.', 'elbow_joint wrist palm_thruster', group='arm', power=170)
# trim vanes lie flush on the rear of the gauntlet when folded
for i, o in enumerate([[(140, -.070), (166, -.082), (168, -.170), (158, -.222), (150, -.214), (140, -.150)], [(143, -.084), (161, -.092), (163, -.160), (155, -.200), (150, -.192), (143, -.146)]]):
    v = plate(FA, o, .0036, .0118 + .0046 * i, .0014, .006, ['primary', 'secondary'][i], grid=.0075, inner='frame', grooves=[([(o[0][0] + 5, o[0][1] - .018), (o[3][0] - 2, o[3][1] + .020)], .0015, .0010)])
    q = FA.at(150, o[0][1] - .012, .0140 + .0046 * i)
    o_ = W[f'fin{i + 1}'] - W['forearm']
    v += [disc(.0062, .0040, 'frame', q, .0008, 24), disc(.0030, .0052, 'secondary', q, .0006, 16)]
    v = [Part(p.v - o_, p.f, p.mat, p.uv) for p in v]
    comp(f'fin{i + 1}', f'Forearm trim vane {i + 1}', f'fin{i + 1}', v, 0, (1.3 + .3 * i, 0, -.8), 74 + i, 'Small aerodynamic trim surface. Opens with the roll command.', 'forearm_outer', group='arm', power=8)
WR = Loft([(-.315, 0, 0, .030, .041, .041), (-.285, 0, 0, .0410, .0445, .0445), (-.25, 0, 0, .0465, .0475, .0475)], 2.4)
wr = []
for i, (y0, m) in enumerate([(-.276, 'secondary'), (-.287, 'frame'), (-.298, 'primary')]):
    for a0 in (0, 180):
        wr += plate(WR, [(a0 + .5, y0), (a0 + 90, y0), (a0 + 179.5, y0), (a0 + 179.5, y0 + .0125), (a0 + 90, y0 + .0125), (a0 + .5, y0 + .0125)], .0042, .0015 - .0016 * i, .0014, .002, m, grid=.008)
wr += [bellows(Loft([(-.318, 0, 0, .026, .036, .036), (-.25, 0, 0, .034, .038, .038)], 2.4), -180, 180, -.314, -.262, 5, 0, .0022)]
comp('wrist', 'Wrist coupling', 'forearm', wr, 2, (.3, -.8, 0), 18, 'Quick-release bayonet with three sliding cuffs and slip contacts for power and data.', 'forearm_frame palm', group='arm', power=45)
# ---- hand: a metal glove. The back of the hand is one shell over the tendon block, knuckles are separate caps
HD = Loft([(.012, .000, 0, .0200, .040, .040), (-.02, .001, .001, .0225, .0445, .0435), (-.055, .001, .001, .0225, .0475, .0465), (-.085, 0, 0, .0195, .0475, .0465), (-.102, -.001, 0, .0155, .0455, .0445)], 2.9)
hb = [rbox(.024, .092, .080, .008, 'frame', T(0, -.048, 0), 3)]
hb += plate(HD, [(14, .008), (90, .010), (166, .008), (170, -.040), (164, -.080), (90, -.084), (16, -.080), (10, -.040)], .0052, .0022, .0020, .006, 'primary', grid=.0062, inner='carbon', shape=lambda a, y: sum(.0016 * np.exp(-((a - q) / 7)**2) for q in (43, 76, 104, 137)) * np.clip((-y - .03) / .03, 0, 1),
            grooves=[([(18, -.014), (90, -.020), (162, -.014)], .0016, .0012), ([(60, -.020), (59, -.082)], .0014, .0011), ([(90, -.021), (90, -.083)], .0014, .0011), ([(120, -.020), (121, -.082)], .0014, .0011)], steps=[([(66, .002), (114, .002), (108, -.013), (72, -.013)], -.0010, 'secondary', .003)], bolts=[(26, -.004, .0014), (154, -.004, .0014)])
hb += plate(HD, [(170, .004), (196, .002), (202, -.030), (200, -.078), (166, -.078), (171, -.040)], .0042, .0012, .0016, .004, 'primary', grid=.0072) + plate(HD, [(-20, .002), (10, .004), (9, -.012), (-14, -.014)], .0042, .0012, .0014, .003, 'primary', grid=.0072)
for z in FZ:
    kn = Loft([(-.0115, 0, 0, .0095, .0092, .0092), (0, 0, 0, .0115, .0100, .0100), (.0115, 0, 0, .0095, .0092, .0092)], 2.4, M=T(.0065, -.091, z))
    hb += plate(kn, [(18, .0085), (90, .0110), (162, .0085), (162, -.0080), (90, -.0100), (18, -.0080)], .0032, .0010, .0013, .003, 'primary', grid=.0040, crown=.0010)
hb += [disc(.013, .014, 'frame', T(-.006, -.030, .034, rx=90), .002), rbox(.020, .032, .016, .005, 'frame', T(-.007, -.030, .038), 3), rbox(.0060, .076, .072, .0025, 'rubber', T(-.0125, -.050, 0))]
hb += [tube([(-.004, -.080, z), (-.002, -.094, z), (0, -.102, z)], .0040, 'frame', 10) for z in FZ]
comp('palm', 'Hand chassis', 'hand', hb, 1, (.6, -.35, 0), 48, 'Metacarpal block with four tendon drives, knuckle caps and the thumb gimbal.', 'wrist palm_thruster index1 middle1 ring1 pinky1 thumb1', group='hand', power=60)
pt = [p.xf(T(-.0165, -.052, 0, rz=-90)) for p in nozzle_parts(.0225, .020, 14)] + [ring(.0245, .0325, .007, 'primary', T(-.0115, -.052, 0, rz=90), .0018), ring(.0255, .0285, .0025, 'glow', T(-.0180, -.052, 0, rz=90), .0006)]
pt += sum([[p.xf(T(-.0182, -.052 + math.cos(R(a)) * .0305, math.sin(R(a)) * .0305, rz=90)) for p in bolt(.0017, 'chrome')] for a in range(30, 390, 60)], [])
comp('palm_thruster', 'Palm thruster', 'hand', pt, 1, (-1.2, -.2, 0), 49, 'Vectored plasma jet, 2.1 kN. Balance and precision control in the hover.', 'palm forearm_frame core', group='hand', power=0)


def phalanx(L_, w, tip):
    s = Loft([(.006, 0, 0, w * .46, w * .45, w * .45), (-L_ * .3, 0, 0, w * .48, w * .47, w * .47), (-L_ * .8, 0, 0, w * .445, w * .435, w * .435)] + ([(-L_ * .97, -.0005, 0, w * .36, w * .36, w * .36), (-L_ - .003, -.001, 0, w * .12, w * .12, w * .12)] if tip else [(-L_ - .001, 0, 0, w * .42, w * .42, w * .42)]), 2.5)
    A = np.linspace(-180, 180, 25)
    ys = np.linspace(.004, -L_ - (.003 if tip else -.002), 9)
    V = np.concatenate([s.raw(A, np.full(25, y)) for y in ys])
    f = []
    for i in range(8):
        for j in range(24):
            p = i * 25 + j
            f += [(p, p + 25, p + 26), (p, p + 26, p + 1)]
    f += [(0, j, j + 1) for j in range(1, 24)] + [(200, 200 + j + 1, 200 + j) for j in range(1, 24)]
    o = [Part(V, f, 'frame', np.stack([V[:, 2], V[:, 1]], 1))]
    # two sliding scales over the back and sides of each segment, a grip pad inside
    e = -L_ * (1.0 if tip else .93)
    o += plate(s, [(2, -L_ * .40), (90, -L_ * .34), (178, -L_ * .40), (176, e + .002), (90, e - (0 if tip else .001)), (4, e + .002)], .0021, .0006, .0009, .0025, 'primary', grid=.0042)
    o += plate(s, [(-6, .0050), (90, .0065), (186, .0050), (182, -L_ * .46), (90, -L_ * .56), (-2, -L_ * .46)], .0023, .0021, .0010, .0030, 'primary', grid=.0040, grooves=[([(8, -L_ * .28), (90, -L_ * .36), (172, -L_ * .28)], .0011, .0008)])
    o += plate(s, [(212, -L_ * .12), (328, -L_ * .12), (326, -L_ * .86), (214, -L_ * .86)], .0015, .0003, .0006, .002, 'rubber', grid=.005)
    o += [disc(w * .30, w * 1.10, 'frame', T(0, .0005, -w * .55, rx=90), .0009, 22), disc(w * .16, w * 1.16, 'secondary', T(0, .0005, -w * .58, rx=90), .0005, 14)]
    return o


for i, n in enumerate(FN):
    for k in range(3):
        comp(f'{n}{k + 1}', f'{n.capitalize()} finger, {["proximal", "middle", "distal"][k]} segment', f'{n}{k + 1}', phalanx(FL[i][k], [.0200, .0188, .0174][k] * (.92 if n == 'pinky' else 1), k == 2), 1, (.12 - .1 * k, -.8 - .75 * k, FZ[i] * 22), 76 + i, 'Tendon-driven finger segment with a pressure-sensing pad.', 'palm' if k == 0 else f'{n}{k}', group='hand', power=6)
for k, (L_, w) in enumerate([(.040, .0235), (.030, .0212), (.027, .0195)]):
    comp(f'thumb{k + 1}', f'Thumb, {["metacarpal", "proximal", "distal"][k]} segment', f'thumb{k + 1}', phalanx(L_, w, k == 2), 1, (-.3, -.4 - .7 * k, 1.1 + .3 * k), 80, 'Opposable thumb segment on a two-axis gimbal.', 'palm' if k == 0 else f'thumb{k}', group='hand', power=6)

# ================================================================ LEG (joint space)
TH = Loft([(.02, -.012, 0, .066, .078, .088), (-.03, -.004, 0, .082, .093, .102), (-.09, .003, .001, .0945, .107, .111), (-.18, .005, .002, .0970, .109, .105), (-.30, .002, .001, .0850, .095, .089), (-.40, 0, 0, .0720, .079, .076), (-.46, 0, 0, .0670, .073, .071)], 2.3, [(48, -.17, 24, .09, .0040), (12, -.24, 16, .12, .0030)])
TH = Facet(TH, [0, 34, 72, 112, 150, 190, 235, 280, 325])
tf = plate(TH, [(-46, -.088), (-20, -.056), (20, -.028), (62, -.016), (64, -.200), (58, -.350), (30, -.386), (0, -.394), (-30, -.386), (-50, -.346), (-54, -.200)], .0080, .0040, .0028, .010, 'shade', gap=G, grid=.0088, inner='carbon', shape=lambda a, y: .0040 * np.exp(-((a - 6) / 14)**2) * ERR(y, -.20, .13) + .0030 * ERR(y, -.352, .022),
           grooves=[([(-50, -.134), (-10, -.104), (62, -.082)], .0020, .0016), ([(-14, -.106), (-18, -.300), (-30, -.384)], .0020, .0016), ([(30, -.092), (34, -.300), (30, -.384)], .0020, .0016), ([(-50, -.312), (-18, -.322), (8, -.330), (34, -.322), (60, -.312)], .0020, .0016)],
           steps=[([(-8, -.146), (25, -.142), (28, -.296), (8, -.312), (-11, -.296)], .0018, None, .006), ([(-1, -.166), (18, -.164), (19, -.232), (8, -.240), (-3, -.232)], -.0014, None, .004), ([(-46, -.176), (-22, -.166), (-24, -.284), (-46, -.284)], -.0014, None, .005), ([(40, -.140), (58, -.136), (58, -.158), (41, -.160)], -.0014, None, .003), *[(STR(42 + i * .4, -.200 - i * .012, 56 - i * .3, -.194 - i * .012, .0052), -.0040, 'frame', .0014) for i in range(4)], ([(-14, -.346), (0, -.350), (14, -.346), (12, -.366), (0, -.372), (-12, -.366)], -.0014, 'frame', .003)],
           bolts=[(-40, -.108, .0019), (54, -.036, .0019), (-42, -.332, .0019), (52, -.332, .0019), (-8, -.080, .0019)])
tf += plate(TH, [(-30, -.078), (6, -.054), (46, -.062), (51, -.186), (36, -.258), (8, -.296), (-20, -.258), (-39, -.178)], .0056, .0122, .0022, .004, 'primary', grid=.0086, inner='carbon', shape=lambda a, y: .0070 * np.exp(-((a - 8) / 7)**2), grooves=[([(-26, -.112), (8, -.092), (45, -.100)], .0019, .0015)],
            steps=[([(s * a + 8, y) for a, y in [(7, -.128), (17, -.120), (19, -.196), (7, -.244)]], -.0016, m, .003) for s, m in ((-1, None), (1, 'secondary'))], bolts=[(-24, -.090, .0018), (40, -.076, .0018), (-28, -.186, .0018), (42, -.186, .0018)])
tf += plate(TH, [(-46, -.206), (-26, -.276), (3, -.314), (3, -.372), (-26, -.362), (-46, -.322)], .0050, .0118, .0020, .004, 'primary', grid=.0090, inner='carbon', grooves=[([(-40, -.256), (-22, -.316), (2, -.342)], .0018, .0014)], bolts=[(-40, -.318, .0017)])
tf += plate(TH, [(57, -.206), (42, -.276), (13, -.314), (13, -.372), (36, -.362), (54, -.330)], .0050, .0118, .0020, .004, 'secondary', grid=.0090, inner='carbon', steps=[([(a - 3.4, y), (a + 3.4, y - .003), (a + 2.4, y - .020), (a - 1, y - .024)], -.0010, 'carbon', .001) for a, y in ((24, -.326), (34, -.318), (44, -.302))], bolts=[(50, -.322, .0017)])
comp('thigh_front', 'Thigh front plate', 'thigh', tf, 0, (.1, 0, 1), 28, 'Main thigh armour over the quadriceps actuators.', 'femur_frame thigh_outer knee_cap', hinge=dict(p=(-.070, -.22, .05), axis=(0, 1, 0), a=-58, lift=(0, 0, .04)), group='leg')
to = plate(TH, [(62, -.016), (110, -.010), (152, -.034), (158, -.200), (150, -.346), (110, -.380), (76, -.372), (58, -.350), (64, -.200)], .0078, .0038, .0026, .010, 'secondary', gap=G, grid=.0088, inner='carbon', shape=lambda a, y: .0040 * np.exp(-((a - 108) / 20)**2) * ERR(y, -.16, .10),
           grooves=[([(64, -.082), (110, -.094), (154, -.104)], .0020, .0016), ([(64, -.300), (106, -.316), (150, -.300)], .0020, .0016), ([(90, -.092), (88, -.308)], .0019, .0015), ([(130, -.100), (132, -.306)], .0019, .0015)],
           steps=[([(94, -.144), (126, -.144), (127, -.284), (110, -.296), (93, -.284)], -.0018, None, .005), *gills(97, 123, -.276, .0125, 10, .0058, .0010), ([(78, -.326), (106, -.336), (106, -.358), (84, -.354)], -.0010, 'secondary', .004), ([(72, -.150), (84, -.146), (83, -.200), (72, -.204)], .0014, None, .004)], bolts=[(74, -.040, .0019), (144, -.056, .0019), (140, -.326, .0019), (70, -.336, .0019)])
comp('thigh_outer', 'Thigh outer plate', 'thigh', to, 0, (1, 0, .05), 29, 'Outer thigh armour with the primary leg radiator.', 'femur_frame tasset', hinge=dict(p=(.05, -.2, -.07), axis=(0, 1, 0), a=62, lift=(.03, 0, 0)), group='leg')
tb = plate(TH, [(152, -.034), (176, -.062), (220, -.104), (270, -.120), (314, -.088), (306, -.200), (310, -.346), (270, -.390), (220, -.396), (180, -.394), (150, -.346), (158, -.200)], .0070, .0030, .0024, .010, 'shade', gap=G, grid=.0098, inner='carbon', shape=lambda a, y: .0050 * np.exp(-((a - 186) / 24)**2) * ERR(y, -.18, .08),
           grooves=[([(160, -.160), (200, -.150), (300, -.166)], .0020, .0016), ([(212, -.152), (214, -.356)], .0020, .0016), ([(156, -.300), (212, -.312), (300, -.306)], .0020, .0016)], steps=[([(170, -.176), (202, -.172), (202, -.288), (172, -.284)], .0016, None, .006), ([(230, -.182), (290, -.184), (290, -.286), (232, -.290)], -.0014, 'frame', .006)], bolts=[(166, -.076, .0019), (300, -.126, .0019), (300, -.340, .0019), (164, -.334, .0019)])
comp('thigh_back', 'Thigh rear plate', 'thigh', tb, 0, (-.45, 0, -1), 27, 'Rear and inner thigh shell with sliding seat relief.', 'femur_frame thigh_front', hinge=dict(p=(-.03, -.22, -.09), axis=(0, 1, 0), a=-30, lift=(-.01, 0, -.04)), group='leg')
fm = [lathe([(0, .0), (.024, -.004), (.028, -.024), (.018, -.05), (.0165, -.2), (.018, -.37), (.028, -.395), (.028, -.415), (0, -.418)], 30, 'titan'), rbox(.044, .022, .050, .005, 'titan', T(0, -.046, 0)), rbox(.048, .026, .050, .005, 'titan', T(0, -.392, 0)), ring(.040, .052, .008, 'frame', T(0, -.10, 0), .002), ring(.036, .048, .008, 'frame', T(0, -.33, 0), .002)]
fm += piston((.004, -.052, .048), (.004, -.400, .046), .0135, .40) + piston((.004, -.052, -.050), (.004, -.400, -.044), .0135, .40) + piston((.050, -.075, .006), (.044, -.350, .006), .0095, .42)
fm += [lathe([(0, 0), (.015, 0), (.017, .002), (.017, .110), (.015, .114), (.007, .118), (.007, .128), (0, .128)], 26, 'secondary', T(-.040, -.255, .012)), ring(.0168, .0192, .007, 'accent', T(-.040, -.24, .012)), ring(.0168, .0192, .007, 'accent', T(-.040, -.17, .012)), tube([(-.02, .0, .03), (-.046, -.06, .032), (-.044, -.16, .036), (-.040, -.30, .030), (-.028, -.43, .018)], .0064, 'copper', 12)]
fm += [tube([(.024 - .004 * k, .0, -.03 + k * .006), (.036 - .003 * k, -.10, -.040 + k * .008), (.034 - .003 * k, -.25, -.036 + k * .008), (.028, -.43, -.026 + k * .006)], .0026, ['wireA', 'wireB', 'accent', 'rubber'][k], 7) for k in range(4)] + [rbox(.014, .060, .030, .002, 'board', T(-.034, -.33, -.022)), rbox(.004, .012, .012, .001, 'led', T(-.0418, -.32, -.022))]
comp('femur_frame', 'Femur actuator frame', 'thigh', fm, 3, (.2, 0, -.15), 5, 'Primary leg strut with quadriceps and hamstring actuators, coolant accumulator and the boot feed line.', 'pelvis_frame knee_joint boot_thruster', group='leg', power=420)
KN = Loft([(-.085, 0, 0, .056, .068, .060), (-.03, 0, 0, .062, .076, .062), (.02, 0, 0, .063, .078, .062), (.07, 0, 0, .062, .070, .062)], 2.3)
kj = [disc(0.04, 0.014, 'frame', T(-0.06, 0, 0, rz=-90), 0.003, 40), disc(0.04, 0.014, 'frame', T(0.046, 0, 0, rz=-90), 0.003, 40), ring(.033, .046, .012, 'frame', T(-.062, 0, 0, rz=-90), .002), ring(.033, .046, .012, 'frame', T(.050, 0, 0, rz=-90), .002), disc(0.02, 0.018, 'accent', T(-0.066, 0, 0, rz=-90), 0.003, 32), disc(0.02, 0.018, 'accent', T(0.048, 0, 0, rz=-90), 0.003, 32), disc(0.009, 0.022, 'frame', T(-0.07, 0, 0, rz=-90), 0.001, 20), disc(0.009, 0.022, 'frame', T(0.048, 0, 0, rz=-90), 0.001, 20), bellows(Loft([(-.08, 0, 0, .052, .054, .056), (.07, 0, 0, .053, .056, .056)], 2.3), -180, 180, -.066, .062, 11, 0, .0016)]
kj += sum([[p.xf(T(s_ * .0625, math.cos(q * .785) * .0395, math.sin(q * .785) * .0395, rz=-90 * s_)) for p in bolt(.0026, 'frame')] for q in range(8) for s_ in (-1, 1)], [])
KP = Loft([(-.095, 0, 0, .066, .074, .062), (-.03, 0, 0, .069, .080, .064), (.02, 0, 0, .069, .082, .064), (.075, 0, 0, .070, .077, .066)], 2.25)
KP = Facet(KP, sym(0, 34, 70, 110, 150, 180))
for s_ in (-1, 1):  # covers over both ends of the axle
    kj += [disc(.036, .010, 'primary', T(s_ * .0655, 0, 0, rz=-90 * s_), .0030, 48), ring(.0225, .0265, .0110, 'secondary', T(s_ * .0655, 0, 0, rz=-90 * s_), .0008, 48), disc(.0215, .0095, 'frame', T(s_ * .0660, 0, 0, rz=-90 * s_), .001, 40), disc(.0105, .0120, 'primary', T(s_ * .0660, 0, 0, rz=-90 * s_), .0015, 32)]
comp('knee_joint', 'Knee drive', 'shin', kj, 2, (.95, 0, 0), 6, 'Dual-motor hinge, 460 Nm, with landing-shock clutch.', 'femur_frame tibia_frame', group='leg', power=280)
for y0, rr in ((.040, .0665), (.012, .0690), (-.018, .0720)):
    kl = Loft([(y0 - .026, 0, 0, rr - .002, .060, rr + .002), (y0 + .026, 0, 0, rr - .002, .060, rr + .002)], 2.3)
    kj += plate(kl, [(104, y0 - .012), (180, y0 - .020), (256, y0 - .012), (256, y0 + .014), (180, y0 + .012), (104, y0 + .014)], .0036, 0, .0016, .004, 'primary', grid=.010, grooves=[([(112, y0 + .002), (180, y0 - .005), (248, y0 + .002)], .0015, .0010)])
kc = plate(KP, [(-66, .030), (-36, .062), (0, .072), (36, .062), (66, .030), (70, -.014), (50, -.058), (24, -.080), (0, -.090), (-24, -.080), (-50, -.058), (-70, -.014)], .0082, .0070, .0030, .010, 'primary', grid=.0078, inner='carbon', shape=lambda a, y: .0100 * np.exp(-(a / 22)**2) * ERR(y, .006, .050) + .0030 * np.exp(-((y - .030 + .0004 * np.abs(a)) / .007)**2),
           grooves=[([(-54, .006), (-26, .018), (-20, -.050), (-26, -.076)], .0019, .0015), ([(54, .006), (26, .018), (20, -.050), (26, -.076)], .0019, .0015)], steps=[([(-13, .030), (0, .044), (13, .030), (10, -.036), (0, -.062), (-10, -.036)], .0016, 'ceramic', .002), ([(-48, -.008), (-32, -.004), (-34, -.034), (-44, -.034)], -.0016, None, .003), ([(48, -.008), (32, -.004), (34, -.034), (44, -.034)], -.0016, None, .003)], bolts=[(-44, .030, .0019), (44, .030, .0019)])
comp('knee_cap', 'Knee guard', 'shin', kc, 0, (0, .1, 1), 30, 'Keeled guard rated for kneeling impacts at 9 m/s.', 'knee_joint shin_front', group='leg')
SH = Loft([(0, 0, 0, .064, .069, .066), (-.06, .001, 0, .0705, .072, .084), (-.13, .002, 0, .0745, .072, .099), (-.22, .001, 0, .0700, .068, .090), (-.32, 0, 0, .0600, .061, .067), (-.40, 0, 0, .0555, .060, .060), (-.45, 0, .002, .0590, .066, .064)], 2.35)
SH = Facet(SH, sym(0, 30, 64, 104, 142, 180))
sf = plate(SH, [(-60, -.056), (-34, -.064), (0, -.078), (34, -.064), (60, -.056), (62, -.200), (58, -.350), (54, -.424), (24, -.438), (0, -.444), (-24, -.438), (-54, -.424), (-58, -.350), (-62, -.200)], .0080, .0040, .0028, .009, 'shade', gap=G, grid=.0088, inner='carbon', shape=lambda a, y: .0085 * np.exp(-(a / 11)**2) * np.clip((-y - .10) / .03, 0, 1) * np.clip((y + .45) / .06, 0, 1) + .0040 * ERR(y, -.416, .014),
           grooves=[([(-58, -.120), (-24, -.136), (-18, -.170), (-19, -.350), (-26, -.392), (-54, -.384)], .0020, .0016), ([(58, -.120), (24, -.136), (18, -.170), (19, -.350), (26, -.392), (54, -.384)], .0020, .0016), ([(-25, -.394), (0, -.402), (25, -.394)], .0020, .0016)],
           steps=[([(-9, -.190), (0, -.184), (9, -.190), (9, -.300), (0, -.312), (-9, -.300)], -.0016, 'secondary', .003), *[([(s * a, y) for a, y in [(28, -.156), (52, -.142), (53, -.262), (30, -.270)]], -.0016, None, .005) for s in (-1, 1)], *[([(s * a, y) for a, y in STR(31, -.250 + i * .0135, 50, -.244 + i * .0135, .0056)], -.0056, 'frame', .0013) for i in range(4) for s in (-1, 1)], *[([(s * a, y) for a, y in [(29, -.290), (52, -.284), (50, -.366), (30, -.372)]], .0015, None, .005) for s in (-1, 1)]],
           bolts=[(-50, -.100, .0019), (50, -.100, .0019), (-46, -.404, .0019), (46, -.404, .0019)])
SR = lambda a, y: .0085 * np.exp(-(a / 11)**2) * np.clip((-y - .10) / .03, 0, 1) * np.clip((y + .45) / .06, 0, 1)
sf += plate(SH, LINE([(0, -.374), (14, -.346), (24, -.200)]) + LINE([(0, -.100), (19, -.112)])[::-1], .0056, .0122, .0022, .003, 'primary', grid=.0080, inner='carbon', shape=lambda a, y: SR(a, y) + .0040 * np.exp(-(a / 5)**2), steps=[([(s * a, y) for a, y in [(7, -.146), (13, -.150), (15, -.206), (7, -.262)]], -.0016, 'ceramic', .002) for s in (-1, 1)], bolts=[(0, -.352, .0018)])
for s in (-1, 1):
    sf += plate(SH, [(s * a, y) for a, y in [(29, -.150), (54, -.124), (56, -.246), (47, -.326), (21, -.356), (30, -.206)]], .0050, .0116, .0020, .004, 'primary', grid=.0088, inner='carbon', shape=SR, grooves=[([(s * 33, -.196), (s * 54, -.180)], .0018, .0014), ([(s * 28, -.300), (s * 50, -.282)], .0018, .0014)], steps=[([(s * a, y) for a, y in [(38, -.206), (49, -.200), (48, -.262), (37, -.270)]], -.0018, 'frame', .003)], bolts=[(s * 49, -.142, .0018), (s * 30, -.338, .0018)])
sf += plate(SH, LINE([(0, -.438), (24, -.432), (52, -.418)]) + LINE([(0, -.398), (52, -.378)])[::-1], .0044, .0130, .0018, .004, 'secondary', grid=.0088, inner='carbon', shape=lambda a, y: SR(a, y) + .0040 * ERR(y, -.416, .014))
comp('shin_front', 'Shin plate', 'shin', sf, 0, (0, 0, 1), 24, 'Frontal shin armour with a crushable honeycomb core.', 'tibia_frame knee_cap ankle', hinge=dict(p=(0, -.41, .06), axis=(1, 0, 0), a=34, lift=(0, 0, .035)), group='leg')
CO = [(60, -.056), (110, -.052), (179.4, -.046), (179.4, -.352), (150, -.400), (110, -.424), (54, -.424), (58, -.350), (62, -.200)]
CB = lambda a, y: .0050 * np.exp(-((a - 150) / 26)**2) * ERR(y, -.13, .06) + .0035 * ERR(y, -.404, .014)
co_ = plate(SH, CO, .0074, .0038, .0026, .009, 'primary', gap=G, grid=.0092, inner='carbon', shape=CB, holes=[[(99, -.106), (135, -.106), (133, -.210), (117, -.246), (101, -.210)]],
            grooves=[([(64, -.120), (94, -.110), (96, -.226), (116, -.262), (138, -.226), (140, -.100), (176, -.096)], .0020, .0016), ([(60, -.330), (116, -.340), (176, -.316)], .0020, .0016)], steps=[([(148, -.130), (172, -.128), (172, -.286), (150, -.292)], .0016, None, .006), ([(70, -.140), (86, -.136), (88, -.290), (70, -.296)], -.0014, None, .005), ([(128, -.352), (172, -.334), (170, -.346), (148, -.384), (128, -.392)], -.0012, 'secondary', .004)], bolts=[(70, -.092, .0019), (170, -.082, .0019), (72, -.404, .0019), (168, -.308, .0019)])
co_ += plate(SH, [(96, -.100), (138, -.100), (138, -.250), (96, -.250)], .002, -.006, .0006, .004, 'heat')
comp('calf_outer', 'Calf outer shell', 'shin', co_, 0, (1, 0, -.4), 23, 'Rear shell half with the airbrake bay.', 'tibia_frame flapO', hinge=dict(p=(.055, -.2, .02), axis=(0, 1, 0), a=-52, lift=(.03, 0, -.02)), group='leg')
ci = [p.mir() for p in plate(SH, CO, .0070, .0034, .0024, .009, 'primary', gap=G, grid=.0098, inner='carbon', shape=CB, holes=[[(99, -.106), (135, -.106), (133, -.210), (117, -.246), (101, -.210)]], grooves=[([(64, -.120), (94, -.110), (96, -.226), (116, -.262), (138, -.226), (140, -.100), (176, -.096)], .0020, .0016), ([(60, -.330), (116, -.340), (176, -.316)], .0020, .0016)],
                             steps=[([(148, -.130), (172, -.128), (172, -.286), (150, -.292)], .0016, None, .006), ([(70, -.140), (86, -.136), (88, -.290), (70, -.296)], -.0014, None, .005), ([(128, -.352), (172, -.334), (170, -.346), (148, -.384), (128, -.392)], -.0012, 'secondary', .004)], bolts=[(70, -.092, .0019), (170, -.082, .0019), (72, -.404, .0019)]) + plate(SH, [(96, -.100), (138, -.100), (138, -.250), (96, -.250)], .002, -.006, .0006, .004, 'heat')]
comp('calf_inner', 'Calf inner shell', 'shin', ci, 0, (-1, 0, -.4), 22, 'Inner rear shell half.', 'tibia_frame flapI', hinge=dict(p=(-.055, -.2, .02), axis=(0, 1, 0), a=52, lift=(-.03, 0, -.02)), group='leg')
for nm, sgn in (('flapO', 1), ('flapI', -1)):
    v = plate(SH, [(99, -.106), (135, -.106), (133, -.210), (117, -.246), (101, -.210)], .0055, .0046, .0018, .005, 'primary', gap=G, grid=.0085, inner='frame', shape=CB, steps=[([(108, -.122), (126, -.122), (124, -.200), (117, -.216), (110, -.200)], -.0014, 'secondary', .004)], bolts=[(104, -.114, .0016), (130, -.114, .0016)])
    v += piston(SH.pn(112, -.125, -.001)[0][0], SH.pn(114, -.185, -.001)[0][0], .0034, .5)
    v = [p if sgn > 0 else p.mir() for p in v]
    o_ = W[nm] - W['shin']
    v = [Part(p.v - o_, p.f, p.mat, p.uv) for p in v]
    comp(nm, f'Calf airbrake, {"outer" if sgn > 0 else "inner"}', nm, v, 0, (sgn * 1.2, 0, -1), 25, 'Hinged stabilisation flap. Opens under braking and on approach.', 'calf_outer calf_inner tibia_frame', group='leg', power=18)
tf_ = [lathe([(0, -.02), (.024, -.024), (.026, -.045), (.015, -.07), (.0135, -.2), (.015, -.36), (.024, -.40), (.024, -.42), (0, -.422)], 28, 'titan', T(0, 0, .010)), rbox(.042, .022, .058, .005, 'titan', T(0, -.058, 0)), rbox(.040, .022, .054, .005, 'titan', T(0, -.392, 0)), ring(.034, .046, .008, 'frame', T(0, -.30, 0), .002)]
tf_ += piston((0, -.064, -.050), (0, -.398, -.034), .0135, .42) + piston((.034, -.066, .010), (.030, -.392, .008), .0088, .42) + piston((-.034, -.066, .010), (-.030, -.392, .008), .0088, .42)
tf_ += [tube([(-.024, .0, .028), (-.034, -.08, .034), (-.030, -.20, .036), (-.024, -.32, .034), (-.012, -.44, .012)], .0070, 'copper', 12), disc(.018, .085, 'frame', T(.026, -.23, -.040), .003), ring(.0178, .0205, .010, 'accent', T(.026, -.215, -.040)), ring(.0178, .0205, .006, 'accent', T(.026, -.168, -.040))]
tf_ += [tube([(.018 - .005 * k, .0, .030), (.026 - .005 * k, -.10, .040), (.022 - .005 * k, -.24, .040), (.016 - .004 * k, -.43, .028)], .0025, ['wireA', 'wireB', 'accent'][k], 7) for k in range(3)]
comp('tibia_frame', 'Tibia actuator frame', 'shin', tf_, 3, (.2, 0, -.15), 3, 'Lower strut with ankle actuators, gyro canister and the thruster feed line.', 'knee_joint ankle boot_thruster', group='leg', power=310)
ak = [bellows(Loft([(-.05, 0, .004, .046, .058, .058), (.0, 0, 0, .046, .052, .054), (.05, 0, 0, .046, .050, .052)], 2.3), -180, 180, -.034, .040, 5, 0, .0032), ring(.044, .058, .010, 'frame', T(0, .030, 0), .002), ring(.045, .060, .006, 'accent', T(0, .022, 0), .001), disc(.020, .118, 'frame', T(-.059, 0, 0, rz=-90), .003, 32), disc(.012, .126, 'secondary', T(-.063, 0, 0, rz=-90), .002, 26), disc(.005, .131, 'chrome', T(-.0655, 0, 0, rz=-90), .001, 16)]
ak += piston((.034, .055, -.045), (.030, -.030, -.062), .006, .45) + piston((-.034, .055, -.045), (-.030, -.030, -.062), .006, .45)
comp('ankle', 'Ankle gimbal', 'foot', ak, 2, (.5, .5, 0), 4, 'Two-axis gimbal that vectors the boot thruster 22 degrees in any direction.', 'tibia_frame boot_upper boot_thruster', group='leg', power=120)
FM = [[1, 0, 0, 0], [0, 0, 1, 0], [0, 1, 0, 0], [0, 0, 0, 1]]  # loft axis -> +Z (toe), loft +Z -> up
# boot: long, planted and closed; three lames over the instep, a heel cup and an articulated toe
BT = Loft([(-.124, 0, -.052, .009, .016, .014), (-.116, 0, -.050, .027, .045, .034), (-.096, 0, -.048, .044, .066, .040), (-.05, 0, -.046, .0535, .084, .043), (.0, 0, -.044, .0560, .086, .045), (.05, 0, -.048, .0575, .068, .041), (.105, 0, -.057, .0605, .046, .034), (.150, 0, -.064, .0585, .034, .028), (.190, 0, -.070, .0530, .022, .023), (.212, 0, -.0745, .0440, .012, .018), (.223, 0, -.078, .0300, .006, .012)], 2.6, M=FM)
BT = Facet(BT, sym(0, 38, 72, 108, 150, 180))
bu = []
for i, z in enumerate([.002, .034, .066]):
    bu += plate(BT, [(-98, z - .004), (-50, z + .003), (0, z + .009), (50, z + .003), (98, z - .004), (100, z + .040), (50, z + .046), (0, z + .050), (-50, z + .046), (-100, z + .040)], .0062, .0088 - .0032 * i, .0024, .006, ['shade', 'secondary', 'primary'][i], grid=.0085, inner='carbon', shape=lambda a, y: .0040 * np.exp(-(a / 16)**2), grooves=[([(-92, z + .014), (-40, z + .021), (0, z + .026), (40, z + .021), (92, z + .014)], .0018, .0014)], bolts=[(84, z + .028, .0018), (-84, z + .028, .0018)])
comp('boot_upper', 'Boot instep lamellae', 'foot', bu, 0, (0, 1, .55), 20, 'Three overlapping instep plates; they let the boot flex while keeping the ankle sealed.', 'ankle boot_sole', group='leg')
bh = plate(BT, [(-116, .004), (-88, .000), (-62, -.024), (-34, -.052), (0, -.066), (34, -.052), (62, -.024), (88, .000), (116, .004), (122, -.060), (132, -.098), (140, -.1225), (0, -.1225), (-140, -.1225), (-132, -.098), (-122, -.060)], .0074, .0045, .0026, .009, 'shade', grid=.0088, inner='carbon',
           grooves=[([(s * 112, -.014), (s * 84, -.028), (s * 60, -.056), (s * 44, -.098)], .0020, .0016) for s in (-1, 1)], steps=[([(s * a, y) for a, y in [(84, -.042), (106, -.040), (106, -.082), (80, -.086)]], .0015, None, .005) for s in (-1, 1)] + [([(s * a, y) for a, y in STR(88, -.054 - i * .0095, 102, -.054 - i * .0095, .0044)], -.0050, 'frame', .0012) for i in range(3) for s in (-1, 1)], bolts=[(100, -.024, .0018), (-100, -.024, .0018)])
bh += [prism([(-.016, 0), (.016, 0), (.011, .050), (0, .062), (-.011, .050)], .0085, .003, 'primary', T(0, -.066, -.1290, ry=180), .004, 3), rbox(.004, .022, .003, .001, 'led', T(0, -.042, -.1378))]
comp('boot_heel', 'Heel counter', 'foot', bh, 0, (0, .15, -1), 19, 'Rigid heel cup with the rear docking spur.', 'boot_sole ankle', group='leg')
tp = plate(BT, [(-112, .108), (-50, .117), (0, .121), (50, .117), (112, .108), (122, .150), (142, .190), (150, .2215), (0, .2215), (-150, .2215), (-142, .190), (-122, .150)], .0070, .0042, .0026, .008, 'shade', grid=.0082, inner='carbon', shape=lambda a, y: .0040 * np.exp(-(a / 18)**2) * np.clip((.21 - y) / .05, 0, 1),
           grooves=[([(-104, .134), (-34, .146), (34, .146), (104, .134)], .0019, .0015), ([(-30, .147), (-24, .200)], .0018, .0014), ([(30, .147), (24, .200)], .0018, .0014)], steps=[([(-20, .154), (20, .154), (14, .186), (-14, .186)], -.0012, 'secondary', .003)], bolts=[(84, .124, .0018), (-84, .124, .0018)])
tp += [disc(.0165, .0085, 'primary', T(0, -.0752, .2145, rx=90), .0030, 28)]
tp += plate(BT, LINE([(0, .131), (26, .134)]) + LINE([(0, .2215), (15, .214), (24, .196)])[::-1], .0056, .0106, .0020, .003, 'primary', grid=.0074, inner='carbon', shape=lambda a, y: .0060 * np.exp(-(a / 9)**2) * np.clip((.215 - y) / .03, 0, 1), steps=[([(-7, .146), (7, .146), (4, .182), (-4, .182)], -.0014, 'ceramic', .002)])
for s in (-1, 1):
    tp += plate(BT, [(s * a, y) for a, y in [(34, .130), (98, .122), (112, .150), (112, .186), (70, .206), (38, .206)]], .0052, .0104, .0020, .004, 'primary', grid=.0078, inner='carbon', grooves=[([(s * 40, .160), (s * 106, .154)], .0018, .0014)], bolts=[(s * 88, .134, .0017)])
off_ = W['toe'] - W['foot']
comp('boot_toe', 'Toe cap', 'toe', [p.xf(T(*-np.asarray(off_, float))) for p in tp], 0, (0, .1, 1.1), 18, 'Articulated toe cap with grip edge.', 'boot_sole', group='leg')
SO = [(0, .216), (.030, .208), (.052, .180), (.0605, .130), (.0575, .07), (.053, .0), (.053, -.06), (.042, -.102), (0, -.114), (-.042, -.102), (-.053, -.06), (-.053, .0), (-.0575, .07), (-.0605, .130), (-.052, .180), (-.030, .208)]
so = [prism([(x * 1.02, -z) for x, z in SO], .013, .003, 'frame', T(0, -.097, 0, rx=-90) @ T(0, 0, 0), .012), prism([(x * .97, -z * .985) for x, z in SO], .007, .002, 'rubber', T(0, -.1035, 0, rx=-90), .012)]
for z in np.arange(.085, .200, .0145):
    w = np.interp(z, [.085, .13, .2], [.090, .098, .052])
    so += [rbox(w, .0046, .0085, .0014, 'rubber', T(0, -.1045, z))]
so += [rbox(.076 - abs(z + .075) * .4, .0046, .0085, .0014, 'rubber', T(0, -.1045, z)) for z in (-.090, -.0755, -.061)]
so += [ring(.034, .041, .010, 'accent', T(0, -.1055, -.005), .0015), tube([(.050, -.090, z) for z in np.linspace(-.05, .12, 8)], .0026, 'glow', 8), tube([(-.050, -.090, z) for z in np.linspace(-.05, .12, 8)], .0026, 'glow', 8)]
comp('boot_sole', 'Sole plate', 'foot', so, 1, (0, -1.3, .1), 1, 'Load spreader with energy-return tread and the thruster aperture.', 'boot_thruster boot_heel boot_toe', group='leg', power=10)
bn = [p.xf(T(0, -.088, -.005)) for p in nozzle_parts(.031, .030, 18)] + [ring(.036, .044, .012, 'titan', T(0, -.080, -.005), .002)]
for a in (30, 150, 270):
    s, c = math.sin(R(a)) * .036, math.cos(R(a)) * .036 - .005
    bn += piston((s * .62, -.046, c * .62 - .002), (s, -.076, c), .0040, .5)
bn += [tube([(0, -.02, .0), (.006, -.045, .0), (0, -.075, -.004)], .009, 'copper', 14)]
comp('boot_thruster', 'Boot thruster', 'foot', bn, 1, (0, -.72, -.1), 2, 'Main lift engine, 6.2 kN per boot. Magnetised plasma accelerator with a regeneratively cooled bell.', 'boot_sole tibia_frame ankle core', group='leg', power=0)
LI = Loft([(y, cx, cz + .004, rx - .009, u - .010, d - .012) for y, cx, cz, rx, u, d in [(-.094, 0, -.050, .036, .050, .034), (-.05, 0, -.046, .048, .074, .040), (.0, 0, -.044, .050, .076, .042), (.05, 0, -.048, .051, .058, .038), (.105, 0, -.058, .054, .038, .030), (.150, 0, -.066, .052, .027, .024), (.185, 0, -.072, .040, .021, .020)]], 2.5, M=FM)
lp = plate(LI, [(30, -.02), (150, -.09), (178, -.088), (178, .176), (100, .176), (50, .13), (24, .055)], .005, -.004, .002, .008, 'pad', grooves=[([(100, -.06), (100, .15)], .004, .0025), ([(150, -.06), (150, .15)], .004, .0025)], grid=.012)
comp('boot_liner', 'Boot liner', 'foot', both(lp) + [tube([(.030, -.012, -.055), (.038, -.030, -.02), (.041, -.050, .04), (.040, -.062, .10)], .0022, 'wireA', 7), rbox(.030, .004, .040, .001, 'board', T(0, -.074, .07))], 3, (0, .55, -.1), 0, 'Padded inner boot with pressure mat: the balance controller reads the pilot through it.', 'boot_sole ankle', group='leg', power=5)
