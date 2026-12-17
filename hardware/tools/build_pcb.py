#!/usr/bin/env python3
"""Build the MeshTag board from the netlist + local footprints.

Flat layout: the LiPo 702030 sits BESIDE the board (below it in Y), not under it, so
the device is as thin as the tallest stack (XIAO 3.27 + PCB 1.0 + pogo 4.0).
Front: a strip along the top edge for the pogo tails, the ESD chip and the LED
resistors; below it Wio-SX1262 | XIAO turned 90 deg (BLE antenna on the right edge).
Slide switch SW3 under the Wio, actuator inside the board outline: a test / storage
cut-off reachable only with the box open (on/off in use = long press on SW1,
MeshCore System OFF). Back, on the vertical axis of the device: pogo J5
horizontal along the top edge, the red/green LEDs halfway down (clear of the finger
on the button), then button SW1 at mid-height of the whole device (board +
battery). The battery is pushed left so the
box keeps a free bottom-right corner for a keyring / carabiner hole, opposite the
pogo. Board 36 x 24 mm, JLC 2-layer rules.

    build_pcb.py           place parts, outline, rule areas, net classes -> MeshTag.kicad_pcb
    build_pcb.py finalize  (after routing) GND pours on both layers, fill

Coordinates are board-centre relative, mm, +x right, +y down, seen from the front.
Each part is placed by the centre of its pads + courtyard box.
"""
import json
import math
import os
import re
import sys

import pcbnew

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRETTY = os.path.join(ROOT, "lib", "MeshTag.pretty")
NET = os.path.join(ROOT, "MeshTag.net")
OUT = os.path.join(ROOT, "MeshTag.kicad_pcb")
PRO = os.path.join(ROOT, "MeshTag.kicad_pro")

W, H, CORNER = 36.0, 24.0, 1.0
CX, CY = 130.0, 110.0          # board centre in the KiCad workspace
THICKNESS = 1.0

# LiPo 702030 (30 x 20 x 7) beside the board, 1 mm gap, z -3 .. +4 (board = z 0 .. 1):
# bottom face level with the pogo face, top face below the XIAO top. Flush left: the
# 6 mm left free on the right of the battery hold the keyring hole of the box.
BATTERY = (-W / 2, H / 2 + 1.0, -W / 2 + 30.0, H / 2 + 21.0)
BATTERY_Z0 = -3.0
BLE_KEEPOUT = (14.8, 0.8, W / 2, 7.3)      # antenna chip at x 15.7..17.5, y 2.3..5.8, right edge
# NPTH 2.2 for the 2.0 locating pins of the enclosure (enclosure/gen_case.py PINS):
# free on both faces, far apart for rotation.
LOCATING_HOLES = [(16.4, -10.4), (-16.4, 7.6)]   # H2 between the Wio pads and BT1

EDGE_KEEPOUT = 0.35
POWER_NETS = ("GND", "+3V3", "VBATT", "BAT_N", "VBUS")

# ref: (cx, cy, rotation_deg, back_side)
PLACE = {
    # front, top strip (y -12 .. -7.3): LED resistors | pogo tails x -4.6 .. 4.6 | ESD, 3V3 caps
    "R1": (-14.0, -9.6, 90, False), "R2": (-12.2, -9.6, 90, False),
    "U3": (7.0, -9.6, 0, False),        # USB ESD, next to the pogo tails
    "C1": (10.0, -9.6, 90, False), "C2": (11.5, -9.6, 90, False),   # 3V3
    # front: Wio left | XIAO right (USB end left, antenna end on the right edge)
    "U2": (-11.57, -0.67, 0, False),
    "U1": (7.115, 2.19, 90, False),
    "TP5": (-4.45, 0.6, 0, False), "TP6": (-4.45, 2.6, 0, False),   # USB D+/D- fly wires, next to the USB end
    "C5": (-4.45, 4.85, 90, False),     # Wio VCC, in the Wio-XIAO gap
    # battery cut-off, hidden in the box: actuator tip 0.5 inside the bottom edge
    "SW3": (-9.0, 8.8, 0, False),
    # back, on the device's vertical axis
    "J5": (0.0, -9.5, 0, True),         # magnetic pogo, horizontal, top edge
    "SW1": (0.0, 10.0, 180, True),        # user button, mid-height of the device; SH lug inward
    "D1": (-2.5, 0.5, 0, True), "D2": (2.5, 0.5, 0, True),          # red / green LED, halfway pogo -> button
    "TP1": (-14.0, 0.0, 0, True), "TP2": (-12.0, 0.0, 0, True),     # RST, SWDIO
    "TP3": (-10.0, 0.0, 0, True), "TP4": (-8.0, 0.0, 0, True),      # SWCLK, GND
    "BT1": (-14.6, 10.3, 0, True),      # battery wire pads, above the battery leads
}

MM = pcbnew.FromMM


def V(x, y):
    return pcbnew.VECTOR2I(MM(CX + x), MM(CY + y))


def parse_netlist(path):
    """KiCad 10 S-expression netlist ->
    ({ref: {footprint, value, uuid, fields}}, {(ref, pin): net})."""
    txt = open(path).read()
    comps = {}
    for blk in re.split(r"\n\t\t\(comp\n", txt[txt.find("(components"):txt.find("(libparts")])[1:]:
        ref = re.search(r'\(ref "([^"]+)"\)', blk).group(1)
        comps[ref] = {
            "footprint": re.search(r'\(footprint "([^"]*)"\)', blk).group(1),
            "value": re.search(r'\(value "([^"]*)"\)', blk).group(1),
            "uuid": re.findall(r'\(tstamps "([0-9a-f-]{36})"\)', blk)[0],
            "fields": {k: v for k, v in re.findall(r'\(property\s+\(name "([^"]+)"\)\s+\(value "([^"]*)"\)', blk)
                       if k != "Sheetname"},
        }
    node2net = {}
    nets = txt[txt.find("(nets"):]
    for blk in re.split(r"\n\t\t\(net\s", nets)[1:]:
        name = re.search(r'\(name "([^"]*)"\)', blk).group(1)
        for ref, pin in re.findall(r'\(ref "([^"]+)"\)\s+\(pin "([^"]+)"\)', blk):
            node2net[(ref, pin)] = name
    return comps, node2net


def bbox_mm(mod):
    """Pads + courtyard box of a placed footprint, absolute mm."""
    xs, ys = [], []
    for pad in mod.Pads():
        bb = pad.GetBoundingBox()
        xs += [bb.GetLeft(), bb.GetRight()]
        ys += [bb.GetTop(), bb.GetBottom()]
    for g in mod.GraphicalItems():
        if g.GetLayer() in (pcbnew.F_CrtYd, pcbnew.B_CrtYd):
            bb = g.GetBoundingBox()
            xs += [bb.GetLeft(), bb.GetRight()]
            ys += [bb.GetTop(), bb.GetBottom()]
    return [pcbnew.ToMM(v) for v in (min(xs), min(ys), max(xs), max(ys))]


def place(mod, cx, cy, rot, back):
    mod.SetPosition(V(0, 0))
    if back:
        mod.Flip(mod.GetPosition(), pcbnew.FLIP_DIRECTION_TOP_BOTTOM)
    mod.SetOrientationDegrees(rot)
    x0, y0, x1, y1 = bbox_mm(mod)
    dx = CX + cx - (x0 + x1) / 2
    dy = CY + cy - (y0 + y1) / 2
    p = mod.GetPosition()
    mod.SetPosition(pcbnew.VECTOR2I(p.x + MM(dx), p.y + MM(dy)))


def draw_outline(board):
    x0, y0, x1, y1, r = -W / 2, -H / 2, W / 2, H / 2, CORNER

    def seg(a, b):
        s = pcbnew.PCB_SHAPE(board)
        s.SetShape(pcbnew.SHAPE_T_SEGMENT)
        s.SetStart(V(*a)); s.SetEnd(V(*b))
        s.SetLayer(pcbnew.Edge_Cuts); s.SetWidth(MM(0.1)); board.Add(s)

    def arc(c, a0):
        s = pcbnew.PCB_SHAPE(board)
        s.SetShape(pcbnew.SHAPE_T_ARC)
        pts = [(c[0] + r * math.cos(math.radians(a)), c[1] + r * math.sin(math.radians(a)))
               for a in (a0, a0 + 45, a0 + 90)]
        s.SetArcGeometry(V(*pts[0]), V(*pts[1]), V(*pts[2]))
        s.SetLayer(pcbnew.Edge_Cuts); s.SetWidth(MM(0.1)); board.Add(s)

    seg((x0 + r, y0), (x1 - r, y0)); seg((x1, y0 + r), (x1, y1 - r))
    seg((x1 - r, y1), (x0 + r, y1)); seg((x0, y1 - r), (x0, y0 + r))
    arc((x1 - r, y0 + r), 270); arc((x1 - r, y1 - r), 0)
    arc((x0 + r, y1 - r), 90); arc((x0 + r, y0 + r), 180)


def rect_outline(zone, box):
    x0, y0, x1, y1 = box
    o = zone.Outline()
    o.NewOutline()
    for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1)):
        o.Append(MM(CX + x), MM(CY + y))


def rule_area(board, name, box, layers, copper=False, footprints=False, pads=True):
    z = pcbnew.ZONE(board)
    z.SetIsRuleArea(True)
    z.SetZoneName(name)
    ls = pcbnew.LSET()
    for l in layers:
        ls.AddLayer(l)
    z.SetLayerSet(ls)
    z.SetDoNotAllowZoneFills(not copper)
    z.SetDoNotAllowTracks(not copper)
    z.SetDoNotAllowVias(not copper)
    z.SetDoNotAllowPads(not pads)
    z.SetDoNotAllowFootprints(not footprints)
    rect_outline(z, box)
    board.Add(z)


def write_rules():
    """JLC 2-layer rules + Power net class, stored in the project file."""
    pro = json.load(open(PRO))
    rules = pro["board"]["design_settings"]["rules"]
    rules.update({"min_clearance": 0.15, "min_track_width": 0.127, "min_via_diameter": 0.45,
                  "min_through_hole_diameter": 0.3, "min_via_annular_width": 0.1,
                  "min_copper_edge_clearance": 0.3, "min_hole_clearance": 0.2,
                  "min_hole_to_hole": 0.25})
    pro["board"]["design_settings"]["track_widths"] = [0.0, 0.2, 0.35]
    pro["board"]["design_settings"]["via_dimensions"] = [{"diameter": 0.0, "drill": 0.0},
                                                         {"diameter": 0.6, "drill": 0.3}]
    ns = pro["net_settings"]
    default = dict(ns["classes"][0], name="Default", clearance=0.15, track_width=0.2,
                   via_diameter=0.6, via_drill=0.3)
    power = dict(default, name="Power", track_width=0.35, priority=0)
    ns["classes"] = [default, power]
    ns["netclass_patterns"] = [{"netclass": "Power", "pattern": n} for n in POWER_NETS]
    json.dump(pro, open(PRO, "w"), indent=2)


def build():
    write_rules()
    comps, node2net = parse_netlist(NET)
    board = pcbnew.BOARD()
    ds = board.GetDesignSettings()
    ds.SetBoardThickness(MM(THICKNESS))
    ds.m_TentViasFront = ds.m_TentViasBack = True   # vias run under the XIAO and the battery
    nets = {}

    def net(name):
        if name not in nets:
            n = pcbnew.NETINFO_ITEM(board, name)
            board.Add(n)
            nets[name] = n
        return nets[name]

    missing = set(comps) - set(PLACE)
    if missing:
        sys.exit("no placement for %s" % sorted(missing))
    for ref, c in sorted(comps.items()):
        lib, name = c["footprint"].split(":")
        mod = pcbnew.FootprintLoad(PRETTY, name)
        if mod is None:
            sys.exit("cannot load footprint %s" % c["footprint"])
        mod.SetFPID(pcbnew.LIB_ID(lib, name))
        mod.SetReference(ref)
        mod.SetValue(c["value"])
        mod.SetExcludedFromBOM(False)                      # every symbol is in the BOM
        for k, v in dict({"Datasheet": "", "Description": ""}, **c["fields"]).items():
            mod.SetField(k, v)
            mod.GetField(k).SetVisible(False)
        mod.SetPath(pcbnew.KIID_PATH("/" + c["uuid"]))     # keeps "Update PCB from schematic" linked
        mod.Reference().SetVisible(False)                  # too dense for silk designators
        board.Add(mod)
        place(mod, *PLACE[ref])
        for pad in mod.Pads():
            key = (ref, pad.GetNumber())
            if key in node2net:
                pad.SetNet(net(node2net[key]))

    for i, (x, y) in enumerate(LOCATING_HOLES, 1):
        mod = pcbnew.FootprintLoad(PRETTY, "LocatingHole_NPTH_2.2mm")
        mod.SetFPID(pcbnew.LIB_ID("MeshTag", "LocatingHole_NPTH_2.2mm"))
        mod.SetReference("H%d" % i)
        mod.SetBoardOnly(True)
        board.Add(mod)
        place(mod, x, y, 0, False)

    # Battery body as a 3D model on BT1 (wire pads), so the STEP export used for the
    # enclosure contains it: in BATTERY beside the board, PCM end towards the board.
    bt1 = board.FindFootprintByReference("BT1")
    m = pcbnew.FP_3DMODEL()
    m.m_Filename = "${KIPRJMOD}/lib/3dmodels/LiPo_702030.step"
    p = bt1.GetPosition()
    m.m_Offset.x = (BATTERY[0] + BATTERY[2]) / 2 - (pcbnew.ToMM(p.x) - CX)
    m.m_Offset.y = (BATTERY[1] + BATTERY[3]) / 2 - (pcbnew.ToMM(p.y) - CY)
    m.m_Offset.z = -(BATTERY_Z0 + 7.0)     # back-side model: +z points away from the board
    m.m_Rotation.z = 270                    # long side along X, PCM end + leads on the left
    bt1.Models().push_back(m)

    draw_outline(board)
    both = (pcbnew.F_Cu, pcbnew.B_Cu)
    rule_area(board, "BLE_ANTENNA", BLE_KEEPOUT, both, footprints=True)
    # Track/via keep-out along the edges: the autorouter only knows the copper
    # clearance (0.15), the fab needs 0.3 to the board edge.
    e = EDGE_KEEPOUT
    for i, box in enumerate(((-W / 2, -H / 2, W / 2, -H / 2 + e), (-W / 2, H / 2 - e, W / 2, H / 2),
                             (-W / 2, -H / 2, -W / 2 + e, H / 2), (W / 2 - e, -H / 2, W / 2, H / 2))):
        rule_area(board, "EDGE_%d" % i, box, both, footprints=True, pads=True)
    board.Save(OUT)
    print("wrote", OUT, "with", len(comps), "footprints and", len(nets), "nets")


def finalize():
    board = pcbnew.LoadBoard(OUT)
    gnd = board.FindNet("GND")
    for layer in (pcbnew.F_Cu, pcbnew.B_Cu):
        z = pcbnew.ZONE(board)
        z.SetLayer(layer)
        z.SetNet(gnd)
        z.SetZoneName("GND_" + board.GetLayerName(layer))
        z.SetLocalClearance(MM(0.2))
        z.SetMinThickness(MM(0.2))
        z.SetThermalReliefGap(MM(0.25))
        z.SetThermalReliefSpokeWidth(MM(0.3))
        z.SetPadConnection(pcbnew.ZONE_CONNECTION_THERMAL)
        z.SetIslandRemovalMode(pcbnew.ISLAND_REMOVAL_MODE_ALWAYS)
        rect_outline(z, (-W / 2, -H / 2, W / 2, H / 2))
        board.Add(z)
    pcbnew.ZONE_FILLER(board).Fill(board.Zones())
    board.Save(OUT)
    print("finalized: tracks", len(list(board.GetTracks())), "zones", board.GetAreaCount())


if __name__ == "__main__":
    finalize() if len(sys.argv) > 1 and sys.argv[1] == "finalize" else build()
