# BRANDING.md — identité de **ezCORE**

Référence pour tout ce qui porte la marque : l'objet (coque, dock), la doc, un futur site
ou une app. Planche visuelle : `ezcore-brandbook.html` (ouvrir dans un navigateur).
Exploration d'origine (10 pistes, piste 10 retenue le 2026-12-18) : `exploration/logos-preview.html`.

## 1. Nom et promesse

- **Nom** : **ezCORE**, toujours ainsi : `ez` en minuscules, `CORE` en capitales, sans espace.
  `ez` = facile, `CORE` = MeshCore et le cœur de l'objet. Jamais « EzCore », « EZCORE », « ez Core ».
- **Ce que c'est** : un porte-clés qui envoie des messages sans réseau mobile, par LoRa
  et le mesh MeshCore, piloté depuis le téléphone en Bluetooth.
- **Signature** : *Le réseau, sans le réseau.*
- **Personnalité** : hardware premium, minimal, très sombre, tranché. Un objet calme qui
  ne montre que ce qui sert ; la technique se devine, elle ne s'exhibe pas.

## 2. Le signe : Chirp

Un **chirp LoRa** : une onde continue dont la fréquence monte. C'est la modulation même
de LoRa (étalement de spectre par chirp) ; les gens du mesh la reconnaissent, les autres
y voient un signal qui accélère.

- Géométrie **unique** : `mark.py` (grille 64, axe de x = 8 à 56, amplitude 12,
  2,5 cycles, phase 2π(t + 1,5 t²), trait 5,5, bouts et jonctions ronds). Elle part et
  finit sur l'axe. Tout export, toute gravure en dérive ; on ne la redessine jamais.
- Le signe est un **trait**, jamais une forme pleine ni un contour.
- **Zone de protection** : la moitié de la hauteur du signe tout autour.
- **Tailles minimales** : signe 12 px à l'écran, 10 mm de large en gravure ; lockup 72 px.

## 3. Logotype et lockup

- **Logotype** vectorisé (aucune police nécessaire) : `ez` Archivo largeur 100 graisse 300,
  `CORE` Archivo largeur 125 graisse 800, interlettrage + 0,04 em. Le contraste fin/large
  est la signature typographique : ne pas l'adoucir.
- **Lockup** : signe à gauche, hauteur = hauteur de capitale de `CORE`, écart 0,55 × cette
  hauteur. Le signe ne passe jamais au-dessus ni à droite du mot.
- Fichiers (`logo/`, SVG + PNG, `white` = Givre pour fond sombre, `black` = Carbone) :
  `ezcore-mark-*`, `ezcore-wordmark-*`, `ezcore-lockup-*`, `ezcore-favicon.svg` (+ 32/180/512 px).
- Régénérer : `cd brand && uv run --with fonttools python gen_brand.py` (PNG : `rsvg-convert`).

## 4. Couleurs

Thème **sombre par défaut** ; le clair n'existe que pour l'impression et les documents.

| Nom | Hex | Usage |
|---|---|---|
| Carbone | `#0A0A0B` | fond, matière de l'objet |
| Graphite | `#151517` | surfaces, cartes, dock |
| Ardoise | `#2B2B2E` | filets, séparateurs, gravures sur fond sombre |
| Cendre | `#8E8D89` | texte secondaire, légendes |
| Givre | `#ECECEA` | texte, signe sur fond sombre |
| Or pogo | `#C9A54C` | accent **rare** : seuls les contacts dorés, un état « connecté » |

- Une surface ne montre jamais plus de deux tons de gris + Givre. L'Or pogo n'apparaît
  qu'une fois par écran ou par objet, et jamais en aplat.
- Rouge et vert des LED sont fonctionnels (charge, état), pas des couleurs de marque.

## 5. Typographie

- **Archivo** (OFL, `fonts/`) : titres en largeur 125 graisse 700–800, capitales et
  interlettrage + 0,02 à 0,04 em, avec parcimonie ; texte courant en largeur 100 graisse 400.
- **IBM Plex Mono** : données, cotes, références, légendes techniques.
- Pas de troisième famille.

## 6. Sur l'objet

- **Coque** : PA12 noir (Carbone), face avant nue sauf le signe Chirp **en creux**
  (0,2 à 0,3 mm, trait ≥ 0,6 mm). Un seul signe visible par objet, aucun texte sur la face avant.
- **Dos** : le côté technique (pogo, LED, bouton) sur un seul axe, affleurant ; les
  contacts dorés du pogo sont le seul bijou.
- **Dock** : même matière, même signe en creux, un seul endroit visible.
- Gravure légale (CE, références) : sous l'objet, en IBM Plex Mono, Ardoise sur Carbone.

## 7. Mouvement

- **Signe qui se trace** : `stroke-dashoffset` de gauche à droite, 900 ms,
  `cubic-bezier(0.22, 1, 0.36, 1)`. C'est l'ouverture d'un écran, une seule fois.
- **Chargement** : le chirp défile en boucle (1,6 s, linéaire), comme un signal reçu.
- N'animer que `transform`, `opacity`, `stroke-dashoffset` ; respecter
  `prefers-reduced-motion` (état final immédiat).

## 8. Ton

- Français, tutoiement, phrases courtes, verbes concrets. On dit ce que l'objet fait
  (« Envoie un message sans réseau »), pas ce qu'il est (« solution de communication »).
- Zéro superlatif, zéro jargon gratuit : « LoRa » et « mesh » oui, quand ils aident.

## 9. À ne pas faire

- Recolorer le signe en dégradé, l'entourer d'un cercle ou d'un carré (hors favicon).
- Déformer l'onde, changer son nombre de cycles, la remplir.
- Ajouter un bandeau, un liseré ou une couleur vive « pour égayer ».
- Mettre le nom et le signe sur la même face de l'objet.
