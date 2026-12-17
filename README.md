# ezCore — porte-clés compagnon MeshCore (V5, plat)

Compagnon MeshCore autour du **Seeed XIAO nRF52840** + module LoRa **Wio-SX1262**
(EU868), batterie LiPo **702030 400 mAh** **à côté** de la carte : carte **36 × 24 mm**,
2 couches, routée, DRC complète (erreurs + avertissements) **0** / 0 non-connecté /
parité schéma OK. Prête à commander : voir [Fabrication JLCPCB](#fabrication-jlcpcb).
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

> **Point ouvert : l'antenne LoRa.** Le Wio la prend sur son IPEX (hors carte) ; la
> boîte actuelle n'a aucun volume sans métal pour une FPC 868 MHz ni pour son câble.
> La carte n'en dépend pas (IPEX), la boîte devra changer (baie antenne ou antenne
> ressort) avant d'être imprimée en série.

## Disposition

```
  face AVANT (vue de face)
  ┌─────────────────────────────── 36 ───────────────────────────────┐
  │ R1 R2  □ ○ ○ ○ queues du pogo   U3 C1 C2                          │
  │ ┌─ Wio-SX1262 ─┐ ┌──────────── XIAO nRF52840 (tourné 90°) ──────┐ │
  │ │ U2 (IPEX)    │T│ USB (dessoudé)                  antenne BLE ►│ │ 24
  │ └──────────────┘P│                                              │ │
  │   [SW3 ▼]  C5 C6 └──────────────────────────────────────────────┘ │
  └───────────────────────────────────────────────────────────────────┘
     1 mm
  ┌───────────────────────────────────────────────────┐ ┌──────┐
  │ PCM │      batterie 702030 : 30 × 20 × 7          │ │  ◯   │ coin libre
  └───────────────────────────────────────────────────┘ └──────┘ porte-clés
  dos, sur l'axe x = 0 : pogo J5 horizontal le long du bord haut ; D1 (rouge) et
        D2 (verte) à mi-chemin ; bouton SW1 le long du bord bas (= mi-hauteur de l'appareil) ;
        points de test V R D C G (TP7 3V3, TP1 RST, TP2 SWDIO, TP3 SWCLK, TP4 GND),
        BT1 (fils batterie, « + » = pastille carrée), pastilles 19/20 du XIAO traversantes
```

| Couche (Z) | Épaisseur | Contenu |
|---|---|---|
| Composants avant | 3,27 mm | XIAO (le plus haut, sans son USB-C), Wio 2,96 |
| PCB | 1,0 mm | FR4 2 couches |
| Dos | 4,09 mm | pogo (bouton 1,99, LED 0,54) |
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
  sur le bouton ne les cache pas. Elles sont 2,85 mm sous la paroi arrière : guides
  de lumière (tubes de la coque).
- **SW3** sous le Wio, levier vers le bas, **0,5 mm à l'intérieur** du contour de
  carte : invisible et inaccessible boîte fermée. Il sert aux tests et au stockage
  long (coupe BAT−) ; en usage il reste sur ON.
- **Batterie à 0,4 mm du bord gauche de la carte** (son angle dégage de 0,3 l'angle
  R 2,6 de la cavité) : il reste 5,6 mm libres à sa droite pour le trou porte-clés,
  loin des deux antennes (LoRa en haut à gauche, BLE à droite, ≥ 25 mm).
- **Trous de centrage** H1 (15,9 ; −9,9) et H2 (−15,9 ; 7,6), NPTH Ø 2,2 : 1,0 mm de
  FR4 jusqu'aux bords.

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
| Fenêtre pogo (dos) | centre (0 ; −9,5), axe à 4,5 du haut | 18,8 × 4,8, bouts R 2,4 : nez 18 × 4 du pogo, jeu 0,4 |
| LED D1 / D2 (dos) | centres (∓2,5 ; 0,5), axe à 14,5 du haut | trous Ø 1,8 au bout de tubes opaques |
| Bouton SW1 (dos) | centre (0 ; 10,0), axe à 24,0 du haut | pilule 9,0 × 4,4, dépasse de 0,3 (trou 9,6 × 5,0) |
| Trou porte-clés | centre (16,2 ; 31,2), à 3,8 des bords | Ø 5 traversant, concentrique à l'angle R 3,8 |

Le trou Ø 5 traverse toute l'épaisseur (10 mm) dans un fût Ø 7 fondu dans l'angle :
1,0 mm de paroi côté batterie, 1,3 mm côté angle, chanfreins 0,5 sur les deux faces.
Il prend un anneau brisé ou un mini-mousqueton (fil ≤ 4 mm).

### Boîtier 3D (`hardware/enclosure/`)

```bash
cd hardware && uv run --python 3.12 --with cadquery python enclosure/gen_case.py --check
```

Écrit `MeshTag_Coque_Arriere`, `MeshTag_Coque_Avant` et trois boutons
`MeshTag_Bouton`, `_court`, `_long` (`.step`, `.stl`) dans le repère du STEP de la
carte (ils se posent dessus dans Onshape sans déplacement). `--check` croise chaque
coque et le bouton nominal avec chaque solide de `fab/MeshTag_PCB_noUSBC.step` et
entre eux : aucune collision. Il ne mesure pas les jeux et ne connaît ni l'antenne
LoRa, ni les fils, ni l'adhésif.

```bash
cd hardware/enclosure && uv run --python 3.12 --with cadquery --with matplotlib \
    --with pyvista python gen_figures.py   # plan coté, coupes, rendus
```

Deux coques clipsées et un bouton, sans vis ni colle, joint au plan de la face avant
de la carte :

| z (mm, repère carte) | Plan |
|---|---|
| +5,57 | extérieur de la face avant |
| +4,57 | intérieur de la face avant (XIAO + 0,3) |
| +2,2 | haut de la lèvre du bac |
| +1,0 | **plan de joint** = face avant de la carte |
| +0,9 | bout des pions de centrage (dans la carte) |
| 0 | face arrière de la carte |
| −2,04 | bout du poussoir du bouton nominal (KMR2 à −1,99) |
| −3,39 | intérieur du dos (batterie + 0,3) |
| −4,09 | face du pogo |
| −4,39 | extérieur du dos |
| −4,69 | tête du bouton (dépasse de 0,3) |

- **Forme** : 40,0 × 49,0 × 9,96, angles R 3,8, congés 1,5 sur le pourtour des deux
  faces. Parois uniformes 1,2 mm, angles compris (cavité R 2,6) : la lèvre et la peau
  du couvercle font tout le tour sans interruption.
- **Tenue de la carte** :
  - **en X/Y** : 2 pions Ø 1,8 du bac entrent dans les trous non métallisés Ø 2,2 de
    la carte (H1 en haut à droite, H2 à gauche entre le Wio et BT1). Eux seuls
    positionnent la carte : le pogo flotte dans sa fenêtre (jeu 0,4). La carte n'a
    que 0,8 de jeu aux parois, sans contact.
  - **en Z** : elle est pincée entre les appuis du bac (dessous) et les piliers du
    couvercle (dessus). Bac : 2 embases de pions (Ø 3,4 et 2,8) + 4 appuis Ø 2,4
    (coins libres et centre, loin des pastilles traversantes 19/20 du XIAO).
    Couvercle : 2 piliers pleins au-dessus des pions + 1 pilier au coin haut gauche,
    et 2 cales sur les blindages du Wio et du XIAO (jeu 0,1). Rien n'appuie sur la
    batterie.
  - **efforts du dock** : l'aimant tire le pogo vers l'extérieur → la carte appuie
    sur les appuis du bac ; les ressorts des pointes poussent vers l'intérieur → les
    piliers du couvercle reprennent.
- **Pogo** : la fenêtre (18,8 × 4,8) entoure le nez du J5 (18 × 4, 2 mm de long) avec
  0,4 de jeu tout autour ; sa collerette de 20 mm reste 1,3 mm sous le dos. La fiche
  du dock s'engage dans le retrait de 0,3 ; ce sont les aimants qui l'alignent.
- **Bouton pilule** (pièce séparée, même forme que la fenêtre du pogo) : tête
  9,0 × 4,4 qui dépasse de 0,3 (bord arrondi 0,4), jeu 0,3 autour ; collerette
  intérieure 11,0 × 5,2 × 0,6 qui l'empêche de sortir. Le KMR221 n'a que
  0,25 ± 0,1 de course et chaque pièce MJF ± 0,3 : trois variantes de poussoir,
  `MeshTag_Bouton` (0,05 du KMR2), `_court` (0,20) et `_long` (0,05 d'appui). Les
  imprimer toutes (0,08 cm³ chacune), garder celle qui clique sans être enfoncée au
  repos (sinon : arrêt après 3 s, ou CLI de secours au démarrage). Il ne peut pas
  tourner (forme pilule). À imprimer dans une autre couleur pour le contraste.
- **LED** : deux tubes opaques Ø 2,8 qui s'arrêtent 0,1 au-dessus des LED, trou
  Ø 1,8 traversant (à remplir de résine époxy transparente).
- **Batterie** : poche avec butées à gauche et en bas (jeu 0,3), nervure côté carte
  (ouverte au droit de la collerette du bouton), fût du porte-clés à droite (0,3).
  0,65 au-dessus et 0,3 dessous : marge de gonflement ≈ 13 %, donc **adhésif double
  face fin (≤ 0,1 mm), pas de mousse**. Les fils vont du côté PCM (gauche) aux
  pastilles BT1. Mesurer la pile reçue (épaisseur, sortie des fils) avant de figer
  la poche : si ses fils sortent par le petit côté, il faut ≥ 3 mm en bout de pile.
- **Fermeture** : la lèvre du bac (0,55 × 1,2, côté intérieur de la paroi) entre
  dans la peau du couvercle (jeu 0,1). 4 bourrelets R 0,3 (2 par grand côté, à
  y = −1 et 22) clipsent dans des gorges R 0,35 : 0,2 mm de serrage, sous la
  tolérance MJF : **à valider sur une première impression** avant la série.
  **Ouverture** : encoche 6 × 0,8 au milieu du bord bas, un ongle ou une spatule
  fait levier. Si ça ne tient pas assez : une goutte de colle cyanoacrylate sur la lèvre.
- **Impression** : PA12 MJF (JLC3DP) teinté noir de préférence (clips durables,
  finition mate). Le FDM (buse 0,4) ne sert qu'à un essai de forme : la peau au fond
  des gorges (0,3) et la lèvre (0,55) n'y sortent pas. La résine SLA standard casse
  au clipsage.
- **Montage** : souder J5 carte posée dans le bac (le bac sert de gabarit) ; souder
  les fils de la batterie sur BT1 (dénudés ≤ 1,5 mm, arrivant par la gauche, x < −13,5,
  sous la carte : la pastille + est à 0,5 de l'embase du pion H2, la − à 0,7 de la
  nervure) ; poser le bouton dans son trou (collerette à
  l'intérieur) ; poser la carte sur les pions, puis la batterie ; clipser le couvercle.

Plan coté (faces avant/arrière, coupe, tranche) : `hardware/fab/MeshTag_cotes.svg`
(`.png`) ; coupes `enclosure/MeshTag_Coupes.png` ; rendus `enclosure/MeshTag_Boitier.png`.
Modèles pour Onshape (`tools/export_step.py`) : `hardware/fab/MeshTag_PCB_noUSBC.step`
(carte + composants + batterie, sans l'USB-C du XIAO) et `hardware/fab/MeshTag_PCB.step`
(complet). Repère KiCad : carte entre z = 0 (dos) et z = 1,0 (face avant).

## Marche / arrêt (firmware MeshCore officiel)

Le firmware `Xiao_nrf52_companion_radio_ble` le gère déjà
(`helpers/ui/companion-orig`, bouton `PIN_USER_BTN` = D0 = SW1) :

| Geste | Effet |
|---|---|
| Appui long 3 s | arrêt : radio en veille, nRF52 en System OFF, réveil armé sur le bouton |
| Appui (éteint) | rallumage (le réveil redémarre le firmware) |
| Double appui | envoi d'un advert |
| Appui long dans les 8 s après le démarrage | CLI de secours |

À l'arrêt, la charge continue (le BQ25101 est matériel). Mais **poser l'appareil éteint
sur le dock le rallume** : l'arrivée de VBUS fait redémarrer un nRF52840 en System OFF,
et il reste allumé une fois retiré. Le firmware officiel n'allume pas nos LED D1/D2 :
le retour visuel (et un retour en System OFF après un réveil par VBUS) demande une
variante maison.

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

- **LED actives à l'état bas** (3V3 → R → anode, cathode → GPIO) : éteintes
  quand le firmware officiel laisse D6/D7 au repos haut (il y déclare l'I2C).
  R1 = 330 Ω (rouge, ≈ 4 mA), R2 = 1 kΩ (verte InGaN, ≈ 0,6 mA) : même luminosité
  perçue ; le firmware maison doit mettre D6/D7 en sortie « high drive ».
  Les piloter demande un firmware maison ; le firmware officiel utilise les LED du XIAO.
- **U3 USBLC6-2SC6** : ESD sur D+/D−/VBUS du pogo (contacts exposés). Il ne limite
  pas les surtensions de branchement sur VBUS (conduit à ≥ 6 V, nRF52840 VBUS
  max 5,8 V) : à vérifier à l'oscilloscope en posant / retirant le dock.
- **SW3** coupe la batterie **côté masse** : BT1 BAT− sur le **commun (broche 2)**,
  GND sur la broche 1. Position 1-2 = ON, 2-3 = OFF (batterie isolée, pas de charge).
  Avant de brancher la batterie : continuité BAT− ↔ GND au multimètre pour repérer
  le sens ON du levier.
- **Pastilles 19 (VBATT) et 20 (GND) du XIAO traversantes** (Ø 0,6) : elles se soudent
  au fer par le dos, sans plaque chauffante. Les pastilles SWD 15-18, sous le module,
  restent CMS (plaque chauffante ou air chaud) : utiles seulement pour TP1-TP3.
- **Points de test** au dos, marqués V R D C G : TP7 3V3 (VTref de la sonde), TP1 RST,
  TP2 SWDIO, TP3 SWCLK, TP4 GND. **TP5/TP6** (avant, sous l'USB-C retiré) : D+ (marqué)
  / D−.
- **Antenne LoRa** hors carte, sur l'IPEX du Wio (FPC 868 MHz, voir `docs/`). Le pad 9
  (ANT) du Wio reste sans pâte : l'IPEX est utilisé.

### Pogo et USB

- `J5` : kit AliExpress « 4Pin 2.54mm » sans oreille, THT (corps 20 × 4 × 4 mm,
  queues Ø0,70 × 1,50, aimants N/S à 13,5 mm). Broche 1 (VBUS) côté aimant N.
  Les aimants opposés n'autorisent qu'un sens : la fiche du dock se retourne bout à
  bout, sa queue côté aimant S touche la broche 1. Repérer au multimètre.
- VBUS → broche 5V du XIAO (entrée du BQ25101 + détection USB) ; hors dock, ce
  contact est mort (diode + P-MOS du XIAO).
- **USB-C du XIAO dessoudé** : le XIAO n'expose D+/D− que sur son USB-C (via
  R10/R11 33 Ω). Fil émaillé 0,1 mm : pad A6 ou B6 (D+) → `TP5`, A7 ou B7 (D−) → `TP6`.
- **Batterie** : JST-PH coupé, fils sur `BT1` (au dos, coin bas gauche, au-dessus de
  la bande PCM) : rouge sur la pastille **carrée marquée +**, noir sur « − ». Une pile
  inversée détruit le XIAO. Charge BQ25101 100 mA (0,25C).

## Fabrication JLCPCB

```bash
cd hardware && python3 tools/export_jlc.py   # → fab/jlc/ (gerbers zip, BOM, CPL)
```

**Fichiers à envoyer** : `hardware/fab/jlc/MeshTag_gerbers.zip`, puis pour l'assemblage
`MeshTag_BOM_JLC.csv` et `MeshTag_CPL_JLC.csv`. Aucun autre dossier du dépôt n'est un
jeu de fabrication.

Options de commande (PCB) : 2 couches, **épaisseur 1,0 mm**, FR4, HASL sans plomb ou
ENIG, vernis vert ou noir, « Remove Order Number » conseillé (carte petite et dense).
Assemblage : **PCBA Economic, Top side** seulement.

2 couches, pistes 0,2 (alim 0,35), isolation 0,15, vias 0,3/0,6 tentés, 13+ vias de
couture GND, ≥ 0,2 de vernis entre un via et une pastille brasée. JLC pose les
**8 CMS de la face avant** :

| Réf | Valeur | LCSC | MPN | Type JLC |
|---|---|---|---|---|
| C1, C6 | 10 µF 6,3 V X5R 0402 | C15525 | Samsung CL05A106MQ5NUNC | base |
| C2, C5 | 100 nF 16 V X7R 0402 | C1525 | Samsung CL05B104KO5NNNC | base |
| R1 | 330 Ω 1 % 0402 | C25104 | UNI-ROYAL 0402WGF3300TCE | base |
| R2 | 1 kΩ 1 % 0402 | C11702 | UNI-ROYAL 0402WGF1001TCE | base |
| SW3 | interrupteur coulissant 0,3 A | C221841 | C&K PCM12SMTR | étendu |
| U3 | ESD USB (SOT-23-6, rotation CPL 270) | C7519 | ST USBLC6-2SC6 | étendu |

Dans l'aperçu de placement JLC, vérifier que la broche 1 de **U3** tombe sur le
triangle de sérigraphie (coin haut gauche, côté pogo) : la rotation SOT-23-6 est
corrigée de −90° comme dans les bases de rotation JLC usuelles.

**À souder à la main** (commander chez LCSC avec les références de `fab/BOM.csv`) :

| Réf | Pièce | Où | LCSC |
|---|---|---|---|
| U1 | XIAO nRF52840 (USB-C dessoudé) | avant | — |
| U2 | Wio-SX1262 | avant | — |
| SW1 | KMR221GLFS | dos | C72443 |
| D1 / D2 | XL-1005SURC rouge / XL-1005UGC verte, 0402 | dos | C25503345 / C965793 |
| J5 | pogo magnétique 4P | dos (THT) | — |
| BT1 | fils de la LiPo | dos | — |

Ordre d'assemblage :
1. Carte reçue de JLC (face avant peuplée). Si l'on veut les pastilles SWD 15-18 du
   XIAO : poser U1 avec de la pâte sur la plaque chauffante **avant** tout composant
   du dos (le dos doit être nu et plat).
2. U1 et U2 au fer par leurs créneaux ; pastilles 19/20 du XIAO par les trous, au dos.
   Les pastilles de SW3 sont à 0,2 mm sous les créneaux 4/5/7 du Wio : un ruban
   Kapton sur SW3 pendant la soudure du Wio évite un pont (SCK, RST ou GND sur SW3).
3. Dos : SW1, D1, D2 (cathode côté point de sérigraphie), puis J5 (carte posée dans
   le bac du boîtier comme gabarit).
4. Fils émaillés D+ / D− (TP5 marqué D+, TP6).
5. SW3 : repérer ON au multimètre (BAT− ↔ GND), puis souder la batterie (rouge sur +).

## Régénérer

```bash
cd hardware && export KIPRJMOD="$PWD"
python3 tools/gen_sch.py                     # schéma
kicad-cli sch erc --severity-all --exit-code-violations MeshTag.kicad_sch
kicad-cli sch export netlist --format kicadsexpr -o MeshTag.net MeshTag.kicad_sch
python3 tools/build_pcb.py                   # placement, contour, keep-outs, règles
bash   tools/route_pcb.sh                    # Freerouting, vias, plans GND, DRC complète (échoue si ≠ 0)
uv run --python 3.12 --with cadquery python tools/gen_3d_models.py   # STEP sans fournisseur (si modifiés)
python3 tools/export_step.py                 # fab/MeshTag_PCB.step + _noUSBC.step
python3 tools/export_jlc.py                  # fab/jlc/
bash   tools/export_docs.sh                  # fab/schematic.png, render_top/bottom.png
(cd enclosure && uv run --python 3.12 --with cadquery python gen_case.py --check)
(cd enclosure && uv run --python 3.12 --with cadquery --with matplotlib --with pyvista python gen_figures.py)
```

Freerouting n'est pas déterministe : chaque routage donne un tracé différent, toujours
validé par la DRC complète. Fermer le PCB dans KiCad avant de régénérer (sinon un
enregistrement depuis KiCad écrase le nouveau fichier).

Dépendances : KiCad 10 (`kicad-cli`, module `pcbnew`), Java, Freerouting 2.6
(`FREEROUTING_JAR`, défaut `~/.local/share/freerouting/freerouting.jar`), `uv`,
`rsvg-convert`.

## Arborescence

```
hardware/
├── MeshTag.kicad_pro / .kicad_sch / .kicad_pcb / .net
├── lib/MeshTag.kicad_sym, lib/MeshTag.pretty/, lib/3dmodels/   (projet autonome)
├── tools/  gen_sch.py · build_pcb.py · route_pcb.sh · gen_3d_models.py
│           export_step.py · export_jlc.py · export_docs.sh
├── fab/    jlc/ (seul jeu de fabrication) · BOM.csv · schematic.png · render_top/bottom.png
│           MeshTag_PCB*.step · MeshTag_cotes.svg/.png
└── enclosure/   gen_case.py → MeshTag_Coque_Arriere / _Avant, MeshTag_Bouton[_court|_long] (.step, .stl)
                 gen_figures.py → MeshTag_Coupes.png, MeshTag_Boitier.png, fab/MeshTag_cotes.*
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
