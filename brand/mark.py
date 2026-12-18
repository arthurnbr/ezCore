"""ezCORE mark: an up-chirp, the LoRa symbol whose frequency rises along the line.

Single source of the logo geometry (stdlib only). Used by `gen_brand.py` (SVG/PNG
exports) and by the CadQuery scripts that engrave the mark (enclosure, dock).

Grid: 64 x 64 units, y down (SVG). The centre line of the wave runs from
(X0, YC) to (X1, YC); it starts and ends on the axis (sin 0 = sin 5 pi = 0).
"""
import math

GRID = 64.0
X0, X1, YC = 8.0, 56.0, 32.0
AMP = 12.0                 # peak, centre line
C0, C1 = 1.0, 1.5          # phase(t) = 2 pi (C0 t + C1 t^2): 2.5 cycles, frequency x4 at the end
STROKE = 5.5               # stroke width, round caps and joins
N = 96                     # samples on the centre line


def phase(t):
    return 2 * math.pi * (C0 * t + C1 * t * t)


def points(n=N, x0=X0, x1=X1, yc=YC, amp=AMP):
    """Centre line of the chirp, n + 1 points, y down."""
    return [(x0 + (x1 - x0) * i / n, yc - amp * math.sin(phase(i / n))) for i in range(n + 1)]


def bezier(pts):
    """Catmull-Rom through pts, as cubic segments [(p0, c1, c2, p1), ...]."""
    out = []
    for i in range(len(pts) - 1):
        p0, p1 = pts[i], pts[i + 1]
        pm = pts[i - 1] if i else p0
        pn = pts[i + 2] if i + 2 < len(pts) else p1
        c1 = (p0[0] + (p1[0] - pm[0]) / 6, p0[1] + (p1[1] - pm[1]) / 6)
        c2 = (p1[0] - (pn[0] - p0[0]) / 6, p1[1] - (pn[1] - p0[1]) / 6)
        out.append((p0, c1, c2, p1))
    return out


def svg_path(n=48, sx=1.0, sy=1.0, dx=0.0, dy=0.0):
    """SVG `d` of the centre line (to be stroked with STROKE * sx, round caps)."""
    f = lambda p: f"{p[0] * sx + dx:.2f} {p[1] * sy + dy:.2f}"
    segs = bezier(points(n))
    return f"M{f(segs[0][0])}" + "".join(f"C{f(a)} {f(b)} {f(c)}" for _, a, b, c in segs)


def bbox():
    """Outer box of the stroked mark, grid units: (x0, y0, x1, y1)."""
    ys = [p[1] for p in points(400)]
    h = STROKE / 2
    return X0 - h, min(ys) - h, X1 + h, max(ys) + h
