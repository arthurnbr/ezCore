#!/usr/bin/env python3
"""ezCORE docks: USB-C in -> magnetic male pogo plug out, two variants from one script.

    cd hardware/dock && uv run --python 3.12 --with cadquery python gen_dock.py [--check]
    cd hardware/dock && uv run --python 3.12 --with cadquery --with matplotlib \
        --with pyvista python gen_dock.py --render

Fits the ezCORE shell (enclosure_alt/gen_case_alt.py): pogo J5 on the FRONT face (nose
face z 5.0, window 0.57 deep in the front skin), button / LEDs / mark on the back face.
Parts (.step, .stl) are in the frame of the mated tag, i.e. the KiCad STEP frame of
fab/MeshTag_PCB_noUSBC.step and of the shells (X = 130 + x, Y = -110 - y): they drop
onto the tag in Onshape without any move.
  ezCORE_Dock_Socle    desk dock: a thin pebble slab (12.7) with a slot; the tag stands
                       in it on its pogo edge, leaning back TILT, its pogo face on the
                       slot's rear wall where the plug nose shows, its control face to
                       the user; USB-C jack captured in the rear band
  ezCORE_Dock_Fond     its snap-in bottom plate: plug backstops, jack finger + cradle,
                       pad recesses, the mark (underneath)
  ezCORE_Nomade_Corps  travel adapter body, held on the tag's front face by the magnets
  ezCORE_Nomade_Fond   its snap-in lid (carries the mark)
--check intersects, in mated position, each part with the male plug STEP, the USB-C jack
STEP, the tag shells + nominal button and each other (faces in contact count 0), prints
the button / lip clearances, checks that the plug nose meets the J5 face of the board
STEP within 0.05 mm, that the adapter stays on the flat front face and that each STEP
reads back as one solid. Exits 1 on failure.
--render writes ezCORE_Dock.png and ezCORE_Nomade.png (mated, cable side, exploded).

Two frames:
- board frame = gen_case.py's: board centre, x right, y DOWN (V() flips it), z from the
  board back face, +z = tag front (pogo). The tag, the plug, the slot and the adapter
  are built here.
- dock frame: desk at Z 0, same x, y towards the USER (V() flips it), so the rear (cable)
  is at negative y. TAG_PLACE (a cq.Location) maps the board frame into the dock frame:
  the tag stands on its edge y -16.25, +y up, tilted back TILT, front (+z) to the rear.
The slab and the slot reuse gen_case_alt.py's own functions (plan_wire / edge_profile /
pebble), evaluated with other extents through alt_frame(): the slot is the tag's own
outer surface, grown by the clearances and stretched upwards (its insertion path).

Shared by both variants:
  plug     male MagPogo 4P, nose towards the tag (-z), nose face on the J5 face: press-fit
           collar pocket, shoulder in front of the collar ends (the magnets can't pull it
           out), 2 backstops of the bottom part behind its base (the tag can't push it in);
           tails and wires free behind.
  closure  bottom part inset in the outer skin, seated on a ledge, snap beads into grooves
           of the skin (as the tag's joint); a notch takes a spudger; CA if loose.
  mark     the ezCORE Chirp (brand/mark.py), engraved once per object, never visible
           together with the tag's own mark.
"""
import contextlib
import functools
import math
import os
import sys

import cadquery as cq

HERE = os.path.dirname(os.path.abspath(__file__))
HW = os.path.dirname(HERE)
ROOT = os.path.dirname(HW)
FAB = os.path.join(HW, "fab")
LIB = os.path.join(HW, "lib", "3dmodels")
ALT_DIR = os.path.join(HW, "enclosure_alt")
sys.path.insert(0, os.path.join(ROOT, "brand"))
sys.path.insert(0, ALT_DIR)
import gen_case_alt as ALT  # noqa: E402
import mark  # noqa: E402

OX, OY = 130.0, -110.0                      # KiCad STEP frame offset
MOVE = cq.Location(cq.Vector(OX, OY, 0))
PREFIX = "ezCORE_"
TAG_FILES = [os.path.join(ALT_DIR, f"{PREFIX}{n}.step") for n in ("Coque_Arriere", "Coque_Avant", "Bouton")]

# ---- the tag (gen_case_alt.py), board frame ----
TAG_Z_BACK, TAG_Z_FRONT = ALT.Z_BACK, ALT.Z_FRONT     # -4.39 control face / +5.57 pogo face
TAG_Y_EDGE = ALT.YC - ALT.B                 # -16.25: pogo edge, the tag stands on it
TAG_POGO = (0.0, -9.5)                      # J5 centre (window 18.8 x 4.8 in the front skin)
TAG_Z_POGO = 5.0                            # J5 face (board STEP 4.995), 0.57 under the front face
FRONT_FLAT = (ALT.A - ALT.HF, ALT.YC - ALT.B + ALT.HF, ALT.YC + ALT.B - ALT.HF)   # x 17.5, y -12.25 .. 32.25

# ---- male plug (tools/gen_3d_models.py pogo(True)), local z 0 = base bottom, nose at +4 ----
PLUG_STEP = os.path.join(LIB, "MagPogo_4P_P2.54mm_THT_Male.step")
P_BASE = TAG_Z_POGO + 4.0                   # 9.0: base back face (nose towards -z)
P_SHOULDER = TAG_Z_POGO + 2.0               # 7.0: collar front face (20 x 4), nose 18 x 4 in front
NOSE_HOLE = (18.3, 4.3)                     # 0.15 play: guides only
COLLAR_POCKET = (20.2, 4.0)                 # 0 on the width = press fit on collar + base, 0.1 at the ends
BOSS_WALL = 0.8
POSTS = [(-8.8, -5.3), (5.3, 8.8)]          # behind the base ends, clear of the tails (x <= 4.6)
POST_W, POST_GAP, POST_L = 2.8, 0.1, 2.0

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

# ---- desk dock ----
# TILT and the slab height are solved together: with a flat top at H, the slot's rear wall
# must cover the plug boss (s >= S_REAR along the tag from its bottom edge) and its front
# lip must stay under the button (cap from s 7.45). The rise between them across the
# slot is (S_REAR - s_lip) cos TILT - (tag + clearance) sin TILT: at 24 deg it is 0, the
# top can be flat. H = 12.7 is set by the USB-C flange (lid 1.2 + 0.1 + 10.3 + 0.1 + skin 1.0).
TILT = 24.0                                 # deg, back from vertical
H = 12.7
S_REAR = 10.5                               # rear wall top, along the tag (plug boss ends at 9.55)
D_GAP = 0.3                                 # slot clearance, sides (MJF +-0.3 per part)
D_USER = 1.2                                # user side: the tag rides 0.57 over the plug nose going in
D_STRETCH = 40.0                            # slot = tag envelope stretched up (insertion path)
D_RIM = 0.5                                 # slot rim round (0.8 fails on the lofted slot walls)
D_SIDE, D_FRONT_WALL = 5.0, 2.6             # slab margin beside the slot, wall in front of the slot floor
LEVRE = "--levre" in sys.argv               # variant: thumb lip under the button (ezCORE_Dock_Levre_*)
D_TOP_FLAT = 7.0 if LEVRE else 4.0          # flat top between the slot and the front edge round
# Lip: the slot's front edge dips under the button so a thumb lying flat on the control
# face reaches the cap. The pad (≈ 13 x 14) centred on the button (s 9.65) reaches s ≈ 3,
# where the control face leaves its flat (back edge 3.0 x 2.5): the edge goes down to s 3.0
# at x 0. Across x: full depth over the pill (±4.5), cos² blend over 5.0 on each side
# (width 14 at half depth = 1.6 x the pill, 19 overall), tangent to the edge. Along y: the
# dip rises back to the flat top with a cos² over the flat (hence 7.0 instead of 4.0).
LEVRE_S = 3.0                               # edge height at x 0, along the tag from its pogo edge
LEVRE_X = (4.5, 5.0)                        # full-depth half width, blend width
LEVRE_EPS = 0.01                            # the dip surface crosses the top 0.01 above it: ~5° there, no tangent boolean
D_WIRE = 3.5                                # plug tails -> jack body tip (4 wires folded)
D_LID, FACE = 1.2, 1.0                      # bottom plate, top skin
Z_D_LT = D_LID                              # lid top = ledge
Z_D_CEIL = H - FACE                         # cavity ceiling
D_RC = 14.0                                 # plan corner: superellipse quarter (exponent ALT.NP)
D_TOP_EDGE, D_BOT_EDGE = (2.5, 2.0), (1.0, 1.0)   # edge profile quarters (horizontal, vertical), n ALT.NE
D_WALL, D_SKIN = 2.6, 2.0                   # cavity inset / lid opening inset (ledge 0.6)
D_PORT = (13.0, 7.0, 1.5)                   # rear port: stadium for the cable overmold, skin in front of the flange
D_JZ = Z_D_LT + 0.1 + J_FLANGE[1] / 2       # jack axis Z 6.45: flange 0.1 over the lid
D_MARK = (14.0, 0.25)                       # under the bottom plate: width, depth
SLUGS = (12.2, 22.0, 7.5)                   # ballast pockets beside the jack: |x| from, |x| to, height
PADS = (5.2, 0.6, 8.0, 7.0)                 # silicone pads Ø 10 x 1: recess radius, depth, inset x / y
D_BEADS_Y = (-15.0, 8.0)

# ---- travel adapter: on the tag's flat front face (x >= -17.5, y >= -12.25) ----
N_X0, N_X1, N_Y0, N_Y1 = -15.5, 12.0, -12.25, 10.0   # body plan (the flange adds 2.0 at x0)
N_RC = 3.0
N_TOP_EDGE, N_BASE_EDGE = (1.2, 1.2), (0.6, 0.6)     # outer / tag-side edge quarters
N_WALL, N_SKIN, N_LID = 1.2, 1.8, 1.2
N_JACK = (N_X0, -0.5, TAG_Z_FRONT + 0.2 + J_FLANGE[1] / 2)   # panel x, axis y, axis z 10.92
Z_N_OUT = N_JACK[2] + J_FLANGE[1] / 2       # 16.07: outer face, flange flush
Z_N_LT = Z_N_OUT - N_LID                    # lid inner face = ledge
Z_N_CEIL = N_JACK[2] - J_BODY[1] / 2 - BAY_GAP    # 8.07: skin 2.5 under the jack
N_PANEL_IN = N_X0 + J_PANEL
N_MARK = (-3.0, -1.0, 11.0, 0.25)           # on the lid's outer face: x, y, width, depth
N_BEADS = [(-8.0, N_Y0 + N_SKIN, 0, -1, 4.0), (6.0, N_Y0 + N_SKIN, 0, -1, 4.0),
           (-2.0, N_Y1 - N_SKIN, 0, 1, 5.0)]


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


def face(w, off=0.0):
    return cq.Face.makeFromWires(w if off == 0 else w.offset2D(off, "arc")[0])


def prism(f, z0, z1):
    return W(cq.Solid.extrudeLinear(f, cq.Vector(0, 0, z1 - z0)).moved(cq.Location(cq.Vector(0, 0, z0))))


def moved(wp, loc):
    return W(wp.val().moved(loc))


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
    """Evaluate gen_case_alt's superellipse functions with other extents."""
    old = {k: getattr(ALT, k) for k in kw}
    for k, v in kw.items():
        setattr(ALT, k, v)
    try:
        yield
    finally:
        for k, v in old.items():
            setattr(ALT, k, v)


def halfspace_z(z0, z1):
    """Board-frame slab z0 <= z <= z1 (big)."""
    return block(-80, -80, 80, 80, z0, z1)


# ------------------------------------------------------------------ tag placement
def _rx(p, deg):
    a = math.radians(deg)
    x, y, z = p
    return x, y * math.cos(a) - z * math.sin(a), y * math.sin(a) + z * math.cos(a)


ROT = -(90.0 + TILT)                        # board +y (up the tag) -> (0, sin, cos) in cq: back and up
_REAR_TOP = _rx(tuple(V(0.0, TAG_Y_EDGE + S_REAR, TAG_Z_FRONT)), ROT)
TAG_PLACE = cq.Location(cq.Vector(0, -_REAR_TOP[1], H - _REAR_TOP[2])) * cq.Location(cq.Vector(), cq.Vector(1, 0, 0), ROT)


def to_dock(s_along, t):
    """Dock-frame (y, Z) of the tag point at s_along from its pogo edge, thickness coordinate t (x = 0)."""
    _, yc, z = _rx(tuple(V(0.0, TAG_Y_EDGE + s_along, t)), ROT)
    return -(yc - _REAR_TOP[1]), z + H - _REAR_TOP[2]


# rear wall top at dock y 0, Z H; lip where the user-side slot face meets the top
_T_USER = TAG_Z_BACK - D_USER
S_LIP = S_REAR + (_T_USER - TAG_Z_FRONT) * math.tan(math.radians(TILT))
Y_LIP = to_dock(S_LIP, _T_USER)[0]
_TAILS_Y = min(to_dock((TAG_POGO[1] - TAG_Y_EDGE) + dy, P_BASE + 1.5)[0] for dy in (-0.35, 0.35))
_POSTS_Y = min(to_dock((TAG_POGO[1] - TAG_Y_EDGE) + dy, P_BASE + POST_GAP + POST_L)[0] for dy in (-1.4, 1.4))
Y_JACK = min(_TAILS_Y, _POSTS_Y) - D_WIRE - J_BODY[2]        # flange back face
D_Y_REAR = Y_JACK - J_FLANGE[2] - D_PORT[2]
D_X = ALT.A + D_GAP + D_SIDE


# ------------------------------------------------------------------ plug (shared, board frame)
def plug_location():
    return cq.Location(V(TAG_POGO[0], TAG_POGO[1], P_BASE), cq.Vector(1, 0, 0), 180)


def plug_boss():
    x, y = TAG_POGO
    return pill(x, y, COLLAR_POCKET[0] + 2 * BOSS_WALL, COLLAR_POCKET[1] + 2 * BOSS_WALL, TAG_Z_FRONT, P_BASE)


def plug_cuts():
    x, y = TAG_POGO
    return (pill(x, y, *NOSE_HOLE, TAG_Z_FRONT - 1, P_SHOULDER + 0.01)
            .union(pill(x, y, *COLLAR_POCKET, P_SHOULDER, P_BASE + 1)))


def plug_posts(z1):
    """Backstops behind the plug base ends, from P_BASE + POST_GAP to z1."""
    x, y = TAG_POGO
    out = None
    for x0, x1 in POSTS:
        b = block(x + x0, y - POST_W / 2, x + x1, y + POST_W / 2, P_BASE + POST_GAP, z1)
        out = b if out is None else out.union(b)
    return out


# ------------------------------------------------------------------ jack (shared)
def jack_location(x, y, z, out):
    """Jack frame: flange back face at (x, y, z), opening towards `out` ("-x" or "-y"),
    flange 10.30 along z (V() convention of the frame it is used in)."""
    if out == "-x":
        return cq.Location(cq.Plane(V(x, y, z), (0, -1, 0), (-1, 0, 0)))
    return cq.Location(cq.Plane(V(x, y, z), (-1, 0, 0), (0, 1, 0)))


def _box(x0, x1, y0, y1, z0, z1, loc):
    """Box in the jack's local frame, returned in the frame of loc."""
    return W(cq.Solid.makeBox(x1 - x0, y1 - y0, z1 - z0, cq.Vector(x0, y0, z0)).moved(loc))


def _stadium(length, width, z0, z1):
    return cq.Workplane("XY").workplane(offset=z0).slot2D(length, width).extrude(z1 - z0)


def _rrect(length, width, r, z0, z1):
    return cq.Workplane("XY").workplane(offset=z0).rect(length, width).extrude(z1 - z0).edges("|Z").fillet(r)


def jack_snap_cuts(loc):
    """Adapter: panel cutout (snap-in) and clearance bay behind it."""
    c = _rrect(J_CUT[0], J_CUT[1], J_CUT[2], -J_PANEL - 0.5, 0.5)
    bay = _rrect(J_BODY[0] + 2 * BAY_GAP, J_BODY[1] + 2 * BAY_GAP, 1.0, -J_BODY[2] - BAY_GAP, -J_PANEL + 0.01)
    lat = cq.Workplane("XY").box(2 * (J_LATCH[0] + 0.3), 2 * (J_LATCH[1] + 0.3), J_LATCH[2] - J_PANEL + 0.3,
                                 centered=(True, True, False)).translate((0, 0, -J_LATCH[2] - 0.3))
    return moved(c, loc), moved(bay.union(lat), loc)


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
    Local Y = Z - z_c. Returns (body adds, body cuts, lid adds, lid opening extension)."""
    fw, fh, ft = J_FLANGE
    yl, yc = z_lid - z_c, z_ceil - z_c
    adds = _box(-10.5, 10.5, yl, yc + 0.01, -2.2, ft, loc)
    cuts = _box(-fw / 2 - 0.2, fw / 2 + 0.2, yl - 0.01, fh / 2 + 0.1, -0.1, ft, loc)                  # flange slot
    cuts = cuts.union(_box(-J_BODY[0] / 2 - BAY_GAP, J_BODY[0] / 2 + BAY_GAP, yl - 0.01,
                           J_BODY[1] / 2 + BAY_GAP, -J_BODY[2] - BAY_GAP, 0.0, loc))                  # body bay
    cuts = cuts.union(_box(-J_LATCH[0] - 0.4, J_LATCH[0] + 0.4, yl - 0.01, J_LATCH[1] + 0.3,
                           -J_LATCH[2] - 0.3, 0.0, loc))                                              # latches
    pl, ph, pd = D_PORT
    cuts = cuts.union(moved(_stadium(pl, ph, ft - 0.01, ft + pd + 1.0), loc))                         # port
    ext = _box(-fw / 2 - 0.4, fw / 2 + 0.4, yl - 5.0, yl, ft - 0.6, ft + 0.1, loc)                    # lid opening
    lid = _box(-fw / 2 - 0.3, fw / 2 + 0.3, yl - 5.0, yl, ft - 0.7, ft, loc)                          # lid tab
    lid = lid.union(_box(-6.0, 6.0, yl - 0.01, -J_BODY[1] / 2 - 0.3, -2.1, -0.1, loc))              # finger
    lid = lid.union(_box(-4.0, 4.0, yl - 0.01, -J_BODY[1] / 2 - 0.1, -13.5, -10.0, loc))            # cradle
    return adds, cuts, lid, ext


def cable(loc):
    """Render only: a USB-C cable plugged in (shell, overmold 12 x 6.2, cable Ø 3.5)."""
    shell = _stadium(8.25, 2.4, -4.4, J_FLANGE[2] + D_PORT[2] + 0.2)
    mold = _stadium(12.0, 6.2, J_FLANGE[2] + D_PORT[2] + 0.2, 22.0).edges(">Z").fillet(1.0)
    wire = cq.Workplane("XY").workplane(offset=21.0).circle(1.75).extrude(55.0)
    return [moved(shell, loc), moved(mold.union(wire), loc)]


# ------------------------------------------------------------------ closure (shared)
def closure(body, w_open, w_lid, z_out, z_in, beads, fillet):
    """Bottom part (outline w_lid) inset in the opening w_open of the outer skin, outer
    face at z_out, seated on the ledge at z_in; beads (x, y, nx, ny, length) on the
    opening line at (x, y), normal (nx, ny)."""
    lo, hi = sorted((z_out, z_in))
    sgn = 1 if z_out > z_in else -1
    body = body.cut(prism(face(w_open), z_in, z_out + sgn * 1.0) if sgn > 0 else prism(face(w_open), z_out - 1.0, z_in))
    lid = prism(face(w_lid), lo, hi).faces(">Z" if sgn > 0 else "<Z").edges().fillet(fillet)
    zb = (lo + hi) / 2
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
@functools.cache
def slot(grow):
    """Board frame: the tag's outer surface grown by the clearances (+ grow all round),
    rear (pogo face) in contact, bottom edge in contact, stretched up by D_STRETCH."""
    g = grow
    dw = -D_GAP - g
    zt, zb = TAG_Z_FRONT + g, TAG_Z_BACK - D_USER - g
    hf, vf = ALT.HF + D_GAP + g, ALT.VF + g
    hb, vb = ALT.HB + D_GAP + g, ALT.VB + D_USER + g          # band ends unchanged: zt - vf, zb + vb
    with alt_frame(B=ALT.B + D_STRETCH / 2, YC=ALT.YC + D_STRETCH / 2):
        s = ALT.pebble(dw, ALT.edge_profile(dw, hf, vf, hb, vb, zt, zb))
    return s.translate(V(0, D_GAP))         # bottom edge back on y -16.25 (- grow)


def _dock_frame(**extra):
    return alt_frame(A=D_X, B=(D_Y_FRONT - D_Y_REAR) / 2, YC=(D_Y_FRONT + D_Y_REAR) / 2, RC=D_RC, **extra)


def dock_wire(d, z=0.0):
    with _dock_frame():
        return ALT.plan_wire(d, z)


def dock_outer():
    (ht, vt), (hb, vb) = D_TOP_EDGE, D_BOT_EDGE
    with _dock_frame(Z_BAND=(vb, H - vt)):
        return ALT.pebble(0.0, ALT.edge_profile(0.0, ht, vt, hb, vb, H, 0.0))


def _front():
    """Dock y of the front edge: wall D_FRONT_WALL in front of the slot's foremost point,
    D_TOP_FLAT of flat top in front of the lip."""
    bb = slot(0.0).val().moved(TAG_PLACE).BoundingBox()
    return max(-bb.ymin + D_FRONT_WALL + D_BOT_EDGE[0], Y_LIP + D_TOP_FLAT + D_TOP_EDGE[0])


D_Y_FRONT = None        # set by layout() (needs the slot solid)


def layout():
    global D_Y_FRONT
    if D_Y_FRONT is None:
        D_Y_FRONT = _front()
    return D_Y_FRONT


def lip_cutter():
    """Dock frame: the solid above the lip surface Z = H + eps - (dz + eps) c(x) r(y)."""
    a, b = LEVRE_X
    y2, z2 = to_dock(LEVRE_S, _T_USER)          # lowered edge on the slot's user face (x 0)
    dz = H - z2
    y_end = D_Y_FRONT - D_TOP_EDGE[0] - 0.2     # back to the flat top before the front round

    def c(x):
        u = abs(x)
        return 1.0 if u <= a else (math.cos(math.pi / 2 * (u - a) / b) ** 2 if u < a + b else 0.0)

    def r(y):
        return 1.0 if y <= y2 else (math.cos(math.pi / 2 * (y - y2) / (y_end - y2)) ** 2 if y < y_end else 0.0)

    xs = [-(a + b + 1) + i * (2 * (a + b + 1)) / 60 for i in range(61)]
    ys = [Y_LIP - 3.0 + j * (y_end + 1.0 - Y_LIP + 3.0) / 40 for j in range(41)]
    grid = [[V(x, y, H + LEVRE_EPS - (dz + LEVRE_EPS) * c(x) * r(y)) for x in xs] for y in ys]
    f = cq.Face.makeSplineApprox(grid, tol=0.002)
    return W(cq.Solid.extrudeLinear(f, cq.Vector(0, 0, dz + 3.0)))


def dock():
    layout()
    place = lambda wp: moved(wp, TAG_PLACE)       # noqa: E731
    body = dock_outer()
    if LEVRE:
        body = body.cut(lip_cutter())
    cutter = place(slot(0.0))
    body = body.cut(cutter)

    def on_rim(e):
        return all(abs(p.z - H) < 0.02 and abs(p.x) < ALT.A + D_GAP + 0.5 and -1.0 < -p.y < Y_LIP + 2.0
                   for p in (e.positionAt(i / 4) for i in range(5)))

    def on_lip_rim(e):        # slot rim, flat top and dip: edges lying on the slot surface near the top
        return all(H - 4.0 < p.z < H + 0.02 and abs(p.x) < ALT.A + D_GAP + 0.5 and -1.0 < -p.y < Y_LIP + 3.0
                   and cutter.val().distance(cq.Vertex.makeVertex(p.x, p.y, p.z)) < 1e-3
                   for p in (e.positionAt(i / 4) for i in range(5)))
    body = W(body.val().fillet(D_RIM, [e for e in body.edges().vals() if (on_lip_rim if LEVRE else on_rim)(e)]))

    # cavity: under the top skin, behind / under the slot walls (1.2)
    with _dock_frame():
        cav = W(ALT.prism(D_WALL, Z_D_LT - 0.01, Z_D_CEIL).val())
    body = body.cut(cav.cut(place(slot(1.2))))

    # plug: boss on the rear wall, pockets through it
    body = body.union(place(plug_boss()).intersect(dock_outer())).cut(place(plug_cuts()))

    # USB-C jack, captured in the rear band, port centred on the rear face
    loc = jack_location(0.0, Y_JACK, D_JZ, "-y")
    adds, cuts, lid_adds, ext = jack_captured(loc, Z_D_LT, Z_D_CEIL, D_JZ)
    body = body.union(adds).cut(cuts)

    # ballast pockets beside the jack: fences from the ceiling (steel slug, double-sided tape)
    x0, x1, h = SLUGS
    y0, y1 = D_Y_REAR + D_WALL + 0.3, Y_JACK + J_BODY[2] - 1.0
    with _dock_frame():
        inner = W(ALT.prism(D_WALL - 0.01, Z_D_LT + h, Z_D_CEIL + 0.01).val())
    for sx in (-1, 1):
        a, b = sorted((sx * x0, sx * x1))
        ring = block(a - 1.0, y0 - 1.0, b + 1.0, y1 + 1.0, Z_D_LT + h, Z_D_CEIL + 0.01).cut(
            block(a, y0, b, y1, Z_D_LT, Z_D_CEIL + 1))
        body = body.union(ring.intersect(inner))

    # bottom plate
    beads = [(sx * (D_X - D_SKIN), y, sx, 0, 6.0) for sx in (-1, 1) for y in D_BEADS_Y]
    body = body.cut(ext)
    body, plate = closure(body, dock_wire(D_SKIN), dock_wire(D_SKIN + GAP), 0.0, Z_D_LT, beads, 0.4)
    body = body.cut(block(-3.0, D_Y_FRONT - D_SKIN - 0.5, 3.0, D_Y_FRONT + 1, -0.1, 0.8))   # spudger notch
    plate = plate.union(lid_adds.intersect(block(-60, -60, 60, 80, 0.0, Z_D_CEIL)))

    # plug backstops: behind the base ends, standing on the plate (the plate goes in
    # upwards: the tilted contact face only closes in at the end of its travel)
    post = place(plug_posts(P_BASE + POST_GAP + POST_L)).val().BoundingBox()
    for x0_, x1_ in POSTS:
        col = W(cq.Solid.makeBox(x1_ - x0_, post.ylen, post.zmax - Z_D_LT + 0.01,
                                 cq.Vector(x0_, post.ymin, Z_D_LT - 0.01)))
        col = col.intersect(place(halfspace_z(P_BASE + POST_GAP, P_BASE + POST_GAP + POST_L + 30)))
        plate = plate.union(col)

    pr, pd, px, py = PADS
    for sx in (-1, 1):
        for yy in (D_Y_REAR + py, D_Y_FRONT - py):
            plate = plate.cut(cyl(sx * (D_X - px), yy, pr, -1, pd))
    mw, md = D_MARK
    plate = plate.cut(chirp(0.0, (D_Y_FRONT + D_Y_REAR) / 2, mw, -1, md, mirror=True))
    return {"Dock_Socle": body, "Dock_Fond": plate}, loc


# ------------------------------------------------------------------ travel adapter (board frame)
def _nomade_frame(**extra):
    return alt_frame(A=(N_X1 - N_X0) / 2, B=(N_Y1 - N_Y0) / 2, YC=(N_Y0 + N_Y1) / 2, RC=N_RC, **extra)


N_XC = (N_X0 + N_X1) / 2


def nomade_wire(d, z=0.0):
    with _nomade_frame():
        return ALT.plan_wire(d, z).translate(cq.Vector(N_XC, 0, 0))


def nomade():
    (ht, vt), (hb, vb) = N_TOP_EDGE, N_BASE_EDGE
    with _nomade_frame(Z_BAND=(TAG_Z_FRONT + vb, Z_N_OUT - vt)):
        body = ALT.pebble(0.0, ALT.edge_profile(0.0, ht, vt, hb, vb, Z_N_OUT, TAG_Z_FRONT)).translate((N_XC, 0, 0))
        cav = W(ALT.prism(N_WALL, Z_N_CEIL, Z_N_LT + 0.01).val()).translate((N_XC, 0, 0))
    outer = body
    body = body.cut(cav.cut(block(-40, -40, N_PANEL_IN, 40, 0, 30)))
    body = body.union(plug_boss().intersect(outer)).cut(plug_cuts())
    jx, jy, jz = N_JACK
    loc = jack_location(jx, jy, jz, "-x")
    cut, bay = jack_snap_cuts(loc)
    body = body.cut(cut).cut(bay)

    body, lid = closure(body, nomade_wire(N_SKIN), nomade_wire(N_SKIN + GAP), Z_N_OUT, Z_N_LT, N_BEADS, 0.3)
    body = body.cut(block(N_X1 - N_SKIN - 0.3, -3.0, N_X1 + 1, 3.0, Z_N_OUT - 0.6, Z_N_OUT + 0.1))   # spudger notch
    lid = lid.union(plug_posts(Z_N_LT + 0.01))
    lid = lid.union(block(jx + 4.5, jy - 4.0, jx + 11.5, jy + 4.0, jz + J_BODY[1] / 2 + 0.1, Z_N_LT + 0.01))
    mx, my, mw, md = N_MARK
    lid = lid.cut(chirp(mx, my, mw, Z_N_OUT - md, Z_N_OUT + 1))
    return {"Nomade_Corps": body, "Nomade_Fond": lid}, loc


# ------------------------------------------------------------------ build / check
BOARD = MOVE * TAG_PLACE.inverse            # dock frame -> board STEP frame


def build():
    """{variant: (parts in the board STEP frame, jack location in that frame)}"""
    d, dloc = dock()
    if LEVRE:       # the lip variant only changes the dock
        return {"Dock_Levre": ({PREFIX + k.replace("Dock_", "Dock_Levre_"): v.val().moved(BOARD) for k, v in d.items()},
                               BOARD * dloc)}
    n, nloc = nomade()
    return {"Dock": ({PREFIX + k: v.val().moved(BOARD) for k, v in d.items()}, BOARD * dloc),
            "Nomade": ({PREFIX + k: v.val().moved(MOVE) for k, v in n.items()}, MOVE * nloc)}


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
    print(f"[{variant}]")
    items = dict(parts)
    items["plug"] = import_solids(PLUG_STEP, MOVE * plug_location())
    items["jack"] = import_solids(JACK_STEP, jloc)
    tag = {os.path.basename(p)[:-5]: import_solids(p) for p in TAG_FILES}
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
    btn = tag[PREFIX + "Bouton"][0]
    for n, p in parts.items():
        print(f"  clearance {n} - button : {p.distance(btn):.2f} mm")
    pcb = import_solids(os.path.join(FAB, "MeshTag_PCB_noUSBC.step"))
    j5 = [s for s in pcb if abs(s.BoundingBox().xlen - 20.0) < 0.1 and abs(OY - s.Center().y - TAG_POGO[1]) < 1.0
          and s.BoundingBox().zmin > 0.5]
    face_z = max(s.BoundingBox().zmax for s in j5) if j5 else float("nan")
    nose_z = items["plug"][0].BoundingBox().zmin
    d = abs(nose_z - face_z)
    print(f"  plug nose z {nose_z:.3f} / J5 face z {face_z:.3f} : {d:.3f} mm")
    ok &= bool(j5) and d <= 0.05
    if variant.startswith("Dock"):
        if LEVRE:
            print(f"  lip edge down to s {LEVRE_S:.2f} at x 0 (full depth |x| <= {LEVRE_X[0]:.1f}, "
                  f"back to s {S_LIP:.2f} at |x| >= {sum(LEVRE_X):.1f})")
        print(f"  tilt {TILT:.0f} deg; rear wall to s {S_REAR:.2f}, lip at s {S_LIP:.2f} "
              f"(button cap from s {ALT.V5.BTN[1] - ALT.V5.CAP[1] / 2 - TAG_Y_EDGE:.2f})")
    else:
        fx, fy0, _ = FRONT_FLAT
        bb = parts[PREFIX + "Nomade_Corps"].BoundingBox()
        fl = items["jack"][0].BoundingBox()
        xmin, xmax, ymin = min(bb.xmin, fl.xmin) - OX, bb.xmax - OX, OY - bb.ymax
        tol = 0.02          # loft / bounding-box slack on the 0-gap edge at y -12.25
        inside = xmin >= -fx - tol and xmax <= fx + tol and ymin >= fy0 - tol
        print(f"  flat front x {-fx:.2f} .. {fx:.2f}, y >= {fy0:.2f} : adapter x {xmin:.2f} .. {xmax:.2f}, y >= {ymin:.2f}")
        ok &= inside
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
           "gold": (OR, 1.0, 0.3), "nickel": (CENDRE, 1.0, 0.3), "cable": ("#111113", 0.0, 0.7)}
    plug_mats = ["black", "nickel", "nickel", "gold", "gold", "gold", "gold"]
    jack_mats = ["black", "nickel", "black", "gold", "gold"]

    def shot(actors, d, zoom, size=(760, 560), up=(0, 0, 1), focus=None):
        """Camera looking along -d, framed on the actors (or aimed at `focus`, |d| away)."""
        pl = pv.Plotter(off_screen=True, window_size=size, lighting="none")
        pl.set_background(CARBONE, top=ARDOISE)
        for pos, inten in (((1, -1, 2), 0.9), ((-1.5, 1, 1), 0.45), ((0, 0, -2), 0.35), ((2, 2, 0.5), 0.3),
                           ((0, -2, 0.3), 0.35)):
            pl.add_light(pv.Light(position=pos, focal_point=(0, 0, 0), intensity=inten, positional=False))
        for m, key, off in actors:
            col, met, rough = mat[key]
            pl.add_mesh(m.translate(off, inplace=False), color=col, pbr=True, metallic=met, roughness=rough,
                        smooth_shading=True, split_sharp_edges=True)
        c = np.array(pl.bounds).reshape(3, 2).mean(axis=1) if focus is None else np.array(focus)
        pl.camera_position = [c + np.array(d), c, up]
        if focus is None:
            pl.reset_camera()
        else:
            pl.reset_camera_clipping_range()
        pl.camera.zoom(zoom)
        pl.enable_anti_aliasing("ssaa")
        img = pl.screenshot(return_img=True)
        pl.close()
        return img

    z0 = (0, 0, 0)
    for variant, (parts, jloc) in built.items():
        # dock: shown in the dock frame (desk horizontal); adapter: in the board frame
        view = TAG_PLACE * MOVE.inverse if variant.startswith("Dock") else cq.Location()
        names = list(parts)
        body, bottom = mesh(parts[names[0]].moved(view)), mesh(parts[names[1]].moved(view))
        tag = [mesh(s.moved(view)) for p in TAG_FILES for s in import_solids(p)]
        plug = [(mesh(s.moved(view)), plug_mats[i]) for i, s in enumerate(import_solids(PLUG_STEP, MOVE * plug_location()))]
        jack = [(mesh(s.moved(view)), jack_mats[i]) for i, s in enumerate(import_solids(JACK_STEP, jloc))]
        wire = [(mesh(s.val().moved(view)), k) for s, k in zip(cable(jloc), ("nickel", "cable"))]

        def group(meshes, key, off):
            return [(m, key, off) for m in meshes]

        def hw(off_plug, off_jack):
            return [(m, k, off_plug) for m, k in plug] + [(m, k, off_jack) for m, k in jack]

        mated = group(tag, "tag", z0) + [(body, "dock", z0), (bottom, "dock", z0)] + hw(z0, z0)
        if variant == "Dock_Levre":
            # the plain dock (last plain run) in the same view, for comparison
            plain = [mesh(s.moved(view)) for n in ("Dock_Socle", "Dock_Fond")
                     for s in import_solids(os.path.join(HERE, f"{PREFIX}{n}.step"))]
            lip = (0.0, -(Y_LIP + 1.0), H - 1.0)        # cq coords of the lip, centre
            views = [shot(mated, (70, -120, 75), 1.05),
                     shot(group(tag, "tag", z0) + group(plain, "dock", z0) + hw(z0, z0), (70, -120, 75), 1.05),
                     shot(mated, (22, -52, 34), 1.0, focus=lip),
                     shot([(body, "dock", z0)] + hw(z0, z0), (45, -90, 85), 1.3)]
        elif variant == "Dock":
            expl = group(tag, "tag", (0, 10, 42)) + [(body, "dock", z0), (bottom, "dock", (0, 0, -26))] \
                + hw((0, 0, 20), (0, 32, 0))
            views = [shot(mated, (70, -120, 75), 1.05),
                     shot(mated + [(m, k, z0) for m, k in wire], (-75, 120, 55), 1.5),
                     shot([(body, "dock", z0)] + hw(z0, z0), (45, -90, 85), 1.3),
                     shot(expl, (-110, -100, 40), 1.1)]
        else:
            expl = group(tag, "tag", z0) + [(body, "dock", (0, 0, 14)), (bottom, "dock", (0, 0, 34))] \
                + hw((0, 0, 24), (-22, 0, 14))
            views = [shot(mated, (45, -70, 95), 1.0),
                     shot(mated + [(m, k, z0) for m, k in wire], (-100, -40, 40), 1.2),
                     shot([(body, "dock", z0)] + hw(z0, z0), (55, -60, -75), 1.0),
                     shot(expl, (-90, -95, 45), 1.2)]
        img = np.vstack([np.hstack(views[:2]), np.hstack(views[2:])])
        out = os.path.join(HERE, f"{PREFIX}{variant}.png")
        plt.imsave(out, img)
        print("wrote", out)


def main():
    built = build()
    ok = True
    print(f"tilt {TILT:.0f} deg, slab {2 * D_X:.2f} x {D_Y_FRONT - D_Y_REAR:.2f} x {H:.2f}, "
          f"lip s {S_LIP:.2f} at y {Y_LIP:.2f}, rear wall s {S_REAR:.2f} at y 0")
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
