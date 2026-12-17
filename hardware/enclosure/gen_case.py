#!/usr/bin/env python3
"""MeshTag V5 enclosure: two snap-fit shells around the board + LiPo 702030.

    uv run --python 3.12 --with cadquery python enclosure/gen_case.py [--check]

Writes enclosure/MeshTag_Coque_Arriere.{step,stl}, MeshTag_Coque_Avant.{step,stl} in
the frame of fab/MeshTag_PCB_noUSBC.step (KiCad STEP frame: X = 130 + x, Y = -110 - y),
so both drop onto the board model in Onshape without any move. --check intersects
each shell with every solid of that STEP and with the other shell.

Design frame below: board centre, x right, y DOWN (as in KiCad / build_pcb.py), z from
the board back face (board = z 0 .. 1), +z towards the front.
  back shell  (bac)      z -4.39 .. 1.0 + lip; pogo window, button tongue, LED pipes,
                         board standoffs, battery pocket, keyring boss
  front shell (couvercle) z 1.0 .. 5.57; ribs that clamp the board and the battery
The joint plane is the board front face (z = 1.0). The back shell's inner lip enters
the front shell's skin; 4 beads on the lip snap into grooves of the skin. A notch at
the bottom edge takes a fingernail / spudger to open it.
"""
import os
import sys

import cadquery as cq

HERE = os.path.dirname(os.path.abspath(__file__))
FAB = os.path.join(os.path.dirname(HERE), "fab")
OX, OY = 130.0, -110.0          # KiCad STEP frame offset

# ---- envelope ----
BOX_W, BOX_H = 39.0, 48.0
Y_TOP = -13.5                   # box top edge (board top edge -12 - 0.3 - 1.2)
YC = Y_TOP + BOX_H / 2          # box centre y = 10.5
R_OUT = 4.0                     # plan-view corner radius
EDGE = 1.5                      # fillet of the front / back perimeters
WALL, FACE = 1.2, 1.0
Z_BACK, Z_FRONT = -4.39, 5.57   # pogo face -4.09 + 0.3 recess ; XIAO top 4.27 + 0.3 + 1.0
Z_JOINT = 1.0                   # board front face
R_IN = 1.0                      # cavity corner radius: clears the board R1 and the sharp battery corners (0.3 gaps)
Z_BI, Z_FI = Z_BACK + FACE, Z_FRONT - FACE      # inner faces -3.39 / 4.57

# ---- joint ----
LIP_T, LIP_H, GAP = 0.55, 1.2, 0.1
BEAD_R = 0.3                    # bead radius on the lip; groove radius BEAD_R + 0.05
BEADS = [(-1.0), (22.0)]        # y of the beads on both long sides

# ---- features (board frame, from tools/build_pcb.py PLACE + measured STEP) ----
POGO = (0.0, -9.5, 20.4, 4.4)               # window centre, length, width (body 20 x 4)
BTN = (0.0, 10.0)                           # SW1 (KMR2, top at z -1.99)
BTN_TOP = -1.99
LEDS = [(-2.5, 0.5), (2.5, 0.5)]            # D1 / D2 on the back, top at z -0.46
KEY = (15.5, 30.5, 5.0)                     # keyring hole centre + diameter
BACK_POSTS = [(-16.6, -10.6), (16.6, -10.6), (16.6, 10.6), (-7.0, 5.0), (8.0, 5.0)]
FRONT_POSTS = [(-16.6, -10.6), (16.6, -10.6), (-16.6, 9.3)]
FRONT_PADS = [  # (x0, y0, x1, y1, z_bottom): Wio shield 3.96, XIAO shield 4.27, battery 3.92
    (-14.0, -3.0, -9.0, 2.0, 4.06),
    (6.0, -1.0, 12.0, 5.0, 4.37),
    (-12.0, 20.0, 6.0, 26.0, 4.02),
]
BAT_RIB = [(-13.5, -4.5), (4.5, 11.7)]      # x spans of the rib between board and battery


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


def build():
    outer = rbox(BOX_W, BOX_H, R_OUT, Z_BACK, Z_FRONT)
    outer = outer.faces(">Z").edges().fillet(EDGE).faces("<Z").edges().fillet(EDGE)
    cavity = rbox(BOX_W - 2 * WALL, BOX_H - 2 * WALL, R_IN, Z_BI, Z_FI)
    body = outer.cut(cavity)

    # keyring boss through the cavity, merged with the right / bottom walls
    body = body.union(cyl(KEY[0], KEY[1], KEY[2] / 2 + 0.7, Z_BI, Z_FI))

    below = block(-30, -30, 30, 50, Z_BACK - 1, Z_JOINT)
    above = block(-30, -30, 30, 50, Z_JOINT, Z_FRONT + 1)
    ring = lambda t, z0, z1: (rbox(BOX_W - 2 * WALL + 2 * t, BOX_H - 2 * WALL + 2 * t, R_IN + t, z0, z1)
                              .cut(rbox(BOX_W - 2 * WALL, BOX_H - 2 * WALL, R_IN, z0, z1)))

    back = body.intersect(below).union(ring(LIP_T, Z_JOINT, Z_JOINT + LIP_H))
    front = body.intersect(above).cut(ring(LIP_T + GAP, Z_JOINT, Z_JOINT + LIP_H + GAP))

    # snap beads (lip, outward) and grooves (skin)
    zb = Z_JOINT + LIP_H / 2
    xs = BOX_W / 2 - WALL + LIP_T
    for y in BEADS:
        for sx in (-1, 1):
            p, d = V(sx * xs, y - 3.0, zb), cq.Vector(0, -1, 0)
            back = back.union(cq.Workplane().add(cq.Solid.makeCylinder(BEAD_R, 6.0, p, d)))
            front = front.cut(cq.Workplane().add(cq.Solid.makeCylinder(BEAD_R + 0.05, 6.4, V(sx * xs, y - 3.2, zb), d)))
    # opening notch, bottom edge, centre
    front = front.cut(block(-3.0, YC + BOX_H / 2 - WALL + LIP_T, 3.0, YC + BOX_H / 2 + 1, Z_JOINT - 0.1, Z_JOINT + 0.8))

    # ---- back shell features ----
    px, py, pl, pw = POGO
    win = (cq.Workplane("XY").workplane(offset=Z_BACK - 1).center(px, -py)
           .slot2D(pl, pw).extrude(FACE + 2))
    back = back.cut(win)

    # button: tongue hinged towards the battery, 0.7 thick, nub on the KMR2
    bx, by = BTN
    tongue = cyl(bx, by, 3.2, Z_BACK - 1, Z_BI + 1).union(block(bx - 3.2, by, bx + 3.2, by + 7.0, Z_BACK - 1, Z_BI + 1))
    u_out = cyl(bx, by, 3.8, Z_BACK - 1, Z_BI + 0.01).union(block(bx - 3.8, by, bx + 3.8, by + 7.0, Z_BACK - 1, Z_BI + 0.01))
    back = back.cut(u_out.cut(tongue))
    back = back.cut(tongue.intersect(block(-20, -20, 20, 40, Z_BACK - 1, Z_BACK + 0.3)))
    back = back.union(cyl(bx, by, 1.1, Z_BI - 0.01, BTN_TOP - 0.1))

    # LED light pipes: through hole + opaque tube up to 0.3 below the LED top
    for lx, ly in LEDS:
        back = back.union(cyl(lx, ly, 1.4, Z_BI - 0.01, -0.46 - 0.3))
        back = back.cut(cyl(lx, ly, 0.8, Z_BACK - 1, 0))

    # board standoffs (touch the board back face, z = 0)
    for x, y in BACK_POSTS:
        back = back.union(cyl(x, y, 1.2, Z_BI - 0.01, 0.0))
    # rib between board bottom edge (y 12) and battery (y 13), gap for the button tongue
    for x0, x1 in BAT_RIB:
        back = back.union(block(x0, 12.2, x1, 12.8, Z_BI - 0.01, Z_JOINT))

    # ---- front shell features ----
    for x, y in FRONT_POSTS:
        front = front.union(cyl(x, y, 1.2, Z_JOINT, Z_FI + 0.01))
    for x0, y0, x1, y1, zb in FRONT_PADS:
        front = front.union(block(x0, y0, x1, y1, zb, Z_FI + 0.01))

    # keyring hole through both, 0.5 chamfers on the outer faces
    kx, ky, kd = KEY
    hole = cyl(kx, ky, kd / 2, Z_BACK - 1, Z_FRONT + 1)
    for z, d in ((Z_BACK - 0.01, 1), (Z_FRONT + 0.01, -1)):
        hole = hole.union(cq.Workplane().add(cq.Solid.makeCone(kd / 2 + 0.5, kd / 2, 0.5, V(kx, ky, z), cq.Vector(0, 0, d))))
    back, front = back.cut(hole), front.cut(hole)

    move = cq.Location(cq.Vector(OX, OY, 0))
    return back.val().moved(move), front.val().moved(move)


def check(back, front):
    pcb = cq.importers.importStep(os.path.join(FAB, "MeshTag_PCB_noUSBC.step")).solids().vals()
    worst = 0.0
    for name, shell in (("arriere", back), ("avant", front)):
        bb = shell.BoundingBox()
        for s in pcb:
            sb = s.BoundingBox()
            if sb.xmax < bb.xmin or sb.xmin > bb.xmax or sb.ymax < bb.ymin or sb.ymin > bb.ymax \
                    or sb.zmax < bb.zmin or sb.zmin > bb.zmax:
                continue
            vol = shell.intersect(s).Volume()
            if vol > 1e-4:
                c = s.Center()
                print(f"  COLLISION coque {name}: {vol:.4f} mm3 at board ({c.x-OX:.1f}, {-c.y+OY:.1f}, {c.z:.2f})")
                worst = max(worst, vol)
    v = back.intersect(front).Volume()
    print(f"  coque arriere / avant : {v:.4f} mm3")
    return worst == 0.0 and v < 1e-4


def main():
    back, front = build()
    for name, s in (("MeshTag_Coque_Arriere", back), ("MeshTag_Coque_Avant", front)):
        cq.exporters.export(cq.Workplane().add(s), os.path.join(HERE, name + ".step"))
        cq.exporters.export(cq.Workplane().add(s), os.path.join(HERE, name + ".stl"), tolerance=0.02, angularTolerance=0.1)
        bb = s.BoundingBox()
        print(f"{name}: {bb.xlen:.2f} x {bb.ylen:.2f} x {bb.zlen:.2f} mm, {s.Volume()/1000:.2f} cm3")
    if "--check" in sys.argv:
        ok = check(back, front)
        print("fit OK" if ok else "fit FAILED")
        sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
