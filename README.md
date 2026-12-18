# ezCORE — porte-clés compagnon MeshCore (V5, plat)

Compagnon MeshCore autour du **Seeed XIAO nRF52840** + module LoRa **Wio-SX1262**
(EU868), batterie LiPo **702030 400 mAh** **à côté** de la carte : carte **36 × 24 mm**,
2 couches, routée, DRC complète (erreurs + avertissements) **0** / 0 non-connecté /
parité schéma OK. Prête à commander : voir [Fabrication JLCPCB](#fabrication-jlcpcb).
Enveloppe électronique + batterie **36 × 45 × 8,09 mm** (USB-C du XIAO dessoudé).

- **Firmware MeshCore officiel** sans modification : le brochage est celui de la
  variante `Xiao_nrf52` (kit Seeed XIAO + Wio-SX1262).
- **Deux faces, deux rôles.** Face avant (côté modules) = **face pogo** : seul le pogo
  magnétique 4 points (`J5` : VBUS / GND / D+ / D−), horizontal le long du bord haut :
  charge + flash UF2 + série USB sans ouvrir le boîtier ; c'est la face posée contre le dock.
  Face arrière = **face de commande**, sur l'axe vertical depuis le bout pogo :
  **bouton**, **LED** rouge et verte, puis le logo (sur la coque). Sur le dock, bouton et
  LED restent visibles et accessibles.
- **Trou porte-clés / mousqueton** dans le coin opposé au pogo. Marche / arrêt **par le
  bouton** (appui long) ; l'interrupteur SW3 reste caché dans la boîte (tests, stockage).
  Pas de NFC (pads 21/22 du XIAO non connectés).

> Composants achetés (2026-12) : `docs/bom_sourcing.md` §7.

> **Point ouvert : l'antenne LoRa.** Le Wio la prend sur son IPEX (hors carte) ; la
> boîte actuelle n'a aucun volume sans métal pour une FPC 868 MHz ni pour son câble.
> La carte n'en dépend pas (IPEX), la boîte devra changer (baie antenne ou antenne
> ressort) avant d'être imprimée en série. La [coque alternative](#coque-alternative-ezcore-hardwareenclosure_alt)
> libère une bande de ≈ 3 × 38 mm au-dessus du bord haut de la carte, près de l'IPEX ; le
> pogo (aimants, contacts), désormais en face avant, la longe à quelques mm : à mesurer.

> **Identité** : `brand/BRANDING.md` fait foi (nom, signe Chirp, couleurs, typo, règles sur
> l'objet) ; planche `brand/ezcore-brandbook.html`, logos `brand/logo/`.

## Disposition

```
  face AVANT (vue de face)
  ┌─────────────────────────────── 36 ───────────────────────────────┐
  │ C1 C2 R1 R2 (═══ pogo J5 18 × 4, aimants ◐ ○ ○ ○ ○ ◑ ═══)  U3  H1  │
  │ ┌─ Wio-SX1262 ─┐ ┌──────────── XIAO nRF52840 (tourné 90°) ──────┐ │
  │ │ U2 (IPEX)    │T│ USB (dessoudé)                  antenne BLE ►│ │ 24
  │ └──────────────┘P│                                              │ │
  │   [SW3 ▼]  C5 C6 └──────────────────────────────────────────────┘ │
  └───────────────────────────────────────────────────────────────────┘
     1 mm
  ┌───────────────────────────────────────────────────┐ ┌──────┐
  │ PCM │      batterie 702030 : 30 × 20 × 7          │ │  ◯   │ coin libre
  └───────────────────────────────────────────────────┘ └──────┘ porte-clés
  dos, sur l'axe x = 0, depuis le bord haut : queues du pogo, bouton SW1 (y −6,6),
        D1 (rouge) et D2 (verte) (y 1,5) ; points de test V R D C G (TP7 3V3, TP1 RST,
        TP2 SWDIO, TP3 SWCLK, TP4 GND), BT1 (fils batterie, « + » = pastille carrée),
        pastilles 19/20 du XIAO traversantes
```

| Couche (Z) | Épaisseur | Contenu |
|---|---|---|
| Composants avant | 4,0 mm | pogo (nez à z 5,0) ; XIAO 3,27 sans son USB-C, Wio 2,96 |
| PCB | 1,0 mm | FR4 2 couches |
| Dos | 1,99 mm | bouton (LED 0,54, queues du pogo ≈ 0,5) |
| **Total** | **6,99 mm** | carte seule |

La batterie (7,0 mm) est à côté, entre z = −3,09 et +3,92 : c'est elle qui fixe le dos
(1,1 mm sous le bouton). Carte + batterie : z −3,09 … +5,0 = **8,09 mm**.

- **Antenne BLE du XIAO** sur le bord droit (vue de face), au-dessus d'une zone
  sans cuivre (2 faces) qui va jusqu'au bord de carte.
- **Pogo** sur la face avant, horizontal, centré en X, à 2,5 mm du bord haut, dans la
  bande libre au-dessus des modules (0,3 du XIAO, 0,6 du Wio). À sa gauche C1, C2, R1,
  R2 ; à sa droite U3 (ESD, contre les queues), puis H1. Ses queues ressortent au dos.
- **Bouton** au dos, centré en X, à y = −6,6 : juste après les queues du pogo (0,3 entre
  son empreinte et leurs pastilles Ø 1,5).
- **LED** au dos à (∓2,5 ; 1,5), 8,1 mm après le bouton : le doigt sur le bouton ne les
  cache pas. Le logo de la coque suit au même pas (y ≈ 9,6). Elles sont sous la paroi
  arrière : guides de lumière (tubes de la coque).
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
carte (elle est centrée par 2 pions), 0,3 sur les faces. La **face avant est la face
dock** : le nez du pogo sort par une fenêtre, sa face 0,57 mm en retrait (la fiche du
dock s'y engage). La **face arrière est la face de commande** : bouton et LED.

| | Intérieur | Extérieur |
|---|---|---|
| Largeur | 37,6 (carte 36,0) | **40,0 mm** |
| Hauteur | 46,6 (24 + 1 + 20 = 45,0) | **49,0 mm** |
| Épaisseur | 7,96 | **9,96 mm** |

Repère : centre de la carte, vue de face, +y vers la batterie. La boîte va de
x = −20 à 20 et de y = −14 à 35.

| Élément | Position | Cote |
|---|---|---|
| Fenêtre pogo (avant) | centre (0 ; −9,5), axe à 4,5 du haut | 18,8 × 4,8, bouts R 2,4 : nez 18 × 4 du pogo, jeu 0,4 |
| Bouton SW1 (dos) | centre (0 ; −6,6), axe à 7,4 du haut | pilule 9,0 × 4,4, dépasse de 0,3 (trou 9,6 × 5,0) |
| LED D1 / D2 (dos) | centres (∓2,5 ; 1,5), axe à 15,5 du haut | trous Ø 1,8 au bout de tubes opaques |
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
carte (ils se posent dessus dans Onshape sans déplacement) ; chaque STEP est relu et
doit redonner un solide fermé. `--check` croise chaque coque et le bouton nominal avec
chaque solide de `fab/MeshTag_PCB_noUSBC.step` et entre eux : aucune collision ; il
affiche aussi les jeux mini coque / carte et coque / batterie. Il ne mesure pas les
autres jeux et ne connaît ni l'antenne LoRa, ni les fils, ni l'adhésif.

```bash
cd hardware/enclosure && uv run --python 3.12 --with cadquery --with matplotlib \
    --with pyvista python gen_figures.py   # plan coté, coupes, rendus
```

Deux coques clipsées et un bouton, sans vis ni colle, joint au plan de la face avant
de la carte :

| z (mm, repère carte) | Plan |
|---|---|
| +5,57 | extérieur de la face avant (face dock) |
| +5,00 | face du pogo (nez du J5), 0,57 en retrait |
| +4,57 | intérieur de la face avant (XIAO + 0,3) |
| +2,2 | haut de la lèvre du bac |
| +1,0 | **plan de joint** = face avant de la carte |
| +0,9 | bout des pions de centrage (dans la carte) |
| 0 | face arrière de la carte |
| −0,51 | bout des queues du pogo (au dos) |
| −2,04 | bout du poussoir du bouton nominal (KMR2 à −1,99) |
| −3,39 | intérieur du dos (batterie + 0,3) |
| −4,39 | extérieur du dos (face de commande) |
| −4,69 | tête du bouton (dépasse de 0,3) |

- **Forme** : 40,0 × 49,0 × 9,96, angles R 3,8, congés 1,5 sur le pourtour des deux
  faces. Parois uniformes 1,2 mm, angles compris (cavité R 2,6) : la lèvre et la peau
  du couvercle font tout le tour sans interruption.
- **Tenue de la carte** :
  - **en X/Y** : 2 pions Ø 1,8 du bac entrent dans les trous non métallisés Ø 2,2 de
    la carte (H1 en haut à droite, H2 à gauche entre le Wio et BT1). Eux seuls
    positionnent la carte : le pogo flotte dans sa fenêtre (jeu 0,4). La carte n'a
    que 0,8 de jeu aux parois, sans contact.
  - **en Z** : elle est pincée entre les appuis du bac (dessous) et ceux du couvercle
    (dessus). Bac : 2 embases de pions (Ø 3,4 et 2,8) + 6 appuis Ø 2,4 (coins libres,
    centre loin des pastilles traversantes 19/20 du XIAO et des points de test, et
    deux sous les aimants du J5 à (±7,5 ; −9,5)). Couvercle : 2 piliers pleins
    au-dessus des pions, une nervure 6,4 × 1,4 le long du bord haut (entre le bord de
    carte et C1/C2/R1/R2, jeu 0,35) et 2 cales sur les blindages du Wio et du XIAO
    (jeu 0,1). Rien n'appuie sur la batterie ni sur le corps du pogo.
  - **efforts du dock** : l'aimant tire le pogo vers l'avant → la carte appuie sur les
    piliers, la nervure et les cales du couvercle, qui repose lui-même sur le dock (les
    clips ne travaillent pas) ; les ressorts des pointes poussent vers l'arrière → les
    appuis du bac reprennent, dont les deux placés sous les aimants.
- **Pogo** : J5 est sur la face avant de la carte (base z 1–2, collerette 20 mm z 2–3,
  nez 18 × 4 z 3–5). La fenêtre (18,8 × 4,8) de la face avant entoure le nez avec 0,4
  de jeu tout autour ; sa face reste 0,57 sous la face avant, sa collerette 1,57 sous
  l'intérieur du couvercle. La fiche du dock s'engage dans le retrait ; ce sont les
  aimants qui l'alignent. Ses queues dépassent de 0,5 au dos : rien ne les touche.
- **Bouton pilule** (pièce séparée, même forme que la fenêtre du pogo), au dos à
  (0 ; −6,6) : tête 9,0 × 4,4 qui dépasse de 0,3 (bord arrondi 0,4), jeu 0,3 autour ;
  collerette intérieure 11,0 × 5,2 × 0,6 qui l'empêche de sortir. Le KMR221 n'a que
  0,25 ± 0,1 de course et chaque pièce MJF ± 0,3 : trois variantes de poussoir,
  `MeshTag_Bouton` (0,05 du KMR2), `_court` (0,20) et `_long` (0,05 d'appui). Les
  imprimer toutes (0,08 cm³ chacune), garder celle qui clique sans être enfoncée au
  repos (sinon : arrêt après 3 s, ou CLI de secours au démarrage). Il ne peut pas
  tourner (forme pilule). À imprimer dans une autre couleur pour le contraste.
- **LED** : à (∓2,5 ; 1,5), 8,1 après le bouton ; deux tubes opaques Ø 2,8 qui
  s'arrêtent 0,1 au-dessus des LED, trou Ø 1,8 traversant (à remplir de résine époxy
  transparente).
- **Batterie** : poche avec butées à gauche et en bas (jeu 0,3), nervure continue côté
  carte (x −13,5 … 11,7), fût du porte-clés à droite (0,3). 0,65 au-dessus et 0,3
  dessous : marge de gonflement ≈ 13 %, donc **adhésif double face fin (≤ 0,1 mm), pas
  de mousse**. Les fils vont du côté PCM (gauche) aux pastilles BT1 en passant à
  gauche de la nervure. Mesurer la pile reçue (épaisseur, sortie des fils) avant de
  figer la poche : si ses fils sortent par le petit côté, il faut ≥ 3 mm en bout de pile.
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
- **Montage** : souder J5 carte retournée dans le couvercle (nez dans la fenêtre, carte
  sur les piliers et la nervure : le couvercle sert de gabarit), queues coupées à
  ≤ 0,5 au dos ; souder les fils de la batterie sur BT1 (dénudés ≤ 1,5 mm, arrivant
  par la gauche, x < −13,5, sous la carte) ; poser le bouton dans son trou (collerette à
  l'intérieur) ; poser la carte sur les pions, puis la batterie ; clipser le couvercle.

Plan coté (faces avant/arrière, coupe, tranche) : `hardware/fab/MeshTag_cotes.svg`
(`.png`) ; coupes `enclosure/MeshTag_Coupes.png` ; rendus `enclosure/MeshTag_Boitier.png`.
Modèles pour Onshape (`tools/export_step.py`) : `hardware/fab/MeshTag_PCB_noUSBC.step`
(carte + composants + batterie, sans l'USB-C du XIAO) et `hardware/fab/MeshTag_PCB.step`
(complet). Repère KiCad : carte entre z = 0 (dos) et z = 1,0 (face avant).

### Coque alternative ezCORE (`hardware/enclosure_alt/`)

```bash
cd hardware/enclosure_alt && uv run --python 3.12 --with cadquery python gen_case_alt.py --check
uv run --python 3.12 --with cadquery --with matplotlib --with pyvista python gen_figures_alt.py
```

Même intérieur que la V5 (importé de `gen_case.py` : plans z, parois 1,2 / faces 1,0,
lèvre et bourrelets, pions H1/H2, appuis, nervure et cales, poche batterie, fenêtre
pogo, LED, bouton et ses trois poussoirs ; export et `--check` aussi), dans une forme
extérieure à l'identité ezCORE : un galet sombre, continu, sans rien de superflu.
Écrit `ezCORE_Coque_Arriere`, `ezCORE_Coque_Avant`, `ezCORE_Bouton` (+ `_court`,
`_long`) (`.step`, `.stl`) dans le repère du STEP de la carte ; chaque STEP est relu
et doit redonner un solide fermé. `--check` : collisions avec
`fab/MeshTag_PCB_noUSBC.step` et entre pièces (aucune), jeux mini carte / batterie.
Rendus : `ezCORE_Coque_Alt.png` (+ `_dos`, `_face`, `_profil`, `_eclate`).

| | V5 | ezCORE |
|---|---|---|
| Enveloppe | 40,0 × 49,0 × 9,96 | **43,0 × 52,5 × 9,96** (10,16 bouton compris) |
| Boîte | x −20…20, y −14…35 | x −21,5…21,5, y −16,25…36,25 |
| Angles (plan) | R 3,8 | superellipse n 4, R 10 (courbure nulle aux flancs) |
| Arêtes | congés 1,5 | superellipse n 3 : avant 4,0 × 3,0, arrière 3,0 × 2,5 |
| Joint | arête vive | gorge d'ombre 0,4 × 0,3 sur le bandeau |
| Face avant (dock) | fenêtre pogo | fenêtre pogo, axe à 6,75 du haut, rien d'autre |
| Face arrière (commandes) | bouton, LED | bouton, LED, Chirp |
| Porte-clés | Ø 5 percé à (16,2 ; 31,2) | œillet Ø 4,6 à (16,59 ; 31,34), bords R 0,6 |
| LED | trous Ø 1,8 | points Ø 1,2 affleurants |
| Bouton | dépasse de 0,3 | dépasse de 0,2 |
| Volume coques | 3,17 + 2,48 cm³ | 3,68 + 2,77 cm³ |

- **Forme** : angles en quart de superellipse (|u|⁴ + |v|⁴ = 1, R 10), profil de même
  famille (n 3) raccordé à un bandeau droit z −1,89 … +2,57 : aucune ligne de tangence
  visible. Faces planes 35,0 × 44,5 (avant) et 37,0 × 46,5 (arrière). La cavité suit la
  même forme 1,2 / 1,0 à l'intérieur (quarts concentriques) : paroi ≥ 1,0 dans les
  galbes, 1,43 aux angles. Elle grandit (1,8 de jeu carte–paroi au lieu de 0,8,
  ≈ 3 mm au-dessus du bord haut) : les butées de la batterie sont prolongées jusqu'à la
  paroi. On grandit de 3,0 × 3,5 parce que l'angle bas gauche de la batterie limite
  l'arrondi.
- **Joint** : plan z = 1,0 inchangé, lèvre 0,55 × 1,2, peau 0,55, bourrelets à y −1 et 22.
  Sous le plan de joint, une **gorge d'ombre** 0,4 × 0,3 (z 0,6 … 1,0) fait le tour sur la
  coque arrière : le décalage MJF entre les deux coques disparaît dedans. Encoche
  d'ouverture 6 × 0,7 dans la peau du couvercle, bouts en quart de rond R 0,7, ouverte
  dans la gorge (bas, centre).
- **Face avant = face dock** : seule la fenêtre pogo 18,8 × 4,8 à (0 ; −9,5), nez 0,57
  en retrait ; ses bouts restent 0,35 avant le début du galbe. Les contacts dorés du
  pogo sont le seul éclat de l'objet.
- **Face arrière = face de commande**, sur l'axe x = 0, au même pas de 8,1 : bouton
  pilule 9,0 × 4,4 à (0 ; −6,6) qui dépasse de 0,2 (bord R 0,3), deux points lumineux
  Ø 1,2 traversant la face (alésage Ø 1,8 dans les tubes Ø 2,8, le tout rempli
  d'époxy transparente affleurante) à (∓2,5 ; 1,5), puis le **Chirp** (`brand/mark.py`)
  embouti de 0,3, 12,0 × 6,6, trait 1,23, centré à (0 ; 9,6) : 0,4 au-dessus du milieu
  de la boîte (centre optique). Il est tracé en miroir pour se lire depuis le dos
  (fréquence croissante de gauche à droite).
- **Porte-clés** : œillet Ø 4,6 sur la diagonale de l'angle bas droit, l'angle se lit
  comme un anneau de largeur presque constante (2,4 à la pointe, 2,6 vers les flancs),
  bords arrondis R 0,6 sur les deux faces ; fût Ø 6,6 dans la cavité, à 0,9 de la batterie.
- **Finition** : coques en **PA12 MJF teinté noir + lissage vapeur** (noir profond satiné,
  surface fermée, clips conservés) ; bouton dans le même noir **sans lissage** (mat
  microbillé) : contraste au toucher, l'or du pogo reste le seul éclat. Teinté noir seul
  (microbillé) : moins cher, plus gris, marque les doigts. Résine SLA noire : maquette
  seulement (clips de 0,2 et lèvre 0,55 cassants). Peinture ou soft-touch : non (remplit
  la gorge et les jeux).
- **À valider sur une première impression** : serrage des clips (0,2) avec et sans
  lissage vapeur ; régularité de la gorge d'ombre ; lisibilité du Chirp de 12 mm après
  lissage (les languettes entre les dernières oscillations se referment un peu : sinon
  14 mm) ; lumière des points Ø 1,2 ; bouton trouvable au doigt (0,2) et choix du
  poussoir ; engagement de la fiche du dock dans la fenêtre (retrait 0,57).
- **Antenne LoRa** (non traitée) : la forme libère au-dessus du bord haut de la carte une
  bande sans métal d'environ 3 mm sur ~38 mm, près de l'IPEX du Wio : place possible pour
  une FPC 868 MHz collée sur la paroi haute. Éviter la colonne à droite de la batterie
  (antenne BLE).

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

- `J5` (face avant, soudé par le dos) : kit AliExpress « 4Pin 2.54mm » sans oreille, THT (corps 20 × 4 × 4 mm,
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

## Dock

Deux supports dans `hardware/dock/`, même fiche, même fermeture, même langage que la coque
ezCORE (superellipses, aucune arête vive) : USB-C → fiche pogo magnétique mâle 4 points
(`MagPogo_4P_P2.54mm_THT_Male`), face de la fiche **sur** la face du J5 (z 5,0, dans la
fenêtre de la face avant, 0,57 de retrait). PA12 MJF noir.

```bash
cd hardware/dock && uv run --python 3.12 --with cadquery python gen_dock.py --check
cd hardware/dock && uv run --python 3.12 --with cadquery --with matplotlib --with pyvista \
    python gen_dock.py --render      # ezCORE_Dock.png, ezCORE_Nomade.png
```

Écrit `ezCORE_Dock_Socle` / `_Fond` et `ezCORE_Nomade_Corps` / `_Fond` (`.step`, `.stl`) dans le
repère du tag posé (celui de `fab/MeshTag_PCB_noUSBC.step`) : ils se posent sur le tag dans
Onshape sans déplacement. La fente et le galet reprennent les fonctions de contour et de
profil de `enclosure_alt/gen_case_alt.py` (la fente est la peau du tag grossie des jeux et
étirée vers le haut). `--check` croise, en position, chaque pièce avec la fiche, le jack, les
deux coques et le bouton : aucune collision (appuis en contact comptés nuls) ; nez de la
fiche à 0,005 de la face du J5 ; nomade sur la face avant plane ; chaque STEP relu = un solide.

### Dock de bureau : un galet fin et une fente

Le tag se glisse **debout** dans la fente, posé sur sa tranche côté pogo, **incliné de 24°
vers l'arrière** : face pogo sur la paroi arrière où affleure le nez de la fiche, **face de
commande vers soi** (bouton, LED, signe visibles et accessibles), œillet en haut, libre.
Pas de carte dans le dock.

| | |
|---|---|
| Hors tout | 53,6 × 43,8 × **12,7** mm (dessus plat, angles superellipse R 14, arêtes 2,5 × 2,0 / 1 × 1) |
| Avec le tag | haut du tag à ≈ 54 mm du bureau |
| Fente | peau du tag + 0,3 sur les côtés, contact sur la face pogo et la tranche, 1,2 côté utilisateur ; bord arrondi R 0,5 |
| USB-C | à l'arrière, jack captif dans le bandeau ; seul un port 13,0 × 7,0 se voit (prise 1,5 en retrait), axe à 6,45 du bureau |
| Signe | aucun sur les faces visibles (celui du tag fait face à l'utilisateur) ; 14 mm en creux sous le fond |
| Volume PA12 | 8,48 + 2,38 cm³ |

- **Pourquoi 24°** : avec un dessus plat, la paroi arrière doit couvrir le logement de la
  fiche (jusqu'à 10,5 mm de la tranche le long du tag) et le bord avant rester sous le
  bouton (tête à partir de 7,45). L'écart de hauteur entre les deux bords de la fente vaut
  (10,5 − 5,5) cos θ − (épaisseur + jeu 11,2) sin θ : nul à 24°. Le bord avant tombe à 5,5 mm,
  2 mm sous le bouton. Bonus : 41 % du poids du tag appuie sur la fiche (en plus des
  aimants), un appui sur le bouton pousse le tag contre la paroi, la face de commande regarde
  vers les yeux.
- **Épaisseur 12,7** : celle de la collerette du jack (fond 1,2 + 0,1 + 10,3 + 0,1 + peau 1,0).
- **Pose** : on descend le tag le long de la paroi ; sa tranche arrondie passe par-dessus le
  nez (0,57 de saillie, 1,2 de jeu côté utilisateur), puis les aimants le plaquent quand la
  fenêtre arrive en face. Le centre de gravité du tag tombe 1,8 mm derrière la paroi, au
  milieu de l'emprise : il ne bascule ni vers l'avant ni vers l'arrière.
- **Variante à lèvre** (`gen_dock.py --levre` → `ezCORE_Dock_Levre_Socle` / `_Fond`,
  `ezCORE_Dock_Levre.png`) : le bord avant de la fente plonge sous le bouton, de s 5,5 à
  s 3,0 (2,3 mm plus bas), pleine profondeur sur la largeur de la pilule, raccords en cos²
  (14 mm à mi-profondeur, 19 mm en tout), creux remontant au dessus plat sur 5,8 mm (plat
  avant porté à 7 mm : 53,6 × 46,8 × 12,7). Le pouce à plat sur la face atteint la tête du
  bouton ; il reste 2 × 12 mm de bord pleine hauteur, le tag reste tenu en bas.

| z (mm, au-dessus du bureau) | |
|---|---|
| 12,7 | dessus du dock = haut de la paroi arrière (s 10,5) et bord avant (s 5,5) |
| 11,7 | plafond de la cavité (peau 1,0) |
| 6,45 | axe du jack USB-C |
| 3,9 | point bas du tag (fond de fente) |
| 1,2 | dessus du fond = feuillure |
| 0 | bureau (patins 0,4 en plus) |

| Repère du tag (z) | Fiche |
|---|---|
| 5,0 | nez = face du J5 (les pointes rentrent de 1,0) |
| 5,57 | face avant du tag = paroi arrière de la fente |
| 7,0 | épaulement devant la collerette (1,43 de matière) |
| 9,0 / 9,1 | arrière de la base / butées du fond (0,1) |
| 10,5 | bout des queues |

- **Fiche** : nez 18 × 4 guidé par un trou 18,3 × 4,3 ; collerette et base serrées dans une
  poche 20,2 × 4,0 (serrage nul sur la largeur). Les aimants la tirent vers le tag :
  l'épaulement la retient. Le tag la pousse : 2 butées du fond derrière les bouts de la base
  (0,1 de jeu, x 5,3 à 8,8, loin des queues), faces inclinées à 24° : le fond monte sans
  accrocher, le jeu ne se ferme qu'en fin de course.
- **Jack** : Jinbeili USB-20C-F-06F12L-4P **captif** : glissé par-dessous dans une fente
  (0,2), la peau du port devant, une barre du socle et un doigt du fond derrière, un berceau
  du fond sous l'arrière du corps. Les cliquets ne servent pas. Le surmoulage du câble doit
  entrer dans le port 13,0 × 7,0 (≤ 12,6 × 6,6).
- **Sans résistances CC 5,1 kΩ : seul un câble USB-A → C donne du 5 V** (C → C ou chargeur
  USB-C : rien). Pas de correction possible sur ce jack 4 fils.
- **Lest et patins** : 2 logements de lest de part et d'autre du jack (acier ≤ 9 × 11 × 7,
  ≈ 5 g chacun, scotché double face), 4 patins silicone Ø 10 × 1 dans des logements
  Ø 10,4 × 0,6. Un câble tiré à l'arrière (axe à 6,45) fait glisser le dock bien avant de le
  basculer (bras de levier ≈ 20 mm jusqu'au bord arrière).
- **Fermeture** : fond encastré dans une peau de 2,0, posé sur une feuillure de 0,6 ;
  4 bourrelets R 0,3 dans des gorges R 0,35 (0,2 de serrage) ; encoche pour une spatule
  dessous, à l'avant ; une goutte de cyanoacrylate si ça ne tient pas.

### Adaptateur nomade

Petit galet (29,5 × 22,3 × 10,5 mm collerette comprise, angles superellipse R 3, arêtes
1,2 / 0,6) qui se colle par les aimants sur la **face avant** du tag (face pogo, sans bouton
ni LED), entièrement sur sa partie plane (x −17,5 à 12,0, y −12,25 à 10,0), loin de l'œillet.
USB-C encliqueté au bout (panneau 1,8, découpe 13,6 × 6,3 R 1,3), collerette au ras du plat.
Même fiche, même retenue (épaulement 1,43 ; 2 butées du couvercle). Signe 11 mm en creux sur
le couvercle, seul signe visible quand il est posé (la face avant du tag n'en porte pas).
Une traction franche du câble le détache (voulu). Volume PA12 2,19 + 0,70 cm³.

### Montage (les deux)

1. Poser la fiche sur le J5 du tag (elle ne colle que dans un sens), marquer son bout côté
   x − ; repérer au multimètre la queue en face de chaque broche du J5 (1 VBUS, 2 GND,
   3 D+, 4 D− : à confirmer).
2. Nomade : passer les fils du jack par la découpe depuis l'extérieur, l'enfoncer jusqu'au clic.
3. Souder 4 fils (≈ 25 mm dock, 20 mm nomade, gaine thermo) entre le jack et les queues.
4. Enfoncer la fiche par l'intérieur, collerette contre l'épaulement : le nez dépasse de 0,57.
5. Dock : glisser le jack par-dessous dans sa fente, prise centrée dans le port ; lests scotchés.
6. Ranger les fils, clipser le fond (butées derrière la fiche, doigt sur la collerette du
   jack), coller les patins.
7. Essai avec un câble A → C : tag posé → charge, série USB visible sur le PC.

**À valider sur la première impression** : serrage de la fiche (sinon CA), clips du fond,
jeux de la fente (0,3 = tolérance MJF) et passage sur le nez à la pose, passage du
surmoulage dans le port, panneau de 1,8 du nomade (estimé : `J_PANEL`), force des aimants,
pic de VBUS à la pose. Le STEP du jack ferme ses cliquets par une rampe qui traverse le
panneau du nomade : `--check` ignore ce volume (≈ 1,7 mm³ par cliquet).

Rendus : `dock/ezCORE_Dock.png`, `dock/ezCORE_Nomade.png`.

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
| U3 | ESD USB (SOT-23-6, rotation CPL 0) | C7519 | ST USBLC6-2SC6 | étendu |

Dans l'aperçu de placement JLC, vérifier que la broche 1 de **U3** (à droite du pogo,
posé à 90°) tombe sur le triangle de sérigraphie : la rotation CPL vaut 90 + 270
(correction SOT-23-6 des bases de rotation JLC usuelles) = 0.

**À souder à la main** (commander chez LCSC avec les références de `fab/BOM.csv`) :

| Réf | Pièce | Où | LCSC |
|---|---|---|---|
| U1 | XIAO nRF52840 (USB-C dessoudé) | avant | — |
| U2 | Wio-SX1262 | avant | — |
| SW1 | KMR221GLFS | dos | C72443 |
| D1 / D2 | XL-1005SURC rouge / XL-1005UGC verte, 0402 | dos | C25503345 / C965793 |
| J5 | pogo magnétique 4P | avant (THT, soudé par le dos) | — |
| BT1 | fils de la LiPo | dos | — |

Ordre d'assemblage :
1. Carte reçue de JLC (face avant peuplée). Si l'on veut les pastilles SWD 15-18 du
   XIAO : poser U1 avec de la pâte sur la plaque chauffante **avant** tout composant
   du dos (le dos doit être nu et plat).
2. U1 et U2 au fer par leurs créneaux ; pastilles 19/20 du XIAO par les trous, au dos.
   Les pastilles de SW3 sont à 0,2 mm sous les créneaux 4/5/7 du Wio : un ruban
   Kapton sur SW3 pendant la soudure du Wio évite un pont (SCK, RST ou GND sur SW3).
3. J5 sur la face avant, nez dans la fenêtre du couvercle (le couvercle sert de
   gabarit), soudé par le dos **avant SW1** : ses pastilles sont à 0,3 de l'empreinte du
   bouton. Puis au dos : SW1, D1, D2 (cathode côté point de sérigraphie).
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
(cd enclosure_alt && uv run --python 3.12 --with cadquery python gen_case_alt.py --check)
(cd dock && uv run --python 3.12 --with cadquery python gen_dock.py --check)
(cd ../brand && uv run --with fonttools python gen_brand.py)       # logos SVG/PNG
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
├── enclosure/   gen_case.py → MeshTag_Coque_Arriere / _Avant, MeshTag_Bouton[_court|_long] (.step, .stl)
│                gen_figures.py → MeshTag_Coupes.png, MeshTag_Boitier.png, fab/MeshTag_cotes.*
├── enclosure_alt/  gen_case_alt.py → ezCORE_Coque_Arriere / _Avant, ezCORE_Bouton[_court|_long]
│                   gen_figures_alt.py → ezCORE_Coque_Alt*.png
└── dock/        gen_dock.py → ezCORE_Dock_Socle / _Fond (dock à fente), ezCORE_Nomade_Corps / _Fond
brand/           BRANDING.md (fait foi) · ezcore-brandbook.html · mark.py (géométrie du signe)
                 gen_brand.py → logo/ (mark, wordmark, lockup, favicon) · fonts/ Archivo (OFL)
                 exploration/logos-preview.html (10 pistes, la 10 retenue)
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
