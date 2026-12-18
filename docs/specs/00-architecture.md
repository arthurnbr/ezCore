# 00 — Architecture globale ezCORE

> **Identité** : voir [`brand/BRANDING.md`](../../brand/BRANDING.md).  
> **Hardware V5** : voir [`README.md`](../../README.md) (`XIAO nRF52840` + `Wio-SX1262` + LiPo 702030 400 mAh + `SW1` D0 + `D1`/`D2` D6/D7 + pogo `J5`).

## 1. Principes directeurs

1. **Un seul cœur métier en Rust (`ezcore-core`)** partagé par toutes les cibles : Desktop (Linux, macOS, Windows), Mobile (iOS, Android), Web (WASM) et CLI.
2. **Compilé en natif partout** : Tauri v2 compile le backend Rust en binaire natif sur chaque OS, avec plugins Swift/Kotlin sur mobile pour le BLE en arrière-plan et les notifications. La même UI web tourne aussi en PWA/WASM sur navigateurs Chromium.
3. **100 % rétrocompatible MeshCore** : toute app MeshCore classique peut se connecter à un tag ezCORE (BLE NUS ou USB série). Les fonctions propres à ezCORE passent par un superset non-destructif.
4. **Deux cibles firmware dès le jour 1** : `ezcore_devkit` (kit Seeed XIAO + Wio-SX1262) et `ezcore_v5` (PCB fini), compilées et flashées via **PlatformIO**.

## 2. Découpage du monorepo

```
ezCore/
├── brand/                    # Identité visuelle, Chirp, polices, logos
├── hardware/                 # KiCad, BOM, coques 3D, dock, adaptateur nomade
├── docs/
│   ├── TODO.md               # Tâches ouvertes (ex. résistances CC 5,1 kΩ dock)
│   └── specs/
│       ├── 00-architecture.md
│       ├── 01-protocol.md
│       ├── 02-power-and-connectivity.md
│       ├── 03-button-and-leds.md
│       └── 04-ota-and-firmware.md
├── crates/
│   ├── ezcore-proto/         # Codec binaire MeshCore + extensions ezCORE (no_std)
│   ├── ezcore-core/          # Client unifié : TransportMux (USB > BLE), sync, OTA DFU
│   └── ezcore-cli/           # Outil terminal pour tester/flasher sur devkit & V5
├── apps/
│   └── ezcore-app/           # App Tauri v2 (Desktop + Mobile + Web/WASM)
└── firmware/                 # Firmware PlatformIO (base MeshCore + couche ezCORE)
```

## 3. Séparation des responsabilités

| Couche | Langage | Rôle |
|---|---|---|
| `ezcore-proto` | Rust (`no_std` + `alloc`) | Sérialisation/désérialisation des trames `<` / `>`, opcodes MeshCore et extensions ezCORE (`0xE0..0xEF`), CRC/validation. |
| `ezcore-core` | Rust (`async`) | Trait `Transport`, `TransportMux` (priorité USB > BLE + handoff transparent), file de messages, état du nœud, moteur OTA DFU. |
| `ezcore-cli` | Rust | Outil dev/debug rapide : scan BLE/USB, monitor série, envoi d'advert, commandes ezCORE, test OTA. |
| `ezcore-app` (backend) | Rust (Tauri v2) | Pont vers `ezcore-core`, drivers natifs (`btleplug`, `serialport`), stockage local, commandes IPC Tauri. |
| `ezcore-app` (mobile) | Swift / Kotlin (plugins Tauri) | `CBCentralManager` (iOS State Restoration), Android BLE Foreground Service, notifications locales. |
| `ezcore-app` (UI) | Web (TS/HTML/CSS, thème Carbone/Givre/Or pogo) | Interface unique Desktop + Mobile + Web/PWA, respectant `BRANDING.md`. |
| `firmware` | C++ (PlatformIO) | Base radio/crypto MeshCore + couche ezCORE (LED `D1`/`D2`, bouton `SW1`, arbitrage USB/BLE, mode charge dock, OTA DFU). |

## 4. Matrice de support des transports

| Plateforme | BLE | USB Série | OTA BLE | OTA USB (DFU/UF2) | Background BLE |
|---|---|---|---|---|---|
| Linux (Tauri) | `btleplug` (BlueZ) | `serialport` | ✅ | ✅ | N/A |
| macOS (Tauri) | `btleplug` (CoreBT) | `serialport` | ✅ | ✅ | N/A |
| Windows (Tauri) | `btleplug` (WinRT) | `serialport` | ✅ | ✅ | N/A |
| iOS (Tauri) | CoreBluetooth plugin | — | ✅ | — | ✅ (State Restoration) |
| Android (Tauri) | Android BLE plugin | USB OTG (optionnel) | ✅ | Optionnel | ✅ (Foreground Service) |
| Web / PWA (Chromium) | WebBluetooth | WebSerial | ✅ | ✅ (Serial DFU) | ❌ |
