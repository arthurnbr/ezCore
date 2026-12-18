#!/usr/bin/env python3
"""Dark studio renders of the ezCORE alternative enclosure (run gen_case_alt.py first).

    cd hardware/enclosure_alt && uv run --python 3.12 --with cadquery --with matplotlib \
        --with pyvista python gen_figures_alt.py

Writes ezCORE_Coque_Alt.png (back = control face 3/4, front = dock face 3/4, bottom edge
close-up, exploded) and the four views alone at full size: ezCORE_Coque_Alt_dos.png,
_face, _profil, _eclate.
Palette from the brand: shells Graphite #151517 (dyed PA12, satin), button Ardoise
#2B2B2E (matte), pogo contacts Or #C9A54C, background Carbone #0A0A0B.
"""
import os

import cadquery as cq
import matplotlib
import numpy as np

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import pyvista as pv  # noqa: E402

import gen_case_alt as G  # noqa: E402

HERE = G.HERE
NAMES = ("ezCORE_Coque_Arriere", "ezCORE_Coque_Avant", "ezCORE_Bouton")
CARBONE, GRAPHITE, ARDOISE, CENDRE, GIVRE, OR = "#0A0A0B", "#151517", "#2B2B2E", "#8E8D89", "#ECECEA", "#C9A54C"
SHELL = dict(color="#0e0e10", pbr=True, metallic=0.0, roughness=0.34)
BUTTON = dict(color=ARDOISE, pbr=True, metallic=0.0, roughness=0.65)
GOLD = dict(color=OR, pbr=True, metallic=1.0, roughness=0.28)
EPOXY = dict(color="#0c0c0e", pbr=True, metallic=0.0, roughness=0.08)
W, H = 1400, 1100
pv.OFF_SCREEN = True


def mesh(shape, tol=0.01):
    verts, tris = shape.tessellate(tol, 0.08)
    m = pv.PolyData(np.array([(p.x, p.y, p.z) for p in verts]), np.hstack([[3, *t] for t in tris]))
    # merge the per-face duplicates so tangent face joins shade smoothly; split real edges
    return m.clean(tolerance=1e-4).compute_normals(split_vertices=True, feature_angle=30)


def load():
    parts = [mesh(cq.importers.importStep(os.path.join(HERE, n + ".step")).val()) for n in NAMES]
    pcb = cq.importers.importStep(os.path.join(G.FAB, "MeshTag_PCB_noUSBC.step")).solids().vals()
    board, pogo = [], []
    for s in pcb:
        b = s.BoundingBox()
        in_j5 = b.xmin - G.OX > -10.1 and b.xmax - G.OX < 10.1 and G.OY - b.ymax > -11.6 \
            and G.OY - b.ymin < -7.4 and b.zmax > 4.9      # J5 body, magnets, contacts (front)
        if in_j5 and b.xlen > 15:
            style = dict(color="#141416", pbr=True, metallic=0.0, roughness=0.55)       # J5 housing
        elif b.xlen > 30 and b.zlen < 1.2:
            style = dict(color="#16261c", pbr=True, metallic=0.0, roughness=0.5)          # board
        elif b.zlen > 6.5:
            style = dict(color=CENDRE, pbr=True, metallic=0.6, roughness=0.45)          # LiPo pouch
        elif b.xlen < 1.6 and b.zlen > 5:
            style = GOLD                                                                  # pogo contacts
        elif b.zmax > 4.2 or (b.xlen > 9 and b.zlen > 2.5 and b.zmin > 0.9):
            style = dict(color="#77777a", pbr=True, metallic=0.9, roughness=0.35)        # shields
        else:
            style = dict(color="#2a2a2d", pbr=True, metallic=0.2, roughness=0.5)
        board.append((mesh(s, 0.03), style))
        if in_j5:
            pogo.append(board[-1])
    # clear epoxy flush in the two light dots
    dots = []
    for lx, ly in G.V5.LEDS:
        c = cq.Solid.makeCylinder(G.DOT_D / 2 - 0.01, G.FACE, G.V(lx + G.OX, ly - G.OY, G.Z_BACK))
        dots.append((mesh(c, 0.005), EPOXY))
    return parts, board, pogo, dots


def studio(p, cam, focal, up):
    """Key (soft, high left of the camera), fill (low right, weak), two rims behind."""
    cam, focal, up = np.array(cam, float), np.array(focal, float), np.array(up, float)
    fwd = (focal - cam) / np.linalg.norm(focal - cam)
    right = np.cross(fwd, up)
    right /= np.linalg.norm(right)
    upv = np.cross(right, fwd)
    dist = np.linalg.norm(focal - cam)
    p.remove_all_lights()

    def light(offset, intensity, color="white"):
        pos = focal + dist * (offset[0] * right + offset[1] * upv + offset[2] * -fwd)
        p.add_light(pv.Light(position=tuple(pos), focal_point=tuple(focal), color=color,
                             intensity=intensity, light_type="scene light"))
    light((-0.9, 1.0, 0.7), 0.85, "#fff8f0")     # key
    light((1.0, -0.3, 0.8), 0.2, "#eef2ff")      # fill
    light((0.9, 1.1, -0.9), 0.9)                 # rim right
    light((-1.1, 0.3, -0.8), 0.6)                # rim left
    light((0.0, 1.6, 0.1), 0.2)                  # top


def shot(actors, cam, focal, up=(0, 1, 0), zoom=1.0, size=(W, H)):
    p = pv.Plotter(off_screen=True, window_size=size, lighting="none")
    p.set_background(CARBONE, top="#202024")
    for m, style in actors:
        p.add_mesh(m, smooth_shading=True, **style)
    p.camera_position = [tuple(cam), tuple(focal), tuple(up)]
    p.camera.view_angle = 22
    p.camera.zoom(zoom)
    studio(p, cam, focal, up)
    p.enable_ssao(radius=0.6, bias=0.05, kernel_size=256)
    p.enable_anti_aliasing("ssaa")
    img = p.screenshot(return_img=True)
    p.close()
    return img


def main():
    (back, front, btn), board, pogo, dots = load()
    c = np.array(back.center)
    closed = [(back, SHELL), (front, SHELL), (btn, BUTTON)] + dots + pogo
    # lying flat, eyelet corner towards the camera: control face (hero), dock face
    dos = shot(closed, c + (-62, -88, -92), c, up=(0, 0, -1), zoom=1.0)
    face = shot(closed, c + (62, -88, 92), c, up=(0, 0, 1), zoom=1.0)
    # low view of the bottom edge: profile, shadow gap, opening notch, eyelet
    e = np.array((G.OX + 6, G.OY - (G.YC + G.B), 0.6))
    edge = shot(closed, e + (38, -100, 24), e + (0, 4, 2.5), up=(0, 0, 1), zoom=1.6)
    ex = [(back.translate((0, 0, -16), inplace=False), SHELL), (btn.translate((0, 0, -26), inplace=False), BUTTON),
          (front.translate((0, 0, 20), inplace=False), SHELL)] + \
        [(d.translate((0, 0, -16), inplace=False), s) for d, s in dots] + board
    eclate = shot(ex, c + (95, -120, 70), c + (0, 0, -1), up=(0, 0, 1), zoom=0.78)

    for name, img in (("dos", dos), ("face", face), ("profil", edge), ("eclate", eclate)):
        plt.imsave(os.path.join(HERE, f"ezCORE_Coque_Alt_{name}.png"), img)
    small = [img[::2, ::2] for img in (dos, face, edge, eclate)]
    out = os.path.join(HERE, "ezCORE_Coque_Alt.png")
    plt.imsave(out, np.vstack([np.hstack(small[:2]), np.hstack(small[2:])]))
    print("wrote", out)


if __name__ == "__main__":
    main()
