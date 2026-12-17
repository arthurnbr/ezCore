#!/usr/bin/env python3
"""Export the board STEP models used for the enclosure and Onshape.

Run (after tools/gen_3d_models.py if a generated model changed):
    python3 tools/export_step.py

- fab/MeshTag_PCB.step        : board + every 3D model (kicad-cli, STEP substituted).
- fab/MeshTag_PCB_noUSBC.step : same without the USB-C receptacle of the XIAO (U1),
  which is desoldered on the device: the solids lying entirely in the USB-C volume of
  the U1 footprint are dropped (cadquery, run through uv). enclosure/gen_case.py
  --check reads this one.
"""
import math
import os
import subprocess
import sys

import pcbnew

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PCB = os.path.join(ROOT, "MeshTag.kicad_pcb")
FULL = os.path.join(ROOT, "fab", "MeshTag_PCB.step")
NOUSB = os.path.join(ROOT, "fab", "MeshTag_PCB_noUSBC.step")

# USB-C receptacle of XIAO-nRF52840-SMD, footprint frame (mm): x0, y0, x1, y1, z above the
# board back face (the receptacle sits on the XIAO, the XIAO on the board front at z 1.0).
USB_FP = (4.2, -22.8, 13.6, -14.5)      # shell, tongue, 9 contacts and the 12 SMD legs
USB_ZMIN = 1.2
TOL = 0.05

CQ = r"""
import sys, cadquery as cq
src, dst, x0, y0, x1, y1, zmin = sys.argv[1], sys.argv[2], *map(float, sys.argv[3:])
solids = cq.importers.importStep(src).solids().vals()
keep, drop = [], 0
for s in solids:
    b = s.BoundingBox()
    if b.xmin >= x0 and b.xmax <= x1 and b.ymin >= y0 and b.ymax <= y1 and b.zmin >= zmin:
        drop += 1
    else:
        keep.append(s)
cq.exporters.export(cq.Workplane().add(cq.Compound.makeCompound(keep)), dst)
print("noUSBC:", len(solids), "solids,", drop, "dropped ->", dst)
if drop == 0:
    sys.exit("no USB-C solid found: check USB_FP in tools/export_step.py")
"""


def usb_box():
    """USB-C volume of U1 in STEP coordinates (KiCad x, -KiCad y), mm."""
    board = pcbnew.LoadBoard(PCB)
    fp = board.FindFootprintByReference("U1")
    px, py = pcbnew.ToMM(fp.GetPosition().x), pcbnew.ToMM(fp.GetPosition().y)
    a = math.radians(fp.GetOrientationDegrees())    # KiCad: Y down, positive = CCW on screen
    xs, ys = [], []
    for x, y in ((USB_FP[0], USB_FP[1]), (USB_FP[2], USB_FP[1]), (USB_FP[2], USB_FP[3]), (USB_FP[0], USB_FP[3])):
        xs.append(px + x * math.cos(a) + y * math.sin(a))
        ys.append(-(py - x * math.sin(a) + y * math.cos(a)))
    return min(xs) - TOL, min(ys) - TOL, max(xs) + TOL, max(ys) + TOL


if __name__ == "__main__":
    env = dict(os.environ, KIPRJMOD=ROOT)
    subprocess.run(["kicad-cli", "pcb", "export", "step", "--subst-models", "--force",
                    "-o", FULL, PCB], check=True, env=env, stdout=subprocess.DEVNULL)
    print("full:", FULL)
    box = usb_box()
    r = subprocess.run(["uv", "run", "-q", "--python", "3.12", "--with", "cadquery", "python", "-c", CQ,
                        FULL, NOUSB] + ["%.3f" % v for v in box] + ["%.3f" % USB_ZMIN], env=env)
    sys.exit(r.returncode)
