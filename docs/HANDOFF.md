# HANDOFF — Reprise du développement ezCORE (V1 validée → Focus Apps)

> **Date** : 2026-12-19  
> **Branche** : `main` (synchronisée avec `origin/main`)  
> **Objectif de ce document** : permettre à une autre machine (Omarchy / workstation) et à une nouvelle session d'agent de reprendre immédiatement le chantier **Apps** (Desktop Tauri v2, Mobile iOS/Android, Web/PWA, polish UX/features) sur une **V1 Firmware + Core Rust déjà validée de bout en bout sur silicium réel**.

---

## 0. État V1 validé sur matériel réel (2026-12-19)

Tout le socle **Firmware + Protocole + Core Rust + CLI + App Desktop V1** est implémenté, testé et flashé sur le kit **Seeed XIAO nRF52840 + Wio-SX1262 DevKit** :

### Validations automatisées & matérielles passées
- **Workspace Rust** (`cargo test --workspace` : **28/28**, `clippy -D warnings` : **0 warning**, `rustfmt` OK) :
  - `crates/ezcore-proto` : protocole MeshCore Companion + extensions vendor `0xE0..0xEF` + `CMD_SET_RADIO_PARAMS (0x0B)` + `CMD_GET_STATS (0x38)`, validé contre `protocol/test_vectors.json`.
  - `crates/ezcore-core` : `UsbSerialTransport`, `BleNusTransport` (`btleplug`), `TransportMux` (**priorité USB > BLE**), `EzCoreClient` (auto-détection ezCORE vs MeshCore standard), moteur OTA DFU complet (**USB Serial DFU + UF2 + BLE Legacy `0x1530` & Secure `0xFE59`** + garde batterie ≥ 25 %).
  - `crates/ezcore-cli` : `scan`, `status`, `advert`, `chat`, `config`, `dfu`, `ota`, `inspect`.
- **Firmware PlatformIO** (`firmware/`, `pio test -e native` : **8/8** sur `protocol/test_vectors.json`, builds `ezcore_devkit` & `ezcore_v5` OK — RAM 47,8 %, Flash 45,1 %) :
  - Socle upstream MeshCore `0ec9083` vendored proprement dans `firmware/upstream/meshcore/` + couche propriétaire `firmware/src/ezcore/`.
  - `NRF_WDT` 30 s, arbitrage **USB > BLE** (`EzDualTransportInterface`), BLE BAS `0x180F` + `BLEDfu`, file circulaire LittleFS 64 trames (`EzQueue`), machine à états bouton `SW1` + PWM LED `D1`/`D2`, `ENABLE_ADVERT_ON_BOOT=0`, défaut radio **EU/FR Narrow (`869.618 MHz / 62.5 kHz / SF8 / CR8 / 22 dBm`)**.
  - `post_build_ota.py` génère `.hex`, `.uf2`, `_dfu.zip` et `manifest.json` dans `firmware/dist/`.
  - **Magic BLE OTA Adafruit nRF52840 vérifié** : **`0xA8`** (`enterOTADfu()`), flash OTA sans fil complet validé sur carte réelle (319 716 octets via `AdaDFU 0x1530`, CRC OK, reboot & reconnexion auto).
  - **Pinout LoRa vérifié au désassembleur & comparé au firmware MeshCore officiel** (`Xiao_nrf52_companion_radio_ble`) : 100 % identique (`D1=DIO1`, `D2=RST`, `D3=BUSY`, `D4=NSS`, `D5=RF_SW`, `D8..D10=SPI`). La carte DevKit est re-flashée avec **`ezcore_devkit`** prêt à l'emploi.
- **App Desktop Tauri v2** (`apps/ezcore-app/`, `npm run typecheck && lint && build` : **0 erreur/warning**) :
  - Stack : **React 19 + TypeScript strict + Tailwind v4 + Radix UI + Motion + Biome**, design tokens strictement alignés sur [`brand/BRANDING.md`](../brand/BRANDING.md) (`Carbone #0A0A0B`, `Graphite #151517`, `Ardoise #2B2B2E`, `Cendre #8E8D89`, `Givre #ECECEA`, `Or pogo #C9A54C` chirurgical, **Archivo** + **IBM Plex Mono**, signe **Chirp** animé).
  - Backend Tauri v2 (`src-tauri/src/lib.rs`) : 17 commandes IPC + 6 événements temps réel reliés à `ezcore-core`.
  - Écrans V1 fonctionnels : `ConnectView`, `MessagesView` (défaut sur `#Public` si 0 contact, auto-drain `PUSH_MSG_WAITING`), `DeviceView` (batterie, dock, profil énergie, LED/bouton, presets LoRa 1 clic + télémétrie RF live `Bruit RF` / `RX` / `TX`), `OtaView` (USB/BLE/UF2).

### Prochain chantier prioritaire : **Focus Apps**
1. **Desktop App (`apps/ezcore-app`) — Polish produit & features V1.5/V2** :
   - Persistance locale de l'historique des messages/contacts/canaux (SQLite ou IndexedDB/Tauri Store), recherche, notifications natives OS, gestion complète des canaux privés (ajout/partage PSK/QR code) et découverte de nœuds (`Zero-Hop DISCOVER_REQ` `0x37`/`0x80` avec affichage RSSI/SNR des répéteurs voisins).
   - Carte des nœuds reçus (position lat/lon des adverts) & graphe de routage / trace path (`CMD_SEND_TRACE_PATH`).
   - Raffinement UX/animations, raccourcis clavier, packaging distribuable (AppImage/deb/pacman, macOS `.dmg`, Windows `.msi`).
2. **Mobile (`iOS` / `Android`) & Web/PWA** :
   - Initialiser Tauri v2 Mobile (`npm run tauri android init` / `ios init`) avec transport BLE natif (background BLE + notifications locales).
   - Mode Web/PWA (Web Bluetooth + Web Serial sur Chromium) partageant les mêmes composants UI et le codec `ezcore-proto` compilé en WASM.
3. **Validation hardware restante (quand breadboard / PCB V5 / 2e nœud disponibles)** :
   - Tester `ezcore_v5` sur breadboard (LED `D6`/`D7`, bouton `SW1`, mode charge seule sur dock).
   - Test RF point-à-point avec un 2e module LoRa (ou test extérieur en vue dégagée vers La Défense/Paris).

---

## 1. Résumé du projet & décisions validées

**ezCORE** est un porte-clés compagnon **MeshCore** (LoRa EU868 + BLE) basé sur :
- **MCU** : Seeed **XIAO nRF52840**
- **Radio LoRa** : Seeed **Wio-SX1262** (brochage 100 % identique à la variante MeshCore `Xiao_nrf52`)
- **Batterie** : LiPo **702030 400 mAh** (chargeur BQ25101 intégré au XIAO, 100 mA)
- **Interface PCB fini (V5)** : 1 bouton `SW1` (`D0`), 2 LED `D1` rouge (`D6`) / `D2` verte (`D7`), pogo magnétique 4P `J5` (VBUS/GND/D+/D− + ESD `U3`), interrupteur batterie `SW3`.
- **Identité visuelle** : [`brand/BRANDING.md`](../brand/BRANDING.md) — thème sombre (`Carbone #0A0A0B`, `Graphite #151517`, `Ardoise #2B2B2E`, `Cendre #8E8D89`, `Givre #ECECEA`, `Or pogo #C9A54C`), polices **Archivo** + **IBM Plex Mono**, signe **Chirp**.

### Choix techniques actés
1. **Apps (Desktop Linux/macOS/Windows + Mobile iOS/Android + Web/PWA)** :
   - Cœur métier **100 % Rust partagé** (`crates/ezcore-proto` + `crates/ezcore-core`).
   - App **Tauri v2** (`apps/ezcore-app`) : backend natif Rust compilé sur chaque OS (+ plugins natifs Swift/Kotlin sur iOS/Android pour BLE background & notifications) + UI web unique (qui sert aussi en Web/PWA avec WASM sur Chromium).
2. **Firmware** :
   - **PlatformIO** (`firmware/`) sur base **Adafruit nRF52 / SoftDevice S140 + moteur MeshCore C++** (pour 100 % de compatibilité réseau/crypto MeshCore dès le jour 1), avec une couche système/UX ezCORE dédiée.
   - Deux profils dans `platformio.ini` : `ezcore_devkit` (LED internes du XIAO) et `ezcore_v5` (LED externes `D6`/`D7` + bouton `D0` — **utilisable aussi sur la breadboard !**).
3. **Les 6 features cibles** (spécifiées en détail dans [`docs/specs/`](specs/)) :
   - **BLE basse conso façon montre connectée** : `Connection Interval` 100–200 ms + `Slave Latency` 4 (réveil BLE ~1×/s, push immédiat dès qu'un paquet LoRa arrive) + file circulaire persistante en RAM/Flash (0 perte de données hors portée).
   - **Priorité USB > BLE sur Desktop** : détection hardware `VBUS` + `USB_CDC_READY` (distingue PC vs chargeur mural) + `TransportMux` dans `ezcore-core` qui bascule automatiquement sur USB quand le tag est posé sur le dock et revient sur BLE au retrait.
   - **Bouton `SW1` + LED `D1`/`D2`** : 1 clic (état), 2 clics (advert), 3 clics (toggle BLE), appui 2 s (appairage 60 s), appui 3,5 s (System OFF + mode "charge seule" sur dock via `GPREGRET = 0xA1`), appui 9 s (DFU), garde bouton coincé 15 s.
   - **Firmware moderne ezCORE** : sobre (LED éteintes au repos), haute réactivité, profils d'énergie.
   - **OTA double voie** : via **Dock USB** (Serial DFU transparent + secours UF2) ET via **Bluetooth** (Nordic BLE DFU `0xFE59` intégré au bootloader Adafruit nRF52, avec garde batterie `≥ 25 %`).
   - **100 % rétrocompatible apps MeshCore classiques** : service BLE NUS (`6E400001-...`) + framing série MeshCore (`<`/`>`) intacts ; extensions ezCORE isolées sur les opcodes vendor `0xE0..0xEF`.

---

## 2. Câblage de la Breadboard (Kit Seeed XIAO nRF52840 + Wio-SX1262)

Pour reproduire **exactement** le PCB fini **ezCORE V5** sur breadboard avec le kit de dev :

### Schéma de câblage
```
  [ XIAO nRF52840 ]
    │
    ├── D0 (P0.02) ────[ Bouton poussoir SW1 ]──── GND
    │                   (pas de résistance : INPUT_PULLUP interne)
    │
    ├── 3V3 ──┬──[ R1 = 330 Ω ]──►|── (LED Rouge D1) ──► D6 (P1.11)
    │         │                  (+) (-)
    │         │
    │         └──[ R2 = 1 kΩ  ]──►|── (LED Verte D2) ──► D7 (P1.12)
    │                            (+) (-)
    └── GND
```

### Règles & précautions importantes
1. **Sens des LED (Actives à l'état BAS)** :
   - **Anode (+, patte longue)** → côté **`3V3`** (via la résistance).
   - **Cathode (−, patte courte / méplat)** → vers **`D6`** (rouge) ou **`D7`** (verte).
   - Si tu n'as pas de `1 kΩ` pour la verte, n'importe quelle valeur entre `330 Ω` et `1 kΩ` fonctionne très bien pour tester.
2. **Broches RÉSERVÉES par le Wio-SX1262 (ne pas câbler dessus)** :
   - `D1` (DIO1), `D2` (RST), `D3` (BUSY), `D4` (NSS), `D5` (RXEN), `D8` (SCK), `D9` (MISO), `D10` (MOSI).
3. **⚠️ Antenne LoRa OBLIGATOIRE** :
   - **Ne jamais activer l'émission LoRa (TX / Advert) sans l'antenne IPEX branchée sur le Wio-SX1262** (risque de griller l'étage PA).
4. **Cible PlatformIO à utiliser avec cette breadboard** :
   - Utilise directement **`-e ezcore_v5`** (puisque `SW1` est sur `D0` et `D1`/`D2` sont sur `D6`/`D7`, identique au PCB final !).
   - Sans breadboard (kit nu), utilise **`-e ezcore_devkit`** (utilise les LED intégrées du XIAO).
5. **Récupération si le firmware plante / bloque l'USB** :
   - **Double-clic rapide sur le petit bouton RESET** du XIAO → il monte en bootloader UF2 (`XIAO-SENSE` / `XIAO-nRF52`) et accepte immédiatement un nouveau flash.

---

## 3. État actuel du dépôt (ce qui est prêt)

### Documentation & Specs
- [`docs/specs/00-architecture.md`](specs/00-architecture.md)
- [`docs/specs/01-protocol.md`](specs/01-protocol.md)
- [`docs/specs/02-power-and-connectivity.md`](specs/02-power-and-connectivity.md)
- [`docs/specs/03-button-and-leds.md`](specs/03-button-and-leds.md)
- [`docs/specs/04-ota-and-firmware.md`](specs/04-ota-and-firmware.md)
- [`docs/TODO.md`](TODO.md) (inclut la tâche hardware : **ajouter 2 résistances 5,1 kΩ sur CC1/CC2** du dock/nomade pour le support USB-C ↔ USB-C).

### Workspace Rust ([`Cargo.toml`](../Cargo.toml)) — **Compile sans warning, 6/6 tests OK**
- `crates/ezcore-proto/` (`no_std` + `alloc`) :
  - `uuids.rs` : NUS, BAS, Nordic DFU `0xFE59`.
  - `framing.rs` : codec USB `<`/`>` + `FrameDecoder` streaming (testé).
  - `opcodes.rs` & `types.rs` : opcodes MeshCore + `EzCommand`, `EzCapabilities`, `EzStatus`, `EzEvent`, `PowerFlags`, `DfuMode` (testé).
- `crates/ezcore-core/` :
  - `transport.rs` : trait async `Transport`.
  - `mux.rs` : `TransportMux` avec priorité **USB > BLE** et fallback auto (testé).
  - `ota.rs` : garde batterie `≥ 25 %` + planificateur de chunks DFU (testé).
- `crates/ezcore-cli/` :
  - Binaire `ezcore` minimal (`ezcore inspect` vérifié).

### App Tauri v2 (`apps/ezcore-app/`) — **Scaffold prêt (non encore `npm install`)**
- Frontend `index.html` + `src/styles.css` (palette `BRANDING.md`) + `src/main.ts`.
- Backend `src-tauri/src/lib.rs` relié à `ezcore-core` (`TransportMux`).

### Firmware PlatformIO (`firmware/`) — **Scaffold prêt (non encore compilé/flashé)**
- `platformio.ini` : envs `ezcore_devkit` et `ezcore_v5` (`nordicnrf52` / `xiaoble_adafruit`).
- `src/board_config.h` : pinout exact V5 & devkit + magics `GPREGRET`.
- `src/ez_button.h/.cpp` : machine à états complète (debounce 25 ms, 1/2/3 clics, 2 s / 3,5 s / 9 s, garde 15 s).
- `src/ez_leds.h/.cpp` : moteur de patterns LED.
- `src/ez_dfu.h/.cpp` : entrée UF2 (`0x57`), Serial DFU (`0x4E`), BLE OTA (`0xB1`), System OFF (`0xA1` + réveil `SW1`), détection `VBUS`.
- `src/main.cpp` : squelette fonctionnel avec gestion bouton, LED et mode "charge seule" sur dock.
- `scripts/post_build_ota.py` : hook post-build vers `firmware/dist/`.

---

## 4. Setup rapide sur la machine de test

### Prérequis
- **Rust** (`rustup` / `cargo`, edition 2024)
- **PlatformIO** (`pipx install platformio` ou `uv tool install platformio`)
- **Node.js** (v20+) + dépendances système Tauri v2 (sous Linux : `webkit2gtk`, `libdbus-1-dev`, `libudev-dev`)
- **Permissions Linux** (pour flasher/lire le port USB sans `sudo`) :
  ```bash
  sudo usermod -aG dialout,uucp "$USER"   # puis déconnexion/reconnexion
  ```

### Commandes de vérification immédiate
```bash
# 1. Vérifier le workspace Rust
cargo test --workspace
cargo run -p ezcore-cli -- inspect

# 2. Compiler et flasher le firmware sur le kit + breadboard
cd firmware
pio run -e ezcore_v5 -t upload
pio device monitor

# 3. Lancer l'app Desktop Tauri (une fois les drivers branchés)
cd apps/ezcore-app
npm install
npm run tauri dev
```

---

## 5. Plan d'exécution recommandé pour la prochaine session

Ordre optimal pour valider le matériel vite puis construire dessus :

1. **Test matériel immédiat (Breadboard + `firmware/`)**
   - Compiler `pio run -e ezcore_v5 -t upload` (corriger tout détail de SDK `xiaoble_adafruit` / `digitalPinToPinName` si nécessaire).
   - Valider physiquement sur la breadboard : 1/2/3 clics, appui 2 s (clignotement appairage), appui 3,5 s (System OFF + réveil par clic), appui 9 s (passage bootloader UF2).
   - Valider le mode **"charge seule"** : éteindre au bouton, débrancher/rebrancher USB → vérifier qu'il reste en LED charge et s'éteint au retrait.
2. **Intégrer le cœur MeshCore dans `firmware/`**
   - Ajouter MeshCore (ou RadioLib SX1262 + BLE NUS + USB CDC) dans `firmware/`.
   - Implémenter `src/ez_proto.h/.cpp` pour répondre à `0xE0` (`EZ_GET_CAPS`), `0xE1` (`EZ_GET_STATUS`), `0xE6` (`EZ_ENTER_DFU`), `0xE7` (`EZ_POWER_OFF`).
   - Implémenter la négociation BLE basse conso (`sd_ble_gap_conn_param_update` : 100–200 ms, slave latency 4) et l'arbitrage `USB_CDC_READY` > BLE.
   - Vérifier la **rétrocompatibilité** en connectant l'app MeshCore officielle sur le kit.
3. **Drivers réels dans `crates/ezcore-core` + `crates/ezcore-cli`**
   - Implémenter `UsbSerialTransport` (`serialport` + `FrameDecoder`) et `BleNusTransport` (`btleplug`).
   - Ajouter dans `ezcore-cli` : `scan`, `status`, `advert`, `dfu`.
   - Tester en vrai le **handoff automatique USB > BLE** (connecté en BLE → branchement USB → bascule USB → débranchement → retour BLE).
4. **Pipeline OTA (USB + BLE)**
   - Compléter `firmware/scripts/post_build_ota.py` pour générer `.uf2` et `_dfu.zip` (`adafruit-nrfutil`).
   - Implémenter le client Nordic DFU (`0xFE59` BLE + Serial DFU) dans `crates/ezcore-core/src/ota.rs`.
   - Faire une vraie mise à jour OTA BLE sur le kit de dev !
5. **App Tauri v2 (`apps/ezcore-app/`)**
   - Connecter l'UI aux commandes `ezcore-core` (scan, connexion auto USB > BLE, chat/contacts MeshCore, panneau ezCORE LED/bouton/batterie, bouton OTA).
   - Initialiser les cibles mobiles (`npm run tauri ios init` / `npm run tauri android init`) + plugins natifs BLE background.

---

## 6. Points de vigilance / TODO ouverts

- **Hardware Dock ([`docs/TODO.md`](TODO.md))** : ajouter **2 résistances 5,1 kΩ (CC1/CC2 → GND)** sur l'embase USB-C du dock/nomade pour supporter USB-C ↔ USB-C (actuellement seul USB-A → USB-C fonctionne).
- **Hardware PCB V5** : penser à vérifier l'antenne LoRa FPC 868 MHz dans la coque alternative avant série (voir [`README.md`](../README.md)).
- **Git** : avant de changer de machine, penser à commiter/pusher les fichiers créés (`docs/specs/`, `docs/TODO.md`, `docs/HANDOFF.md`, `Cargo.toml`, `Cargo.lock`, `crates/`, `apps/`, `firmware/`, `.gitignore`).
