#!/usr/bin/env python3
"""ezCORE alternative enclosure: the V5 interior (gen_case.py) in a calm, dark pebble.

    cd hardware/enclosure_alt && uv run --python 3.12 --with cadquery python gen_case_alt.py [--check]

Writes ezCORE_Coque_Arriere, ezCORE_Coque_Avant and ezCORE_Bouton (+ _court / _long
plunger variants) (.step, .stl) in the frame of fab/MeshTag_PCB_noUSBC.step, like V5.
Export and --check are V5's (gen_case.export / check): each STEP is read back and must
be one closed solid; the shells and the nominal button are intersected with every solid
of the board STEP and with each other (exit 1 on any collision or bad STEP).

What is shared with V5 (imported from ../enclosure/gen_case.py): board frame, z planes
(back -4.39, joint 1.0, front 5.57, inner faces -3.39 / 4.57), wall 1.2 / faces 1.0,
the snap joint (lip 0.55 x 1.2, gap 0.1, beads R 0.3), locating pins H1/H2, posts,
rib and pads, battery rib, pogo window 18.8 x 4.8 at (0 ; -9.5) in the front (dock)
face, LED pipes at (-/+2.5 ; 1.5), button centre (0 ; -6.6) and its three plunger
lengths in the back (control) face.

What is new (outside only):
- plan: rounded rectangle 43.0 x 52.5 whose corners are superellipse quarters
  (|u|^4 + |v|^4 = 1, R 10): curvature grows from 0 at the flats, no visible tangent line;
- edge profile: superellipse quarters too (n 3), 4.0 x 3.0 on the front, 3.0 x 2.5
  on the back, joined by a straight band; the cavity is the same shape 1.2 / 1.0 inside
  (concentric quarters), so walls stay uniform and the V5 lip works unchanged;
- parting line turned into a 0.4 x 0.3 shadow gap on the band (back shell side): the
  MJF mismatch between the two shells disappears in it, and it hides the opening notch;
- keyring: a Ø 4.6 eyelet set on the diagonal of the bottom-right corner so the corner
  reads as a ring of almost constant width (2.4 at the apex, 2.6 to the flats), edges
  rounded R 0.6 on both faces (no drilled look);
- front (dock face): the pogo window and nothing else; back (control face), read eyelet
  up, on the x = 0 axis: a square pebble button 6.2 x 6.2 (hull outline function, R 2.4)
  0.2 proud, two 1.2 light dots flush whose outer edges line up with the button, and
  the Chirp mark (brand/mark.py) debossed 0.3, 12.4 wide, at the golden ratio of the face
  height from the pogo end (y 16.2).
"""
import collections
import math
import os
import sys

import cadquery as cq
from OCP.BRepBuilderAPI import BRepBuilderAPI_NurbsConvert

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "hardware", "enclosure"))
sys.path.insert(0, ROOT)
import gen_case as V5  # noqa: E402
from brand import mark  # noqa: E402

FAB = V5.FAB
OX, OY = V5.OX, V5.OY
V, block, cyl, pill = V5.V, V5.block, V5.cyl, V5.pill

# ---- interior, unchanged from V5 ----
WALL, FACE = V5.WALL, V5.FACE
Z_BACK, Z_FRONT, Z_JOINT = V5.Z_BACK, V5.Z_FRONT, V5.Z_JOINT
Z_BI, Z_FI = V5.Z_BI, V5.Z_FI
LIP_T, LIP_H, GAP, BEAD_R = V5.LIP_T, V5.LIP_H, V5.GAP, V5.BEAD_R

# ---- envelope ----
A, B = 21.5, 26.25              # half extents at the band: 43.0 x 52.5
YC = 10.0                       # box centre = button centre; y -16.25 .. 36.25
RC, NP = 10.0, 4.0              # plan corner: superellipse quarter, radius, exponent
HF, VF = 4.0, 3.0               # front edge quarter (horizontal, vertical), exponent NE
HB, VB = 3.0, 2.5               # back edge quarter
NE = 3.0
Z_BAND = (Z_BACK + VB, Z_FRONT - VF)    # straight band -1.89 .. 2.57 (lip top 2.3 inside)

# ---- parting line, keyring, mark ----
REVEAL_H, REVEAL_D = 0.4, 0.3   # shadow gap under the joint plane, on the back shell
NOTCH_W, NOTCH_H = 6.0, 0.7     # opening notch in the front skin, bottom edge, inside the gap
BEADS = V5.BEADS
KEY_D, KEY_BAR, KEY_WALL = 4.6, 2.4, 1.0   # eyelet Ø, material at the corner apex, boss wall
KEY_ROUND = 0.6                 # fillet of the eyelet edges on both faces
# ---- control face (back), read eyelet up as the tag hangs: button + LEDs as a tight
# group near the pogo end, the Chirp alone above them ----
DOT_D, PIPE_D, PIPE_OD = 1.2, 1.8, 2.8
CAP_PROUD, CAP_GAP = 0.2, 0.3   # button head proud of the back, play all round (MJF)
# Button = the ezCORE pebble outline (superellipse n 4 corners, same function as the hull)
# made square: 6.2 x 6.2, 6.2 = the outer span of the two light dots (+-2.5 + 0.6), so the
# button and LED edges line up; corner R 2.4 (flats 1.4): a soft squircle.
BTN_W = 2 * (abs(V5.LEDS[0][0]) + DOT_D / 2)
BTN_R = 2.4
FLANGE_LAP, FLANGE_T = 0.7, 0.6 # inner flange: 0.7 past the hole all round, keeps the button in
MARK_W, MARK_DEPTH = 12.4, 0.3  # Chirp width = 2 x the button (stroke 1.27), deboss depth
# Chirp at the golden ratio of the face height, from the pogo end: 61.8 % of 52.5
MARK_C = (0.0, round(YC - B + 0.618 * 2 * B, 1))
BAT_STOPS = [(-21.5, 18.0, -17.9, 28.0), (-14.0, 33.3, 8.0, 37.0)]  # V5 stops, run into the wall

PREFIX = "ezCORE_"
BTN_GAPS = {PREFIX + k.split("_", 1)[1]: v for k, v in V5.BTN_GAPS.items()}


# ---------------------------------------------------------------- shapes
def se(t, n):
    """Superellipse quarter, t in [0, pi/2]: (cos^(2/n), sin^(2/n))."""
    return math.cos(t) ** (2 / n), math.sin(t) ** (2 / n)


def resample(pts, k):
    """k + 1 points evenly spaced by arc length along the polyline pts."""
    acc = [0.0]
    for p, q in zip(pts, pts[1:]):
        acc.append(acc[-1] + math.dist(p, q))
    out, j = [], 0
    for i in range(k + 1):
        s = acc[-1] * i / k
        while j < len(acc) - 2 and acc[j + 1] < s:
            j += 1
        f = (s - acc[j]) / ((acc[j + 1] - acc[j]) or 1)
        out.append(tuple(a + f * (b - a) for a, b in zip(pts[j], pts[j + 1])))
    return out


# pebble plan outline: half extents (a, b), corner radius r, centre (cx, cy)
Outline = collections.namedtuple("Outline", "a b r cx cy")
HULL = Outline(A, B, RC, 0.0, YC)
BTN_SHAPE = Outline(BTN_W / 2, BTN_W / 2, BTN_R, *V5.BTN)


def corner_pts(d, sx, sy, t0, t1, k=24, shape=HULL):
    """Plan corner (sx, sy) of the outline inset by d, from angle t0 to t1, board frame."""
    r = shape.r - d
    cx, cy = shape.cx + sx * (shape.a - shape.r), shape.cy + sy * (shape.b - shape.r)
    fine = []
    for i in range(801):
        u, v = se(t0 + (t1 - t0) * i / 800, NP)
        fine.append((cx + sx * r * u, cy + sy * r * v))
    return resample(fine, k)


def plan_wire(d, z, shape=HULL):
    """Closed outline inset by d at height z: 4 flats + 4 superellipse corners (G2)."""
    q = math.pi / 2
    corners = [(1, 1, 0, q), (-1, 1, q, 0), (-1, -1, 0, q), (1, -1, q, 0)]
    edges, first, prev = [], None, None
    for sx, sy, t0, t1 in corners:
        pts = corner_pts(d, sx, sy, t0, t1, shape=shape)
        if prev is None:
            first = pts[0]
        else:
            edges.append(cq.Edge.makeLine(V(*prev, z), V(*pts[0], z)))
        # end tangents along the flats (the superellipse meets them with zero curvature)
        tan0 = (0, sy) if t0 == 0 else (sx, 0)
        tan1 = (-sx, 0) if t1 == q else (0, -sy)
        edges.append(cq.Edge.makeSpline([V(*p, z) for p in pts], tangents=[V(*tan0), V(*tan1)]))
        prev = pts[-1]
    edges.append(cq.Edge.makeLine(V(*prev, z), V(*first, z)))
    return cq.Wire.assembleEdges(edges)


def prism(d, z0, z1, shape=HULL):
    return cq.Workplane().add(cq.Solid.extrudeLinear(cq.Face.makeFromWires(plan_wire(d, z0, shape)), cq.Vector(0, 0, z1 - z0)))


def edge_profile(dw, hf, vf, hb, vb, zt, zb, kf=14, kb=12):
    """(inset, z) samples of a side profile from the front cap to the back cap: front
    superellipse quarter, (straight band between them), back quarter. dw = inset of
    the band."""
    def quarter(h, v, z_edge, sign, k):
        zc = z_edge - sign * v
        fine = [(dw + h * (1 - se(t, NE)[0]), zc + sign * v * se(t, NE)[1])
                for t in (math.pi / 2 * (1 - i / 1200) for i in range(1201))]
        return resample(fine, k)
    return quarter(hf, vf, zt, 1, kf) + quarter(hb, vb, zb, -1, kb)[::-1]


def pebble(dw, profile, shape=HULL):
    """Front blend (loft) + straight band (exact prism, inset dw) + back blend (loft):
    the joint, lip and shadow gap only ever cut the exact band."""
    za, zb = Z_BAND[1], Z_BAND[0]

    def loft(pts):
        return cq.Workplane().add(cq.Solid.makeLoft([plan_wire(d, z, shape) for d, z in pts], ruled=False))
    top = loft([p for p in profile if p[1] >= za - 1e-9])
    bot = loft([p for p in profile if p[1] <= zb + 1e-9])
    return top.union(prism(dw, zb, za, shape)).union(bot)


def outer_solid():
    return pebble(0.0, edge_profile(0.0, HF, VF, HB, VB, Z_FRONT, Z_BACK))


def cavity_solid():
    return pebble(WALL, edge_profile(WALL, HF - WALL, VF - FACE, HB - WALL, VB - FACE, Z_FI, Z_BI))


def key_centre():
    """Eyelet centre: on the diagonal of the bottom-right corner, KEY_BAR + KEY_D / 2
    inside the apex of the silhouette (the superellipse normal there is the diagonal)."""
    c = math.cos(math.pi / 4) ** (2 / NP)
    k = (KEY_BAR + KEY_D / 2) / math.sqrt(2)
    return A - RC + RC * c - k, YC + B - RC + RC * c - k


def chirp(z0, z1):
    """The Chirp mark (brand/mark.py), MARK_W wide, centred on MARK_C, as a solid. Mirrored
    in y: it is read from the back with the eyelet up (seen from the back with +y up,
    +x is on the right), frequency rising left to right."""
    gx0, gy0, gx1, gy1 = mark.bbox()
    s = MARK_W / (gx1 - gx0)
    gcx, gcy = (gx0 + gx1) / 2, (gy0 + gy1) / 2
    pts = [(MARK_C[0] + (x - gcx) * s, MARK_C[1] + (y - gcy) * s) for x, y in mark.points(160)]
    spine = cq.Wire.assembleEdges([cq.Edge.makeSpline([V(*p, z0) for p in pts])])
    outline = spine.offset2D(mark.STROKE * s / 2, "arc")[0]
    solid = cq.Solid.extrudeLinear(cq.Face.makeFromWires(outline), cq.Vector(0, 0, z1 - z0))
    solid = solid.mirror("XZ", V(*MARK_C))
    # offset curves do not survive a STEP round trip (the shell comes back open): NURBS
    return cq.Workplane().add(cq.Shape.cast(BRepBuilderAPI_NurbsConvert(solid.wrapped, True).Shape()))


def build():
    # keyring: eyelet boss through the cavity, merged with the right / bottom walls
    kx, ky = key_centre()
    body = outer_solid().cut(cavity_solid().cut(cyl(kx, ky, KEY_D / 2 + KEY_WALL, Z_BI - 0.01, Z_FI + 0.01)))

    below = block(-30, -30, 30, 50, Z_BACK - 1, Z_JOINT)
    above = block(-30, -30, 30, 50, Z_JOINT, Z_FRONT + 1)

    def ring(t, z0, z1):
        return prism(WALL - t, z0, z1).cut(prism(WALL, z0, z1))

    back = body.intersect(below).union(ring(LIP_T, Z_JOINT, Z_JOINT + LIP_H))
    front = body.intersect(above).cut(ring(LIP_T + GAP, Z_JOINT, Z_JOINT + LIP_H + GAP))

    # snap beads (lip, outward) and grooves (skin)
    zb = Z_JOINT + LIP_H / 2
    xs = A - WALL + LIP_T
    down = cq.Vector(0, -1, 0)
    for y in BEADS:
        for sx in (-1, 1):
            back = back.union(cq.Workplane().add(cq.Solid.makeCylinder(BEAD_R, 6.0, V(sx * xs, y - 3.0, zb), down)))
            front = front.cut(cq.Workplane().add(cq.Solid.makeCylinder(BEAD_R + 0.05, 6.4, V(sx * xs, y - 3.2, zb), down)))

    # shadow gap: 0.3 deep, 0.4 high, just under the joint plane, all round
    back = back.cut(prism(-1.0, Z_JOINT - REVEAL_H, Z_JOINT + 0.01).cut(prism(REVEAL_D, Z_JOINT - REVEAL_H, Z_JOINT + 0.01)))
    # opening notch: front skin, bottom edge centre, opens into the gap; quarter-round ends
    # (R = its height) run tangent into the gap
    yb = YC + B - WALL + LIP_T + GAP
    hw = NOTCH_W / 2 - NOTCH_H
    notch = block(-hw, yb, hw, YC + B + 1, Z_JOINT - 0.1, Z_JOINT + NOTCH_H)
    for sx in (-1, 1):
        notch = notch.union(cq.Workplane().add(cq.Solid.makeCylinder(NOTCH_H, YC + B + 1 - yb, V(sx * hw, yb, Z_JOINT), down)))
    front = front.cut(notch)

    # ---- back shell = control face (V5 positions): button, light dots, Chirp ----
    bx, by = V5.BTN
    back = back.cut(prism(-CAP_GAP, Z_BACK - 1, Z_BI + 0.01, BTN_SHAPE))
    # light pipes: opaque tube down to 0.1 over the LED, Ø 1.8 bore, Ø 1.2 dot through the
    # face (both filled flush with clear epoxy)
    for lx, ly in V5.LEDS:
        back = back.union(cyl(lx, ly, PIPE_OD / 2, Z_BI - 0.01, V5.LED_TOP - 0.1))
        back = back.cut(cyl(lx, ly, PIPE_D / 2, Z_BI, 0))
        back = back.cut(cyl(lx, ly, DOT_D / 2, Z_BACK - 1, Z_BI + 0.01))

    for x, y in V5.BACK_POSTS:
        back = back.union(cyl(x, y, 1.2, Z_BI - 0.01, 0.0))
    for x, y, r in V5.PINS:
        back = back.union(cyl(x, y, r, Z_BI - 0.01, 0.0)).union(cyl(x, y, V5.PIN_D / 2, -0.01, V5.PIN_TOP))
    for x0, x1 in V5.BAT_RIB:
        back = back.union(block(x0, 12.2, x1, 12.8, Z_BI - 0.01, Z_JOINT))
    stops = None
    for x0, y0, x1, y1 in BAT_STOPS:
        b = block(x0, y0, x1, y1, Z_BI - 0.01, Z_JOINT)
        stops = b if stops is None else stops.union(b)
    back = back.union(stops.intersect(prism(WALL / 2, Z_BI - 0.01, Z_JOINT)))   # into the wall, not to the skin
    back = back.cut(chirp(Z_BACK - 1, Z_BACK + MARK_DEPTH))

    # ---- front shell = dock face (V5): pogo window only; pillars, rib and pads inside ----
    px, py, pl, pw = V5.POGO
    front = front.cut(pill(px, py, pl, pw, Z_FI - 1, Z_FRONT + 1))
    for x, y, r in V5.PINS:
        front = front.union(cyl(x, y, r, Z_JOINT, Z_FI + 0.01))
    for x0, y0, x1, y1, zb_ in V5.FRONT_PADS:
        front = front.union(block(x0, y0, x1, y1, zb_, Z_FI + 0.01))

    # ---- keyring eyelet through both shells, edges rounded on the outer faces ----
    hole = cyl(kx, ky, KEY_D / 2, Z_BACK - 1, Z_FRONT + 1)
    back, front = back.cut(hole), front.cut(hole)
    back = round_key(back, (kx, ky), lambda z: z < Z_BI)
    front = round_key(front, (kx, ky), lambda z: z > Z_FI)

    # ---- pebble button: head CAP_PROUD out of the back, flange inside, plunger on the KMR2 ----
    parts = [(PREFIX + "Coque_Arriere", back), (PREFIX + "Coque_Avant", front)]
    for name, gap in BTN_GAPS.items():
        cap = prism(0.0, Z_BACK - CAP_PROUD, Z_BI, BTN_SHAPE).faces("<Z").edges().fillet(0.3)
        cap = cap.union(prism(-CAP_GAP - FLANGE_LAP, Z_BI, Z_BI + FLANGE_T, BTN_SHAPE))
        cap = cap.union(cyl(bx, by, 1.0, Z_BI + FLANGE_T - 0.01, V5.BTN_TOP - gap))
        parts.append((name, cap))

    move = cq.Location(cq.Vector(OX, OY, 0))
    return {name: part.val().moved(move) for name, part in parts}


def round_key(shell, centre, outside):
    """Fillet the edges where the eyelet wall meets the outer skin (edges whose points all
    lie on the hole wall, beyond the inner face of that shell: `outside(z)`)."""
    def on_wall(e):
        return outside(e.Center().z) and all(
            abs(math.hypot(p.x - centre[0], -p.y - centre[1]) - KEY_D / 2) < 0.02
            for p in (e.positionAt(i / 4) for i in range(5)))
    return cq.Workplane().add(shell.val().fillet(KEY_ROUND, [e for e in shell.edges().vals() if on_wall(e)]))


def main():
    parts = build()
    ok = V5.export(parts, HERE)
    if "--check" in sys.argv:
        ok &= V5.check({k: v for k, v in parts.items() if k not in BTN_GAPS or k == PREFIX + "Bouton"},
                       (PREFIX + "Coque_Arriere", PREFIX + "Coque_Avant"))
        print("fit OK" if ok else "fit FAILED")
        sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
