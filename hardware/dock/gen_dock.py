#!/usr/bin/env python3
"""ezCORE docks: USB-C in -> magnetic male pogo plug out, two variants from one script.

    cd hardware/dock && uv run --python 3.12 --with cadquery python gen_dock.py [--check] [--tag v5]
    cd hardware/dock && uv run --python 3.12 --with cadquery --with matplotlib \
        --with pyvista python gen_dock.py --render [--tag v5]

--tag ezcore (default) fits the branded shell of enclosure_alt/gen_case_alt.py and writes
ezCORE_*; --tag v5 fits the V5 shell of enclosure/gen_case.py and writes MeshTag_*.
Parts (.step, .stl) are in the frame of the mated tag, i.e. the KiCad STEP frame of
fab/MeshTag_PCB_noUSBC.step and of the shells (X = 130 + x, Y = -110 - y): they drop
onto the tag in Onshape without any move.
  *_Dock_Socle    desk dock, a thin superellipse slab (old Canon battery charger): the tag
                  lies back-down in a shallow nest, the plug under the nest floor, the USB-C
                  jack captured in the rear band behind the tag, the mark on that band
  *_Dock_Fond     its snap-in bottom plate: plug posts, jack finger + cradle, ballast, pads
  *_Nomade_Corps  travel adapter body, held on the tag's back by the pogo magnets
  *_Nomade_Fond   its snap-in lid (carries the mark)
--check intersects, in mated position, each part with the male plug STEP, the USB-C jack
STEP, the tag shells + nominal button and each other, measures the clearance to the
button, checks that the plug nose meets the J5 face of the board STEP within 0.05 mm and
that each STEP reads back as one solid. Exits 1 on failure.
--render writes <prefix>Dock.png and <prefix>Nomade.png (mated + exploded).

Design frame = gen_case.py's: board centre, x right, y DOWN (V() flips it), z from the
board back face, +z towards the tag front. The dock's superellipse plan and edge profile
reuse gen_case_alt.py's own functions (plan_wire / edge_profile / pebble), evaluated
with the dock's extents (alt_frame()); its nest is the ezCORE shell's outer surface
offset by the clearance, built by those same functions. Shared by both variants:
  plug     male MagPogo 4P, nose up (+z) under the tag's pogo window, nose face on the
           J5 face: press-fit collar pocket, shoulder above the collar ends (the magnets
           can't pull it out), 2 posts of the bottom part under its base (the tag can't
           push it in); tails and wires free below.
  closure  bottom part inset in the outer skin, seated on a ledge, snap beads into
           grooves of the skin (as the tag's joint); a notch takes a spudger; CA if loose.
  mark     the ezCORE Chirp (brand/mark.py), engraved once per object.
"""
import contextlib
import math
import os
import sys

import cadquery as cq

HERE = os.path.dirname(os.path.abspath(__file__))
HW = os.path.dirname(HERE)
ROOT = os.path.dirname(HW)
FAB = os.path.join(HW, "fab")
LIB = os.path.join(HW, "lib", "3dmodels")
sys.path.insert(0, os.path.join(ROOT, "brand"))
sys.path.insert(0, os.path.join(HW, "enclosure_alt"))
import gen_case_alt as ALT  # noqa: E402  (also puts enclosure/ on the path: gen_case = V5)
import gen_case as V5  # noqa: E402
import mark  # noqa: E402

OX, OY = 130.0, -110.0                      # KiCad STEP frame offset
MOVE = cq.Location(cq.Vector(OX, OY, 0))


# ---------------------------------------------------------------- the tag
# Everything the docks need from the tag; the dock follows these numbers.
def _alt_key():
    kx, ky = ALT.key_centre()
    return kx, ky, ALT.KEY_D, ALT.KEY_BAR + ALT.KEY_D / 2     # centre, Ø, centre -> corner apex


TAGS = {
    "ezcore": dict(
        prefix="ezCORE_",
        files=[os.path.join(HW, "enclosure_alt", f"ezCORE_{n}.step") for n in ("Coque_Arriere", "Coque_Avant", "Bouton")],
        x_half=ALT.A, y_top=ALT.YC - ALT.B, y_bot=ALT.YC + ALT.B,           # 43.0 x 52.5
        back_flat=(ALT.A - ALT.HB, ALT.YC - ALT.B + ALT.HB, ALT.YC + ALT.B - ALT.HB),   # 37.0 x 46.5
        btn=(*V5.BTN, *V5.CAP, ALT.CAP_PROUD), leds=(V5.LEDS, ALT.DOT_D / 2), key=_alt_key()),
    "v5": dict(
        prefix="MeshTag_",
        files=[os.path.join(HW, "enclosure", f"MeshTag_{n}.step") for n in ("Coque_Arriere", "Coque_Avant", "Bouton")],
        x_half=V5.BOX_W / 2, y_top=V5.Y_TOP, y_bot=V5.Y_TOP + V5.BOX_H,
        back_flat=(V5.BOX_W / 2 - V5.EDGE, V5.Y_TOP + V5.EDGE, V5.Y_TOP + V5.BOX_H - V5.EDGE),
        btn=(*V5.BTN, *V5.CAP, V5.CAP_PROUD), leds=(V5.LEDS, 0.9),
        key=(V5.KEY[0], V5.KEY[1], V5.KEY[2], V5.R_OUT)),
}
TAG_NAME = sys.argv[sys.argv.index("--tag") + 1] if "--tag" in sys.argv else "ezcore"
TAG = TAGS[TAG_NAME]
TAG_Z_BACK = V5.Z_BACK                      # -4.39 back outer face (both shells)
TAG_Z_POGO = -4.09                          # J5 face, 0.3 recessed in the window (board STEP -4.085)
TAG_POGO = (V5.POGO[0], V5.POGO[1])         # J5 centre (window 18.8 x 4.8)

# ---- male plug (tools/gen_3d_models.py pogo(True)), local z 0 = base bottom ----
PLUG_STEP = os.path.join(LIB, "MagPogo_4P_P2.54mm_THT_Male.step")
P_Z0 = TAG_Z_POGO - 4.0                     # -8.09: nose face on the J5 face
P_SHOULDER = P_Z0 + 2.0                     # -6.09: collar top (20 x 4), nose 18 x 4 above
NOSE_HOLE = (18.3, 4.3)                     # 0.15 play: guides only
COLLAR_POCKET = (20.2, 4.0)                 # 0 on the width = press fit on collar + base, 0.1 at the ends
BOSS_WALL = 0.8
POSTS = [(-8.8, -5.3), (5.3, 8.8)]          # under the base ends, clear of the tails (x <= 4.2)
POST_W, POST_GAP = 2.8, 0.1

# ---- USB-C jack (gen_3d_models.py usbc()), local: origin flange back face, +Z out ----
JACK_STEP = os.path.join(LIB, "USB-C_SnapIn_Panel.step")
J_FLANGE = (16.70, 10.30, 2.0)
J_BODY = (12.0, 5.3, 14.0)
J_CUT = (13.6, 6.3, 1.3)                    # panel cutout, R 1.3 (adapter: snap-in)
J_PANEL = 1.8                               # flange -> latch tip (estimated)
J_LATCH = (8.02, 1.5, 6.07)                 # half span, half width, reach behind the flange
BAY_GAP = 0.2

# ---- closure (shared) ----
GAP = 0.1                                   # bottom part in its opening
BEAD_R = 0.3                                # bead radius; groove BEAD_R + 0.05 (0.2 interference)

# ---- desk dock: a thin slab, as thin as the jack flange allows ----
# Thickness = lid 1.2 + 0.1 + flange 10.3 + 0.1 + top skin 1.0 = 12.7: the USB-C flange
# (10.3) is the tallest part; it is captured inside the rear band, only the port shows.
D_GAP = 0.3                                 # nest clearance (MJF +-0.3 per part)
D_NEST = 1.5                                # nest depth: the tag stands 8.5 proud, held by its flanks
Z_D_TOP = TAG_Z_BACK + D_NEST               # -2.89
D_T = 12.7
Z_D_BOT = Z_D_TOP - D_T                     # -15.59
D_LID = 1.2
Z_D_LT = Z_D_BOT + D_LID                    # lid top = ledge
Z_D_CEIL = -5.8                             # cavity ceiling: floor 1.41 under the tag
D_SIDE, D_FRONT = 5.0, 5.0                  # margins around the tag outline (sides, front +y)
D_WALL, D_SKIN = 2.6, 2.0                   # inner wall offset / lid opening offset (ledge 0.6)
D_RC = 15.0                                 # plan corner: superellipse quarter (exponent ALT.NP), tag R + margin
D_TOP_EDGE, D_BOT_EDGE = (2.5, 2.0), (1.0, 1.0)   # edge profile quarters (horizontal, vertical), n ALT.NE
D_PORT = (13.0, 7.0, 1.5)                   # rear port: stadium for the cable overmold, skin in front of the flange
D_JZ = Z_D_LT + 0.1 + J_FLANGE[1] / 2       # jack axis z (-9.14): flange 0.1 over the lid
D_WIRE = 2.5                                # free length between the jack's rear and the plug boss
D_Y_REAR = TAG_POGO[1] - (COLLAR_POCKET[1] / 2 + BOSS_WALL) - D_WIRE - (D_PORT[2] + J_FLANGE[2] + J_BODY[2])   # -32.3
D_X = TAG["x_half"] + D_SIDE
D_Y_FRONT = TAG["y_bot"] + D_FRONT
D_MARK = (0.0, (TAG["y_top"] - D_GAP + D_Y_REAR + D_TOP_EDGE[0]) / 2, 14.0, 0.25)   # centred on the rear band
BTN_RELIEF = (0.6, 0.5)                     # around the cap, depth under the floor
LED_RELIEF = (1.2, 0.3)                     # radius, depth
WELL = (2.8, 1.2, 0.3, 3.0)                 # eyelet well: radius at the eyelet, end radius, end centre past
                                            # the corner apex (the ring rises 1.5 beside it), depth under the floor
SLUG = (-19.0, 8.0, 9.0, 34.0, 6.3)         # ballast pocket x0, y0, x1, y1, height (on the lid)
PADS = (5.2, 0.6, 9.0, 11.0)               # silicone pads Ø 10 x 1: recess radius, depth, inset x / y
D_BEADS_Y = (-8.0, 25.0)

# ---- travel adapter (fits the flat back of both shells: x >= -18.5, y >= -13.25) ----
N_WALL, N_SKIN, N_LID = 1.2, 0.8, 1.2
N_JACK = (-16.5, -0.5, TAG_Z_BACK - 0.2 - J_FLANGE[1] / 2)   # panel x (flange to -18.5), axis y, z
Z_N_BOT = N_JACK[2] - J_FLANGE[1] / 2       # -14.89: flange flush with the lid
Z_N_LT = Z_N_BOT + N_LID
Z_N_CEIL = N_JACK[2] + J_BODY[1] / 2 + BAY_GAP    # -6.89: top skin 2.5 over the jack
N_PANEL_IN = N_JACK[0] + J_PANEL            # -14.7
# plan: plug bar along the top edge, jack body + wire bend below it (y <= 6.9, the button
# hole starts at 7.5), panel + latches widened to y 9.1 only at x <= -7 (button at |x| <= 4.8)
N_OUTLINE = [(-16.5, -13.0), (11.6, -13.0), (11.6, -6.3), (6.4, 6.9), (-7.0, 6.9), (-7.0, 9.1), (-16.5, 9.1)]
N_R_OUT, N_R_IN = 2.0, 1.5
N_MARK = (-4.5, -0.6, 11.0, 0.25)           # on the lid's outer face, mirrored (read from below)
N_BEADS = [(-8.0, -13.0 + N_SKIN, 0, -1, 4.0), (6.0, -13.0 + N_SKIN, 0, -1, 4.0),
           (-2.0, 6.9 - N_SKIN, 0, 1, 5.0)]


# ------------------------------------------------------------------ helpers
def V(x, y, z=0.0):
    return cq.Vector(x, -y, z)


def W(shape):
    return cq.Workplane("XY").add(shape)


def block(x0, y0, x1, y1, z0, z1):
    return cq.Workplane("XY").box(x1 - x0, y1 - y0, z1 - z0, centered=False).translate(V(x0, y1, z0))


def cyl(x, y, r, z0, z1):
    return W(cq.Solid.makeCylinder(r, z1 - z0, V(x, y, z0)))


def pill(x, y, length, width, z0, z1):
    return cq.Workplane("XY").workplane(offset=z0).center(x, -y).slot2D(length, width).extrude(z1 - z0)


def outline(polys, r_out, r_in=None):
    """Union of board-frame polygons, convex corners rounded r_out, concave r_in (wire, z 0)."""
    f = None
    for pts in polys:
        g = cq.Face.makeFromWires(cq.Wire.makePolygon([V(x, y) for x, y in pts], close=True))
        f = g if f is None else f.fuse(g).clean()
    w = f.Faces()[0].outerWire()
    if r_in:
        w = w.offset2D(r_in, "arc")[0].offset2D(-r_in, "arc")[0]
    return w.offset2D(-r_out, "arc")[0].offset2D(r_out, "arc")[0]


def face(w, off=0.0):
    return cq.Face.makeFromWires(w if off == 0 else w.offset2D(off, "arc")[0])


def prism(f, z0, z1):
    return W(cq.Solid.extrudeLinear(f, cq.Vector(0, 0, z1 - z0)).moved(cq.Location(cq.Vector(0, 0, z0))))


def chirp(cx, cy, width, z0, z1, mirror=False):
    """The Chirp mark (brand/mark.py) as a prism z0..z1, centred (cx, cy), `width` wide."""
    bx0, by0, bx1, by1 = mark.bbox()
    s, sx = width / (bx1 - bx0), (-1 if mirror else 1)
    uc, vc = (bx0 + bx1) / 2, (by0 + by1) / 2
    pts = [V(cx + sx * (u - uc) * s, cy + (v - vc) * s) for u, v in mark.points(200)]
    # polyline spine (0.1 mm chords): its offset is lines + arcs, exact and STEP-safe
    # (a B-spline offset leaves an invalid solid and does not survive the round trip)
    centre = cq.Wire.makePolygon(pts)
    return prism(face(centre.offset2D(mark.STROKE * s / 2, "arc")[0]), z0, z1)


@contextlib.contextmanager
def alt_frame(**kw):
    """Evaluate gen_case_alt's superellipse functions with other extents (the dock's)."""
    old = {k: getattr(ALT, k) for k in kw}
    for k, v in kw.items():
        setattr(ALT, k, v)
    try:
        yield
    finally:
        for k, v in old.items():
            setattr(ALT, k, v)


# ------------------------------------------------------------------ plug (shared)
def plug_location():
    return cq.Location(V(TAG_POGO[0], TAG_POGO[1], P_Z0))


def plug_body(body, z_ceil):
    """Boss + pockets of the plug in a body whose top skin ends at z_ceil."""
    x, y = TAG_POGO
    cl, cw = COLLAR_POCKET
    body = body.union(pill(x, y, cl + 2 * BOSS_WALL, cw + 2 * BOSS_WALL, P_Z0, z_ceil + 0.01))
    body = body.cut(pill(x, y, cl, cw, P_Z0 - 1, P_SHOULDER))
    return body.cut(pill(x, y, *NOSE_HOLE, P_SHOULDER - 0.01, TAG_Z_BACK + 1))


def plug_posts(lid, z_from):
    x, y = TAG_POGO
    for x0, x1 in POSTS:
        lid = lid.union(block(x + x0, y - POST_W / 2, x + x1, y + POST_W / 2, z_from - 0.01, P_Z0 - POST_GAP))
    return lid


# ------------------------------------------------------------------ jack (shared)
def jack_location(x, y, z, out):
    """Jack frame: flange back face at board (x, y, z), opening towards `out` ("-x" or "-y"),
    flange 10.30 along z."""
    if out == "-x":
        return cq.Location(cq.Plane(V(x, y, z), (0, -1, 0), (-1, 0, 0)))
    return cq.Location(cq.Plane(V(x, y, z), (-1, 0, 0), (0, 1, 0)))


def _box(x0, x1, y0, y1, z0, z1, loc):
    """Box in the jack's local frame, returned in the board frame."""
    return W(cq.Solid.makeBox(x1 - x0, y1 - y0, z1 - z0, cq.Vector(x0, y0, z0)).moved(loc))


def _local(wp, loc):
    return W(wp.val().moved(loc))


def _stadium(length, width, z0, z1):
    return cq.Workplane("XY").workplane(offset=z0).slot2D(length, width).extrude(z1 - z0)


def _rrect(length, width, r, z0, z1):
    return cq.Workplane("XY").workplane(offset=z0).rect(length, width).extrude(z1 - z0).edges("|Z").fillet(r)


def jack_snap_cuts(loc):
    """Adapter: panel cutout (snap-in) and clearance bay behind it, in the board frame."""
    c = _rrect(J_CUT[0], J_CUT[1], J_CUT[2], -J_PANEL - 0.5, 0.5)
    bay = _rrect(J_BODY[0] + 2 * BAY_GAP, J_BODY[1] + 2 * BAY_GAP, 1.0, -J_BODY[2] - BAY_GAP, -J_PANEL + 0.01)
    lat = cq.Workplane("XY").box(2 * (J_LATCH[0] + 0.3), 2 * (J_LATCH[1] + 0.3), J_LATCH[2] - J_PANEL + 0.3,
                                 centered=(True, True, False)).translate((0, 0, -J_LATCH[2] - 0.3))
    return _local(c, loc), _local(bay.union(lat), loc)


def latch_exclusion(loc):
    """The jack STEP closes each latch with a ramp from its tip (1.8 behind the flange) back
    to the body at 0.3: it runs through a 1.8 panel beside the 13.6 cutout. Real latches
    have a square catch there; --check ignores that volume (≈ 1.7 mm3 per latch)."""
    z = None
    for s in (1, -1):
        b = cq.Workplane("XY").box(1.4, 2 * J_LATCH[1] + 0.1, J_PANEL + 0.06, centered=(True, True, False)) \
            .translate((s * (J_CUT[0] / 2 - 0.05 + 0.7), 0, -J_PANEL - 0.05))
        z = b if z is None else z.union(b)
    return z.val().moved(loc)


def jack_captured(loc, z_lid, z_ceil, z_c):
    """Dock: the jack slides in from below (lid off) and is captured, flange against the
    skin of the port, behind it a top bar (body) and a finger (lid); the latches are free.
    Local Y = board z - z_c. Returns (body adds, body cuts, lid adds, lid opening extension)."""
    fw, fh, ft = J_FLANGE
    yl, yc = z_lid - z_c, z_ceil - z_c
    adds = _box(-10.5, 10.5, yl, yc + 0.01, -2.2, ft, loc)
    cuts = _box(-fw / 2 - 0.2, fw / 2 + 0.2, yl - 0.01, fh / 2 + 0.1, -0.1, ft, loc)                  # flange slot
    cuts = cuts.union(_box(-J_BODY[0] / 2 - BAY_GAP, J_BODY[0] / 2 + BAY_GAP, yl - 0.01,
                           J_BODY[1] / 2 + BAY_GAP, -J_BODY[2] - BAY_GAP, 0.0, loc))                  # body bay
    cuts = cuts.union(_box(-J_LATCH[0] - 0.4, J_LATCH[0] + 0.4, yl - 0.01, J_LATCH[1] + 0.3,
                           -J_LATCH[2] - 0.3, 0.0, loc))                                              # latches
    pl, ph, pd = D_PORT
    cuts = cuts.union(_local(_stadium(pl, ph, ft - 0.01, ft + pd + 1.0), loc))                        # port
    ext = _box(-fw / 2 - 0.4, fw / 2 + 0.4, yl - 5.0, yl, ft - 0.6, ft + 0.1, loc)                    # lid opening
    lid = _box(-fw / 2 - 0.3, fw / 2 + 0.3, yl - 5.0, yl, ft - 0.7, ft, loc)                          # lid tab
    lid = lid.union(_box(-6.0, 6.0, yl - 0.01, -J_BODY[1] / 2 - 0.3, -2.1, -0.1, loc))              # finger
    lid = lid.union(_box(-4.0, 4.0, yl - 0.01, -J_BODY[1] / 2 - 0.1, -13.5, -10.0, loc))            # cradle
    return adds, cuts, lid, ext


# ------------------------------------------------------------------ closure (shared)
def closure(body, w_open, w_lid, z_bot, z_top, beads, fillet):
    """Bottom part (outline w_lid) inset in the opening w_open of the outer skin, seated on
    the ledge at z_top; beads (x, y, nx, ny, length) on the opening line at (x, y), normal
    (nx, ny)."""
    body = body.cut(prism(face(w_open), z_bot - 1, z_top))
    lid = prism(face(w_lid), z_bot, z_top).faces("<Z").edges().fillet(fillet)
    zb = (z_bot + z_top) / 2
    for x, y, nx, ny, length in beads:
        cx, cy = x - GAP * nx, y - GAP * ny
        dx, dy = abs(ny), abs(nx)
        for r, extra, on_lid in ((BEAD_R, 0.0, True), (BEAD_R + 0.05, 0.4, False)):
            l = length + extra
            c = W(cq.Solid.makeCylinder(r, l, V(cx - dx * l / 2, cy - dy * l / 2, zb), V(dx, dy) - V(0, 0)))
            if on_lid:
                lid = lid.union(c)
            else:
                body = body.cut(c)
    return body, lid


# ------------------------------------------------------------------ desk dock
def _dock_frame(**extra):
    yc = (D_Y_REAR + D_Y_FRONT) / 2
    return alt_frame(A=D_X, B=(D_Y_FRONT - D_Y_REAR) / 2, YC=yc, RC=D_RC, **extra)


def dock_wire(d, z=0.0):
    with _dock_frame():
        return ALT.plan_wire(d, z)


def dock_outer():
    (ht, vt), (hb, vb) = D_TOP_EDGE, D_BOT_EDGE
    with _dock_frame(Z_BAND=(Z_D_BOT + vb, Z_D_TOP - vt)):
        return ALT.pebble(0.0, ALT.edge_profile(0.0, ht, vt, hb, vb, Z_D_TOP, Z_D_BOT))


def nest():
    """The tag's back, grown by D_GAP, from its flat back (z -4.39) up through the dock top."""
    g = D_GAP
    if TAG_NAME == "ezcore":
        s = ALT.pebble(-g, ALT.edge_profile(-g, ALT.HF + g, ALT.VF + g, ALT.HB + g, ALT.VB + g,
                                            ALT.Z_FRONT + g, ALT.Z_BACK - g))
    else:
        w = outline([[(-V5.BOX_W / 2 - g, V5.Y_TOP - g), (V5.BOX_W / 2 + g, V5.Y_TOP - g),
                      (V5.BOX_W / 2 + g, V5.Y_TOP + V5.BOX_H + g), (-V5.BOX_W / 2 - g, V5.Y_TOP + V5.BOX_H + g)]],
                     V5.R_OUT + g)
        s = prism(face(w), TAG_Z_BACK - 1, Z_D_TOP + 1)
    return s.intersect(block(-60, -60, 60, 80, TAG_Z_BACK, Z_D_TOP + 1))


def dock():
    body = dock_outer()
    body = body.cut(nest())
    def on_rim(e):
        return all(abs(p.z - Z_D_TOP) < 0.02 and abs(p.x) < TAG["x_half"] + D_GAP + 0.3
                   and TAG["y_top"] - D_GAP - 0.3 < -p.y < TAG["y_bot"] + D_GAP + 0.3
                   for p in (e.positionAt(i / 4) for i in range(5)))
    try:   # soften the nest's rim
        body = W(body.val().fillet(0.5, [e for e in body.edges().vals() if on_rim(e)]))
    except Exception as e:     # noqa: BLE001
        print("  (nest rim fillet skipped:", e, ")")

    # cavity under the floor and in the rear band; plug
    with _dock_frame():
        body = body.cut(W(ALT.prism(D_WALL, Z_D_LT - 0.01, Z_D_CEIL).val()))
    body = plug_body(body, Z_D_CEIL)

    # floor reliefs: button, light dots
    bx, by, bl, bw, proud = TAG["btn"]
    body = body.cut(pill(bx, by, bl + 2 * BTN_RELIEF[0], bw + 2 * BTN_RELIEF[0],
                         TAG_Z_BACK - BTN_RELIEF[1] - proud, TAG_Z_BACK + 0.1))
    leds, _ = TAG["leds"]
    for lx, ly in leds:
        body = body.cut(cyl(lx, ly, LED_RELIEF[0], TAG_Z_BACK - LED_RELIEF[1], TAG_Z_BACK + 0.1))

    # eyelet well: a ring through the eyelet wraps the corner bar under the tag and rises
    # past its apex; closed pocket, solid around it in the cavity
    kx, ky, _, apex = TAG["key"]
    r0, r1, past, wd = WELL
    run = (apex + past) / math.sqrt(2)
    ex, ey = kx + run, ky + run
    zw = TAG_Z_BACK - wd

    def well(grow, z0):
        a, b = r0 + grow, r1 + grow
        u = 1 / math.sqrt(2)          # unit normal to the diagonal: (u, -u)
        poly = [(kx + a * u, ky - a * u), (ex + b * u, ey - b * u), (ex - b * u, ey + b * u), (kx - a * u, ky + a * u)]
        f = cq.Face.makeFromWires(cq.Wire.makePolygon([V(*q) for q in poly], close=True))
        return cyl(kx, ky, a, z0, Z_D_TOP + 1).union(cyl(ex, ey, b, z0, Z_D_TOP + 1)).union(prism(f, z0, Z_D_TOP + 1))
    body = body.union(well(1.2, zw - 1.2).intersect(block(-60, -60, 60, 80, zw - 1.2, Z_D_CEIL + 0.01)))
    body = body.cut(well(0.0, zw))

    # USB-C jack, captured in the rear band, port centred on the rear face
    loc = jack_location(0.0, D_Y_REAR + D_PORT[2] + J_FLANGE[2], D_JZ, "-y")
    adds, cuts, lid_adds, ext = jack_captured(loc, Z_D_LT, Z_D_CEIL, D_JZ)
    body = body.union(adds).cut(cuts)

    # ballast pocket: fence from the ceiling, 2 hold-down ribs 0.3 over a 6.0 slug
    x0, y0, x1, y1, h = SLUG
    with _dock_frame():
        inner = W(ALT.prism(D_WALL - 0.01, Z_D_LT + 0.5, Z_D_CEIL + 0.01).val())
    fence = block(x0 - 1.0, y0 - 1.0, x1 + 1.0, y1 + 1.0, Z_D_LT + 0.5, Z_D_CEIL + 0.01) \
        .cut(block(x0, y0, x1, y1, Z_D_LT, Z_D_CEIL + 1))
    body = body.union(fence.intersect(inner))
    for yr in (y0 + (y1 - y0) / 3, y0 + 2 * (y1 - y0) / 3):
        body = body.union(block(x0, yr - 0.5, x1, yr + 0.5, Z_D_LT + h, Z_D_CEIL + 0.01))

    # the mark, centred on the rear band
    mx, my, mw, md = D_MARK
    body = body.cut(chirp(mx, my, mw, Z_D_TOP - md, Z_D_TOP + 1))

    # bottom plate
    beads = [(sx * (D_X - D_SKIN), y, sx, 0, 6.0) for sx in (-1, 1) for y in D_BEADS_Y]
    body = body.cut(ext)
    body, plate = closure(body, dock_wire(D_SKIN), dock_wire(D_SKIN + GAP), Z_D_BOT, Z_D_LT, beads, 0.4)
    body = body.cut(block(-3.0, D_Y_FRONT - D_SKIN - 0.5, 3.0, D_Y_FRONT + 1, Z_D_BOT - 0.1, Z_D_BOT + 0.8))  # spudger
    plate = plate.union(lid_adds.intersect(block(-60, -60, 60, 80, Z_D_BOT, Z_D_CEIL)))
    plate = plug_posts(plate, Z_D_LT)
    pr, pd, px, py = PADS
    for sx in (-1, 1):
        for yy in (D_Y_REAR + py, D_Y_FRONT - py):
            plate = plate.cut(cyl(sx * (D_X - px), yy, pr, Z_D_BOT - 1, Z_D_BOT + pd))
    return {"Dock_Socle": body, "Dock_Fond": plate}, loc


# ------------------------------------------------------------------ travel adapter
def nomade():
    w = outline([N_OUTLINE], N_R_OUT, N_R_IN)
    body = prism(face(w), Z_N_BOT, TAG_Z_BACK)
    body = body.faces(">Z").edges().fillet(1.0).faces("<Z").edges().fillet(0.6)
    cav = face(w, -N_WALL).cut(cq.Face.makeFromWires(cq.Wire.makePolygon(
        [V(-40, -40), V(N_PANEL_IN, -40), V(N_PANEL_IN, 40), V(-40, 40)], close=True)))
    body = body.cut(prism(cav.Faces()[0], Z_N_LT - 0.01, Z_N_CEIL))
    body = plug_body(body, Z_N_CEIL)
    jx, jy, jz = N_JACK
    loc = jack_location(jx, jy, jz, "-x")
    cut, bay = jack_snap_cuts(loc)
    body = body.cut(cut).cut(bay)
    leds, _ = TAG["leds"]
    for lx, ly in leds:
        body = body.cut(cyl(lx, ly, LED_RELIEF[0], TAG_Z_BACK - LED_RELIEF[1], TAG_Z_BACK + 0.1))

    w_open = w.offset2D(-N_SKIN, "arc")[0]
    body, lid = closure(body, w_open, w_open.offset2D(-GAP, "arc")[0], Z_N_BOT, Z_N_LT, N_BEADS, 0.3)
    body = body.cut(block(-3.0, -14.0, 3.0, -13.0 + N_SKIN + 0.3, Z_N_BOT - 0.1, Z_N_BOT + 0.6))   # spudger
    lid = plug_posts(lid, Z_N_LT)
    lid = lid.union(block(jx + 4.5, jy - 4.0, jx + 11.5, jy + 4.0, Z_N_LT - 0.01, jz - J_BODY[1] / 2 - 0.1))
    mx, my, mw, md = N_MARK
    lid = lid.cut(chirp(mx, my, mw, Z_N_BOT - 1, Z_N_BOT + md, mirror=True))
    return {"Nomade_Corps": body, "Nomade_Fond": lid}, loc


# ------------------------------------------------------------------ build / check
def build():
    out = {}
    for variant, fn in (("Dock", dock), ("Nomade", nomade)):
        parts, jloc = fn()
        out[variant] = ({TAG["prefix"] + k: v.val().moved(MOVE) for k, v in parts.items()}, MOVE * jloc)
    return out


def import_solids(path, loc=None):
    s = cq.importers.importStep(path).solids().vals()
    return [x.moved(loc) for x in s] if loc is not None else s


def _overlap(a, b):
    ba, bb = a.BoundingBox(), b.BoundingBox()
    if ba.xmax < bb.xmin or ba.xmin > bb.xmax or ba.ymax < bb.ymin or ba.ymin > bb.ymax \
            or ba.zmax < bb.zmin or ba.zmin > bb.zmax:
        return None
    return a.intersect(b)


def _dims(s):
    b = s.BoundingBox()
    return b.xlen, b.ylen, b.zlen


def check(variant, parts, jloc):
    print(f"[{variant}, tag {TAG_NAME}]")
    items = dict(parts)
    items["plug"] = import_solids(PLUG_STEP, MOVE * plug_location())
    items["jack"] = import_solids(JACK_STEP, jloc)
    tag = {os.path.basename(p)[:-5]: import_solids(p) for p in TAG["files"]}
    items.update(tag)
    excl = latch_exclusion(jloc)
    ok = True
    names = list(items)
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            if a in tag and b in tag:
                continue
            la = items[a] if isinstance(items[a], list) else [items[a]]
            lb = items[b] if isinstance(items[b], list) else [items[b]]
            vol = ign = 0.0
            for sa in la:
                for sb in lb:
                    x = _overlap(sa, sb)
                    if x is None:
                        continue
                    v = sum(p.Volume() for p in x.Solids() if min(_dims(p)) > 1e-3)   # faces in contact: 0
                    if v > 1e-6 and "jack" in (a, b):
                        r = x.cut(excl).Volume()
                        ign += v - r
                        v = r
                    vol += v
            if vol > 1e-4 or ign > 0:
                note = f"  (latch ramp ignored: {ign:.2f} mm3)" if ign > 0 else ""
                print(f"  {a} / {b} : {vol:.4f} mm3{note}")
            ok &= vol < 1e-4
    btn = tag[os.path.basename(TAG["files"][2])[:-5]][0]
    for n, p in parts.items():
        print(f"  clearance {n} - button : {p.distance(btn):.2f} mm")
    pcb = import_solids(os.path.join(FAB, "MeshTag_PCB_noUSBC.step"))
    j5 = [s for s in pcb if abs(s.BoundingBox().xlen - 20.0) < 0.1 and s.BoundingBox().zmax < 0.5
          and abs(-(s.Center().y - OY) - TAG_POGO[1]) < 1.0]
    face_z = min(s.BoundingBox().zmin for s in j5)
    nose_z = items["plug"][0].BoundingBox().zmax
    d = abs(nose_z - face_z)
    print(f"  plug nose z {nose_z:.3f} / J5 face z {face_z:.3f} : {d:.3f} mm")
    ok &= d <= 0.05 and bool(j5)
    if variant == "Nomade":     # inside the flat back of the tag
        x0, y0, _ = TAG["back_flat"]
        bb = parts[TAG["prefix"] + "Nomade_Corps"].BoundingBox()
        fl = items["jack"][0].BoundingBox()
        xmin, ymin = min(bb.xmin, fl.xmin) - OX, OY - bb.ymax
        inside = xmin >= -x0 - 1e-6 and ymin >= y0 - 1e-6
        print(f"  flat back x >= {-x0:.2f}, y >= {y0:.2f} : adapter x >= {xmin:.2f}, y >= {ymin:.2f}"
              + ("" if inside else " (over the edge round, clear of it: collisions above)"))
        ok &= inside or TAG_NAME == "v5"      # V5 edge fillet 1.5: the adapter overhangs it by 0.5
    return ok


# ------------------------------------------------------------------ renders
CARBONE, GRAPHITE, ARDOISE, CENDRE, GIVRE, OR = "#0A0A0B", "#151517", "#2B2B2E", "#8E8D89", "#ECECEA", "#C9A54C"
DOCK_COL, TAG_COL = "#26262a", "#141416"     # PA12 black, the dock a shade lighter to read the split


def render(built):
    import matplotlib
    import numpy as np
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    import pyvista as pv
    pv.OFF_SCREEN = True

    def mesh(shape, tol=0.02):
        verts, tris = shape.tessellate(tol, 0.15)
        return pv.PolyData(np.array([(p.x, p.y, p.z) for p in verts]), np.hstack([[3, *t] for t in tris]))

    mat = {"dock": (DOCK_COL, 0.0, 0.55), "tag": (TAG_COL, 0.0, 0.6), "black": ("#0d0d0e", 0.0, 0.45),
           "gold": (OR, 1.0, 0.3), "nickel": (CENDRE, 1.0, 0.3)}
    plug_mats = ["black", "nickel", "nickel", "gold", "gold", "gold", "gold"]
    jack_mats = ["black", "nickel", "black", "gold", "gold"]
    tag = [mesh(s) for p in TAG["files"] for s in import_solids(p)]

    def shot(actors, d, zoom, size=(760, 560)):
        """Camera looking along -d (board STEP frame), z up, framed on the actors."""
        pl = pv.Plotter(off_screen=True, window_size=size, lighting="none")
        pl.set_background(CARBONE, top=ARDOISE)
        for pos, inten in (((1, -1, 2), 0.9), ((-1.5, 1, 1), 0.45), ((0, 0, -2), 0.35), ((2, 2, 0.5), 0.3)):
            pl.add_light(pv.Light(position=pos, focal_point=(0, 0, 0), intensity=inten, positional=False))
        for m, key, off in actors:
            col, met, rough = mat[key]
            pl.add_mesh(m.translate(off, inplace=False), color=col, pbr=True, metallic=met, roughness=rough,
                        smooth_shading=True, split_sharp_edges=True)
        c = np.array(pl.bounds).reshape(3, 2).mean(axis=1)
        pl.camera_position = [c + np.array(d), c, (0, 0, 1)]
        pl.reset_camera()
        pl.camera.zoom(zoom)
        pl.enable_anti_aliasing("ssaa")
        img = pl.screenshot(return_img=True)
        pl.close()
        return img

    for variant, (parts, jloc) in built.items():
        names = list(parts)
        body, bottom = mesh(parts[names[0]]), mesh(parts[names[1]])
        plug = [(mesh(s), plug_mats[i]) for i, s in enumerate(import_solids(PLUG_STEP, MOVE * plug_location()))]
        jack = [(mesh(s), jack_mats[i]) for i, s in enumerate(import_solids(JACK_STEP, jloc))]
        z0 = (0, 0, 0)

        def group(meshes, key, off):
            return [(m, key, off) for m in meshes]

        def hw(off_plug, off_jack):
            return [(m, k, off_plug) for m, k in plug] + [(m, k, off_jack) for m, k in jack]

        mated = group(tag, "tag", z0) + [(body, "dock", z0), (bottom, "dock", z0)] + hw(z0, z0)
        alone = [(body, "dock", z0)] + hw(z0, z0)
        if variant == "Dock":
            expl = group(tag, "tag", (0, 0, 24)) + [(body, "dock", z0), (bottom, "dock", (0, 0, -30))] \
                + hw((0, 0, -18), (0, 26, -14))
            views = [shot(mated, (55, -110, 70), 1.3),
                     shot(mated, (-60, 120, 45), 1.3),
                     shot(alone, (35, -70, 110), 1.3),
                     shot(expl, (-90, 90, 45), 1.25)]
        else:
            expl = group(tag, "tag", z0) + [(body, "dock", (0, 0, -14)), (bottom, "dock", (0, 0, -34))] \
                + hw((0, 0, -24), (-22, 0, -14))
            views = [shot(mated, (45, -70, -95), 1.0),
                     shot(mated, (-100, -40, -40), 1.2),
                     shot(alone, (25, -45, 70), 1.35),
                     shot(expl, (-90, -95, -45), 1.25)]
        img = np.vstack([np.hstack(views[:2]), np.hstack(views[2:])])
        out = os.path.join(HERE, f"{TAG['prefix']}{variant}.png")
        plt.imsave(out, img)
        print("wrote", out)


def main():
    built = build()
    ok = True
    for variant, (parts, _) in built.items():
        for name, s in parts.items():
            step = os.path.join(HERE, name + ".step")
            cq.exporters.export(W(s), step)
            cq.exporters.export(W(s), os.path.join(HERE, name + ".stl"), tolerance=0.01, angularTolerance=0.05)
            read = cq.importers.importStep(step).solids().vals()
            rt = len(read) == 1 and abs(read[0].Volume() - s.Volume()) < 1e-3 * s.Volume()
            ok &= rt and s.isValid()
            bb = s.BoundingBox()
            print(f"{name}: {bb.xlen:.2f} x {bb.ylen:.2f} x {bb.zlen:.2f} mm, {s.Volume() / 1000:.2f} cm3, "
                  f"valid={s.isValid()}, STEP {'OK' if rt else 'NOT A SOLID'}")
    if "--check" in sys.argv:
        for variant, (parts, jloc) in built.items():
            ok &= check(variant, parts, jloc)
        print("fit OK" if ok else "fit FAILED")
    if "--render" in sys.argv:
        render(built)
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
