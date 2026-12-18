#!/usr/bin/env python3
"""Build the MeshTag board from the netlist + local footprints.

Flat layout: the LiPo 702030 sits BESIDE the board (below it in Y), not under it, so
the device is as thin as the tallest stack (XIAO 3.27 + PCB 1.0 + pogo 4.0).
Front (module face = the device's dock face): magnetic pogo J5 horizontal along the
top edge, flanked by the LED resistors (left) and the ESD chip (right); below it
Wio-SX1262 | XIAO turned 90 deg (BLE antenna on the right edge). Slide switch SW3
under the Wio, actuator inside the board outline: a test / storage cut-off reachable
only with the box open (on/off in use = long press on SW1, MeshCore System OFF).
Back (the device's face with the controls and the logo), on its vertical axis from the
pogo end: button SW1 just past the pogo tails, then the red/green LEDs, then (on the
box) the logo. Docked, the pogo face lies on the dock and the button, the LEDs and the
logo face the user. The battery is pushed left so the box keeps a free bottom-right
corner for a keyring / carabiner hole, opposite the pogo. Board 36 x 24 mm, JLC
2-layer rules.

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
# bottom face level with the pogo face, top face below the XIAO top. Pushed left (0.4
# from the board edge, so its corner clears the R 2.6 cavity corner of the box by 0.3):
# the free space on the right of the battery holds the keyring hole of the box.
BATTERY = (-W / 2 + 0.4, H / 2 + 1.0, -W / 2 + 30.4, H / 2 + 21.0)
BATTERY_Z0 = -3.0
BLE_KEEPOUT = (14.8, 0.8, W / 2, 7.3)      # antenna chip at x 15.7..17.5, y 2.3..5.8, right edge
# NPTH 2.2 for the 1.8 locating pins of the enclosure (enclosure/gen_case.py PINS):
# free on both faces, far apart for rotation, 1.0 of FR4 left to the board edges.
LOCATING_HOLES = [(15.9, -9.9), (-15.9, 7.6)]   # H2 between the Wio pads and BT1

EDGE_KEEPOUT = 0.35
POWER_NETS = ("GND", "+3V3", "VBATT", "BAT_N", "VBUS")
SILK_MIN = 0.15                # JLC minimum silkscreen line width
# Reflowed decoupling caps: solid to the GND pours (shortest return, no starved thermals).
# Hand-soldered pads keep thermal reliefs.
SOLID_GND = ("C1", "C2", "C5", "C6")

# ref: (cx, cy, rotation_deg, back_side)
PLACE = {
    # front, top strip (y -12 .. -6.7): 3V3 caps, LED resistors | pogo J5 x -10.4 .. 10.4 | ESD
    "C1": (-16.9, -9.6, 90, False), "C2": (-15.5, -9.6, 90, False),  # 3V3
    "R1": (-14.0, -9.6, 90, False), "R2": (-12.2, -9.6, 90, False),
    "J5": (0.0, -9.5, 0, False),        # magnetic pogo, horizontal, top edge, on the dock face
    "U3": (12.5, -9.6, 90, False),      # USB ESD, right of the pogo body, clear of H1
    # front: Wio left | XIAO right (USB end left, antenna end on the right edge)
    "U2": (-11.57, -0.67, 0, False),
    "U1": (7.115, 2.19, 90, False),
    "TP5": (-4.45, 0.6, 0, False), "TP6": (-4.45, 2.6, 0, False),   # USB D+/D- fly wires, next to the USB end
    "C5": (-4.45, 4.85, 90, False),     # Wio VCC, in the Wio-XIAO gap
    "C6": (-4.2, 6.85, 90, False),      # Wio VCC bulk, under C5
    # battery cut-off, hidden in the box: actuator tip 0.5 inside the bottom edge
    "SW3": (-9.4, 8.8, 0, False),
    # back, on the device's vertical axis, from the pogo end: button, LEDs (logo on the box)
    "SW1": (0.0, -6.6, 180, True),        # user button, 0.3 clear of the J5 tail pads; SH lug inward
    "D1": (-2.5, 1.5, 0, True), "D2": (2.5, 1.5, 0, True),          # red / green LED, 8.1 past the button
    "TP7": (-15.0, 0.0, 0, True),                                   # 3V3 (probe VTref)
    "TP1": (-13.0, 0.0, 0, True), "TP2": (-11.0, 0.0, 0, True),     # RST, SWDIO
    "TP3": (-9.0, 0.0, 0, True), "TP4": (-7.0, 0.0, 0, True),       # SWCLK, GND
    "BT1": (-13.6, 10.5, 0, True),      # battery wire pads, above the battery leads, clear of H2
}

# Silkscreen legends (text, x, y, back_side): test point names, USB fly-wire polarity.
LEGENDS = [
    ("V", -15.0, 1.6, True), ("R", -13.0, 1.6, True), ("D", -11.0, 1.6, True),
    ("C", -9.0, 1.6, True), ("G", -7.0, 1.6, True),
    ("D+", -4.45, -1.1, False),
]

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
    ds = pro["board"]["design_settings"]
    rules = ds["rules"]
    rules.update({"min_clearance": 0.15, "min_track_width": 0.127, "min_via_diameter": 0.45,
                  "min_through_hole_diameter": 0.3, "min_via_annular_width": 0.13,
                  "min_copper_edge_clearance": 0.3, "min_hole_clearance": 0.25,
                  "min_hole_to_hole": 0.45, "min_text_height": 1.0, "min_text_thickness": 0.15})
    ds["defaults"].update({"silk_line_width": SILK_MIN, "silk_text_thickness": SILK_MIN,
                           "silk_text_size_h": 1.0, "silk_text_size_v": 1.0})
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
        for g in mod.GraphicalItems():                     # JLC prints nothing thinner
            if g.GetLayer() in (pcbnew.F_SilkS, pcbnew.B_SilkS) and isinstance(g, pcbnew.PCB_SHAPE) \
                    and 0 < g.GetWidth() < MM(SILK_MIN):
                g.SetWidth(MM(SILK_MIN))
        if ref in SOLID_GND:
            mod.SetLocalZoneConnection(pcbnew.ZONE_CONNECTION_FULL)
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

    for text, x, y, back in LEGENDS:
        t = pcbnew.PCB_TEXT(board)
        t.SetText(text)
        t.SetLayer(pcbnew.B_SilkS if back else pcbnew.F_SilkS)
        t.SetMirrored(back)
        t.SetTextSize(pcbnew.VECTOR2I(MM(1.0), MM(1.0)))
        t.SetTextThickness(MM(SILK_MIN))
        t.SetPosition(V(x, y))
        board.Add(t)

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
    print("wrote", OUT, "with", len(comps), "schematic footprints +", len(LOCATING_HOLES),
          "locating holes and", len(nets), "nets")


VIA_D, VIA_DRILL = 0.6, 0.3
VIA_TO_PAD = 0.2       # mask web between a via and a soldered pad: no solder wicking
CLEARANCE = 0.15
# GND pins that want a stitching via close by (decoupling / RF ground returns)
STITCH_NEAR = [("U2", "7"), ("U2", "10"), ("C5", "2"), ("C6", "2"), ("U3", "2"),
               ("C1", "2"), ("C2", "2"), ("U1", "13"), ("U1", "20"), ("SW1", "2")]
STITCH_PITCH = 2.5     # min distance between stitching vias
STITCH_MAX = 24


def _dist(shape, pt, limit):
    """Distance (internal units) from pt to shape, capped at limit (binary search on Collide)."""
    if shape.Collide(pt, 0):
        return 0
    if not shape.Collide(pt, limit):
        return limit
    lo, hi = 0, limit
    while hi - lo > MM(0.002):
        mid = (lo + hi) // 2
        lo, hi = (lo, mid) if shape.Collide(pt, mid) else (mid, hi)
    return hi


def _clear_of_others(board, net, shapes):
    """True if every (layer, shape) keeps CLEARANCE to copper of other nets."""
    for layer, shp in shapes:
        for fp in board.GetFootprints():
            for pad in fp.Pads():
                if pad.GetNetCode() != net and pad.IsOnLayer(layer) and \
                        pad.GetEffectiveShape(layer).Collide(shp, MM(CLEARANCE)):
                    return False
        for t in board.GetTracks():
            if t.GetNetCode() != net and t.IsOnLayer(layer) and \
                    t.GetEffectiveShape(layer).Collide(shp, MM(CLEARANCE)):
                return False
    return True


def _pad_shape(pad):
    return pad.GetEffectiveShape(pcbnew.F_Cu if pad.IsOnLayer(pcbnew.F_Cu) else pcbnew.B_Cu)


def nudge_vias(board):
    """Freerouting drops fan-out vias right against their own pad (0.01 mm): move each
    such via (and the track ends on it) until VIA_TO_PAD of mask web separates it from
    every pad of its net, in the first direction that keeps the clearance to other nets.
    Returns (moved, stuck)."""
    need = MM(VIA_D / 2 + VIA_TO_PAD)
    pads = [p for fp in board.GetFootprints() for p in fp.Pads() if p.GetNumber()]
    moved, stuck = 0, []

    def closest(via, pos):
        best = None
        for pad in pads:
            if pad.GetNetCode() == via.GetNetCode():
                d = _dist(_pad_shape(pad), pos, need)
                if d < need and (best is None or d < best[0]):
                    best = (d, pad)
        return best

    def move(via, ends, p):
        via.SetPosition(p)
        for t, s, e in ends:
            if s:
                t.SetStart(p)
            if e:
                t.SetEnd(p)

    for via in [t for t in board.GetTracks() if t.Type() == pcbnew.PCB_VIA_T]:
        pos = via.GetPosition()
        hit = closest(via, pos)
        if hit is None:
            continue
        d, pad = hit
        c = pad.GetPosition()
        base = math.atan2(pos.y - c.y, pos.x - c.x) if pos != c else 0.0
        ends = [(t, t.GetStart() == pos, t.GetEnd() == pos) for t in board.GetTracks()
                if t.Type() == pcbnew.PCB_TRACE_T and pos in (t.GetStart(), t.GetEnd())]
        done = False
        for k in range(16):                       # away from the pad first, then fan out
            ang = base + (k + 1) // 2 * (1 if k % 2 else -1) * math.pi / 8
            for extra in (0.01, 0.1, 0.2, 0.35):
                step = need - d + MM(extra)
                p = pcbnew.VECTOR2I(int(pos.x + math.cos(ang) * step), int(pos.y + math.sin(ang) * step))
                move(via, ends, p)
                shapes = [(l, via.GetEffectiveShape(l)) for l in (pcbnew.F_Cu, pcbnew.B_Cu)]
                shapes += [(t.GetLayer(), t.GetEffectiveShape(t.GetLayer())) for t, _, _ in ends]
                if closest(via, p) is None and _clear_of_others(board, via.GetNetCode(), shapes):
                    done = True
                    break
            if done:
                break
        if done:
            moved += 1
        else:
            move(via, ends, pos)
            stuck.append("%s@%s.%s" % (via.GetNetname(), pad.GetParentFootprint().GetReference(), pad.GetNumber()))
    return moved, stuck


def stitch_gnd(board, gnd):
    """GND vias where both filled pours have room (tented, also under the modules), at
    least VIA_TO_PAD of mask web from any pad, near the GND pins of STITCH_NEAR first,
    then spread over the board."""
    polys = {}
    for z in board.Zones():
        if not z.GetIsRuleArea() and z.GetNetname() == "GND":
            polys[z.GetLayer()] = z.GetFilledPolysList(z.GetLayer())
    r = MM(VIA_D / 2 + 0.25)
    ring = [(0, 0)] + [(int(r * math.cos(a * math.pi / 8)), int(r * math.sin(a * math.pi / 8)))
                       for a in range(16)]
    pad_shapes = [_pad_shape(q) for fp in board.GetFootprints() for q in fp.Pads()]
    pad_shapes += [q.GetEffectiveShape(pcbnew.B_Cu) for fp in board.GetFootprints() for q in fp.Pads()
                   if q.IsOnLayer(pcbnew.B_Cu) and q.IsOnLayer(pcbnew.F_Cu)]
    near_pad = MM(VIA_D / 2 + VIA_TO_PAD)
    taken = [t.GetPosition() for t in board.GetTracks() if t.Type() == pcbnew.PCB_VIA_T]
    cands = []
    for ix in range(int(-W / 2 / 0.25), int(W / 2 / 0.25) + 1):
        for iy in range(int(-H / 2 / 0.25), int(H / 2 / 0.25) + 1):
            p = V(ix * 0.25, iy * 0.25)
            if all(all(pl.Contains(pcbnew.VECTOR2I(p.x + dx, p.y + dy)) for dx, dy in ring)
                   for pl in polys.values()) and \
                    not any(s.Collide(p, near_pad) for s in pad_shapes):
                cands.append(p)
    targets = []
    for ref, num in STITCH_NEAR:
        fp = board.FindFootprintByReference(ref)
        pad = next((q for q in fp.Pads() if q.GetNumber() == num), None) if fp else None
        if pad is not None:
            targets.append(pad.GetPosition())
    added = []

    def free(p):
        return all(math.hypot(p.x - q.x, p.y - q.y) >= MM(STITCH_PITCH) for q in added) and \
            all(math.hypot(p.x - q.x, p.y - q.y) >= MM(1.0) for q in taken)

    for t in targets:                       # nearest candidate within 3 mm of each pin
        best = min((c for c in cands if free(c)), default=None,
                   key=lambda c: math.hypot(c.x - t.x, c.y - t.y))
        if best is not None and math.hypot(best.x - t.x, best.y - t.y) <= MM(3.0):
            added.append(best)
    for c in cands:                         # then a coarse spread
        if len(added) >= STITCH_MAX:
            break
        if free(c) and all(math.hypot(c.x - q.x, c.y - q.y) >= MM(5.0) for q in added):
            added.append(c)
    for p in added:
        v = pcbnew.PCB_VIA(board)
        v.SetPosition(p)
        v.SetWidth(MM(VIA_D))
        v.SetDrill(MM(VIA_DRILL))
        v.SetNet(gnd)
        board.Add(v)
    return len(added)


def finalize():
    board = pcbnew.LoadBoard(OUT)
    gnd = board.FindNet("GND")
    moved, stuck = nudge_vias(board)
    print("vias moved off their pads:", moved, "| no room:", ", ".join(stuck) or "none")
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
    print("GND stitching vias:", stitch_gnd(board, gnd))
    pcbnew.ZONE_FILLER(board).Fill(board.Zones())
    board.Save(OUT)
    print("finalized: tracks", len(list(board.GetTracks())), "zones", board.GetAreaCount())


if __name__ == "__main__":
    finalize() if len(sys.argv) > 1 and sys.argv[1] == "finalize" else build()
