"""Direction artistique, tokens de marque et presets studio 3D — ezCORE.

Source unique de vérité pour le pipeline de rendu (`export_meshes.py` + `studio_blender.py`),
calée strictement sur `brand/BRANDING.md` et les finitions décrites dans `README.md`.
"""

# ------------------------------------------------------------------ Palette (brand/BRANDING.md)
PALETTE = {
    "carbone": "#0A0A0B",   # fond, matière de l'objet
    "graphite": "#151517",  # surfaces, cartes, dock
    "ardoise": "#2B2B2E",   # filets, gravures, bouton microbillé
    "cendre": "#8E8D89",    # texte secondaire, aluminium / nickel
    "givre": "#ECECEA",     # texte, signe
    "or_pogo": "#C9A54C",   # accent rare : contacts dorés du pogo uniquement
    "led_red": "#D93025",   # LED fonctionnelle (charge)
    "led_green": "#22C55E", # LED fonctionnelle (état)
}

# ------------------------------------------------------------------ Échelle scène
# Les STEP CadQuery sont en millimètres. En studio Cycles (OptiX), travailler en mètres
# (1 mm = 0.001 m) est indispensable pour la physique des lumières, du bevel shader
# et de la profondeur de champ (DoF).
MM_TO_M = 0.001

# ------------------------------------------------------------------ Résolutions & qualité
PRESETS = {
    "qa": {
        "res_still": (1280, 720),
        "res_seq": (960, 540),
        "samples": 32,
        "seq_frames": 90,
        "denoise": True,
    },
    "draft": {
        "res_still": (1280, 960),
        "res_seq": (1280, 720),
        "samples": 48,
        "seq_frames": 90,
        "denoise": True,
    },
    "film_fhd": {
        "res_still": (1920, 1080),
        "res_seq": (1920, 1080),
        "samples": 40,
        "seq_frames": 60,
        "denoise": True,
    },
    "web": {
        "res_still": (2400, 1800),
        "res_seq": (1920, 1080),
        "samples": 128,
        "seq_frames": 150,
        "denoise": True,
    },
    "hero_4k": {
        "res_still": (3840, 2160),
        "res_seq": (2560, 1440),
        "samples": 256,
        "seq_frames": 180,
        "denoise": True,
    },
}

# ------------------------------------------------------------------ Matériaux physiques
# Chaque clé correspond à un nom de matériau dans `studio_blender.py` et un préfixe
# dans `meshes/manifest.json`.
MATERIALS = {
    # Coques ezCORE : PA12 MJF teinté noir + lissage vapeur (noir profond satiné uniforme)
    "pa12_satin": {
        "base_hex": "#0A0A0C",
        "roughness": 0.34,
        "roughness_var": 0.015,
        "coat_weight": 0.08,
        "coat_roughness": 0.26,
        "grain_scale_mm": 0.09,   # grain PA12 très fin adouci au lissage vapeur
        "grain_bump": 0.014,
        "bevel_mm": 0.04,
    },
    # Dock & adaptateur nomade : même PA12 lissé vapeur, un demi-ton au-dessus pour lire la séparation
    "pa12_dock": {
        "base_hex": "#101013",
        "roughness": 0.37,
        "roughness_var": 0.015,
        "coat_weight": 0.06,
        "coat_roughness": 0.28,
        "grain_scale_mm": 0.09,
        "grain_bump": 0.018,
        "bevel_mm": 0.04,
    },
    # Bouton pilule : même noir Carbone que la coque, seul le grain mat microbillé différencie au toucher
    "pa12_matte": {
        "base_hex": "#0A0A0C",
        "roughness": 0.62,
        "roughness_var": 0.02,
        "coat_weight": 0.0,
        "coat_roughness": 0.5,
        "grain_scale_mm": 0.06,   # microbillage plus serré et franc
        "grain_bump": 0.045,
        "bevel_mm": 0.03,
    },
    # Contacts pogo & pastilles ENIG : le seul bijou métallique
    "gold_pogo": {
        "base_hex": "#C9A54C",
        "metallic": 1.0,
        "roughness": 0.22,
        "anisotropic": 0.35,
    },
    # Aimants néodyme Ni-Cu-Ni & coques USB-C
    "nickel": {
        "base_hex": "#A8A7A3",
        "metallic": 1.0,
        "roughness": 0.23,
    },
    # Blindages RF (Seeed XIAO nRF52840 & Wio-SX1262)
    "rf_shield": {
        "base_hex": "#8B8B8E",
        "metallic": 1.0,
        "roughness": 0.32,
        "anisotropic": 0.45,
    },
    # Époxy transparente affleurante des guides LED Ø 1,2 mm (laisse passer la LED interne)
    "epoxy_clear": {
        "base_hex": "#DCDCE0",
        "transmission": 0.94,
        "ior": 1.52,
        "roughness": 0.04,
    },
    # Boîtier plastique pogo J5 / jack USB-C / câble
    "polymer_black": {
        "base_hex": "#0E0E10",
        "roughness": 0.44,
    },
    "cable_jacket": {
        "base_hex": "#111113",
        "roughness": 0.68,
        "grain_scale_mm": 0.45,
        "grain_bump": 0.04,
    },
    # PCB interne : vernis noir mat (cohérence DA) ou vert sombre technique
    "pcb_soldermask_black": {
        "base_hex": "#0D0E10",
        "roughness": 0.38,
        "coat_weight": 0.25,
        "coat_roughness": 0.25,
    },
    "pcb_soldermask_green": {
        "base_hex": "#112419",
        "roughness": 0.36,
        "coat_weight": 0.25,
        "coat_roughness": 0.22,
    },
    # Batterie LiPo 702030 : pochette aluminium laminé + ruban Kapton PCM
    "lipo_pouch": {
        "base_hex": "#9C9DA1",
        "metallic": 0.85,
        "roughness": 0.34,
        "grain_scale_mm": 3.5,
        "grain_bump": 0.015,
    },
    "kapton_tape": {
        "base_hex": "#C88A14",
        "metallic": 0.0,
        "roughness": 0.16,
        "transmission": 0.35,
        "ior": 1.65,
    },
    # Composants CMS sombres (IC U3, boutons internes, résistances)
    "smd_dark": {
        "base_hex": "#1B1B1E",
        "roughness": 0.48,
    },
    # LED internes (éteintes par défaut, activables par shot)
    "led_red": {
        "base_hex": "#D93025",
        "emission_strength": 0.0,
    },
    "led_green": {
        "base_hex": "#22C55E",
        "emission_strength": 0.0,
    },
}

# ------------------------------------------------------------------ Plans fixes (stills)
# Coordonnées en MILLIMÈTRES dans le repère scène :
#   - Scènes "tag" : centre du galet à (0, 0, 0), face commande (+Z), face pogo (-Z), œillet vers (+X, -Y)
#   - Scènes "dock" : plan bureau à Z = 0, face commande vers l'utilisateur (-Y), câble vers (+Y)
#   - Scènes "nomade" : tag à plat face pogo vers le haut (+Z), adaptateur posé dessus
SHOTS = {
    "hero_control": {
        "scene": "tag",
        "lens_mm": 105.0,
        "use_dof": False,
        "cam_mm": (-155.0, -255.0, 195.0),
        "target_mm": (0.0, 0.0, 0.0),
        "led_green": 18.0,  # halo vert émeraude net dans l'époxy + micro-reflet sur le PA12
        "led_red": 0.0,
        "chirp_kicker": True,
        "desc": "Hero 3/4 face commande : bouton même Carbone mat, LED verte vive, Chirp sculpté, œillet.",
    },
    "hero_pogo": {
        "scene": "tag_front",
        "lens_mm": 105.0,
        "use_dof": False,
        "cam_mm": (155.0, -255.0, 195.0),
        "target_mm": (0.0, 0.0, 0.0),
        "pogo_card": True,
        "desc": "Hero 3/4 face dock : galet nu + éclat des 4 contacts Or pogo.",
    },
    "macro_pogo": {
        "scene": "tag_front",
        "lens_mm": 135.0,
        "use_dof": False,
        "cam_mm": (65.0, -105.0, 95.0),
        "target_mm": (0.0, 19.5, 4.5),
        "pogo_card": True,
        "desc": "Macro bijou net bord-à-bord sur la fenêtre pogo (0,57 mm) et les 4 contacts Or #C9A54C.",
    },
    "macro_chirp": {
        "scene": "tag",
        "lens_mm": 135.0,
        "use_dof": False,
        "cam_mm": (-75.0, -125.0, 82.0),
        "target_mm": (0.0, -5.0, 4.8),
        "led_green": 18.0,
        "chirp_kicker": True,
        "desc": "Macro rasant sur le signe Chirp embouti (0,3 mm) et le grain PA12 lissé vapeur.",
    },
    "profile_groove": {
        "scene": "tag",
        "lens_mm": 120.0,
        "use_dof": False,
        "cam_mm": (125.0, -245.0, 52.0),
        "target_mm": (2.0, -4.0, 0.0),
        "desc": "Profil rasant : galbe superellipse n=3, gorge d'ombre 0,4 mm, œillet.",
    },
    "exploded_open_source": {
        "scene": "tag_exploded",
        "lens_mm": 90.0,
        "use_dof": False,
        "cam_mm": (215.0, -275.0, 145.0),
        "target_mm": (0.0, 0.0, -2.0),
        "pcb_variant": "black",
        "desc": "Vue éclatée Open Source : coques, PCB 36x24, XIAO nRF52840, Wio-SX1262, LiPo 400 mAh.",
    },
    "dock_hero": {
        "scene": "dock",
        "lens_mm": 100.0,
        "use_dof": False,
        "cam_mm": (155.0, -335.0, 165.0),
        "target_mm": (0.0, 0.0, 26.0),
        "led_red": 16.0,    # en charge sur le dock : LED rouge charge + LED verte état
        "led_green": 14.0,
        "dock_chirp_light": True,
        "desc": "Dock de bureau 24° : tag en charge (LEDs rouge + verte), Chirp éclairé en rasant.",
    },
    "dock_slot_macro": {
        "scene": "dock_empty",
        "lens_mm": 115.0,
        "use_dof": False,
        "cam_mm": (95.0, -205.0, 165.0),
        "target_mm": (0.0, 0.0, 8.0),
        "pogo_card": True,
        "desc": "Dock vide : fente moulée sur le galet et fiche pogo mâle à pointes dorées.",
    },
    "nomade_hero": {
        "scene": "nomade",
        "lens_mm": 105.0,
        "use_dof": False,
        "cam_mm": (-165.0, -220.0, 225.0),
        "target_mm": (-4.0, 0.0, 6.0),
        "desc": "Adaptateur nomade aimanté sur la face avant du tag avec câble USB-C.",
    },
}
