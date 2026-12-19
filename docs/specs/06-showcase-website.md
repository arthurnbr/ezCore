# 06 — Spécification du site vitrine **ezCORE** (`apps/ezcore-web`)

> **Statut** : Référence d'implémentation — v1.0  
> **Identité** : Strictement conforme à `brand/BRANDING.md` (« Monolithe Silencieux »)  
> **Signature** : *Le réseau, sans le réseau.*

---

## 1. Objectif & Positionnement

Le site vitrine **ezCORE** présente l'objet matériel (galet MeshCore EU868 + BLE), son écosystème physique (**Dock 24°** et **Adaptateur Nomade**), son application compagnon (`apps/ezcore-app`) et son ADN **100 % Open Hardware**.

### Principes directeurs (`brand/BRANDING.md`)
- **Nom** : toujours **ezCORE** (`ez` en minuscules, `CORE` en capitales, sans espace).
- **Ton** : français, tutoiement, phrases courtes, verbes concrets, zéro superlatif marketing.
- **Palette stricte** (thème sombre par défaut) :
  - Carbone `#0A0A0B` — fond principal et matière PA12
  - Graphite `#151517` — surfaces, cartes, dock
  - Ardoise `#2B2B2E` — filets 1 px, séparateurs, gravures
  - Cendre `#8E8D89` — texte secondaire, légendes
  - Givre `#ECECEA` — texte principal, signe Chirp
  - Or pogo `#C9A54C` — accent **rare** (max 1 apparition marquante par écran : statut actif, contacts dorés, paquet acquitté ; jamais en grand aplat)
  - LEDs fonctionnelles uniquement : Rouge `#D93025` (charge / alerte), Vert `#22C55E` (état / advert)
- **Typographie (2 familles max)** :
  - **Archivo** (variable `wdth` 100–125, `wght` 300–800) : titres en `wdth 125`, `wght 800`, capitales, `+0.03em` ; corps en `wdth 100`, `wght 400`.
  - **IBM Plex Mono** : données, cotes, fréquences, télémétrie, références BOM.
- **Mouvement** : uniquement `transform`, `opacity`, `stroke-dashoffset`. Respect strict de `prefers-reduced-motion: reduce`.

---

## 2. Architecture de la page (7 Actes narratifs + Modales)

| # | Section / Acte | Rôle | Expérience & Assets |
|---|---|---|---|
| **0** | **Navbar sticky + Barre de signal** | Navigation minimaliste + statut | Lockup `ezCORE`, 4 ancres (`Objet`, `Hors réseau`, `Écosystème`, `Open Source`), toggle `AUDIO: OFF/ON` (Web Audio Chirp Synth), double micro-LED d'état, CTA `Batch 01` (point Or pogo `#C9A54C`), barre de progression 1 px (`01 / 07`). |
| **1** | **Hero Cinématique** (`#hero`) | Choc matériel en < 5 s | Ouverture unique par tracé SVG `stroke-dashoffset` du Chirp (`900 ms`, `cubic-bezier(0.22, 1, 0.36, 1)`). Arrière-plan vidéo/poster `hero_control.webp` + shader/canvas chirp subtil. H1 *« LE RÉSEAU, SANS LE RÉSEAU. »*, CTA `Rejoindre le Batch 01` + `Voir le film` (lightbox sur `ezcore_commercial_1080p.mp4`). Bandeau specs Mono (`EU868 · MeshCore · nRF52840 + SX1262 · 400 mAh · Open Hardware`). |
| **2** | **L'Objet — Scroll-Scrubbing 4 Actes** (`#objet`) | Anatomie en un geste | `<canvas>` épinglé (`320vh` desktop, fallback fluide mobile/reduced-motion) piloté par `seq_scroll_hero` (60 frames WebP optimisées, préchargement 2 passes + `ImageBitmap` + *lerp*). 4 légendes synchronisées : **1. Face commande** (bouton mat, 2 LED, Chirp) → **2. Quatre points d'or** (pogo magnétique) → **3. Open Source à cœur ouvert** (éclaté PCB + LiPo) → **4. Galet refermé**. Suivi d'un triptyque macro (`profile_groove.webp`, `macro_chirp.webp`, `macro_pogo.webp`). |
| **3** | **Hors Réseau — Simulateur Mesh** (`#mesh`) | Preuve d'usage immédiate | Canvas topographique interactif IGN-sombre (courbes de niveau `#2B2B2E`) : switch **« Couper la 4G/5G »**, placement/déplacement de nœuds (ezCORE + relais MeshCore), envoi d'un message / réaction emoji / citation avec propagation d'onde Chirp multi-sauts (RSSI, SNR, hops). Split-screen démontrant la **rétrocompatibilité `05-rich-messaging-and-peer-caps.md`** (vue ezCORE enrichie vs vue MeshCore standard propre + inspecteur trame `EZR1` 12 octets). |
| **4** | **Playground Hardware 3D (`SW1` + LEDs + Dock)** (`#playground`) | Ressentir l'objet calme | Viewer Three.js temps réel chargeant `ezcore-traveler.glb` (chargé en *lazy* à l'intersection) avec vraie machine à états du bouton `SW1` (`03-button-and-leds.md` : 1 clic état, 2 clics Advert LoRa, 3 clics BLE, 2 s appairage, 3,5 s System OFF, 9 s DFU, > 15 s easter egg poche), bascule **Dock USB / Chargeur mural / Nomade** (arbitrage `TransportMux` USB > BLE), presets caméra et journal firmware en `IBM Plex Mono`. |
| **5** | **L'Écosystème — Un seul geste** (`#ecosysteme`) | Famille cohérente | Séquence scroll `seq_dock_drop` (le galet qui glisse dans la fente à 24° + haptique au clic magnétique), puis présentation chorégraphiée des 4 pièces : **Dock 24°** (`dock_hero.webp`), **Adaptateur Nomade** (`nomade_hero.webp`), **ezCORE Galet** (`hero_control.webp`) et **App Compagnon** (aperçu interactif multi-onglets fidèle à `apps/ezcore-app` : Messages, Carte, Appareil, OTA). |
| **6** | **Ingénierie, Autonomie & Open Hardware** (`#open-source`) | Crédibilité HN / Makers | 3 modules concrets : **(a) Explorateur PCB / Éclaté & BOM** (`exploded_open_source.webp` + hotspots interactifs issus de `hardware/fab/BOM.csv` : XIAO nRF52840, Wio-SX1262, LiPo 400 mAh, USBLC6, KMR221, Pogo 4P) ; **(b) Calculateur d'autonomie LiPo 400 mAh** fidèle à `02-power-and-connectivity.md` (Performance / Équilibré / Éco / System OFF / SW3) ; **(c) Comparateur interactif « Coût sur 3 ans »** (ezCORE vs Garmin inReach vs Meshtastic DIY vs Smartphone) + carte **WebSerial / WebBluetooth** (« Connecte ton ezCORE »). |
| **7** | **Batch 01 — Waitlist, Parrainage & Footer** (`#batch`) | Conversion duale | Double voie honnête : **Précommander / Rejoindre le Batch 01** (email + choix pack Solo/Duo/Écosystème/DIY + numéro `#0042` & lien de parrainage *« Un mesh commence toujours à deux »*) et **Le fabriquer toi-même** (liens GitHub, KiCad, CadQuery, JLCPCB). Footer minimaliste avec gravure technique Ardoise (`FREQ: 868 MHz · MOD: LoRa CHIRP · REV: V5`). |

---

## 3. Détails Signature & Easter Eggs

1. **Chirp Synth (Web Audio API)** : audio désactivé par défaut (`AUDIO: OFF`). Une fois activé : micro-chirp LoRa synthétisé (balayage doux passe-bas) sur le clic du logo ou l'envoi d'un message mesh, clic mécanique sec KMR221 sur `SW1`, *clac* feutré au contact du dock.
2. **Mode Hors-Réseau réel (`offline`)** : écoute `window.addEventListener('offline')` + bouton de simulation « Mode avion » dans le footer/mesh → bandeau sobre en `IBM Plex Mono` avec point Or pogo : `RÉSEAU COUPÉ — ezCORE CONTINUE DE TRANSMETTRE.`
3. **Console Développeur (`F12`)** : ASCII art du signe Chirp + specs radio + lien vers `hardware/fab/jlc/`.
4. **Accessibilité & Performance** : `prefers-reduced-motion: reduce` désactive le pinning scroll et affiche des plans fixes nets ; pause automatique de Three.js hors viewport (`IntersectionObserver`).

---

## 4. Architecture Technique (`apps/ezcore-web`)

- **Stack** : Vite 6 + React 19 + TypeScript 5.8 + Tailwind CSS v4 (`@tailwindcss/vite`) + Motion v12 + Three.js + Lucide React + `@fontsource/ibm-plex-mono` + Biome (100 % alignée sur `apps/ezcore-app`).
- **Structure des dossiers** :
  ```text
  apps/ezcore-web/
  ├── index.html
  ├── package.json
  ├── vite.config.ts
  ├── tsconfig.json
  ├── biome.json
  ├── public/
  │   ├── favicon.svg
  │   ├── fonts/Archivo[wdth,wght].ttf
  │   ├── media/
  │   │   ├── stills/*.webp          # 7 rendus Cycles optimisés (1600px, q82)
  │   │   ├── seq_hero/frame_*.webp  # 60 frames 1280x720 WebP q78
  │   │   ├── seq_dock/frame_*.webp  # 60 frames 1280x720 WebP q78
  │   │   ├── logo_reveal.webm
  │   │   └── commercial.mp4         # ou lien/copie optimisée
  │   └── models/ezcore-traveler.glb
  └── src/
      ├── main.tsx
      ├── App.tsx
      ├── styles/theme.css           # Tokens BRANDING.md + fonts
      ├── lib/
      │   ├── sound.ts               # Web Audio API Chirp Synth + KMR221 + Dock clack
      │   ├── firmwareSim.ts         # Machine à états SW1 / LEDs / Dock (03-button-and-leds.md)
      │   ├── bomData.ts             # Données exactes hardware/fab/BOM.csv + specs
      │   └── consoleEasterEgg.ts    # ASCII Chirp F12
      ├── components/
      │   ├── ChirpMark.tsx          # Géométrie exacte mark.py + animation stroke-dashoffset
      │   ├── Navbar.tsx             # Sticky bar + double LED + audio toggle + progression
      │   ├── FilmModal.tsx          # Lecteur cinéma plein écran
      │   ├── OfflineBanner.tsx      # Détection réseau coupé + easter egg
      │   └── ScrollCanvasScrubber.tsx # Composant réutilisable ImageBitmap + lerp
      └── sections/
          ├── HeroSection.tsx
          ├── ObjectScrubSection.tsx # Acte 2 : seq_scroll_hero + triptyque macro
          ├── MeshSimulatorSection.tsx # Acte 3 : carte topo + 4G toggle + split ezCORE/MeshCore
          ├── HardwarePlaygroundSection.tsx # Acte 4 : Three.js GLB + SW1 + LEDs + Dock
          ├── EcosystemSection.tsx   # Acte 5 : seq_dock_drop + Dock/Nomade/App preview
          ├── OpenHardwareSection.tsx # Acte 6 : Explorateur PCB/BOM + Calculateur autonomie + Comparateur 3 ans + WebSerial
          └── BatchFooterSection.tsx # Acte 7 : Waitlist Batch 01 + parrainage + Footer
  ```

---

## 5. Critères d'Acceptation

- `npm run build` (`tsc --noEmit && vite build`) passe avec **0 erreur** dans `apps/ezcore-web`.
- `npm run lint` (`biome check src`) passe proprement.
- Respect strict de `brand/BRANDING.md` (aucune couleur hors palette, `ezCORE` orthographié correctement partout, tutoiement français).
- Tous les médias sont optimisés en WebP léger pour garder le dépôt git raisonnable et les temps de chargement rapides.
- Rendu vérifié en navigateur (desktop & mobile) sans erreur console ni asset manquant (404).
