#!/usr/bin/env python3
"""STEP models of the parts no supplier provides a model for, from their drawings.

Run: uv run --python 3.12 --with cadquery python tools/gen_3d_models.py
Writes into lib/3dmodels/ (used by the KiCad footprints and imported into Onshape).

- MagPogo_4P_P2.54mm_THT[_Male].step : magnetic pogo kit "4Pin 2.54mm", female (J5 on
  the tag) and spring plug (dock). Drawing: Probots PRO4977 / Motorobit
  LK-4PIN-1950404. Origin = footprint origin on the PCB surface, Z up, pin 1 at -X
  (N magnet).
- USB-C_SnapIn_Panel.step : snap-in panel-mount USB-C jack of the dock (wires not
  modelled). Drawing: Xiamen Jinbeili USB-20C-F-06F12L-4P. Origin = centre of the
  flange back face (outer panel surface), +Z out of the panel, X along the 16.70 side.
- LiPo_702030.step : BT1, LiPo 702030 400 mAh with PCM (7 x 20 x 30 mm per the
  listing). Origin = centre of the bottom face, Z = thickness (label face at +Z), PCM
  end at +Y, leads leave the -X side of the PCM band towards -X (stubs only).
"""
import os

import cadquery as cq

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lib", "3dmodels")

BLACK = cq.Color(0.07, 0.07, 0.07)
NICKEL = cq.Color(0.80, 0.80, 0.82)
GOLD = cq.Color(0.86, 0.68, 0.24)
POUCH = cq.Color(0.78, 0.79, 0.82)
KAPTON = cq.Color(0.93, 0.72, 0.10)
RED = cq.Color(0.80, 0.10, 0.10)


def cyl(d, z0, z1, x=0.0, y=0.0):
    return cq.Workplane("XY").workplane(offset=z0).center(x, y).circle(d / 2).extrude(z1 - z0)


def stadium(length, width, z0, z1):
    return cq.Workplane("XY").workplane(offset=z0).slot2D(length, width).extrude(z1 - z0)


# ---- magnetic pogo kit, 4P pitch 2.54 ----
POGO_W = 4.0
POGO_PINS_X = [-3.81, -1.27, 1.27, 3.81]
MAG_X, MAG_D, MAG_Z = 6.75, 3.0, 2.0
FOOT_SLOT = (6.25, 7.25)           # gap between base body and end foot, z 0..1
TAIL_D, TAIL_L = 0.70, 1.50
CONTACT_D = 1.50                   # female flat contact
BARREL_D, PLUNGER_D, PLUNGER_OUT = 1.30, 0.90, 1.00


def pogo(male):
    body = (stadium(18.0, POGO_W, 0.0, 1.0).union(stadium(20.0, POGO_W, 1.0, 2.0))
            .union(stadium(18.0, POGO_W, 2.0, 4.0)))
    for s in (1, -1):
        lo, hi = sorted((s * FOOT_SLOT[0], s * FOOT_SLOT[1]))
        body = body.cut(cq.Workplane("XY").box(hi - lo, POGO_W + 1, 1.0, centered=False)
                        .translate((lo, -(POGO_W + 1) / 2, 0)))
    magnets = cyl(MAG_D, MAG_Z, 4.0, -MAG_X).union(cyl(MAG_D, MAG_Z, 4.0, MAG_X))
    metal = None
    for x in POGO_PINS_X:
        if male:
            top = 4.0 + PLUNGER_OUT - PLUNGER_D / 2
            pin = (cyl(BARREL_D, 0.3, 4.0, x).union(cyl(PLUNGER_D, 4.0, top, x))
                   .union(cq.Workplane("XY").sphere(PLUNGER_D / 2).translate((x, 0, top))))
        else:
            pin = cyl(CONTACT_D, 0.3, 4.0, x)
        pin = pin.union(cyl(TAIL_D, -TAIL_L, 0.3, x))
        metal = pin if metal is None else metal.union(pin)
    a = cq.Assembly(name="MagPogo_4P_P2.54mm_" + ("Male" if male else "Female"))
    a.add(body.cut(magnets).cut(metal), name="body", color=BLACK)
    a.add(magnets, name="magnets", color=NICKEL)
    a.add(metal, name="contacts", color=GOLD)
    return a


# ---- snap-in panel-mount USB-C jack ----
FLANGE_W, FLANGE_H, FLANGE_T, FLANGE_CHAMFER = 16.70, 10.30, 2.00, 0.60
JACK_W, JACK_H, JACK_L, JACK_R = 12.00, 5.30, 14.00, 1.00
LATCH_SPAN, LATCH_L, LATCH_W = 16.04, 4.27, 3.00
LATCH_GAP = 1.80                   # flange back face -> latch tip (panel thickness), estimated
SHELL_W, SHELL_H = 8.94, 3.26      # receptacle shell outline
OPEN_W, OPEN_H, OPEN_D = 8.34, 2.56, 6.60   # USB Type-C receptacle opening
TONGUE_W, TONGUE_T, TONGUE_RECESS = 6.69, 0.70, 1.60


def usbc():
    flange = stadium(FLANGE_W, FLANGE_H, 0, FLANGE_T).faces(">Z").edges().chamfer(FLANGE_CHAMFER)
    body = (cq.Workplane("XY").workplane(offset=-JACK_L).rect(JACK_W, JACK_H).extrude(JACK_L)
            .edges("|Z").fillet(JACK_R))
    housing = flange.union(body)
    x0, x1 = JACK_W / 2, LATCH_SPAN / 2
    for s in (1, -1):
        pts = [(s * x0, -LATCH_GAP - LATCH_L), (s * x1, -LATCH_GAP), (s * x0, -0.3)]
        housing = housing.union(cq.Workplane("XZ").polyline(pts).close().extrude(LATCH_W / 2, both=True))
    bottom = FLANGE_T - OPEN_D
    housing = housing.cut(stadium(SHELL_W, SHELL_H, bottom, FLANGE_T + 1))
    shell = (stadium(SHELL_W, SHELL_H, bottom, FLANGE_T)
             .cut(stadium(OPEN_W, OPEN_H, bottom - 1, FLANGE_T + 1))
             .union(stadium(SHELL_W, SHELL_H, bottom - 0.3, bottom)))
    tongue = (cq.Workplane("XY").workplane(offset=bottom).rect(TONGUE_W, TONGUE_T)
              .extrude(OPEN_D - TONGUE_RECESS).edges("|Z").fillet(0.25))
    z1 = FLANGE_T - TONGUE_RECESS - 0.4
    contacts = None
    for side in (1, -1):
        p = (cq.Workplane("XY").workplane(offset=z1 - 3.5).center(0, side * TONGUE_T / 2)
             .rect(TONGUE_W - 0.8, 0.05).extrude(3.5))
        contacts = p if contacts is None else contacts.union(p)
    a = cq.Assembly(name="USB-C_SnapIn_Panel")
    a.add(housing, name="housing", color=BLACK)
    a.add(shell, name="shell", color=NICKEL)
    a.add(tongue, name="tongue", color=BLACK)
    a.add(contacts, name="contacts", color=GOLD)
    return a


# ---- LiPo 702030 with PCM ----
CELL_W, CELL_L, CELL_T = 20.0, 30.0, 7.0
PCM_BAND = 4.5                     # PCM folded on the +Y end, under yellow tape
LEAD_D, LEAD_STUB = 1.0, 2.0


def lipo():
    pouch_l = CELL_L - PCM_BAND
    pouch = (cq.Workplane("XY").box(CELL_W, pouch_l, CELL_T, centered=(True, False, False))
             .translate((0, -CELL_L / 2, 0)).edges("|Y").fillet(1.5))
    pcm = (cq.Workplane("XY").box(CELL_W, PCM_BAND, CELL_T, centered=(True, False, False))
           .translate((0, CELL_L / 2 - PCM_BAND, 0)).edges("|Y").fillet(1.5))
    a = cq.Assembly(name="LiPo_702030")
    a.add(pouch, name="cell", color=POUCH)
    a.add(pcm, name="pcm", color=KAPTON)
    for name, z, color in (("lead_plus", CELL_T / 2 + 0.6, RED), ("lead_minus", CELL_T / 2 - 0.6, BLACK)):
        lead = (cq.Workplane("YZ").workplane(offset=-CELL_W / 2).center(CELL_L / 2 - PCM_BAND / 2, z)
                .circle(LEAD_D / 2).extrude(-LEAD_STUB))
        a.add(lead, name=name, color=color)
    return a


def main():
    for name, assy in (("MagPogo_4P_P2.54mm_THT", pogo(False)),
                       ("MagPogo_4P_P2.54mm_THT_Male", pogo(True)),
                       ("USB-C_SnapIn_Panel", usbc()),
                       ("LiPo_702030", lipo())):
        path = os.path.join(OUT, name + ".step")
        assy.export(path)
        print("wrote", path)


if __name__ == "__main__":
    main()
