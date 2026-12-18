#!/usr/bin/env python3
"""Exporte les modèles STEP CAO ezCORE en maillages haute résolution pour Blender Cycles.

Usage :
    cd renders && uv run --python 3.12 --with cadquery python export_meshes.py
    cd renders && uv run --python 3.12 --with cadquery python export_meshes.py --draft

Lit directement les STEP produits par `hardware/enclosure_alt/`, `hardware/dock/` et
`hardware/fab/` (aucune duplication de géométrie), classe chaque solide par matériau
physique (`config.MATERIALS`) et écrit :
    - `renders/meshes/<part>.obj` (unités : MÈTRES, prêt pour Cycles/OptiX)
    - `renders/meshes/manifest.json` (hiérarchie, matériaux, matrice exacte du dock 24°)
"""
import argparse
import json
import os
import sys

import cadquery as cq

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
HW = os.path.join(ROOT, "hardware")
ALT_DIR = os.path.join(HW, "enclosure_alt")
DOCK_DIR = os.path.join(HW, "dock")
FAB_DIR = os.path.join(HW, "fab")
LIB_DIR = os.path.join(HW, "lib", "3dmodels")
OUT_DIR = os.path.join(HERE, "meshes")

sys.path.insert(0, HERE)
sys.path.insert(0, ALT_DIR)
sys.path.insert(0, DOCK_DIR)
import config  # noqa: E402
import gen_case_alt as ALT  # noqa: E402
import gen_dock as DOCK  # noqa: E402

SCALE = config.MM_TO_M  # 1 mm -> 0.001 m

# Repère canonique du tag : centre du galet à (0, 0, 0), face pogo vers +Z,
# face commande (bouton / LED / Chirp) vers -Z, pogo côté +Y, œillet côté (+X, -Y).
TAG_CENTER_STEP = cq.Vector(ALT.OX, ALT.OY - ALT.YC, (ALT.Z_BACK + ALT.Z_FRONT) / 2.0)
STEP_TO_CANON = cq.Location(-TAG_CENTER_STEP)
# Repère bureau du dock : Z = 0 sur le bureau, face commande face à -Y, câble vers +Y.
STEP_TO_DESK = DOCK.TAG_PLACE * DOCK.MOVE.inverse


def write_obj(shapes, path, lin_tol=0.006, ang_tol=0.06):
    """Tesselle un ou plusieurs solides CadQuery et écrit un OBJ en mètres."""
    if not isinstance(shapes, (list, tuple)):
        shapes = [shapes]
    os.makedirs(os.path.dirname(path), exist_ok=True)
    v_offset = 1
    total_verts = 0
    total_tris = 0
    with open(path, "w", encoding="utf-8") as f:
        f.write("# ezCORE high-res CAD tessellation (units: meters)\n")
        for idx, shape in enumerate(shapes):
            verts, tris = shape.tessellate(lin_tol, ang_tol)
            if not tris:
                continue
            f.write(f"g solid_{idx}\n")
            for p in verts:
                f.write(f"v {p.x * SCALE:.7f} {p.y * SCALE:.7f} {p.z * SCALE:.7f}\n")
            for a, b, c in tris:
                f.write(f"f {a + v_offset} {b + v_offset} {c + v_offset}\n")
            v_offset += len(verts)
            total_verts += len(verts)
            total_tris += len(tris)
    return total_verts, total_tris


def loc_to_matrix4x4_meters(loc):
    """Convertit un `cq.Location` (mm) en matrice 4x4 row-major pour Blender (mètres)."""
    trsf = loc.wrapped.Transformation()
    m = []
    for r in range(1, 4):
        row = [trsf.Value(r, c) for c in range(1, 4)]
        row.append(trsf.Value(r, 4) * SCALE)
        m.append(row)
    m.append([0.0, 0.0, 0.0, 1.0])
    return m


def import_solids(path, loc=None):
    solids = cq.importers.importStep(path).solids().vals()
    return [s.moved(loc) for s in solids] if loc is not None else solids


def classify_pcb_solids(solids):
    """Classe les solides de `MeshTag_PCB_noUSBC.step` par matériau et groupe d'éclaté."""
    buckets = {
        "pogo_body": [],
        "pogo_magnets": [],
        "pogo_gold": [],
        "pcb_board": [],
        "rf_shields": [],
        "lipo_cell": [],
        "lipo_kapton": [],
        "lipo_leads": [],
        "smd_dark": [],
        "smd_metal": [],
    }
    for s in solids:
        b = s.BoundingBox()
        # Coordonnées relatives au centre carte (en mm)
        rx0, rx1 = b.xmin - ALT.OX, b.xmax - ALT.OX
        ry0, ry1 = ALT.OY - b.ymax, ALT.OY - b.ymin

        in_j5 = rx0 > -10.3 and rx1 < 10.3 and ry0 > -11.8 and ry1 < -7.2 and b.zmax > 4.6
        # LiPo 702030 : située sous la carte (ry > 11, épaisseur ~7 mm)
        in_lipo = ry0 > 10.5 and b.zlen > 0.5
        if in_j5:
            if b.xlen > 15.0:
                buckets["pogo_body"].append(s)
            elif b.xlen > 2.4 and b.zlen < 3.0:
                buckets["pogo_magnets"].append(s)
            else:
                buckets["pogo_gold"].append(s)
        elif b.xlen > 30.0 and b.zlen < 1.25:
            buckets["pcb_board"].append(s)
        elif in_lipo:
            if b.zlen > 6.2 and b.xlen > 18.0:
                buckets["lipo_cell"].append(s)
            elif b.zlen > 6.2 and b.xlen <= 18.0:
                buckets["lipo_kapton"].append(s)
            elif b.ylen > 15.0 and b.xlen < 6.0 and b.zlen > 6.0:
                buckets["lipo_kapton"].append(s)
            else:
                buckets["lipo_leads"].append(s)
        elif b.zmax > 3.5 or (b.xlen > 8.5 and b.zlen > 2.0 and b.zmin > 0.9):
            buckets["rf_shields"].append(s)
        elif b.xlen < 2.2 and b.ylen < 2.2 and b.zlen < 1.0:
            buckets["smd_metal"].append(s)
        else:
            buckets["smd_dark"].append(s)
    return buckets


def build_led_geometry():
    """Crée les 2 guides d'époxy affleurants (Ø 1,2 mm) + les 2 pastilles LED émissives dessous."""
    epoxy_dots = []
    led_red, led_green = [], []
    for idx, (lx, ly) in enumerate(ALT.V5.LEDS):
        # Cylindre d'époxy affleurant la face arrière (z = Z_BACK)
        dot = cq.Solid.makeCylinder(
            ALT.DOT_D / 2.0 - 0.01,
            ALT.FACE,
            ALT.V(lx + ALT.OX, ly - ALT.OY, ALT.Z_BACK),
        )
        epoxy_dots.append(dot.moved(STEP_TO_CANON))
        # Disque émissif placé au fond du guide (simule la lumière de D1 rouge / D2 verte)
        emitter = cq.Solid.makeCylinder(
            ALT.DOT_D / 2.0 - 0.05,
            0.15,
            ALT.V(lx + ALT.OX, ly - ALT.OY, ALT.Z_BACK + ALT.FACE + 0.05),
        ).moved(STEP_TO_CANON)
        # D1 rouge à x < 0, D2 verte à x > 0 (cf. README §Disposition)
        if lx < 0:
            led_red.append(emitter)
        else:
            led_green.append(emitter)
    return epoxy_dots, led_red, led_green


def export_all(draft=False):
    os.makedirs(OUT_DIR, exist_ok=True)
    tol_shell = 0.015 if draft else 0.005
    ang_shell = 0.12 if draft else 0.045
    tol_pcb = 0.035 if draft else 0.015
    ang_pcb = 0.18 if draft else 0.09

    manifest = {
        "units": "meters",
        "draft": draft,
        # Matrice exacte pour placer le tag (repère canonique) dans le dock (repère bureau Z=0)
        "tag_canon_to_desk_matrix": loc_to_matrix4x4_meters(STEP_TO_DESK * STEP_TO_CANON.inverse),
        "parts": [],
    }

    def add_part(name, shapes, group, material, lin_tol, ang_tol, frame="tag_canon"):
        if not shapes:
            return
        rel = f"{name}.obj"
        verts, tris = write_obj(shapes, os.path.join(OUT_DIR, rel), lin_tol, ang_tol)
        manifest["parts"].append(
            {
                "name": name,
                "file": rel,
                "group": group,
                "material": material,
                "frame": frame,
                "vertices": verts,
                "triangles": tris,
            }
        )
        print(f"  {name:26s} | {material:20s} | {tris:7d} tris")

    print("=== 1/4 Coques & bouton ezCORE (repère canonique tag) ===")
    for fname, part_name, group, mat in (
        ("ezCORE_Coque_Arriere.step", "tag_shell_back", "tag_back", "pa12_satin"),
        ("ezCORE_Coque_Avant.step", "tag_shell_front", "tag_front", "pa12_satin"),
        ("ezCORE_Bouton.step", "tag_button", "tag_button", "pa12_matte"),
    ):
        solids = import_solids(os.path.join(ALT_DIR, fname), STEP_TO_CANON)
        add_part(part_name, solids, group, mat, tol_shell, ang_shell)

    epoxy_dots, led_red, led_green = build_led_geometry()
    add_part("tag_led_epoxy", epoxy_dots, "tag_back", "epoxy_clear", tol_shell, ang_shell)
    add_part("tag_led_red", led_red, "tag_pcb", "led_red", tol_shell, ang_shell)
    add_part("tag_led_green", led_green, "tag_pcb", "led_green", tol_shell, ang_shell)

    print("=== 2/4 PCB, modules RF, pogo J5 & batterie LiPo ===")
    pcb_solids = import_solids(os.path.join(FAB_DIR, "MeshTag_PCB_noUSBC.step"))
    buckets = classify_pcb_solids(pcb_solids)
    pcb_map = [
        ("tag_pogo_body", "pogo_body", "tag_pogo", "polymer_black", tol_shell, ang_shell),
        ("tag_pogo_magnets", "pogo_magnets", "tag_pogo", "nickel", tol_shell, ang_shell),
        ("tag_pogo_gold", "pogo_gold", "tag_pogo", "gold_pogo", tol_shell, ang_shell),
        ("tag_pcb_board", "pcb_board", "tag_pcb", "pcb_soldermask_black", tol_pcb, ang_pcb),
        ("tag_rf_shields", "rf_shields", "tag_pcb", "rf_shield", tol_pcb, ang_pcb),
        ("tag_smd_dark", "smd_dark", "tag_pcb", "smd_dark", tol_pcb, ang_pcb),
        ("tag_smd_metal", "smd_metal", "tag_pcb", "nickel", tol_pcb, ang_pcb),
        ("tag_lipo_cell", "lipo_cell", "tag_lipo", "lipo_pouch", tol_pcb, ang_pcb),
        ("tag_lipo_kapton", "lipo_kapton", "tag_lipo", "kapton_tape", tol_pcb, ang_pcb),
        ("tag_lipo_leads", "lipo_leads", "tag_lipo", "polymer_black", tol_pcb, ang_pcb),
    ]
    for part_name, bkey, group, mat, lt, at in pcb_map:
        moved = [s.moved(STEP_TO_CANON) for s in buckets[bkey]]
        add_part(part_name, moved, group, mat, lt, at)

    print("=== 3/4 Dock de bureau 24° (repère bureau Z=0) ===")
    dock_socle = import_solids(os.path.join(DOCK_DIR, "ezCORE_Dock_Socle.step"), STEP_TO_DESK)
    dock_fond = import_solids(os.path.join(DOCK_DIR, "ezCORE_Dock_Fond.step"), STEP_TO_DESK)
    add_part("dock_socle", dock_socle, "dock_body", "pa12_dock", tol_shell, ang_shell, frame="desk")
    add_part("dock_fond", dock_fond, "dock_bottom", "pa12_dock", tol_shell, ang_shell, frame="desk")

    # Fiche mâle pogo & embase USB-C du dock (positions calculées par gen_dock.py)
    plug_dock_loc = STEP_TO_DESK * DOCK.MOVE * DOCK.plug_location()
    plug_solids = import_solids(DOCK.PLUG_STEP, plug_dock_loc)
    plug_mats = ["polymer_black", "nickel", "nickel", "gold_pogo", "gold_pogo", "gold_pogo", "gold_pogo"]
    for mat_key in ("polymer_black", "nickel", "gold_pogo"):
        group_s = [s for s, m in zip(plug_solids, plug_mats) if m == mat_key]
        add_part(f"dock_plug_{mat_key}", group_s, "dock_hw", mat_key, tol_shell, ang_shell, frame="desk")

    _, dock_jloc_local = DOCK.dock()
    jack_desk_loc = STEP_TO_DESK * DOCK.BOARD * dock_jloc_local
    jack_solids = import_solids(DOCK.JACK_STEP, jack_desk_loc)
    jack_mats = ["polymer_black", "nickel", "polymer_black", "gold_pogo", "gold_pogo"]
    for mat_key in ("polymer_black", "nickel", "gold_pogo"):
        group_s = [s for s, m in zip(jack_solids, jack_mats) if m == mat_key]
        add_part(f"dock_jack_{mat_key}", group_s, "dock_hw", mat_key, tol_pcb, ang_pcb, frame="desk")

    cable_shell, cable_jacket = DOCK.cable(DOCK.BOARD * dock_jloc_local, DOCK.D_PORT[2])
    add_part("dock_cable_plug", [cable_shell.val().moved(STEP_TO_DESK)], "dock_cable", "nickel", tol_pcb, ang_pcb, frame="desk")
    add_part("dock_cable_jacket", [cable_jacket.val().moved(STEP_TO_DESK)], "dock_cable", "cable_jacket", tol_pcb, ang_pcb, frame="desk")

    print("=== 4/4 Adaptateur nomade (repère canonique tag) ===")
    nom_corps = import_solids(os.path.join(DOCK_DIR, "ezCORE_Nomade_Corps.step"), STEP_TO_CANON)
    nom_fond = import_solids(os.path.join(DOCK_DIR, "ezCORE_Nomade_Fond.step"), STEP_TO_CANON)
    add_part("nomade_corps", nom_corps, "nomade_body", "pa12_dock", tol_shell, ang_shell)
    add_part("nomade_fond", nom_fond, "nomade_lid", "pa12_dock", tol_shell, ang_shell)

    plug_nom_loc = STEP_TO_CANON * DOCK.MOVE * DOCK.plug_location()
    plug_nom = import_solids(DOCK.PLUG_STEP, plug_nom_loc)
    for mat_key in ("polymer_black", "nickel", "gold_pogo"):
        group_s = [s for s, m in zip(plug_nom, plug_mats) if m == mat_key]
        add_part(f"nomade_plug_{mat_key}", group_s, "nomade_hw", mat_key, tol_shell, ang_shell)

    _, nom_jloc_local = DOCK.nomade()
    jack_nom_loc = STEP_TO_CANON * DOCK.MOVE * nom_jloc_local
    jack_nom = import_solids(DOCK.JACK_STEP, jack_nom_loc)
    for mat_key in ("polymer_black", "nickel", "gold_pogo"):
        group_s = [s for s, m in zip(jack_nom, jack_mats) if m == mat_key]
        add_part(f"nomade_jack_{mat_key}", group_s, "nomade_hw", mat_key, tol_pcb, ang_pcb)

    nc_shell, nc_jacket = DOCK.cable(DOCK.MOVE * nom_jloc_local, getattr(DOCK, "N_PORT_SKIN", 0.0))
    add_part("nomade_cable_plug", [nc_shell.val().moved(STEP_TO_CANON)], "nomade_cable", "nickel", tol_pcb, ang_pcb)
    add_part("nomade_cable_jacket", [nc_jacket.val().moved(STEP_TO_CANON)], "nomade_cable", "cable_jacket", tol_pcb, ang_pcb)

    manifest_path = os.path.join(OUT_DIR, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"\nManifest écrit : {manifest_path} ({len(manifest['parts'])} sous-ensembles)")


def main():
    parser = argparse.ArgumentParser(description="Exporte les STEP ezCORE en OBJ haute définition.")
    parser.add_argument("--draft", action="store_true", help="Tessellation plus rapide pour aperçus.")
    args = parser.parse_args()
    export_all(draft=args.draft)


if __name__ == "__main__":
    main()
