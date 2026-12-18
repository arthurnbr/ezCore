# `renders/` — Studio 3D photoréaliste ezCORE (Cycles + OptiX)

Pipeline 100 % reproductible et open-source : part directement des modèles CAO STEP
(`hardware/enclosure_alt/`, `hardware/dock/`, `hardware/fab/`) pour produire :

1. **Visuels studio fixes** (hero, macro Or pogo, macro Chirp, profil gorge d'ombre, vue éclatée open-source, dock 24°, adaptateur nomade).
2. **Séquence animée scroll-scrubbing** (4 actes : face commande → face pogo → vue éclatée → refermeture) encodée en WebP/AVIF + MP4 All-Intra pour le site.
3. **Fichiers `.glb` compressés Draco** pour un inspecteur 3D interactif léger dans la section Open Source.

## Prérequis (Arch / Omarchy + RTX 2060)

```bash
sudo pacman -S blender
```

`uv`, `ffmpeg` et `magick` (ImageMagick) sont déjà disponibles sur la machine.
Cycles utilisera automatiquement **NVIDIA OptiX** sur la RTX 2060 (détection auto avec fallback CUDA → CPU).

## Workflow en 3 commandes

### 1. Exporter les STEP CAO en maillages haute résolution (mètres)

```bash
cd renders
uv run --python 3.12 --with cadquery python export_meshes.py           # haute précision (rendu final)
# ou :
uv run --python 3.12 --with cadquery python export_meshes.py --draft   # rapide pour tests
```

Génère `renders/meshes/*.obj` et `renders/meshes/manifest.json` (hiérarchie, matériaux physiques, matrice exacte du dock 24°).

### 2. Lancer les rendus Blender Cycles (OptiX)

```bash
# Test rapide + génération du fichier .blend éditable dans Blender GUI :
blender -b -P studio_blender.py -- --preset draft --shot hero_control --save-blend

# Tous les plans fixes en qualité web (2400×1800, 192 samples, AgX, denoiser OIDN) :
blender -b -P studio_blender.py -- --preset web --shot all

# Plans fixes en 4K avec fond transparent (pour compositing direct sur #0A0A0B) :
blender -b -P studio_blender.py -- --preset hero_4k --shot hero_control --transparent

# Séquence scroll-scrubbing 150 frames (1920×1080) :
blender -b -P studio_blender.py -- --preset web --sequence scroll_hero

# Export GLB Draco (Three.js / <model-viewer>) :
blender -b -P studio_blender.py -- --export-glb
```

### 3. Encoder pour le web (WebP / AVIF / MP4 All-I / WebM)

```bash
./encode_web.sh web
```

Les fichiers prêts à intégrer dans le site arrivent dans `renders/out/web/<preset>/`.

## Plans configurés (`config.py`)

| Plan | Scène | Usage site |
|---|---|---|
| `hero_control` | Face commande 3/4 + LED verte subtile | Hero / carte produit principale |
| `hero_pogo` | Face dock 3/4 + carte spéculaire Or | Section charge magnétique / étanchéité visuelle |
| `macro_pogo` | Macro 135 mm f/2.8 sur le pogo | Détail « bijou » `#C9A54C` + retrait 0,57 mm |
| `macro_chirp` | Macro rasant sur le Chirp embouti | Détail identité & grain PA12 lissé vapeur |
| `profile_groove` | Profil rasant superellipse + gorge 0,4 mm | Finition industrielle & finesse 9,96 mm |
| `exploded_open_source` | Vue éclatée complète (PCB, XIAO, Wio, LiPo) | Section Open Source / Architecture hardware |
| `dock_hero` | Tag debout à 24° sur son dock de bureau | Section accessoires / bureau |
| `dock_slot_macro` | Dock vide + pointes pogo dorées | Détail mécanique du dock |
| `nomade_hero` | Adaptateur nomade aimanté + câble USB-C | Section mobilité / flash & charge |

## Ajustement artistique interactif

Ouvre `renders/out/ezcore_studio.blend` dans Blender pour ajuster visuellement une Area Light,
un cadrage ou la rugosité du PA12 en viewport Cycles temps réel (OptiX), puis reporte les valeurs
dans `config.py` / `studio_blender.py` pour garder le pipeline 100 % reproductible.
