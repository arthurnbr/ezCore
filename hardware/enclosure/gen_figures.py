#!/usr/bin/env python3
"""Figures of the MeshTag V5 enclosure, from gen_case.py and fab/MeshTag_PCB_noUSBC.step.

    uv run --python 3.12 --with cadquery --with matplotlib --with pyvista \
        python enclosure/gen_figures.py

Writes (run gen_case.py first):
- fab/MeshTag_cotes.svg + .png : dimension drawing (front, back, section, top edge)
- enclosure/MeshTag_Coupes.png : sections through the pogo / button / battery and the
  two locating pins
- enclosure/MeshTag_Boitier.png: renders (back, front, board in the back shell, exploded)
"""
import os
import subprocess

import cadquery as cq
import matplotlib
import numpy as np

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

import gen_case as G  # noqa: E402

HERE = G.HERE
FAB = G.FAB
NAMES = ("MeshTag_Coque_Arriere", "MeshTag_Coque_Avant", "MeshTag_Bouton")
SHELL, BTN_COL = "#f2f1ed", "#3a3a3a"


def load():
    parts = [cq.importers.importStep(os.path.join(HERE, n + ".step")).val() for n in NAMES]
    pcb = cq.importers.importStep(os.path.join(FAB, "MeshTag_PCB_noUSBC.step")).solids().vals()
    return parts, pcb


def kind(s):
    b = s.BoundingBox()
    if b.xlen > 30 and b.zlen < 1.2:
        return "board"
    if b.zlen > 6.5:
        return "battery"
    return "part"


def battery_box(pcb):
    """Battery envelope (cell + PCM band) x0, y0, x1, y1 in the board frame (y down):
    every solid lying wholly beyond the board's bottom edge (y > 12)."""
    bbs = [s.BoundingBox() for s in pcb]
    bbs = [b for b in bbs if -(b.ymax - G.OY) > 12.5]
    return (min(b.xmin for b in bbs) - G.OX, min(-(b.ymax - G.OY) for b in bbs),
            max(b.xmax for b in bbs) - G.OX, max(-(b.ymin - G.OY) for b in bbs))


# ---------------------------------------------------------------- dimension drawing
def cotes(pcb):
    S = 8.0
    BW, BH, BT = G.BOX_W, G.BOX_H, round(G.Z_FRONT - G.Z_BACK, 2)
    zb = -G.Z_BACK                                      # board frame z -> z from the outer back
    Z = dict(pogo=zb + G.POGO_TOP, back_in=zb + G.Z_BI, pcb_b=zb, pcb_f=zb + G.Z_JOINT,
             xiao=zb + 4.27, front_in=zb + G.Z_FI, sw1=zb + G.BTN_TOP)
    bx0, by0, bx1, by1 = battery_box(pcb)
    px, py, pl, pw = G.POGO
    kx, ky, kd = G.KEY
    el = []

    def u(x): return x - (-BW / 2)
    def v(y): return y - G.Y_TOP
    def add(s): el.append(s)

    def rect(ox, oy, x0, y0, x1, y1, r=0, cls="o", mirror=False, w=BW):
        if mirror:
            x0, x1 = w - x1, w - x0
        add(f'<rect class="{cls}" x="{ox+x0*S:.1f}" y="{oy+y0*S:.1f}" width="{(x1-x0)*S:.1f}" '
            f'height="{(y1-y0)*S:.1f}" rx="{r*S:.1f}"/>')

    def circ(ox, oy, cx, cy, r, cls="o", mirror=False):
        if mirror:
            cx = BW - cx
        add(f'<circle class="{cls}" cx="{ox+cx*S:.1f}" cy="{oy+cy*S:.1f}" r="{r*S:.1f}"/>')

    def text(x, y, s, cls="t", anchor="start"):
        add(f'<text class="{cls}" x="{x:.1f}" y="{y:.1f}" text-anchor="{anchor}">{s}</text>')

    def arrow(x0, y0, x1, y1):
        add(f'<line class="d" x1="{x0:.1f}" y1="{y0:.1f}" x2="{x1:.1f}" y2="{y1:.1f}" '
            f'marker-start="url(#a)" marker-end="url(#a)"/>')

    def hdim(ox, oy, a, b, at, label):
        arrow(ox + a * S, oy + at * S, ox + b * S, oy + at * S)
        text(ox + (a + b) / 2 * S, oy + at * S - 4, label, "dt", "middle")

    def vdim(ox, oy, a, b, at, label, side=1):
        arrow(ox + at * S, oy + a * S, ox + at * S, oy + b * S)
        text(ox + at * S + 5 * side, oy + (a + b) / 2 * S + 4, label, "dt", "start" if side > 0 else "end")

    f = lambda x: f"{x:.1f}".replace(".", ",")
    f2 = lambda x: f"{x:.2f}".replace(".", ",")
    # A. front
    ax, ay = 90, 100
    text(ax, ay - 50, "A. FACE AVANT = face dock (vue de face)", "h")
    rect(ax, ay, 0, 0, BW, BH, G.R_OUT, "box")
    rect(ax, ay, u(-18), v(-12), u(18), v(12), 1, "pcb")
    rect(ax, ay, u(bx0), v(by0), u(bx1), v(by1), 1, "bat")
    rect(ax, ay, u(bx0), v(by0), u(bx0 + 4.5), v(by1), 0, "pcm")
    rect(ax, ay, u(-17.32), v(-6.18), u(-5.72), v(4.84), 0.3, "mod")
    rect(ax, ay, u(-3.3), v(-6.68), u(17.65), v(11.1), 1, "mod")
    rect(ax, ay, u(14.8), v(0.8), u(18), v(7.3), 0, "ble")
    circ(ax, ay, u(kx), v(ky), kd / 2, "hole")
    rect(ax, ay, u(px - pl / 2), v(py - pw / 2), u(px + pl / 2), v(py + pw / 2), pw / 2, "win")
    text(ax + BW / 2 * S, ay + v(py) * S + 4, "fenêtre pogo", "s", "middle")
    hdim(ax, ay, u(-pl / 2), u(pl / 2), v(py - pw / 2) - 0.9, f(pl))
    vdim(ax, ay, 0, v(py), u(-pl / 2) - 1.5, f"{f(v(py))} (axe)", -1)
    vdim(ax, ay, v(py - pw / 2), v(py + pw / 2), u(pl / 2) + 1.2, f"{f(pw)}  R {f(pw / 2)}")
    text(ax + u(-11.5) * S, ay + v(-0.5) * S, "Wio", "s", "middle")
    text(ax + u(6.5) * S, ay + v(2.5) * S, "XIAO", "s", "middle")
    text(ax + u((bx0 + bx1) / 2 + 2) * S, ay + v(23.5) * S, "batterie 30 × 20 × 7", "s", "middle")
    text(ax + u(bx0 + 2.25) * S, ay + v(28) * S, "PCM", "s", "middle")
    text(ax + u(16.4) * S, ay + v(4.6) * S, "BLE", "s", "middle")
    hdim(ax, ay, 0, BW, BH + 6, f(BW))
    vdim(ax, ay, 0, BH, -6, f(BH), -1)
    hdim(ax, ay, u(-18), u(18), -3, "carte 36,0")
    vdim(ax, ay, v(-12), v(12), BW + 3, "24,0")
    vdim(ax, ay, v(by0), v(by1), BW + 3, f(by1 - by0))
    vdim(ax, ay, v(12), v(by0), BW + 7, f(by0 - 12))
    hdim(ax, ay, u(kx), BW, BH + 2.5, f(BW / 2 - kx))
    vdim(ax, ay, v(ky), BH, BW - 1.2, f(G.Y_TOP + BH - ky))
    text(ax + BW * S + 12, ay + v(36) * S, f"trou Ø {f(kd)}", "dt")
    # B. back
    bxo, byo = 560, 100
    text(bxo, byo - 50, "B. FACE ARRIÈRE = commandes (vue de dos, miroir de A)", "h")
    rect(bxo, byo, 0, 0, BW, BH, G.R_OUT, "box")
    rect(bxo, byo, u(-18), v(-12), u(18), v(12), 1, "pcb", True)
    rect(bxo, byo, u(bx0), v(by0), u(bx1), v(by1), 1, "bat", True)
    cw, ch = G.CAP
    rect(bxo, byo, u(G.BTN[0] - cw / 2), v(G.BTN[1] - ch / 2), u(G.BTN[0] + cw / 2), v(G.BTN[1] + ch / 2), ch / 2, "btn", True)
    for (lx, ly), cls in zip(G.LEDS, ("ledr", "ledg")):
        circ(bxo, byo, u(lx), v(ly), 0.9, cls, True)
    circ(bxo, byo, u(kx), v(ky), kd / 2, "hole", True)
    rect(bxo, byo, u(14.8), v(0.8), u(18), v(7.3), 0, "ble", True)
    ly = G.LEDS[0][1]
    text(bxo + (BW - u(G.LEDS[0][0])) * S + 10, byo + v(ly) * S + 4, "LED R", "s")
    text(bxo + (BW - u(G.LEDS[1][0])) * S - 10, byo + v(ly) * S + 4, "LED V", "s", "end")
    text(bxo + BW / 2 * S, byo + v(G.BTN[1] - ch / 2) * S - 6, "bouton", "s", "middle")
    vdim(bxo, byo, 0, v(G.BTN[1]), BW / 2 - 7, f"{f(v(G.BTN[1]))} (axe)", -1)
    ledx = abs(G.LEDS[0][0])
    hdim(bxo, byo, BW / 2 - ledx, BW / 2 + ledx, v(ly) + 3.0, f(2 * ledx))
    vdim(bxo, byo, 0, v(ly), BW / 2 + 9, f"{f(v(ly))} (axe LED)")
    hdim(bxo, byo, 0, BW / 2, v(G.BTN[1]) + 4, f(BW / 2))
    hdim(bxo, byo, 0, BW - u(kx), BH + 2.5, f(BW / 2 - kx))
    hdim(bxo, byo, 0, BW, BH + 6, f(BW))
    text(bxo + BW * S + 12, byo + v(G.BTN[1]) * S + 4, f"bouton pilule {f(cw)} × {f(ch)}, +{f(G.CAP_PROUD)}", "dt")
    text(bxo + BW * S + 12, byo + v(ly) * S + 4, "LED Ø 1,8 (guides)", "dt")
    # C. section x = 0
    cx, cy = 90, 610
    text(cx, cy - 25, "C. TRANCHE (coupe à x = 0, haut de l'appareil à gauche)", "h")
    zc = lambda z: BT - z
    rect(cx, cy, 0, 0, BH, BT, G.EDGE, "box", w=BH)
    add(f'<line class="joint" x1="{cx-10:.1f}" y1="{cy+zc(Z["pcb_f"])*S:.1f}" x2="{cx+BH*S+10:.1f}" y2="{cy+zc(Z["pcb_f"])*S:.1f}"/>')
    rect(cx, cy, v(-12), zc(Z["pcb_f"]), v(12), zc(Z["pcb_b"]), 0, "pcbf", w=BH)
    rect(cx, cy, v(-6.68), zc(Z["xiao"]), v(11.1), zc(Z["pcb_f"]), 0, "mod", w=BH)
    rect(cx, cy, v(py - 2), zc(Z["pogo"]), v(py + 2), zc(Z["pcb_f"]), 0, "win", w=BH)
    rect(cx, cy, v(G.BTN[1] - 1.4), zc(Z["pcb_b"]), v(G.BTN[1] + 1.4), zc(Z["sw1"]), 0, "mod", w=BH)
    rect(cx, cy, v(G.BTN[1] - ch / 2), zc(Z["back_in"]), v(G.BTN[1] + ch / 2), zc(-G.CAP_PROUD), 0.4, "btn", w=BH)
    rect(cx, cy, v(by0), zc(zb + 3.92), v(by1), zc(zb - 3.08), 0.6, "bat", w=BH)
    for k in ("back_in", "front_in"):
        add(f'<line class="e" x1="{cx:.1f}" y1="{cy+zc(Z[k])*S:.1f}" x2="{cx+BH*S:.1f}" y2="{cy+zc(Z[k])*S:.1f}"/>')
    text(cx + v(1) * S, cy + zc(Z["xiao"] - 1.2) * S, "XIAO", "s")
    text(cx + v((by0 + by1) / 2) * S, cy + zc(4.4) * S, "batterie", "s", "middle")
    text(cx + v(py) * S, cy - 6, "pogo", "s", "middle")
    text(cx + v(G.BTN[1]) * S, cy + BT * S + 16, "bouton", "s", "middle")
    X = cx + BH * S + 14
    text(X + 200, cy - 22, "z (mm), depuis le dos ext. :", "dt")
    rows = [(BT, "face avant ext."), (Z["pogo"], "face du pogo (nez)"), (Z["front_in"], "face avant int."),
            (Z["xiao"], "haut du XIAO"), (Z["pcb_f"], "joint = face avant PCB"), (Z["pcb_b"], "face arrière PCB"),
            (Z["back_in"], "dos int."), (0.0, "dos ext."), (-G.CAP_PROUD, "tête du bouton")]
    for i, (z, lab) in enumerate(rows):
        text(X + 200, cy - 6 + i * 15, f"{f2(z)} {lab}", "dt")
        add(f'<line class="e" x1="{cx+BH*S:.1f}" y1="{cy+zc(z)*S:.1f}" x2="{X+196:.1f}" y2="{cy-10+i*15:.1f}"/>')
    hdim(cx, cy, 0, BH, BT + 4.5, f(BH))
    vdim(cx, cy, 0, BT, -4, f2(BT), -1)
    # D. top edge
    dx, dy = 90, 870
    text(dx, dy - 25, "D. DESSUS (vue de la tranche haute)", "h")
    rect(dx, dy, 0, 0, BW, BT, G.EDGE, "box")
    add(f'<line class="joint" x1="{dx-10:.1f}" y1="{dy+(BT-Z["pcb_f"])*S:.1f}" x2="{dx+BW*S+10:.1f}" y2="{dy+(BT-Z["pcb_f"])*S:.1f}"/>')
    hdim(dx, dy, 0, BW, BT + 4.5, f(BW))
    vdim(dx, dy, 0, BT, BW + 3, f2(BT))
    text(dx + BW * S + 70, dy + 30, "tranches pleines ; seule ouverture : encoche 6 × 0,8 au milieu", "dt")
    text(dx + BW * S + 70, dy + 48, "du bord bas, sur le joint (ouverture à l'ongle)", "dt")
    text(dx + BW * S + 70, dy + 66, f"ligne de joint à {f2(Z['pcb_f'])} du dos (tirets)", "dt")
    css = """
.box{fill:none;stroke:#111;stroke-width:2.2}
.pcb{fill:#2e7d3222;stroke:#2e7d32;stroke-width:1.2;stroke-dasharray:6 3}
.pcbf{fill:#2e7d32;stroke:none}
.bat{fill:#f9a82533;stroke:#f9a825;stroke-width:1.2;stroke-dasharray:6 3}
.pcm{fill:#f9a82566;stroke:none}
.mod{fill:#9e9e9e55;stroke:#616161;stroke-width:1}
.ble{fill:#e5393533;stroke:#e53935;stroke-width:1}
.hole{fill:#fff;stroke:#111;stroke-width:2}
.win{fill:#1e88e5aa;stroke:#0d47a1;stroke-width:1.2}
.btn{fill:#3a3a3a;stroke:#111;stroke-width:1}
.ledr{fill:#e53935;stroke:#111;stroke-width:0.8}
.ledg{fill:#43a047;stroke:#111;stroke-width:0.8}
.e{fill:none;stroke:#888;stroke-width:0.7;stroke-dasharray:3 3}
.joint{stroke:#8e24aa;stroke-width:1.4;stroke-dasharray:8 4}
.d{stroke:#c62828;stroke-width:1}
.t,.s,.dt,.h{font-family:sans-serif}
.h{font-size:17px;font-weight:bold;fill:#111}
.s{font-size:12px;fill:#333}
.dt{font-size:13px;fill:#c62828}
"""
    W, H = 1180, 1000
    title = (f"MeshTag V5 : boîte {f(BW)} × {f(BH)} × {f2(BT)} mm (cotes en mm, angles R {f(G.R_OUT)}, "
             f"parois {f(G.WALL)})")
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">'
           f'<defs><marker id="a" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" '
           f'orient="auto-start-reverse"><path d="M0,2 L5,5 L0,8" fill="none" stroke="#c62828" stroke-width="1.5"/>'
           f'</marker></defs><style>{css}</style><rect width="{W}" height="{H}" fill="#fff"/>'
           f'<text class="h" x="{W/2}" y="28" text-anchor="middle">{title}</text>' + "".join(el) + "</svg>")
    out = os.path.join(FAB, "MeshTag_cotes.svg")
    open(out, "w").write(svg)
    subprocess.run(["rsvg-convert", "-o", out[:-4] + ".png", out], check=True)
    print("wrote", out, "+ .png")


# ---------------------------------------------------------------- sections
def sections(parts, pcb):
    cols = {"board": "#2e7d32", "battery": "#f2c94c", "part": "#9e9e9e"}
    shapes = list(zip(parts, ("#d8d2c4", "#c9c2b2", BTN_COL))) + [(s, cols[kind(s)]) for s in pcb]

    def section(ax, x, title):
        X = G.OX + x
        slab = cq.Solid.makeBox(0.002, 400, 40, cq.Vector(X - 0.001, -300, -20))
        for s, c in shapes:
            bb = s.BoundingBox()
            if bb.xmin > X or bb.xmax < X:
                continue
            for face in s.intersect(slab).Faces():
                if abs(face.normalAt().x) < 0.99:
                    continue
                pts = [face.outerWire().positionAt(i / 300).toTuple() for i in range(301)]
                ax.fill([G.OY - p[1] for p in pts], [p[2] for p in pts], color=c, ec="k", lw=0.3)
                for iw in face.innerWires():
                    pts = [iw.positionAt(i / 200).toTuple() for i in range(201)]
                    ax.fill([G.OY - p[1] for p in pts], [p[2] for p in pts], color="white", ec="k", lw=0.3)
        ax.set_xlim(G.Y_TOP - 0.5, G.Y_TOP + G.BOX_H + 0.5)
        ax.set_ylim(G.Z_BACK - 0.8, G.Z_FRONT + 0.6)
        ax.set_aspect("equal")
        ax.set_title(title, fontsize=10)
        ax.set_xlabel("y (mm, repère carte)")
        ax.set_ylabel("z (mm)")

    (h1x, _, _), (h2x, _, _) = G.PINS
    fig, axs = plt.subplots(3, 1, figsize=(13, 10))
    section(axs[0], 0.0, "Coupe x = 0 : pogo (haut), bouton pilule, batterie")
    section(axs[1], h1x, f"Coupe x = {h1x:g} : pion de centrage H1 (haut), porte-clés (bas)".replace(".", ","))
    section(axs[2], h2x, f"Coupe x = {h2x:g} : pion H2, batterie côté PCM".replace(".", ","))
    plt.tight_layout()
    out = os.path.join(HERE, "MeshTag_Coupes.png")
    plt.savefig(out, dpi=110)
    print("wrote", out)


# ---------------------------------------------------------------- renders
def renders(parts, pcb):
    import pyvista as pv
    pv.OFF_SCREEN = True

    def mesh(shape, tol=0.03):
        verts, tris = shape.tessellate(tol, 0.2)
        return pv.PolyData(np.array([(p.x, p.y, p.z) for p in verts]), np.hstack([[3, *t] for t in tris]))

    back, front, btn = mesh(parts[0]), mesh(parts[1]), mesh(parts[2], 0.01)
    colors = {"board": "#2e7d32", "battery": "#f2c94c"}
    board = [(mesh(s, 0.05), colors.get(kind(s), "#333333" if s.BoundingBox().zmax < 0.05 else "#b0b0b0"))
             for s in pcb]
    c = np.array(back.center)

    def shot(actors, cam, zoom):
        p = pv.Plotter(off_screen=True, window_size=(700, 550))
        p.set_background("white")
        for m, col in actors:
            p.add_mesh(m, color=col, smooth_shading=False, specular=0.2)
        p.camera_position = cam
        p.camera.zoom(zoom)
        p.enable_anti_aliasing("ssaa")
        img = p.screenshot(return_img=True)
        p.close()
        return img

    closed = [(back, SHELL), (front, SHELL), (btn, BTN_COL)]
    views = [
        shot(closed, [(c[0] + 35, c[1] - 45, c[2] - 90), c, (0, 1, 0)], 1.1),
        shot(closed, [(c[0] - 35, c[1] - 45, c[2] + 90), c, (0, 1, 0)], 1.1),
        shot([(back, SHELL), (btn, BTN_COL)] + board, [(c[0] + 20, c[1] - 45, c[2] + 85), c, (0, 1, 0)], 1.2),
        shot([(back.translate((0, 0, -14), inplace=False), SHELL), (front.translate((0, 0, 16), inplace=False), SHELL),
              (btn.translate((0, 0, -22), inplace=False), BTN_COL)] + board,
             [(c[0] + 70, c[1] - 85, c[2] + 55), c, (0, 0, 1)], 1.0),
    ]
    img = np.vstack([np.hstack(views[:2]), np.hstack(views[2:])])
    out = os.path.join(HERE, "MeshTag_Boitier.png")
    plt.imsave(out, img)
    print("wrote", out)


if __name__ == "__main__":
    parts, pcb = load()
    cotes(pcb)
    sections(parts, pcb)
    renders(parts, pcb)
