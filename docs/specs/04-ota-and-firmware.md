# 04 — Firmware PlatformIO & Pipeline OTA (USB + BLE)

## 1. Architecture PlatformIO (`firmware/`)

Le firmware ezCORE s'appuie sur la stack **Adafruit nRF52 / SoftDevice S140** (même socle que MeshCore `Xiao_nrf52`) avec une couche matérielle et UX dédiée :

```
firmware/
├── platformio.ini            # Envs : ezcore_devkit, ezcore_v5
├── scripts/
│   └── post_build_ota.py     # Génère automatiquement .uf2 + _dfu.zip
└── src/
    ├── main.cpp              # Boucle principale, init HW, intégration MeshCore
    ├── board_config.h        # Brochage conditionnel (EZCORE_BOARD_V5 vs DEVKIT)
    ├── ez_leds.h / .cpp      # Driver PWM D1/D2 (V5) ou LED internes (devkit)
    ├── ez_button.h / .cpp    # Machine à états SW1 (debounce, multi-clic, appuis longs)
    ├── ez_power.h / .cpp     # VBUS, USB CDC vs chargeur, GPREGRET, System OFF, BLE params
    ├── ez_proto.h / .cpp     # Codec extensions vendor 0xE0..0xEF
    └── ez_dfu.h / .cpp       # Entrée propre en USB UF2 / Serial DFU / BLE OTA DFU
```

### Deux environnements dans `platformio.ini`
- `pio run -e ezcore_devkit -t upload` → cible le **kit de dev Seeed XIAO + Wio-SX1262** (LED internes du XIAO, bouton optionnel sur D0).
- `pio run -e ezcore_v5 -t upload` → cible le **PCB fini ezCORE V5** (`D1`/`D2` sur D6/D7 en High Drive, `SW1` sur D0, détection VBUS/dock).

## 2. Mécanisme de passage en Bootloader (nRF52840 Adafruit)

Le bootloader Adafruit nRF52840 lit le registre persistant `NRF_POWER->GPREGRET` au reset :

| Valeur `GPREGRET` | Mode au redémarrage | Usage |
|---|---|---|
| `0x57` (`DFU_MAGIC_UF2_RESET`) | **USB Mass Storage UF2** | Glisser-déposer `.uf2` sur le dock |
| `0x4E` (`DFU_MAGIC_SERIAL_ONLY_RESET`) | **USB Serial DFU** | Flash transparent depuis l'app Desktop / WebSerial |
| `0xA8` (`DFU_MAGIC_OTA_RESET`) | **BLE OTA DFU** (service `0x1530` / `0xFE59`) | Mise à jour sans fil depuis iOS / Android / Desktop |
| `0xA1` (`EZCORE_MAGIC_USER_OFF`) | *(lu par notre firmware)* | Flag interne indiquant que l'utilisateur a éteint le tag (pour le mode "charge seule" sur dock) |

## 3. Flux OTA complet

### A. OTA via Bluetooth (Mobile & Desktop)
1. **Pré-vérification** : l'app lit `EZ_GET_STATUS` (`0xE1`). Si `batt_pct < 25` et `charging == false`, l'app bloque l'OTA (sauf flag forcé en mode dev).
2. **Déclenchement** : l'app envoie `EZ_ENTER_DFU(mode=2)`. Le firmware répond `RESP_OK`, écrit `0xB1` dans `GPREGRET`, attend 150 ms, puis appelle `NVIC_SystemReset()`.
3. **Découverte DFU** : le bootloader démarre avec le nom BLE `ezCORE-DFU` (ou `AdaDFU`) et expose le service `0xFE59` (Nordic Secure/Legacy DFU).
4. **Transfert** : `ezcore-core` pousse l'Init Packet (`.dat`) puis le binaire (`.bin`) en paquets avec PRN (*Packet Receipt Notification*) et vérification CRC32.
5. **Validation & Reboot** : le bootloader vérifie le CRC, copie l'image en flash applicative et redémarre sur le nouveau firmware.

### B. OTA via Dock (USB)
- **Automatique (Serial DFU)** : `EZ_ENTER_DFU(mode=1)` (ou ouverture/fermeture du port à **1200 baud**) → `ezcore-core` flashe directement en Nordic Serial DFU sans ouvrir de fenêtre de clé USB.
- **Manuel / Secours (UF2)** : `EZ_ENTER_DFU(mode=0)` (ou double-reset / appui 9 s sur `SW1`) → montage du volume `XIAO-SENSE` / `ezCORE-BOOT`, copie de `ezcore_v5.uf2`.

## 4. Pipeline de release (artéfacts générés)

À chaque build PlatformIO, `scripts/post_build_ota.py` produit dans `firmware/dist/` :
- `ezcore_<board>_v<ver>.hex`
- `ezcore_<board>_v<ver>.uf2` (via `uf2conv.py`)
- `ezcore_<board>_v<ver>_dfu.zip` (via `adafruit-nrfutil dfu genpkg`, prêt pour OTA BLE et Serial DFU)
- `manifest.json` (version, sha256, taille, cible hardware) consommé par l'app pour notifier les mises à jour disponibles.
