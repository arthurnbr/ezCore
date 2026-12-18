#!/usr/bin/env python3
"""Studio 3D photoréaliste ezCORE — Blender Cycles (OptiX RTX).

Usage (après `export_meshes.py`) :
    # Générer le fichier .blend éditable + 1 rendu de test rapide :
    blender -b -P studio_blender.py -- --preset draft --shot hero_control --save-blend

    # Tous les plans fixes en qualité web (2400x1800, 192 samples, OptiX) :
    blender -b -P studio_blender.py -- --preset web --shot all

    # Séquence scroll-scrubbing (150 frames pour le site web) :
    blender -b -P studio_blender.py -- --preset web --sequence scroll_hero

    # Export GLB optimisé (Draco) pour l'inspecteur 3D Open Source (Three.js / model-viewer) :
    blender -b -P studio_blender.py -- --export-glb

Options utiles :
    --transparent   Fond alpha transparent (compositing direct sur #0A0A0B)
    --pcb-green     Utilise le vernis vert technique au lieu du noir mat sur la vue éclatée
    --cpu           Force le rendu CPU (utile en CI sans GPU NVIDIA)
"""
import argparse
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
MESH_DIR = os.path.join(HERE, "meshes")
OUT_DIR = os.path.join(HERE, "out")
sys.path.insert(0, HERE)
import config  # noqa: E402

MM = config.MM_TO_M


# ------------------------------------------------------------------ Couleurs sRGB -> Linéaire
def hex_to_linear(hex_str):
    h = hex_str.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))

    def s2l(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (s2l(r), s2l(g), s2l(b), 1.0)


def kelvin_to_rgb(k):
    """Approximation douce de température de couleur (5000K-7000K) pour le studio."""
    t = k / 100.0
    r = 1.0 if t <= 66 else max(0.0, min(1.0, 1.292936 * ((t - 60) ** -0.133205)))
    if t <= 66:
        g = max(0.0, min(1.0, 0.390081 * math.log(t) - 0.631841))
    else:
        g = max(0.0, min(1.0, 1.129891 * ((t - 60) ** -0.075515)))
    b = 1.0 if t >= 66 else (0.0 if t <= 19 else max(0.0, min(1.0, 0.543207 * math.log(t - 10) - 1.196254)))
    return (r, g, b)


# ------------------------------------------------------------------ Moteur Cycles + OptiX + AgX
def configure_render_engine(preset_name, use_cpu=False, transparent=False):
    preset = config.PRESETS[preset_name]
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = preset["samples"]
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.015
    scene.cycles.use_denoising = preset["denoise"]
    try:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 6
    scene.cycles.transmission_bounces = 8
    scene.cycles.transparent_max_bounces = 6
    scene.cycles.sample_clamp_indirect = 8.0
    # Tiling 512px : évite tout OOM CUDA sur RTX 2060 (6 Go VRAM) en 2K/4K ou multi-shots
    scene.cycles.use_auto_tile = True
    scene.cycles.tile_size = 512
    scene.render.use_persistent_data = False

    # Configuration GPU NVIDIA OptiX (RTX 2060+)
    if not use_cpu:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        chosen = None
        for backend in ("OPTIX", "CUDA"):
            try:
                prefs.compute_device_type = backend
                prefs.get_devices()
                gpus = [d for d in prefs.devices if d.type == backend]
                if gpus:
                    for d in prefs.devices:
                        d.use = d.type == backend
                    chosen = backend
                    break
            except Exception:
                continue
        if chosen:
            scene.cycles.device = "GPU"
            print(f"[Cycles] GPU activé : {chosen}")
        else:
            scene.cycles.device = "CPU"
            print("[Cycles] Aucun GPU OptiX/CUDA détecté → fallback CPU")
    else:
        scene.cycles.device = "CPU"

    # Gestion colorimétrique AgX (indispensable pour le black-on-black + l'or)
    scene.view_settings.view_transform = "AgX"
    for look in ("AgX - Punchy", "AgX - Medium High Contrast", "None"):
        try:
            scene.view_settings.look = look
            break
        except TypeError:
            continue
    scene.view_settings.exposure = 0.0

    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    scene.render.image_settings.color_depth = "16"
    scene.render.film_transparent = transparent


# ------------------------------------------------------------------ Shaders procéduraux physiques
def build_pa12_material(name, spec):
    """Shader procédural PA12 MJF (poudre frittée teintée noir, lissée vapeur ou microbillée)."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")

    # Grain fin haute fréquence (poudre PA12)
    noise_fine = nt.nodes.new("ShaderNodeTexNoise")
    noise_fine.inputs["Scale"].default_value = 1.0 / (spec["grain_scale_mm"] * MM)
    noise_fine.inputs["Detail"].default_value = 8.0
    noise_fine.inputs["Roughness"].default_value = 0.65

    # Micro-variation haute fréquence sur la rugosité (grain fin uniforme, zéro tache)
    noise_macro = nt.nodes.new("ShaderNodeTexNoise")
    noise_macro.inputs["Scale"].default_value = 1800.0
    noise_macro.inputs["Detail"].default_value = 5.0

    rough_map = nt.nodes.new("ShaderNodeMapRange")
    r_base = spec["roughness"]
    r_var = spec["roughness_var"]
    rough_map.inputs["From Min"].default_value = 0.25
    rough_map.inputs["From Max"].default_value = 0.75
    rough_map.inputs["To Min"].default_value = max(0.05, r_base - r_var)
    rough_map.inputs["To Max"].default_value = min(0.95, r_base + r_var)

    # Micro-relief (bump)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = spec["grain_bump"]
    bump.inputs["Distance"].default_value = 0.04 * MM

    # Micro-chanfrein optique (attrape les rim lights sur chaque arête CAO)
    bevel = nt.nodes.new("ShaderNodeBevel")
    bevel.samples = 4
    bevel.inputs["Radius"].default_value = spec["bevel_mm"] * MM

    # Paramètres Principled BSDF (Blender 4/5)
    bsdf.inputs["Base Color"].default_value = hex_to_linear(spec["base_hex"])
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["IOR"].default_value = 1.53  # Nylon PA12 réel
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.48
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = spec["coat_weight"]
        bsdf.inputs["Coat Roughness"].default_value = spec["coat_roughness"]

    nt.links.new(tex_coord.outputs["Object"], noise_fine.inputs["Vector"])
    nt.links.new(tex_coord.outputs["Object"], noise_macro.inputs["Vector"])
    nt.links.new(noise_macro.outputs["Fac"], rough_map.inputs["Value"])
    nt.links.new(rough_map.outputs["Result"], bsdf.inputs["Roughness"])
    nt.links.new(noise_fine.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bevel.outputs["Normal"], bump.inputs["Normal"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_simple_material(name, spec):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    bsdf.inputs["Base Color"].default_value = hex_to_linear(spec["base_hex"])
    bsdf.inputs["Metallic"].default_value = spec.get("metallic", 0.0)
    bsdf.inputs["Roughness"].default_value = spec.get("roughness", 0.35)

    if "ior" in spec and "IOR" in bsdf.inputs:
        bsdf.inputs["IOR"].default_value = spec["ior"]
    if "transmission" in spec and "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = spec["transmission"]
    if "coat_weight" in spec and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = spec["coat_weight"]
        bsdf.inputs["Coat Roughness"].default_value = spec.get("coat_roughness", 0.2)
    if "anisotropic" in spec and "Anisotropic" in bsdf.inputs:
        bsdf.inputs["Anisotropic"].default_value = spec["anisotropic"]
    if "emission_strength" in spec and "Emission Strength" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = hex_to_linear(spec["base_hex"])
        bsdf.inputs["Emission Strength"].default_value = spec["emission_strength"]

    # Léger micro-grain sur LiPo ou câble gainé
    if "grain_scale_mm" in spec:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        ns = nt.nodes.new("ShaderNodeTexNoise")
        ns.inputs["Scale"].default_value = 1.0 / (spec["grain_scale_mm"] * MM)
        ns.inputs["Detail"].default_value = 6.0
        bp = nt.nodes.new("ShaderNodeBump")
        bp.inputs["Strength"].default_value = spec["grain_bump"]
        bp.inputs["Distance"].default_value = 0.05 * MM
        nt.links.new(tc.outputs["Object"], ns.inputs["Vector"])
        nt.links.new(ns.outputs["Fac"], bp.inputs["Height"])
        nt.links.new(bp.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def build_cable_fade_material(name, spec):
    """Gaine USB-C qui se fond progressivement dans le noir #0A0A0B à l'arrière (zéro bout coupé)."""
    mat = build_simple_material(name, spec)
    nt = mat.node_tree
    out = nt.nodes.get("Material Output")
    bsdf = nt.nodes.get("Principled BSDF")

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    # En repère bureau dock, le câble part vers +Y (de ~25 mm à ~120 mm)
    ramp = nt.nodes.new("ShaderNodeMapRange")
    ramp.clamp = True
    ramp.inputs["From Min"].default_value = 0.048
    ramp.inputs["From Max"].default_value = 0.095
    ramp.inputs["To Min"].default_value = 0.0
    ramp.inputs["To Max"].default_value = 1.0

    transp = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(tex_coord.outputs["Object"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Y"], ramp.inputs["Value"])
    nt.links.new(ramp.outputs["Result"], mix.inputs["Fac"])
    nt.links.new(bsdf.outputs["BSDF"], mix.inputs[1])
    nt.links.new(transp.outputs["BSDF"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    return mat


def create_all_materials():
    mats = {}
    for key, spec in config.MATERIALS.items():
        if key.startswith("pa12_"):
            mats[key] = build_pa12_material(key, spec)
        elif key == "cable_jacket":
            mats[key] = build_cable_fade_material(key, spec)
        else:
            mats[key] = build_simple_material(key, spec)
    return mats


# ------------------------------------------------------------------ Import maillages & hiérarchie
def clean_cad_mesh(obj, split_deg=34.0):
    """Soude les sommets dupliqués par face STEP puis applique un lissage propre + arêtes vives."""
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bm.to_mesh(mesh)
    bm.free()

    # Lissage par polygones (compatible Blender 4.1+ / 5.x)
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()

    # Préserve les arêtes vives (gorge d'ombre, gravure Chirp, fenêtre pogo) sans casser le galbe
    mod = obj.modifiers.new(name="SharpEdges", type="EDGE_SPLIT")
    mod.use_edge_angle = True
    mod.split_angle = math.radians(split_deg)
    mod.use_edge_sharp = False


def make_empty(name, parent=None):
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_size = 0.008
    bpy.context.collection.objects.link(empty)
    if parent:
        empty.parent = parent
    return empty


def load_scene_assets(mats, pcb_green=False):
    manifest_path = os.path.join(MESH_DIR, "manifest.json")
    if not os.path.exists(manifest_path):
        raise FileNotFoundError(
            f"{manifest_path} introuvable. Lance d'abord : "
            "cd renders && uv run --python 3.12 --with cadquery python export_meshes.py"
        )
    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    roots = {
        "tag": make_empty("Rig_Tag"),
        "dock": make_empty("Rig_Dock"),
        "nomade": make_empty("Rig_Nomade"),
    }
    groups = {}
    for gname, rkey in (
        ("tag_back", "tag"),
        ("tag_front", "tag"),
        ("tag_button", "tag"),
        ("tag_pcb", "tag"),
        ("tag_pogo", "tag"),
        ("tag_lipo", "tag"),
        ("dock_body", "dock"),
        ("dock_bottom", "dock"),
        ("dock_hw", "dock"),
        ("dock_cable", "dock"),
        ("nomade_body", "nomade"),
        ("nomade_lid", "nomade"),
        ("nomade_hw", "nomade"),
        ("nomade_cable", "nomade"),
    ):
        groups[gname] = make_empty(f"Grp_{gname}", parent=roots[rkey])

    for part in manifest["parts"]:
        obj_path = os.path.join(MESH_DIR, part["file"])
        bpy.ops.wm.obj_import(filepath=obj_path, forward_axis="Y", up_axis="Z")
        imported = list(bpy.context.selected_objects)
        if not imported:
            continue
        if len(imported) > 1:
            bpy.context.view_layer.objects.active = imported[0]
            bpy.ops.object.join()
            obj = bpy.context.active_object
        else:
            obj = imported[0]

        obj.name = part["name"]
        obj.parent = groups[part["group"]]
        clean_cad_mesh(obj, split_deg=34.0 if "shell" in part["name"] or "dock" in part["name"] else 40.0)

        mat_key = part["material"]
        if pcb_green and mat_key == "pcb_soldermask_black":
            mat_key = "pcb_soldermask_green"
        obj.data.materials.clear()
        obj.data.materials.append(mats[mat_key])

    return roots, groups, manifest


# ------------------------------------------------------------------ Rig Studio "Black-on-Black"
def setup_world_and_floor(transparent=False):
    scene = bpy.context.scene
    world = bpy.data.worlds.new("ezCORE_DarkStudio")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()

    # Astuce studio web seamless :
    # - Rayons caméra : exact Carbone #0A0A0B (fondu 100 % invisible dans la page web)
    # - Rayons d'éclairage : noir pur (negative fill maximal, zéro voile gris)
    out = nt.nodes.new("ShaderNodeOutputWorld")
    lp = nt.nodes.new("ShaderNodeLightPath")
    bg_lit = nt.nodes.new("ShaderNodeBackground")
    bg_lit.inputs["Color"].default_value = (0.0, 0.0, 0.0, 1.0)
    bg_lit.inputs["Strength"].default_value = 0.0

    bg_cam = nt.nodes.new("ShaderNodeBackground")
    bg_cam.inputs["Color"].default_value = hex_to_linear(config.PALETTE["carbone"])
    bg_cam.inputs["Strength"].default_value = 1.0

    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs["Fac"])
    nt.links.new(bg_lit.outputs["Background"], mix.inputs[1])
    nt.links.new(bg_cam.outputs["Background"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])

    # Sol studio noir mat à fondu radial transparent : ombre de contact douce sous l'objet,
    # bords de cadre 100 % Carbone #0A0A0B sans couture sur le site web.
    bpy.ops.mesh.primitive_plane_add(size=2.4, location=(0.0, 0.0, -0.0050))
    floor = bpy.context.active_object
    floor.name = "Studio_Floor"
    floor.is_shadow_catcher = transparent
    fmat = bpy.data.materials.new("Studio_Floor_Mat")
    fmat.use_nodes = True
    fnt = fmat.node_tree
    fnt.nodes.clear()

    fout = fnt.nodes.new("ShaderNodeOutputMaterial")
    fbsdf = fnt.nodes.new("ShaderNodeBsdfPrincipled")
    fbsdf.inputs["Base Color"].default_value = hex_to_linear("#040405")
    fbsdf.inputs["Roughness"].default_value = 0.72
    if "Specular IOR Level" in fbsdf.inputs:
        fbsdf.inputs["Specular IOR Level"].default_value = 0.12

    tc = fnt.nodes.new("ShaderNodeTexCoord")
    vlen = fnt.nodes.new("ShaderNodeVectorMath")
    vlen.operation = "LENGTH"
    framp = fnt.nodes.new("ShaderNodeMapRange")
    framp.clamp = True
    framp.interpolation_type = "SMOOTHSTEP"
    framp.inputs["From Min"].default_value = 0.055
    framp.inputs["From Max"].default_value = 0.155
    framp.inputs["To Min"].default_value = 0.0
    framp.inputs["To Max"].default_value = 1.0

    ftransp = fnt.nodes.new("ShaderNodeBsdfTransparent")
    fmix = fnt.nodes.new("ShaderNodeMixShader")
    fnt.links.new(tc.outputs["Object"], vlen.inputs[0])
    fnt.links.new(vlen.outputs["Value"], framp.inputs["Value"])
    fnt.links.new(framp.outputs["Result"], fmix.inputs["Fac"])
    fnt.links.new(fbsdf.outputs["BSDF"], fmix.inputs[1])
    fnt.links.new(ftransp.outputs["BSDF"], fmix.inputs[2])
    fnt.links.new(fmix.outputs["Shader"], fout.inputs["Surface"])
    floor.data.materials.append(fmat)
    return floor


def add_studio_area(name, loc_mm, target_mm, size_x_mm, size_y_mm, energy, kelvin, spread_deg=55.0):
    ldata = bpy.data.lights.new(name=name, type="AREA")
    ldata.shape = "RECTANGLE"
    ldata.size = size_x_mm * MM
    ldata.size_y = size_y_mm * MM
    ldata.energy = energy
    ldata.color = kelvin_to_rgb(kelvin)
    ldata.spread = math.radians(spread_deg)

    lobj = bpy.data.objects.new(name=name, object_data=ldata)
    bpy.context.collection.objects.link(lobj)
    lobj.visible_camera = False
    loc = Vector([v * MM for v in loc_mm])
    target = Vector([v * MM for v in target_mm])
    lobj.location = loc
    lobj.rotation_euler = (target - loc).to_track_quat("-Z", "Y").to_euler()
    return lobj


def setup_lighting_rig():
    """Rig 5 sources calibré black-on-black : zéro reflet plat blanc, galbes sculptés."""
    rig = make_empty("Rig_Lights")
    lights = {
        # 1. Key Strip latérale gauche (hors angle miroir du dessus) : sculpte le galbe et creuse le Chirp
        "key": add_studio_area(
            "Key_Strip_Left",
            loc_mm=(-360, -70, 145),
            target_mm=(0, 0, 4),
            size_x_mm=320,
            size_y_mm=70,
            energy=0.34,
            kelvin=5850,
            spread_deg=46.0,
        ),
        # 2. Rim Light rasante arrière-droit (basse sur l'horizon) : filet lumineux sur l'arête + gorge d'ombre
        "rim_r": add_studio_area(
            "Rim_Back_Right",
            loc_mm=(250, 290, 46),
            target_mm=(0, 0, 4),
            size_x_mm=260,
            size_y_mm=28,
            energy=0.52,
            kelvin=6550,
            spread_deg=32.0,
        ),
        # 3. Rim secondaire gauche : ferme le volume côté ombre sans délaver les noirs
        "rim_l": add_studio_area(
            "Rim_Back_Left",
            loc_mm=(-290, 210, 52),
            target_mm=(0, 0, 2),
            size_x_mm=200,
            size_y_mm=32,
            energy=0.22,
            kelvin=6300,
            spread_deg=36.0,
        ),
        # 4. Soft overhead très discret : sépare la rugosité du bouton mat de la coque satinée
        "top": add_studio_area(
            "Top_Fill_Subtle",
            loc_mm=(-40, -140, 380),
            target_mm=(0, 0, 0),
            size_x_mm=220,
            size_y_mm=220,
            energy=0.055,
            kelvin=6000,
            spread_deg=68.0,
        ),
        # 5. Carte spéculaire chaude dédiée aux 4 contacts Or pogo (faible énergie : l'or métallique
        # réfléchit ~85 %, le PA12 noir ~4 % → l'or s'allume sans blanchir la coque)
        "pogo_card": add_studio_area(
            "Pogo_Gold_Accent",
            loc_mm=(-140, 230, 155),
            target_mm=(0, 19.5, 5),
            size_x_mm=70,
            size_y_mm=30,
            energy=0.020,
            kelvin=4500,
            spread_deg=22.0,
        ),
        # 6. Rasant dédié au logo Chirp sur le tag à plat (accroche le bord de la gravure 0,3 mm)
        "chirp_kicker": add_studio_area(
            "Chirp_Raking_Key",
            loc_mm=(220, -140, 58),
            target_mm=(0, -5, 5),
            size_x_mm=140,
            size_y_mm=32,
            energy=0.22,
            kelvin=5600,
            spread_deg=30.0,
        ),
        # 7. Rasant dédié au logo Chirp + face commande sur le dock incliné à 24°
        "dock_chirp": add_studio_area(
            "Dock_Chirp_Key",
            loc_mm=(-275, -185, 135),
            target_mm=(0, 0, 30),
            size_x_mm=190,
            size_y_mm=55,
            energy=0.18,
            kelvin=5700,
            spread_deg=36.0,
        ),
    }
    for obj in lights.values():
        obj.parent = rig
    lights["pogo_card"].hide_render = True
    lights["chirp_kicker"].hide_render = True
    lights["dock_chirp"].hide_render = True
    return rig, lights


def setup_camera():
    cdata = bpy.data.cameras.new("ezCORE_Cam")
    cdata.sensor_width = 36.0
    cdata.clip_start = 0.002
    cdata.clip_end = 10.0
    cam = bpy.data.objects.new("ezCORE_Cam", cdata)
    bpy.context.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    return cam


def aim_camera(cam, cam_mm, target_mm, lens_mm=105.0, fstop=8.0, use_dof=False):
    loc = Vector([v * MM for v in cam_mm])
    target = Vector([v * MM for v in target_mm])
    cam.location = loc
    cam.rotation_euler = (target - loc).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens_mm
    cam.data.dof.use_dof = use_dof
    if use_dof:
        cam.data.dof.focus_distance = (target - loc).length
        cam.data.dof.aperture_fstop = fstop


# ------------------------------------------------------------------ États de scène
def set_collection_visibility(root, visible):
    root.hide_render = not visible
    root.hide_viewport = not visible
    for child in root.children_recursive:
        child.hide_render = not visible
        child.hide_viewport = not visible


def reset_exploded(groups):
    for g in ("tag_back", "tag_front", "tag_button", "tag_pcb", "tag_pogo", "tag_lipo"):
        groups[g].location = (0.0, 0.0, 0.0)


def apply_exploded(groups, factor=1.0):
    """Écarte les sous-ensembles le long de Z (facteur 0.0 = fermé, 1.0 = éclaté complet)."""
    groups["tag_front"].location = (0.0, 0.0, 22.0 * MM * factor)
    groups["tag_pogo"].location = (0.0, 0.0, 5.5 * MM * factor)
    groups["tag_pcb"].location = (0.0, 0.0, 1.0 * MM * factor)
    groups["tag_lipo"].location = (0.0, 0.0, -3.5 * MM * factor)
    groups["tag_back"].location = (0.0, 0.0, -18.0 * MM * factor)
    groups["tag_button"].location = (0.0, 0.0, -28.0 * MM * factor)


def set_led_emission(mats, red=0.0, green=0.0):
    for key, val in (("led_red", red), ("led_green", green)):
        bsdf = mats[key].node_tree.nodes.get("Principled BSDF")
        if bsdf and "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Base Color"].default_value = (
                hex_to_linear(config.MATERIALS[key]["base_hex"]) if val > 0 else hex_to_linear("#0B0B0D")
            )
            bsdf.inputs["Emission Strength"].default_value = val


def configure_shot_state(shot_spec, roots, groups, mats, lights, floor, manifest):
    reset_exploded(groups)
    roots["tag"].matrix_world = Matrix.Identity(4)
    roots["dock"].matrix_world = Matrix.Identity(4)
    roots["nomade"].matrix_world = Matrix.Identity(4)

    set_led_emission(mats, red=shot_spec.get("led_red", 0.0), green=shot_spec.get("led_green", 0.0))
    lights["pogo_card"].hide_render = not shot_spec.get("pogo_card", False)
    lights["chirp_kicker"].hide_render = not shot_spec.get("chirp_kicker", False)
    lights["dock_chirp"].hide_render = not shot_spec.get("dock_chirp_light", False)

    mode = shot_spec["scene"]
    if mode == "tag":
        # Face commande vers le haut (+Z), Chirp lisible gauche -> droite, œillet en haut
        set_collection_visibility(roots["tag"], True)
        set_collection_visibility(roots["dock"], False)
        set_collection_visibility(roots["nomade"], False)
        roots["tag"].rotation_euler = Euler((math.pi, 0.0, 0.0), "XYZ")
        floor.location.z = -5.1 * MM
    elif mode == "tag_front":
        # Face dock / pogo vers le haut (+Z)
        set_collection_visibility(roots["tag"], True)
        set_collection_visibility(roots["dock"], False)
        set_collection_visibility(roots["nomade"], False)
        floor.location.z = -5.4 * MM
    elif mode == "tag_exploded":
        set_collection_visibility(roots["tag"], True)
        set_collection_visibility(roots["dock"], False)
        set_collection_visibility(roots["nomade"], False)
        apply_exploded(groups, factor=1.0)
        floor.location.z = -42.0 * MM
    elif mode == "dock":
        set_collection_visibility(roots["tag"], True)
        set_collection_visibility(roots["dock"], True)
        set_collection_visibility(roots["nomade"], False)
        roots["tag"].matrix_world = Matrix(manifest["tag_canon_to_desk_matrix"])
        floor.location.z = -0.2 * MM
    elif mode == "dock_empty":
        set_collection_visibility(roots["tag"], False)
        set_collection_visibility(roots["dock"], True)
        set_collection_visibility(roots["nomade"], False)
        floor.location.z = -0.2 * MM
    elif mode == "nomade":
        set_collection_visibility(roots["tag"], True)
        set_collection_visibility(roots["dock"], False)
        set_collection_visibility(roots["nomade"], True)
        floor.location.z = -5.4 * MM


# ------------------------------------------------------------------ Séquences d'animation web
def _smooth_all_fcurves(objs):
    for obj in objs:
        if obj and obj.animation_data and obj.animation_data.action:
            action = obj.animation_data.action
            fcurves = getattr(action, "fcurves", None)
            if fcurves is None and hasattr(action, "layers"):
                # Blender 5.x slotted actions
                for layer in action.layers:
                    for strip in layer.strips:
                        for bag in getattr(strip, "channelbags", []):
                            for fc in bag.fcurves:
                                for kp in fc.keyframe_points:
                                    kp.interpolation = "BEZIER"
                                    kp.handle_left_type = "AUTO_CLAMPED"
                                    kp.handle_right_type = "AUTO_CLAMPED"
                continue
            for fc in fcurves or []:
                for kp in fc.keyframe_points:
                    kp.interpolation = "BEZIER"
                    kp.handle_left_type = "AUTO_CLAMPED"
                    kp.handle_right_type = "AUTO_CLAMPED"


def _key_led(mats, frame, red=0.0, green=0.0):
    for key, val in (("led_red", red), ("led_green", green)):
        bsdf = mats[key].node_tree.nodes.get("Principled BSDF")
        if bsdf and "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Base Color"].default_value = hex_to_linear(config.MATERIALS[key]["base_hex"])
            bsdf.inputs["Emission Strength"].default_value = val
            bsdf.inputs["Emission Strength"].keyframe_insert(data_path="default_value", frame=frame)


def _key_light_energy(light_obj, frame, energy):
    light_obj.hide_render = False
    light_obj.data.energy = energy
    light_obj.data.keyframe_insert(data_path="energy", frame=frame)


def build_scroll_hero_animation(roots, groups, mats, lights, floor, cam, total_frames):
    """Animation phare scroll-scrubbing (4 actes, apesanteur sans couture sur #0A0A0B).

    Acte 1 (0–25 %)  : Face commande — balayage lumineux sur le Chirp, bouton mat, LED verte.
    Acte 2 (25–48 %) : Retournement 180° — face dock nue + éclat chaud sur les 4 contacts Or.
    Acte 3 (48–80 %) : Vue éclatée Open Source — couches PCB/XIAO/Wio/LiPo/coques sans fils parasites.
    Acte 4 (80–100 %): Refermeture magnétique propre → pose hero finale.
    """
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = total_frames
    set_collection_visibility(roots["tag"], True)
    set_collection_visibility(roots["dock"], False)
    set_collection_visibility(roots["nomade"], False)
    # Apesanteur pure : sol masqué → bords 100 % Carbone #0A0A0B, zéro coupure au retournement
    floor.hide_render = True
    floor.hide_viewport = True

    tag = roots["tag"]
    f1 = 1
    f2 = max(2, int(total_frames * 0.24))   # fin acte 1 : face commande
    f3 = max(3, int(total_frames * 0.46))   # fin acte 2 : face pogo (or)
    f4 = max(4, int(total_frames * 0.56))   # début ouverture éclaté
    f5 = max(5, int(total_frames * 0.76))   # apogée éclaté Open Source
    f6 = total_frames                       # refermé hero 3/4

    def key_tag(frame, rot_deg, explode, loc_mm=(0.0, 0.0, 0.0)):
        tag.location = tuple(v * MM for v in loc_mm)
        tag.keyframe_insert(data_path="location", frame=frame)
        tag.rotation_euler = Euler([math.radians(a) for a in rot_deg], "XYZ")
        tag.keyframe_insert(data_path="rotation_euler", frame=frame)
        apply_exploded(groups, factor=explode)
        for g in ("tag_back", "tag_front", "tag_button", "tag_pcb", "tag_pogo", "tag_lipo"):
            groups[g].keyframe_insert(data_path="location", frame=frame)

    # Acte 1 : face commande inclinée FACE caméra (rx=232° → normale vers -Y/+Z, Chirp gauche→droite, œillet en haut)
    key_tag(f1, (232.0, 0.0, -16.0), 0.0)
    key_tag(f2, (224.0, 0.0, 14.0), 0.0)
    # Acte 2 : retournement fluide sur la face pogo (rx=56° → face pogo inclinée vers caméra, contacts Or #C9A54C)
    key_tag(f3, (56.0, 0.0, 16.0), 0.0)
    # Acte 3 : ouverture progressive en couches (3/4 calme pour lire XIAO, Wio, LiPo + Kapton)
    key_tag(f4, (36.0, 0.0, -12.0), 0.45)
    key_tag(f5, (28.0, 0.0, -32.0), 1.0, loc_mm=(0.0, 0.0, -2.0))
    # Acte 4 : refermeture magnétique et retour calme face commande
    key_tag(f6, (232.0, 0.0, -16.0), 0.0)

    # Gestion propre de la visibilité interne (cachée quand le tag est fermé, zéro fil visible ;
    # on garde les pastilles LED visibles pour que le point vert éclaire le guide époxy fermé)
    for g in ("tag_pcb", "tag_lipo"):
        for child in groups[g].children_recursive:
            if child.name.startswith("tag_led_"):
                continue
            for fr, hide in ((f1, True), (f3, True), (f3 + 1, False), (f6 - 2, False), (f6, True)):
                child.hide_render = hide
                child.keyframe_insert(data_path="hide_render", frame=fr)

    # Respiration LED verte sur face commande, éteinte pendant l'éclaté
    _key_led(mats, f1, red=0.0, green=22.0)
    _key_led(mats, f2, red=0.0, green=28.0)
    _key_led(mats, f3, red=0.0, green=0.0)
    _key_led(mats, f5, red=0.0, green=0.0)
    _key_led(mats, f6, red=0.0, green=22.0)

    # Repositionne pogo_card côté avant-haut pour faire briller les 4 contacts Or sur la face inclinée à 56°
    pogo_loc = Vector((-90.0 * MM, -225.0 * MM, 205.0 * MM))
    lights["pogo_card"].location = pogo_loc
    lights["pogo_card"].rotation_euler = (Vector((0.0, 0.0, 0.0)) - pogo_loc).to_track_quat("-Z", "Y").to_euler()

    # Relais lumineux : Chirp kicker sur acte 1 & 4, carte Or pogo sur acte 2
    _key_light_energy(lights["chirp_kicker"], f1, 0.22)
    _key_light_energy(lights["chirp_kicker"], f2, 0.26)
    _key_light_energy(lights["chirp_kicker"], f3, 0.0)
    _key_light_energy(lights["chirp_kicker"], f5, 0.06)
    _key_light_energy(lights["chirp_kicker"], f6, 0.22)

    _key_light_energy(lights["pogo_card"], f1, 0.0)
    _key_light_energy(lights["pogo_card"], f2, 0.0)
    _key_light_energy(lights["pogo_card"], f3, 0.14)
    _key_light_energy(lights["pogo_card"], f5, 0.04)
    _key_light_energy(lights["pogo_card"], f6, 0.0)

    # Caméra téléobjectif très calme (recule proprement sur l'éclaté pour garder une belle marge)
    aim_camera(cam, (-15.0, -260.0, 88.0), (0.0, 0.0, 0.0), lens_mm=95.0, use_dof=False)
    cam.keyframe_insert(data_path="location", frame=f1)
    cam.keyframe_insert(data_path="rotation_euler", frame=f1)

    aim_camera(cam, (22.0, -265.0, 92.0), (0.0, 0.0, 0.0), lens_mm=95.0, use_dof=False)
    cam.keyframe_insert(data_path="location", frame=f3)
    cam.keyframe_insert(data_path="rotation_euler", frame=f3)

    aim_camera(cam, (125.0, -375.0, 152.0), (0.0, 0.0, -1.0), lens_mm=90.0, use_dof=False)
    cam.keyframe_insert(data_path="location", frame=f5)
    cam.keyframe_insert(data_path="rotation_euler", frame=f5)

    aim_camera(cam, (-15.0, -260.0, 88.0), (0.0, 0.0, 0.0), lens_mm=95.0, use_dof=False)
    cam.keyframe_insert(data_path="location", frame=f6)
    cam.keyframe_insert(data_path="rotation_euler", frame=f6)

    _smooth_all_fcurves([tag, cam, *groups.values(), lights["chirp_kicker"].data, lights["pogo_card"].data])


def build_hero_loop_animation(roots, groups, mats, lights, floor, cam, total_frames):
    """Boucle infinie 100 % seamless (lévitation calme, respiration LED verte, reflet sur Chirp)."""
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = total_frames
    set_collection_visibility(roots["tag"], True)
    set_collection_visibility(roots["dock"], False)
    set_collection_visibility(roots["nomade"], False)
    floor.hide_render = True
    floor.hide_viewport = True

    tag = roots["tag"]
    reset_exploded(groups)
    lights["chirp_kicker"].hide_render = False
    lights["pogo_card"].hide_render = True

    for i in range(total_frames + 1):
        frame = 1 + i
        phase = 2.0 * math.pi * (i / total_frames)
        rx = 230.0 + 6.0 * math.sin(phase)
        ry = 4.0 * math.sin(phase * 2.0)
        rz = -10.0 + 12.0 * math.cos(phase)
        dz = 1.8 * math.sin(phase)
        tag.location = (0.0, 0.0, dz * MM)
        tag.rotation_euler = Euler([math.radians(rx), math.radians(ry), math.radians(rz)], "XYZ")
        tag.keyframe_insert(data_path="location", frame=frame)
        tag.keyframe_insert(data_path="rotation_euler", frame=frame)
        _key_led(mats, frame, red=0.0, green=14.0 + 8.0 * (0.5 + 0.5 * math.sin(phase)))

    aim_camera(cam, (-28.0, -240.0, 92.0), (0.0, 0.0, 0.0), lens_mm=100.0, use_dof=False)


def build_dock_drop_animation(roots, groups, mats, lights, floor, cam, manifest, total_frames):
    """Le tag descend le long de l'axe 24° dans le dock → clic magnétique → LEDs charge/état s'allument."""
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = total_frames
    set_collection_visibility(roots["tag"], True)
    set_collection_visibility(roots["dock"], True)
    set_collection_visibility(roots["nomade"], False)
    reset_exploded(groups)

    floor.hide_render = False
    floor.hide_viewport = False
    floor.location.z = -0.2 * MM
    lights["dock_chirp"].hide_render = False
    lights["pogo_card"].hide_render = True

    m_seated = Matrix(manifest["tag_canon_to_desk_matrix"])
    # Vecteur d'insertion le long du plan incliné à 24° (retrait de 34 mm vers le haut/arrière)
    tilt_rad = math.radians(24.0)
    insert_vec = Vector((0.0, math.sin(tilt_rad), math.cos(tilt_rad))) * (34.0 * MM)
    m_hover = Matrix.Translation(insert_vec) @ m_seated

    tag = roots["tag"]
    f1 = 1
    f_click = int(total_frames * 0.55)
    f_lit = min(total_frames, f_click + 10)
    f_end = total_frames

    def key_mat(frame, mat):
        loc, rot, _ = mat.decompose()
        tag.location = loc
        tag.rotation_euler = rot.to_euler("XYZ")
        tag.keyframe_insert(data_path="location", frame=frame)
        tag.keyframe_insert(data_path="rotation_euler", frame=frame)

    key_mat(f1, m_hover)
    key_mat(f_click, m_seated)
    key_mat(f_end, m_seated)

    # LEDs éteintes en approche → s'allument en fondu au clic magnétique sur les broches pogo !
    _key_led(mats, f1, red=0.0, green=0.0)
    _key_led(mats, f_click, red=0.0, green=0.0)
    _key_led(mats, f_lit, red=24.0, green=22.0)
    _key_led(mats, f_end, red=24.0, green=22.0)

    aim_camera(cam, (155.0, -380.0, 178.0), (0.0, 0.0, 32.0), lens_mm=95.0, use_dof=False)
    cam.keyframe_insert(data_path="location", frame=f1)
    cam.keyframe_insert(data_path="rotation_euler", frame=f1)
    aim_camera(cam, (165.0, -350.0, 165.0), (0.0, 0.0, 26.0), lens_mm=95.0, use_dof=False)
    cam.keyframe_insert(data_path="location", frame=f_end)
    cam.keyframe_insert(data_path="rotation_euler", frame=f_end)

    _smooth_all_fcurves([tag, cam])


# ------------------------------------------------------------------ Export GLB web (Draco)
def export_web_glbs(roots, groups, manifest):
    glb_dir = os.path.join(OUT_DIR, "glb")
    os.makedirs(glb_dir, exist_ok=True)

    for name, visible_roots, tag_in_dock in (
        ("ezcore_tag.glb", ("tag",), False),
        ("ezcore_dock.glb", ("tag", "dock"), True),
        ("ezcore_nomade.glb", ("tag", "nomade"), False),
    ):
        reset_exploded(groups)
        roots["tag"].matrix_world = (
            Matrix(manifest["tag_canon_to_desk_matrix"]) if tag_in_dock else Matrix.Identity(4)
        )
        bpy.ops.object.select_all(action="DESELECT")
        for rkey in visible_roots:
            roots[rkey].select_set(True)
            for child in roots[rkey].children_recursive:
                child.select_set(True)

        out_path = os.path.join(glb_dir, name)
        bpy.ops.export_scene.gltf(
            filepath=out_path,
            export_format="GLB",
            use_selection=True,
            export_apply=True,
            export_draco_mesh_compression_enable=True,
            export_draco_mesh_compression_level=6,
        )
        print(f"[GLB] Écrit : {out_path}")


# ------------------------------------------------------------------ Entrée CLI
def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser(description="Studio Cycles ezCORE")
    p.add_argument("--preset", choices=list(config.PRESETS), default="draft")
    p.add_argument("--shot", default=None, help="Nom d'un plan (`config.SHOTS`) ou `all`")
    p.add_argument("--sequence", choices=["scroll_hero", "hero_loop", "dock_drop"], default=None)
    p.add_argument("--frames", default=None, help="Liste de frames clés pour QA (ex: 1,22,42,68,90)")
    p.add_argument("--export-glb", action="store_true")
    p.add_argument("--save-blend", action="store_true")
    p.add_argument("--transparent", action="store_true")
    p.add_argument("--pcb-green", action="store_true")
    p.add_argument("--cpu", action="store_true")
    return p.parse_args(argv)


def main():
    args = parse_args()
    os.makedirs(OUT_DIR, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    configure_render_engine(args.preset, use_cpu=args.cpu, transparent=args.transparent)
    mats = create_all_materials()
    roots, groups, manifest = load_scene_assets(mats, pcb_green=args.pcb_green)
    floor = setup_world_and_floor(transparent=args.transparent)
    _, lights = setup_lighting_rig()
    cam = setup_camera()

    preset = config.PRESETS[args.preset]
    scene = bpy.context.scene

    if args.save_blend:
        configure_shot_state(config.SHOTS["hero_control"], roots, groups, mats, lights, floor, manifest)
        aim_camera(
            cam,
            config.SHOTS["hero_control"]["cam_mm"],
            config.SHOTS["hero_control"]["target_mm"],
            config.SHOTS["hero_control"]["lens_mm"],
            config.SHOTS["hero_control"].get("fstop", 8.0),
            config.SHOTS["hero_control"].get("use_dof", False),
        )
        blend_path = os.path.join(OUT_DIR, "ezcore_studio.blend")
        bpy.ops.wm.save_as_mainfile(filepath=blend_path)
        print(f"[Blend] Scène éditable enregistrée : {blend_path}")

    if args.export_glb:
        export_web_glbs(roots, groups, manifest)

    if args.shot:
        shot_names = list(config.SHOTS) if args.shot == "all" else [s.strip() for s in args.shot.split(",") if s.strip()]
        still_dir = os.path.join(OUT_DIR, "stills", args.preset)
        os.makedirs(still_dir, exist_ok=True)
        scene.render.resolution_x, scene.render.resolution_y = preset["res_still"]
        for sname in shot_names:
            if sname not in config.SHOTS:
                raise ValueError(f"Plan inconnu : {sname}. Disponibles : {list(config.SHOTS)}")
            spec = config.SHOTS[sname]
            configure_shot_state(spec, roots, groups, mats, lights, floor, manifest)
            aim_camera(
                cam,
                spec["cam_mm"],
                spec["target_mm"],
                spec["lens_mm"],
                spec.get("fstop", 8.0),
                spec.get("use_dof", False),
            )
            scene.render.filepath = os.path.join(still_dir, f"{sname}.png")
            print(f"[Render] {sname} ({preset['res_still'][0]}x{preset['res_still'][1]}, {preset['samples']} smp)")
            bpy.ops.render.render(write_still=True)

    if args.sequence:
        seq_dir = os.path.join(OUT_DIR, f"seq_{args.sequence}", args.preset)
        os.makedirs(seq_dir, exist_ok=True)
        scene.render.resolution_x, scene.render.resolution_y = preset["res_seq"]
        if args.sequence == "scroll_hero":
            build_scroll_hero_animation(roots, groups, mats, lights, floor, cam, preset["seq_frames"])
        elif args.sequence == "hero_loop":
            build_hero_loop_animation(roots, groups, mats, lights, floor, cam, preset["seq_frames"])
        elif args.sequence == "dock_drop":
            build_dock_drop_animation(roots, groups, mats, lights, floor, cam, manifest, preset["seq_frames"])

        if args.frames:
            frame_list = [int(x.strip()) for x in args.frames.split(",") if x.strip()]
            print(f"[QA] {args.sequence} keyframes {frame_list} → {seq_dir}")
            for fr in frame_list:
                scene.frame_set(fr)
                scene.render.filepath = os.path.join(seq_dir, f"frame_{fr:04d}.png")
                bpy.ops.render.render(write_still=True)
        else:
            scene.render.filepath = os.path.join(seq_dir, "frame_")
            print(f"[Sequence] {args.sequence} ({preset['seq_frames']} frames → {seq_dir})")
            bpy.ops.render.render(animation=True)


if __name__ == "__main__":
    main()
