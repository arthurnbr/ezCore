#!/usr/bin/env python3
"""Renders of the ezCORE alternative enclosure (run gen_case_alt.py first).

    cd hardware/enclosure_alt && uv run --python 3.12 --with cadquery --with matplotlib \
        --with pyvista --with scipy python gen_figures_alt.py [--dark | --studio]

Dark set: ezCORE_Coque_Alt.png (control face 3/4 seen eyelet up, dock face 3/4, bottom
edge close-up, exploded) and the four views alone: ezCORE_Coque_Alt_dos.png, _face,
_profil, _eclate.
White studio packshots: ezCORE_Coque_Studio.png and ezCORE_Coque_Studio_heros.png
(control face 3/4, 2400 px), _commandes (control face square on, orthographic), _pogo
(dock face 3/4), _profil: seamless cyclorama floor (#F4F4F2 -> white, unlit, with a soft
contact shadow of the footprint), image-based lighting (dark flags, gradient softbox
behind, two rim strips) on black satin PA12.
Palette from the brand: shells Graphite #151517 (dyed PA12, satin), button Ardoise
#2B2B2E (matte), pogo contacts Or #C9A54C, background Carbone #0A0A0B.
"""
import os
import sys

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


# ---------------------------------------------------------------- white studio packshots
def pose(actors, control_up):
    """Copies of the actors lying on the studio floor (z = 0), centred on the origin:
    control face up (rotated 180 about X: eyelet far, +x right) or dock face up. Also
    returns the board-frame -> posed-frame map of plan points."""
    ms = [m.copy() for m, _ in actors]
    for m in ms:
        if control_up:
            m.rotate_x(180, point=(0, 0, 0), inplace=True)
    b = np.array([m.bounds for m in ms])
    c = np.array([(b[:, 0].min() + b[:, 1].max()) / 2, (b[:, 2].min() + b[:, 3].max()) / 2, b[:, 4].min()])
    def to_pose(x, y):            # board frame (y down) -> posed floor coordinates
        return x + G.OX - c[0], (y - G.OY if control_up else G.OY - y) - c[1]
    return [(m.translate(-c, inplace=False), s) for m, (_, s) in zip(ms, actors)], to_pose


def env_image(lon_back, h=512):
    """Equirectangular studio around the object (VTK: lon 0 = +x, lon 90 = -y, z up):
    dark flags everywhere (deep black), a broad gradient softbox behind the object for the
    satin sheen of the top face, two strip lights behind for the rims, white floor bounce."""
    w = 2 * h
    lon = (np.arange(w) + 0.5) / w * 2 * np.pi - np.pi
    lat = np.pi / 2 - (np.arange(h) + 0.5) / h * np.pi
    LON, LAT = np.meshgrid(lon, lat)
    rel = np.angle(np.exp(1j * (LON - lon_back)))              # 0 = behind the object
    img = np.full((h, w), 0.015)
    img[LAT < 0] = 0.22                                         # white floor bounce
    box = (np.abs(rel) < 0.75) & (LAT > np.radians(12)) & (LAT < np.radians(70))
    img += box * (0.2 + 3.5 * np.clip((LAT - np.radians(12)) / np.radians(58), 0, 1) ** 1.5)
    img += 0.15 * (LAT > np.radians(72))                        # overhead (low: deep black faces)
    for side in (1.25, -1.25):                                  # rims
        img += 2.2 * ((np.abs(rel - side) < 0.09) & (LAT > np.radians(4)) & (LAT < np.radians(40)))
    t = pv.Texture(np.repeat(img[..., None], 3, axis=2).astype(np.float32))
    t.mipmap, t.interpolate = True, True
    return t


def footprint(to_pose, d, size, res):
    """Mask of the hull outline inset by d, on the floor texture grid."""
    from matplotlib.path import Path
    q = np.pi / 2
    pts = []
    for sx, sy, t0, t1 in [(1, 1, 0, q), (-1, 1, q, 0), (-1, -1, 0, q), (1, -1, q, 0)]:
        pts += G.corner_pts(d, sx, sy, t0, t1)
    poly = Path([to_pose(x, y) for x, y in pts])
    xs = (np.arange(res) + 0.5) * size / res - size / 2
    X, Y = np.meshgrid(xs, xs)
    return poly.contains_points(np.c_[X.ravel(), Y.ravel()]).reshape(res, res).astype(float)


def floor(to_pose, toward_cam, size=900.0, res=3600):
    """Unlit cyclorama floor: #F4F4F2 far -> white near the camera (no horizon: it fills
    the frame; toward_cam None = seen from above, all white), soft contact shadow of the
    footprint (tight core + wide penumbra)."""
    from scipy import ndimage
    px = size / res
    core = ndimage.gaussian_filter(footprint(to_pose, 1.0, size, res), 1.5 / px)
    hull = footprint(to_pose, 0.0, size, res)
    ao = ndimage.gaussian_filter(hull, 4.0 / px)
    if toward_cam is None:
        soft = ndimage.gaussian_filter(hull, 14.0 / px)
        t = np.zeros((res, res, 1))
    else:
        soft = ndimage.gaussian_filter(ndimage.shift(hull, (toward_cam[1] * 4.0 / px, toward_cam[0] * 4.0 / px)), 14.0 / px)
        xs = (np.arange(res) + 0.5) * px - size / 2
        X, Y = np.meshgrid(xs, xs)
        t = np.clip((-(X * toward_cam[0] + Y * toward_cam[1]) + 40) / 300, 0, 1)
        t = (t * t * (3 - 2 * t))[..., None]      # smoothstep: no Mach band where it ends
    far = np.array([0xF4, 0xF4, 0xF2]) / 255
    base = (1 - t) + far * t
    shade = 1 - np.clip(0.5 * core + 0.4 * ao + 0.22 * soft, 0, 0.85)
    # image row 0 lands on +y of the plane: flip the y-up grid
    tex = pv.Texture((base * shade[..., None] * 255).clip(0, 255).astype(np.uint8)[::-1])
    plane = pv.Plane(center=(0, 0, -0.005), direction=(0, 0, 1), i_size=size, j_size=size)
    return plane, tex


def packshot(actors, to_pose, az, el, dist, look=(0.0, 0.0, 3.0), size=(2400, 1800), ortho=None):
    """az: camera azimuth around z (0 = from -y, eyelet / pogo end far), el: elevation."""
    a, e = np.radians(az), np.radians(el)
    toward = np.array([np.sin(a), -np.cos(a)])
    cam = np.array(look) + dist * np.array([np.cos(e) * toward[0], np.cos(e) * toward[1], np.sin(e)])
    p = pv.Plotter(off_screen=True, window_size=size, lighting="none")
    p.set_background("#F4F4F2")              # = far end of the floor gradient: no horizon line
    plane, tex = floor(to_pose, None if ortho else toward)
    p.add_mesh(plane, texture=tex, lighting=False)
    p.set_environment_texture(env_image(np.radians(90 - az) + np.pi))
    p.renderer.SetEnvironmentUp(0, 0, 1)
    p.renderer.SetEnvironmentRight(1, 0, 0)
    for m, s in actors:
        p.add_mesh(m, smooth_shading=True, **{**s, **STUDIO.get(id(s), {})})   # keyed by style dict
    p.camera_position = [tuple(cam), look, (0, 0, 1) if ortho is None else (0, 1, 0)]
    if ortho:
        p.enable_parallel_projection()
        p.camera.parallel_scale = ortho
    else:
        p.camera.view_angle = 20
    p.enable_ssao(radius=0.5, bias=0.02, kernel_size=256)   # groove of the 0.3 deboss, button gap
    p.enable_anti_aliasing("ssaa")
    img = p.screenshot(return_img=True)
    p.close()
    return img


# studio material tweaks: black satin PA12, button one step lighter and matte
STUDIO = {id(SHELL): dict(color="#0b0b0c", roughness=0.34),
          id(BUTTON): dict(color="#1c1c1f", roughness=0.75),
          id(EPOXY): dict(color="#3a3a3e", roughness=0.03)}    # clear epoxy over the LED: a glint


def studio_set(closed):
    ctrl, ctrl_map = pose(closed, True)
    dock, dock_map = pose(closed, False)
    views = {
        "heros": packshot(ctrl, ctrl_map, -32, 33, 165),
        "commandes": packshot(ctrl, ctrl_map, 0, 90, 200, look=(0.0, 0.0, 0.0), size=(1800, 2000), ortho=33),
        "pogo": packshot(dock, dock_map, 35, 30, 170),
        "profil": packshot(ctrl, ctrl_map, -78, 9, 150, look=(0.0, 0.0, 4.0)),
    }
    for name, img in views.items():
        plt.imsave(os.path.join(HERE, f"ezCORE_Coque_Studio_{name}.png"), img)
    from PIL import Image

    def fit(img, w=None, h=None):
        im = Image.fromarray(img[..., :3])
        w = w or round(im.width * h / im.height)
        h = h or round(im.height * w / im.width)
        return np.asarray(im.resize((w, h), Image.LANCZOS))
    # hero on top, pogo face + profile under it; the square-on control face on the right
    left = np.vstack([fit(views["heros"], w=1200), np.hstack([fit(views["pogo"], w=600), fit(views["profil"], w=600)])])
    grid = np.hstack([left, fit(views["commandes"], h=left.shape[0])])
    out = os.path.join(HERE, "ezCORE_Coque_Studio.png")
    plt.imsave(out, grid)
    print("wrote", out)


def main():
    (back, front, btn), board, pogo, dots = load()
    c = np.array(back.center)
    closed = [(back, SHELL), (front, SHELL), (btn, BUTTON)] + dots + pogo
    if "--studio" not in sys.argv[1:] or "--dark" in sys.argv[1:]:
        dark_set(closed, back, front, btn, board, dots, c)
    if "--dark" not in sys.argv[1:]:
        studio_set(closed)


def dark_set(closed, back, front, btn, board, dots, c):
    # lying flat: control face from the pogo end (eyelet far, as the tag hangs), dock face
    dos = shot(closed, c + (-55, 95, -92), c, up=(0, 0, -1), zoom=1.0)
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
