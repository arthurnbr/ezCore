#!/usr/bin/env python3
"""ezCORE brand assets: mark, wordmark, lockup (SVG + PNG), favicon.

    cd brand && uv run --with fonttools python gen_brand.py

The wordmark is outlined from Archivo (OFL, fonts/) so the SVGs need no font:
« ez » Archivo wdth 100 wght 300, « CORE » Archivo wdth 125 wght 800.
PNGs need `rsvg-convert`.
"""
import os
import subprocess

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

import mark

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "logo")
FONT = os.path.join(HERE, "fonts", "Archivo[wdth,wght].ttf")

INK = {"white": "#ECECEA", "black": "#0A0A0B"}     # Givre / Carbone
CARBONE = "#0A0A0B"
EZ = {"wdth": 100, "wght": 300}
CORE = {"wdth": 125, "wght": 800}
CORE_TRACK = 0.04          # em, letter-spacing of CORE
EZ_GAP = 0.03              # em, between « z » and « C »
MARK_H = 1.0               # mark stroke-box height / cap height of CORE
MARK_GAP = 0.55            # cap heights between mark and wordmark


def instance(axes):
    return instancer.instantiateVariableFont(TTFont(FONT), axes)


def run(font, text, x0, track):
    """Glyph outlines of text from x0 (font units, y up). Returns (d, x_end)."""
    gs, cmap, hmtx = font.getGlyphSet(), font.getBestCmap(), font["hmtx"]
    d, x = [], x0
    for i, ch in enumerate(text):
        name = cmap[ord(ch)]
        pen = SVGPathPen(gs)
        gs[name].draw(TransformPen(pen, (1, 0, 0, -1, x, 0)))   # flip y for SVG
        d.append(pen.getCommands())
        x += hmtx[name][0] + (track if i < len(text) - 1 else 0)
    return " ".join(d), x


def bounds(font, text):
    gs, cmap = font.getGlyphSet(), font.getBestCmap()
    pen = BoundsPen(gs)
    gs[cmap[ord(text)]].draw(pen)
    return pen.bounds


def wordmark():
    """Outlined « ezCORE » in font units, y down, baseline y = 0: (d, x0, y0, x1, y1, cap)."""
    fe, fc = instance(EZ), instance(CORE)
    upm = fc["head"].unitsPerEm
    d_ez, x = run(fe, "ez", 0, 0)
    d_core, x_end = run(fc, "CORE", x + EZ_GAP * upm, CORE_TRACK * upm)
    cap = fc["OS/2"].sCapHeight
    lsb = bounds(fe, "e")[0]
    rsb = fc["hmtx"][fc.getBestCmap()[ord("E")]][0] - bounds(fc, "E")[2]
    top = max(cap, bounds(fc, "O")[3])                       # round overshoot
    bottom = min(0, bounds(fc, "O")[1], bounds(fe, "e")[1])
    return d_ez + " " + d_core, lsb, -top, x_end - rsb, -bottom, cap


def svg(view, body, label="ezCORE"):
    x0, y0, w, h = view
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0:.2f} {y0:.2f} {w:.2f} {h:.2f}" '
            f'role="img" aria-label="{label}">\n{body}\n</svg>\n')


def mark_body(color, sx=1.0, dx=0.0, dy=0.0):
    return (f'<path d="{mark.svg_path(sx=sx, sy=sx, dx=dx, dy=dy)}" fill="none" stroke="{color}" '
            f'stroke-width="{mark.STROKE * sx:.3f}" stroke-linecap="round" stroke-linejoin="round"/>')


def write(name, text):
    path = os.path.join(OUT, name)
    with open(path, "w") as f:
        f.write(text)
    return path


def png(path, width):
    subprocess.run(["rsvg-convert", "-w", str(width), "-o", path[:-4] + ".png", path], check=True)


def main():
    os.makedirs(OUT, exist_ok=True)
    bx0, by0, bx1, by1 = mark.bbox()
    d, wx0, wy0, wx1, wy1, cap = wordmark()
    s = MARK_H * cap / (by1 - by0)                  # mark scale in font units
    mw = (bx1 - bx0) * s
    for tone, ink in INK.items():
        # mark alone, square 64 grid
        p = write(f"ezcore-mark-{tone}.svg", svg((0, 0, 64, 64), mark_body(ink), "ezCORE"))
        png(p, 512)
        # wordmark alone
        pad = 0.0
        body = f'<path d="{d}" fill="{ink}"/>'
        p = write(f"ezcore-wordmark-{tone}.svg", svg((wx0 - pad, wy0, wx1 - wx0, wy1 - wy0), body))
        png(p, 1200)
        # lockup: mark | gap | wordmark, mark centred on the cap height
        gap = MARK_GAP * cap
        dx = -bx0 * s - mw - gap + wx0
        dy = -cap / 2 - (by0 + by1) / 2 * s
        body = mark_body(ink, s, dx, dy) + f'\n<path d="{d}" fill="{ink}"/>'
        x0 = wx0 - mw - gap
        p = write(f"ezcore-lockup-{tone}.svg", svg((x0, wy0, wx1 - x0, wy1 - wy0), body))
        png(p, 1600)
    # favicon / app icon: Givre mark on a Carbone squircle-ish tile
    s = 0.78
    off = 32 * (1 - s)
    body = (f'<rect width="64" height="64" rx="15" fill="{CARBONE}"/>\n'
            + mark_body(INK["white"], s, off, off))
    p = write("ezcore-favicon.svg", svg((0, 0, 64, 64), body))
    for w in (32, 180, 512):
        subprocess.run(["rsvg-convert", "-w", str(w), "-o", os.path.join(OUT, f"ezcore-favicon-{w}.png"), p],
                       check=True)
    print("wrote", sorted(os.listdir(OUT)))


if __name__ == "__main__":
    main()
