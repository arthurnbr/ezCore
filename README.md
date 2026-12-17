# ezCore — porte-clés compagnon MeshCore (V5, plat)

Compagnon MeshCore autour du **Seeed XIAO nRF52840** + module LoRa **Wio-SX1262**
(EU868), batterie LiPo **702030 400 mAh** **à côté** de la carte : carte **36 × 24 mm**,
2 couches, routée, DRC 0 erreur / 0 non-connecté / parité schéma OK.
Enveloppe électronique + batterie **36 × 45 × 8,36 mm** (USB-C du XIAO dessoudé).

- **Firmware MeshCore officiel** sans modification : le brochage est celui de la
  variante `Xiao_nrf52` (kit Seeed XIAO + Wio-SX1262).
- **Pogo magnétique 4 points** horizontal en haut du dos (`J5` : VBUS / GND / D+ / D−) :
  charge + flash UF2 + série USB, sans ouvrir le boîtier. Fiche assortie sur le dock (USB-C).
- **Dos sur l'axe vertical** : pogo en haut, **LED** rouge et verte à mi-chemin,
  **bouton** au milieu, **trou porte-clés / mousqueton** dans le coin bas, opposé au pogo.
  Marche / arrêt **par le bouton** (appui long) ; l'interrupteur SW3 reste caché
  dans la boîte (tests, stockage).
  Pas de NFC (pads 21/22 du XIAO non connectés).

> Composants achetés (2026-12) : `docs/bom_sourcing.md` §7.

## Disposition

```
  face AVANT (vue de face)
  ┌─────────────────────────────── 36 ───────────────────────────────┐
  │ R1 R2  ○ ○ ○ ○ queues du pogo   U3 C1 C2                          │
  │ ┌─ Wio-SX1262 ─┐ ┌──────────── XIAO nRF52840 (tourné 90°) ──────┐ │
  │ │ U2 (IPEX)    │T│ USB (dessoudé)                  antenne BLE ►│ │ 24
  │ └──────────────┘P│                                              │ │
  │   [SW3 ▼]     C5 └──────────────────────────────────────────────┘ │
  └───────────────────────────────────────────────────────────────────┘
     1 mm
  ┌───────────────────────────────────────────────────┐ ┌──────┐
  │ PCM │      batterie 702030 : 30 × 20 × 7          │ │  ◯   │ coin libre
  └───────────────────────────────────────────────────┘ └──────┘ porte-clés
  dos, sur l'axe x = 0 : pogo J5 horizontal le long du bord haut ; D1 (rouge) et
        D2 (verte) à mi-chemin ; bouton SW1 le long du bord bas (= mi-hauteur de l'appareil) ;
        SWD TP1-4, BT1 (fils batterie)
```

| Couche (Z) | Épaisseur | Contenu |
|---|---|---|
| Composants avant | 3,27 mm | XIAO (le plus haut, sans son USB-C), Wio 2,96 |
| PCB | 1,0 mm | FR4 2 couches |
| Dos | 4,09 mm | pogo (bouton 1,9, LED 0,46) |
| **Total** | **8,36 mm** | 9,55 mm si l'USB-C du XIAO reste soudé |

La batterie (7,0 mm) est à côté, entre z = −3,09 et +3,92 : sa face arrière est
1 mm au-dessus de la face du pogo, sa face avant sous le haut du XIAO.

- **Antenne BLE du XIAO** sur le bord droit (vue de face), au-dessus d'une zone
  sans cuivre (2 faces) qui va jusqu'au bord de carte.
- **Pogo** horizontal au dos, centré en X, à 2,5 mm du bord haut. Ses queues
  traversent une bande libre au-dessus des modules.
- **Bouton** au dos, centré en X, à y = 10,0 : à 0,5 mm du milieu de la hauteur
  totale (carte + batterie).
- **LED** au dos à (∓2,5 ; 0,5), à mi-chemin entre le pogo et le bouton : le doigt
  sur le bouton ne les cache pas. Elles sont 2,9 mm sous la paroi arrière : guides
  de lumière (tubes de la coque).
- **SW3** sous le Wio, levier vers le bas, **0,5 mm à l'intérieur** du contour de
  carte : invisible et inaccessible boîte fermée. Il sert aux tests et au stockage
  long (coupe BAT−) ; en usage il reste sur ON.
- **Batterie poussée à gauche** : il reste 6 mm libres à sa droite pour le trou
  porte-clés, loin des deux antennes (LoRa en haut à gauche, BLE à droite, ≥ 25 mm).

## Boîte (enveloppe maximale)

Parois 1,2 mm (angles compris), faces avant/arrière 1,0 mm ; jeu 0,8 autour de la
carte (elle est centrée par 2 pions), 0,3 sur les faces ; pogo dans une fenêtre du dos,
face 0,3 mm en retrait (la fiche du dock s'y centre) :

| | Intérieur | Extérieur |
|---|---|---|
| Largeur | 37,6 (carte 36,0) | **40,0 mm** |
| Hauteur | 46,6 (24 + 1 + 20 = 45,0) | **49,0 mm** |
| Épaisseur | 7,96 | **9,96 mm** |

Repère : centre de la carte, vue de face, +y vers la batterie. La boîte va de
x = −20 à 20 et de y = −14 à 35.

| Élément | Position | Cote |
|---|---|---|
| Fenêtre pogo (dos) | centre (0 ; −9,5), axe à 4,5 du haut | 18,4 × 4,4, bouts R 2,2 : nez 18 × 4 du pogo, jeu 0,2 |
| LED D1 / D2 (dos) | centres (∓2,5 ; 0,5), axe à 14,5 du haut | trous Ø 1,6 au bout de tubes opaques |
| Bouton SW1 (dos) | centre (0 ; 10,0), axe à 24,0 du haut | pilule 9,0 × 4,4 (trou 9,4 × 4,8) |
| Trou porte-clés | centre (16,2 ; 31,2), à 3,8 des bords | Ø 5 traversant, concentrique à l'angle R 3,8 |

Le trou Ø 5 traverse toute l'épaisseur (10 mm) dans un fût Ø 7 fondu dans l'angle :
1,0 mm de paroi côté batterie, 1,3 mm côté angle, chanfreins 0,5 sur les deux faces.
Il prend un anneau brisé ou un mini-mousqueton (fil ≤ 4 mm).

### Boîtier 3D (`hardware/enclosure/`)

```bash
cd hardware && uv run --python 3.12 --with cadquery python enclosure/gen_case.py --check
```

Écrit `MeshTag_Coque_Arriere`, `MeshTag_Coque_Avant` et `MeshTag_Bouton` (`.step`,
`.stl`) dans le repère du STEP de la carte (ils se posent dessus dans Onshape sans
déplacement). `--check` croise chaque pièce avec chaque solide de
`fab/MeshTag_PCB_noUSBC.step` et avec les autres pièces : aucune collision.

Deux coques clipsées et un bouton, sans vis ni colle, joint au plan de la face avant
de la carte :

| z (mm, repère carte) | Plan |
|---|---|
| +5,57 | extérieur de la face avant |
| +4,57 | intérieur de la face avant (XIAO + 0,3) |
| +2,2 | haut de la lèvre du bac |
| +1,8 | haut des pions de centrage |
| +1,0 | **plan de joint** = face avant de la carte |
| 0 | face arrière de la carte |
| −2,04 | bout du poussoir du bouton (KMR2 à −1,99) |
| −3,39 | intérieur du dos (batterie + 0,3) |
| −4,09 | face du pogo |
| −4,39 | extérieur du dos = dessus du bouton (affleurant) |

- **Forme** : 40,0 × 49,0 × 9,96, angles R 3,8, congés 1,5 sur le pourtour des deux
  faces. Parois uniformes 1,2 mm, angles compris (cavité R 2,6) : la lèvre et la peau
  du couvercle font tout le tour sans interruption.
- **Tenue de la carte** :
  - **en X/Y** : 2 pions Ø 2,0 du bac traversent les trous non métallisés Ø 2,2 de la
    carte (H1 en haut à droite, H2 à gauche entre le Wio et BT1) ; le pogo dans sa
    fenêtre (jeu 0,2) complète. La carte n'a que 0,8 de jeu aux parois, sans contact.
  - **en Z** : elle est pincée entre les appuis du bac (dessous) et les piliers du
    couvercle (dessus). Bac : 2 embases de pions (Ø 3,4 et 2,8) + 4 appuis Ø 2,4
    (coins libres et centre). Couvercle : 2 piliers percés qui reçoivent le bout des
    pions + 1 pilier au coin haut gauche, et 3 cales (blindages du Wio et du XIAO,
    batterie, jeu 0,1).
  - **efforts du dock** : l'aimant tire le pogo vers l'extérieur → la carte appuie
    sur les appuis du bac ; les ressorts des pointes poussent vers l'intérieur → les
    piliers du couvercle reprennent.
- **Pogo** : la fenêtre (18,4 × 4,4) épouse le nez du J5 (18 × 4, 2 mm de long) avec
  0,2 de jeu tout autour ; sa collerette de 20 mm reste 1,4 mm sous le dos. La fiche
  du dock, de même section, s'engage dans le retrait de 0,3 et se centre sur la fenêtre.
- **Bouton pilule** (pièce séparée, même rayon que la fenêtre du pogo) : tête
  9,0 × 4,4 affleurante, bord arrondi 0,4 ; collerette intérieure 11,0 × 5,2 × 0,6
  qui l'empêche de sortir ; poussoir Ø 2,0 à 0,05 mm du KMR2. Il ne peut pas tourner
  (forme pilule) et ne bouge que de 0,05 mm à vide. À imprimer dans une autre
  couleur pour le contraste.
- **LED** : deux tubes opaques Ø 2,8 sous les LED, trou Ø 1,6 traversant (à remplir
  de résine transparente ou d'un jonc Ø 1,5).
- **Batterie** : poche avec butées à gauche et en bas (jeu 0,3), nervure côté carte
  (ouverte au droit de la collerette du bouton), fût du porte-clés à droite. Mousse
  adhésive double face au fond. Les fils vont du côté PCM (gauche) aux pastilles BT1.
- **Fermeture** : la lèvre du bac (0,55 × 1,2, côté intérieur de la paroi) entre
  dans la peau du couvercle (jeu 0,1). 4 bourrelets R 0,3 (2 par grand côté, à
  y = −1 et 22) clipsent dans des gorges R 0,35 : 0,2 mm de serrage. **Ouverture** :
  encoche 6 × 0,8 au milieu du bord bas, un ongle ou une spatule fait levier.
  Si ça ne tient pas assez : une goutte de colle cyanoacrylate sur la lèvre.
- **Impression** : PA12 MJF (JLC3DP) teinté noir de préférence (clips durables,
  finition mate). En FDM : buse 0,4, couches 0,12, coque arrière dos sur le plateau,
  couvercle face avant sur le plateau, bouton tête sur le plateau. La résine SLA
  standard casse au clipsage.
- **Montage** : souder les fils de la batterie sur BT1 ; poser le bouton dans son
  trou (collerette à l'intérieur) ; poser la carte sur les pions (pogo dans sa
  fenêtre), puis la batterie ; clipser le couvercle.

Plan coté (faces avant/arrière, coupe, tranche) : `hardware/fab/MeshTag_cotes.svg`
(`.png`). Modèles pour Onshape : `hardware/fab/MeshTag_PCB_noUSBC.step` (carte + composants
+ batterie, sans l'USB-C du XIAO) et `hardware/fab/MeshTag_PCB.step` (complet).
Repère KiCad : carte entre z = 0 (dos) et z = 1,0 (face avant).

## Marche / arrêt (firmware MeshCore officiel)

Le firmware `Xiao_nrf52_companion_radio_ble` le gère déjà
(`helpers/ui/companion-orig`, bouton `PIN_USER_BTN` = D0 = SW1) :

| Geste | Effet |
|---|---|
| Appui long 3 s | arrêt : radio en veille, nRF52 en System OFF, réveil armé sur le bouton |
| Appui (éteint) | rallumage (le réveil redémarre le firmware) |
| Double appui | envoi d'un advert |
| Appui long dans les 8 s après le démarrage | CLI de secours |

À l'arrêt, la charge continue (le BQ25101 est matériel). Le firmware officiel
n'allume pas nos LED D1/D2 : le retour visuel demande une variante maison.

## Architecture électrique

Brochage = variante MeshCore **`Xiao_nrf52`** (`Xiao_nrf52_companion_radio_ble`) :

| Signal | Broche Wio | Pad XIAO | XIAO | GPIO nRF | Net |
|---|---|---|---|---|---|
| Bouton `SW1` | — | 1 | D0 | P0.02 | BTN (pull-up interne) |
| DIO1 | 12 | 2 | D1 | P0.03 | LORA_DIO1 |
| NRST | 5 | 3 | D2 | P0.28 | LORA_RST |
| BUSY | 11 | 4 | D3 | P0.29 | LORA_BUSY |
| NSS | 6 | 5 | D4 | P0.04 | LORA_NSS |
| RF_SW (RXEN) | 1 | 6 | D5 | P0.05 | LORA_RXEN |
| LED rouge (cathode) | — | 7 | D6 | P1.11 | LED_R_K |
| LED verte (cathode) | — | 8 | D7 | P1.12 | LED_G_K |
| SCK | 4 | 9 | D8 | P1.13 | SPI_SCK |
| MISO | 2 | 10 | D9 | P1.14 | SPI_MISO |
| MOSI | 3 | 11 | D10 | P1.15 | SPI_MOSI |

- **LED actives à l'état bas** (3V3 → R 470 Ω → anode, cathode → GPIO) : éteintes
  quand le firmware officiel laisse D6/D7 au repos haut (il y déclare l'I2C).
  Les piloter demande un firmware maison ; le firmware officiel utilise les LED du XIAO.
- **U3 USBLC6-2SC6** : ESD sur D+/D−/VBUS du pogo (contacts exposés).
- **SW3** coupe la batterie **côté masse** (BAT− ↔ GND) ; sur OFF, pas de charge.
- **TP1–TP4** (dos) : RST / SWDIO / SWCLK / GND. **TP5/TP6** (avant) : D+/D−.
- **Antenne LoRa** hors carte, sur l'IPEX du Wio (FPC 868 MHz, voir `docs/`).

### Pogo et USB

- `J5` : kit AliExpress « 4Pin 2.54mm » sans oreille, THT (corps 20 × 4 × 4 mm,
  queues Ø0,70 × 1,50, aimants N/S à 13,5 mm). Broche 1 (VBUS) côté aimant N.
  Les aimants opposés n'autorisent qu'un sens : la fiche du dock se retourne bout à
  bout, sa queue côté aimant S touche la broche 1. Repérer au multimètre.
- VBUS → broche 5V du XIAO (entrée du BQ25101 + détection USB) ; hors dock, ce
  contact est mort (diode + P-MOS du XIAO).
- **USB-C du XIAO dessoudé** : le XIAO n'expose D+/D− que sur son USB-C (via
  R10/R11 33 Ω). Fil émaillé 0,1 mm : pad A6 ou B6 (D+) → `TP5`, A7 ou B7 (D−) → `TP6`.
- **Batterie** : JST-PH coupé, fils sur `BT1` (BAT+ / BAT−, au dos, coin bas gauche,
  au-dessus de la bande PCM). Charge BQ25101 50/100 mA (≤ 0,25C).

## Fabrication JLCPCB

```bash
cd hardware && python3 tools/export_jlc.py   # → fab/jlc/ (gerbers zip, BOM, CPL)
```

2 couches, 1,0 mm, pistes 0,2 (alim 0,35), isolation 0,15, vias 0,3/0,6 tentés.
JLC pose les **10 CMS** ci-dessous. **U1, U2, J5, BT1** sont soudés à la main
(pas de champ `LCSC`). Les pastilles du XIAO sous le module (SWD, batterie)
demandent une plaque chauffante ou de la pâte + air chaud.

| Réf | Valeur | LCSC | MPN | Type JLC |
|---|---|---|---|---|
| C1 | 10 µF 6,3 V X5R 0402 | C15525 | Samsung CL05A106MQ5NUNC | base |
| C2, C5 | 100 nF 16 V X7R 0402 | C1525 | Samsung CL05B104KO5NNNC | base |
| R1, R2 | 470 Ω 1 % 0402 | C25117 | UNI-ROYAL 0402WGF4700TCE | base |
| D1 | LED rouge 0402 (**au dos**) | C25503345 | XINGLIGHT XL-1005SURC | étendu |
| D2 | LED verte 0402 (**au dos**) | C965793 | XINGLIGHT XL-1005UGC | étendu |
| SW1 | bouton KMR2 2 N (**au dos**) | C72443 | C&K KMR221GLFS | étendu |
| SW3 | interrupteur coulissant 0,3 A | C221841 | C&K PCM12SMTR | étendu |
| U3 | ESD USB | C7519 | ST USBLC6-2SC6 | étendu |

SW1, D1 et D2 sont les seules pièces CMS au dos : assemblage JLC double face, ou
soudure à la main (LED 0402 : pâte + air chaud) pour rester en simple face.

## Régénérer

```bash
cd hardware && export KIPRJMOD="$PWD"
python3 tools/gen_sch.py                     # schéma (ERC 0/0)
kicad-cli sch export netlist --format kicadsexpr -o MeshTag.net MeshTag.kicad_sch
python3 tools/build_pcb.py                   # placement, contour, keep-outs, règles
bash   tools/route_pcb.sh                    # Freerouting, plans GND, DRC
kicad-cli pcb export step --subst-models --force -o fab/MeshTag_PCB.step MeshTag.kicad_pcb
uv run --python 3.12 --with cadquery python tools/gen_3d_models.py   # STEP sans fournisseur
```

Dépendances : KiCad 10 (`kicad-cli`, module `pcbnew`), Java, Freerouting 2.6
(`FREEROUTING_JAR`, défaut `~/.local/share/freerouting/freerouting.jar`).

## Arborescence

```
hardware/
├── MeshTag.kicad_pro / .kicad_sch / .kicad_pcb / .net
├── lib/MeshTag.kicad_sym, lib/MeshTag.pretty/, lib/3dmodels/   (projet autonome)
├── tools/  gen_sch.py · build_pcb.py · route_pcb.sh · export_jlc.py · gen_3d_models.py
├── fab/    jlc/ · BOM.csv · schematic.png · render_*.png · MeshTag_PCB*.step
└── enclosure/   gen_case.py → MeshTag_Coque_Arriere / _Avant (.step, .stl)
```

## Modèles 3D

| Empreinte | Modèle 3D | Source |
|---|---|---|
| `XIAO-nRF52840-SMD` | idem `.step` | STEP officiel Seeed, recalé sur les pads 19–22 (< 0,01 mm) |
| `Wio-SX1262-Module` | idem `.step` | LCSC/EasyEDA C55348741, recalé (0,03 mm) |
| `MagPogo_4P_P2.54mm_THT` | `MagPogo_4P_P2.54mm_THT.step` ; `…_Male.step` = fiche du dock | généré par `tools/gen_3d_models.py` (plan Probots PRO4977 / Motorobit LK-4PIN-1950404) |
| `Batt_WirePads_2x` (BT1) | `LiPo_702030.step`, posé à côté de la carte | généré par `tools/gen_3d_models.py` |
| — (dock, Onshape) | `USB-C_SnapIn_Panel.step` | généré (plan Jinbeili USB-20C-F-06F12L-4P) |
| `SW_Push_1P1T-SH_NO_CK_KMR2xxG`, `SW_SPDT_PCM12`, `C/R 0402`, `SOT-23-6` | idem `.step` | lib KiCad officielle |
| `LED_0402_Red_XL-1005SURC` / `…Green_XL-1005UGC` | idem `.step` | LCSC/EasyEDA C965790 / C965793 |

Les points de test et les trous de centrage H1/H2 (`LocatingHole_NPTH_2.2mm`, hors schéma) n'ont pas de modèle 3D.
