#!/usr/bin/env python3
"""MeshTag V5 enclosure: two snap-fit shells + a pill button around the board + LiPo 702030.

    uv run --python 3.12 --with cadquery python enclosure/gen_case.py [--check]

Writes enclosure/MeshTag_Coque_Arriere, MeshTag_Coque_Avant and MeshTag_Bouton (+ the
_court / _long plunger variants) (.step, .stl) in the frame of fab/MeshTag_PCB_noUSBC.step
(KiCad STEP frame: X = 130 + x, Y = -110 - y), so they drop onto the board model in
Onshape without any move. Each STEP is read back and must be one closed solid. --check
also intersects the shells and the nominal button with every solid of that STEP and
with each other (exit 1 on any collision or bad STEP).

Design frame below: board centre, x right, y DOWN (as in KiCad / build_pcb.py), z from
the board back face (board = z 0 .. 1), +z towards the front.
  back shell  (bac)       z -4.39 .. 1.0 + lip: the control face: pill button hole, LED
                          pipes; 2 locating pins through the board, standoffs, battery
                          pocket, keyring boss
  front shell (couvercle) z 1.0 .. 5.57: the dock face: pogo window; pillars over the
                          pins, a rib on the top strip and pads on the module shields
                          that clamp the board (nothing presses the battery)
  button      (bouton)    pill cap 0.3 proud, inner flange, trapped between the back
                          shell and the KMR2 switch
The joint plane is the board front face (z = 1.0). The back shell's inner lip enters
the front shell's skin; 4 beads on the lip snap into grooves of the skin. A notch at
the bottom edge takes a fingernail / spudger to open it. Walls are uniform (1.2 mm,
corners included): outer corner R 3.8, cavity corner R 2.6.
"""
import os
import sys

import cadquery as cq

HERE = os.path.dirname(os.path.abspath(__file__))
FAB = os.path.join(os.path.dirname(HERE), "fab")
OX, OY = 130.0, -110.0          # KiCad STEP frame offset

# ---- envelope ----
WALL, FACE = 1.2, 1.0
BOX_W, BOX_H = 40.0, 49.0       # board 36 + 2 x (0.8 + 1.2) ; board 24 + 1 + battery 20 + 2 x 2.0
Y_TOP = -14.0                   # box top edge (board top edge -12 - 0.8 - 1.2)
YC = Y_TOP + BOX_H / 2          # box centre y = 10.5
R_OUT = 3.8                     # plan-view corner radius
R_IN = R_OUT - WALL             # 2.6: clears the board corners R1 and the sharp battery corners
EDGE = 1.5                      # fillet of the front / back perimeters
Z_BACK, Z_FRONT = -4.39, 5.57   # battery back -3.09 - 0.3 - 1.0 ; XIAO top 4.27 + 0.3 + 1.0
Z_JOINT = 1.0                   # board front face
Z_BI, Z_FI = Z_BACK + FACE, Z_FRONT - FACE      # inner faces -3.39 / 4.57

# ---- joint ----
LIP_T, LIP_H, GAP = 0.55, 1.2, 0.1
BEAD_R = 0.3                    # bead radius on the lip; groove radius BEAD_R + 0.05
BEADS = [-1.0, 22.0]            # y of the beads on both long sides

# ---- features (board frame, from tools/build_pcb.py PLACE + measured STEP) ----
# J5 on the front (base z 1-2, collar 20 mm z 2-3, nose 18 x 4 z 3-5): the nose goes
# through a window of the front face with 0.4 of play all round, so the locating pins
# alone position the board (J5 itself floats +-0.1 in its holes); its face stays 0.57
# below the outer front face (the dock plug engages there), its collar 1.57 inside.
POGO = (0.0, -9.5, 18.8, 4.8)
POGO_TOP = 5.0
BTN = (0.0, -6.6)                           # SW1 (KMR2, actuator top at z -1.99)
BTN_TOP = -1.99
CAP = (9.0, 4.4)                            # pill cap seen from outside (same R 2.2 as the pogo)
CAP_GAP, FLANGE, FLANGE_T = 0.3, (11.0, 5.2), 0.6   # 0.3 all round: moving part in MJF
CAP_PROUD = 0.3                             # head stands 0.3 proud of the back: easy 3 s press
# Plunger-to-KMR2 gap per printed variant (KMR221 travel 0.25 +-0.1, MJF +-0.3 per part):
# print the three, keep the one that clicks without being pressed at rest.
BTN_GAPS = {"MeshTag_Bouton": 0.05, "MeshTag_Bouton_court": 0.20, "MeshTag_Bouton_long": -0.05}
LEDS = [(-2.5, 1.5), (2.5, 1.5)]            # D1 / D2 on the back, top at z -0.54 (STEP)
LED_TOP = -0.54
KEY = (16.2, 31.2, 5.0)                     # keyring hole, concentric with the outer corner
PINS = [(15.9, -9.9, 1.7), (-15.9, 7.6, 1.4)]   # build_pcb.py LOCATING_HOLES (NPTH 2.2), post radius
PIN_D, PIN_TOP = 1.8, 0.9                   # 0.2 radial play; tip 0.1 under the board front face
# Back standoffs (to the board back face): corners and centre, clear of U1 pads 19/20
# (THT) and of the test points; (+-7.5 ; -9.5) sit right under the J5 magnets and take
# the push of the dock's spring pins.
BACK_POSTS = [(-16.6, -10.6), (16.6, 10.6), (-7.0, 5.0), (10.0, 4.5), (-7.5, -9.5), (7.5, -9.5)]
FRONT_PADS = [  # (x0, y0, x1, y1, z_bottom) on the board front face (1.0) or a shield
    (-17.4, -11.85, -11.0, -10.45, Z_JOINT),    # top strip, between the board edge and C1/C2/R1/R2 (0.35)
    (-14.0, -3.0, -9.0, 2.0, 4.06),             # Wio shield 3.96
    (6.0, -1.0, 12.0, 5.0, 4.37),               # XIAO shield 4.27
]   # no pad on the battery: 0.65 above + 0.3 below are left for swelling (~13 %)
BAT_RIB = [(-13.5, 11.7)]                   # rib between board and battery (wires pass at x < -13.5)
BAT_STOPS = [(-18.8, 18.0, -17.9, 28.0), (-14.0, 33.3, 8.0, 33.8)]  # left / bottom battery stops (0.3)


def V(x, y, z=0.0):
    return cq.Vector(x, -y, z)


def rbox(w, h, r, z0, z1, cx=0.0, cy=YC):
    """Rounded rectangle prism, centre (cx, cy) in the board frame."""
    s = cq.Workplane("XY").workplane(offset=z0).center(cx, -cy).rect(w, h).extrude(z1 - z0)
    return s.edges("|Z").fillet(r)


def block(x0, y0, x1, y1, z0, z1):
    return cq.Workplane("XY").box(x1 - x0, y1 - y0, z1 - z0, centered=False).translate(V(x0, y1, z0))


def cyl(x, y, r, z0, z1):
    return cq.Workplane("XY").add(cq.Solid.makeCylinder(r, z1 - z0, V(x, y, z0)))


def pill(x, y, length, width, z0, z1):
    return (cq.Workplane("XY").workplane(offset=z0).center(x, -y)
            .slot2D(length, width).extrude(z1 - z0))


def build():
    outer = rbox(BOX_W, BOX_H, R_OUT, Z_BACK, Z_FRONT)
    outer = outer.faces(">Z").edges().fillet(EDGE).faces("<Z").edges().fillet(EDGE)
    cavity = rbox(BOX_W - 2 * WALL, BOX_H - 2 * WALL, R_IN, Z_BI, Z_FI)
    body = outer.cut(cavity)

    # keyring boss through the cavity, merged with the right / bottom walls
    body = body.union(cyl(KEY[0], KEY[1], KEY[2] / 2 + 1.0, Z_BI, Z_FI))

    below = block(-30, -30, 30, 50, Z_BACK - 1, Z_JOINT)
    above = block(-30, -30, 30, 50, Z_JOINT, Z_FRONT + 1)

    def ring(t, z0, z1):
        return (rbox(BOX_W - 2 * WALL + 2 * t, BOX_H - 2 * WALL + 2 * t, R_IN + t, z0, z1)
                .cut(rbox(BOX_W - 2 * WALL, BOX_H - 2 * WALL, R_IN, z0, z1)))

    back = body.intersect(below).union(ring(LIP_T, Z_JOINT, Z_JOINT + LIP_H))
    front = body.intersect(above).cut(ring(LIP_T + GAP, Z_JOINT, Z_JOINT + LIP_H + GAP))

    # snap beads (lip, outward) and grooves (skin)
    zb = Z_JOINT + LIP_H / 2
    xs = BOX_W / 2 - WALL + LIP_T
    down = cq.Vector(0, -1, 0)
    for y in BEADS:
        for sx in (-1, 1):
            back = back.union(cq.Workplane().add(cq.Solid.makeCylinder(BEAD_R, 6.0, V(sx * xs, y - 3.0, zb), down)))
            front = front.cut(cq.Workplane().add(cq.Solid.makeCylinder(BEAD_R + 0.05, 6.4, V(sx * xs, y - 3.2, zb), down)))
    # opening notch, bottom edge, centre
    front = front.cut(block(-3.0, YC + BOX_H / 2 - WALL + LIP_T, 3.0, YC + BOX_H / 2 + 1, Z_JOINT - 0.1, Z_JOINT + 0.8))

    # ---- back shell features (control face) ----
    bx, by = BTN
    back = back.cut(pill(bx, by, CAP[0] + 2 * CAP_GAP, CAP[1] + 2 * CAP_GAP, Z_BACK - 1, Z_BI + 0.01))

    # LED light pipes: Ø 1.8 through hole (fill with clear epoxy) + opaque tube up to
    # 0.1 below the LED top
    for lx, ly in LEDS:
        back = back.union(cyl(lx, ly, 1.4, Z_BI - 0.01, LED_TOP - 0.1))
        back = back.cut(cyl(lx, ly, 0.9, Z_BACK - 1, 0))

    # board: standoffs to its back face (z 0), 2 locating pins through its NPTH
    for x, y in BACK_POSTS:
        back = back.union(cyl(x, y, 1.2, Z_BI - 0.01, 0.0))
    for x, y, r in PINS:
        back = back.union(cyl(x, y, r, Z_BI - 0.01, 0.0)).union(cyl(x, y, PIN_D / 2, -0.01, PIN_TOP))
    for x0, x1 in BAT_RIB:
        back = back.union(block(x0, 12.2, x1, 12.8, Z_BI - 0.01, Z_JOINT))
    for x0, y0, x1, y1 in BAT_STOPS:
        back = back.union(block(x0, y0, x1, y1, Z_BI - 0.01, Z_JOINT))

    # ---- front shell features (dock face) ----
    px, py, pl, pw = POGO
    front = front.cut(pill(px, py, pl, pw, Z_FI - 1, Z_FRONT + 1))
    for x, y, r in PINS:      # solid pillars: the pin tips stay inside the board
        front = front.union(cyl(x, y, r, Z_JOINT, Z_FI + 0.01))
    for x0, y0, x1, y1, zb in FRONT_PADS:
        front = front.union(block(x0, y0, x1, y1, zb, Z_FI + 0.01))

    # keyring hole through both, 0.5 chamfers on the outer faces
    kx, ky, kd = KEY
    hole = cyl(kx, ky, kd / 2, Z_BACK - 1, Z_FRONT + 1)
    for z, d in ((Z_BACK - 0.01, 1), (Z_FRONT + 0.01, -1)):
        hole = hole.union(cq.Workplane().add(cq.Solid.makeCone(kd / 2 + 0.5, kd / 2, 0.5, V(kx, ky, z), cq.Vector(0, 0, d))))
    back, front = back.cut(hole), front.cut(hole)

    # ---- pill button: head 0.3 proud of the back, flange inside, plunger on the KMR2 ----
    parts = [("MeshTag_Coque_Arriere", back), ("MeshTag_Coque_Avant", front)]
    for name, gap in BTN_GAPS.items():
        cap = pill(bx, by, CAP[0], CAP[1], Z_BACK - CAP_PROUD, Z_BI).faces("<Z").edges().fillet(0.4)
        cap = cap.union(pill(bx, by, FLANGE[0], FLANGE[1], Z_BI, Z_BI + FLANGE_T))
        cap = cap.union(cyl(bx, by, 1.0, Z_BI + FLANGE_T - 0.01, BTN_TOP - gap))
        parts.append((name, cap))

    move = cq.Location(cq.Vector(OX, OY, 0))
    return {name: part.val().moved(move) for name, part in parts}


def export(parts, folder):
    """STEP + STL per part; each STEP is read back and must be one closed solid of the same
    volume (what Onshape will see). Returns False if one is not."""
    ok = True
    for name, s in parts.items():
        step = os.path.join(folder, name + ".step")
        cq.exporters.export(cq.Workplane().add(s), step)
        cq.exporters.export(cq.Workplane().add(s), os.path.join(folder, name + ".stl"), tolerance=0.01, angularTolerance=0.05)
        read = cq.importers.importStep(step).solids().vals()
        rt = len(read) == 1 and abs(read[0].Volume() - s.Volume()) < 1e-3 * s.Volume()
        ok &= rt
        bb = s.BoundingBox()
        print(f"{name}: {bb.xlen:.2f} x {bb.ylen:.2f} x {bb.zlen:.2f} mm, {s.Volume()/1000:.2f} cm3, "
              f"valid={s.isValid()}, STEP {'OK' if rt else 'NOT A SOLID'}")
    return ok


def check(parts, shells):
    """Collisions of `parts` (the shells and the nominal button: the variants only differ
    by their plunger length) with the board STEP and each other, then the smallest gaps of
    the `shells` to the board and the battery."""
    pcb = cq.importers.importStep(os.path.join(FAB, "MeshTag_PCB_noUSBC.step")).solids().vals()
    ok = True
    for name, shell in parts.items():
        bb = shell.BoundingBox()
        for s in pcb:
            sb = s.BoundingBox()
            if sb.xmax < bb.xmin or sb.xmin > bb.xmax or sb.ymax < bb.ymin or sb.ymin > bb.ymax \
                    or sb.zmax < bb.zmin or sb.zmin > bb.zmax:
                continue
            vol = shell.intersect(s).Volume()
            if vol > 1e-4:
                c = s.Center()
                print(f"  COLLISION {name}: {vol:.4f} mm3 at board ({c.x-OX:.1f}, {-c.y+OY:.1f}, {c.z:.2f})")
                ok = False
    names = list(parts)
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            v = parts[a].intersect(parts[b]).Volume()
            print(f"  {a} / {b} : {v:.4f} mm3")
            ok &= v < 1e-4
    targets = {
        "carte": [s for s in pcb if s.BoundingBox().xlen > 30 and s.BoundingBox().zlen < 1.2],
        "batterie": [s for s in pcb if s.BoundingBox().zlen > 6.5],
    }
    for name in shells:
        for tname, solids in targets.items():
            print(f"  jeu {name} / {tname} : {min(parts[name].distance(s) for s in solids):.2f} mm")
    return ok


def main():
    parts = build()
    ok = export(parts, HERE)
    if "--check" in sys.argv:
        ok &= check({k: v for k, v in parts.items() if k not in BTN_GAPS or k == "MeshTag_Bouton"},
                    ("MeshTag_Coque_Arriere", "MeshTag_Coque_Avant"))
        print("fit OK" if ok else "fit FAILED")
        sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
