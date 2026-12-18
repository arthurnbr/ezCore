# 01 — Protocole filaire & BLE (Rétrocompatible MeshCore)

## 1. Principe : Superset non-destructif

Un tag ezCORE doit fonctionner **sans aucune modification** avec les applications MeshCore classiques (app mobile officielle, web client, `meshcore-cli`).

Pour cela :
1. Le transport BLE conserve exactement le **Nordic UART Service (NUS)**.
2. Le framing binaire sur USB CDC et BLE NUS conserve exactement le format MeshCore Companion.
3. Toutes les commandes propres à ezCORE utilisent une plage d'opcodes **vendor réservée (`0xE0..0xEF`)** que les apps classiques n'envoient jamais.

## 2. Services BLE GATT

### Service standard — Nordic UART Service (NUS)
- **Service UUID** : `6E400001-B5A3-F393-E0A9-E50E24DCCA9E`
- **RX Characteristic** (Host → Tag, Write / Write Without Response) : `6E400002-B5A3-F393-E0A9-E50E24DCCA9E`
- **TX Characteristic** (Tag → Host, Notify) : `6E400003-B5A3-F393-E0A9-E50E24DCCA9E`

### Service standard — Battery Service (BAS, optionnel)
- **Service UUID** : `0x180F` (`Battery Level` `0x2A19`, Read + Notify) — permet à iOS/Android/macOS/Linux d'afficher nativement la batterie du tag dans les réglages Bluetooth.

### Service DFU — Nordic BLE DFU (Bootloader)
- **Service UUID** : `0xFE59` (exposé uniquement après passage en mode DFU).

## 3. Framing des trames (USB CDC)

Identique au protocole MeshCore Companion :

```
Host → Tag :  [ 0x3C ('<') ] [ len_lo ] [ len_hi ] [ payload (len octets) ]
Tag → Host :  [ 0x3E ('>') ] [ len_lo ] [ len_hi ] [ payload (len octets) ]
```

- `len` : entier non signé 16 bits **little-endian** (`1..=255` octets utiles).
- En **BLE NUS**, chaque écriture / notification transporte directement le `payload` (sans l'en-tête 3 octets `</>` + taille, conformément à MeshCore BLE).
- Le premier octet du `payload` est toujours l'**opcode**.

## 4. Opcodes MeshCore standards (résumé)

Les opcodes standards MeshCore (`0x01..0x3F` commandes, `0x00..0x1F` réponses, `0x80..0x8F` push asynchrones) sont routés directement vers le moteur MeshCore :

| Sens | Opcode | Nom | Rôle |
|---|---|---|---|
| Host → Tag | `0x01` | `CMD_APP_START` | Handshake initial, récupère infos nœud |
| Host → Tag | `0x02` | `CMD_SEND_TXT_MSG` | Envoi d'un message texte direct |
| Host → Tag | `0x03` | `CMD_SEND_CHANNEL_TXT_MSG` | Envoi sur un canal |
| Host → Tag | `0x04` | `CMD_GET_CONTACTS` | Liste des contacts |
| Host → Tag | `0x05` | `CMD_GET_DEVICE_TIME` | Horloge RTC du tag |
| Host → Tag | `0x06` | `CMD_SET_DEVICE_TIME` | Synchronisation heure |
| Host → Tag | `0x07` | `CMD_SEND_SELF_ADVERT` | Diffusion d'un advert |
| Host → Tag | `0x0A` | `CMD_SYNC_NEXT_MESSAGE` | Dépile le prochain message stocké |
| Host → Tag | `0x14` | `CMD_GET_BATT_AND_STORAGE` | Tension batterie + stockage |
| Tag → Host | `0x00` | `RESP_OK` | Acquittement générique |
| Tag → Host | `0x01` | `RESP_ERR` | Erreur + code |
| Tag → Host | `0x05` | `RESP_SELF_INFO` | Clé publique, nom, params radio |
| Tag → Host | `0x83` | `PUSH_MSG_WAITING` | Notification : messages en attente dans la file |

## 5. Extensions vendor ezCORE (`0xE0..0xEF`)

Toutes les réponses ezCORE utilisent l'opcode réponse `0xE0` suivi de l'opcode de la requête d'origine (ou `RESP_ERR` si non supporté).

| Opcode | Nom | Requête (Host → Tag) | Réponse (Tag → Host) |
|---|---|---|---|
| `0xE0` | `EZ_GET_CAPS` | *(vide)* | `proto_ver (u8)`, `hw_rev (u8: 0=devkit, 1=v5)`, `fw_major/minor/patch (3×u8)`, `features_mask (u32 LE: bit0=ble_watch, bit1=usb_arbiter, bit2=ble_ota, bit3=usb_serial_dfu, bit4=pwm_leds, bit5=persistent_queue, bit6=hw_wdt)` |
| `0xE1` | `EZ_GET_STATUS` | *(vide)* | `batt_mv (u16 LE)`, `batt_pct (u8)`, `power_flags (u8: bit0=vbus, bit1=usb_cdc, bit2=charging, bit3=dock_charge_only)`, `ble_state (u8)`, `unread_count (u16 LE)`, `active_transport (u8: 0=none, 1=ble, 2=usb)` |
| `0xE2` | `EZ_SET_POWER_PROFILE` | `profile (u8: 0=performance, 1=balanced_watch, 2=eco, 3=deep_eco)` | `RESP_OK` |
| `0xE3` | `EZ_SET_LED_CONFIG` | `enabled (u8)`, `brightness (u8: 0..100)`, `unread_blink (u8)` | `RESP_OK` |
| `0xE4` | `EZ_SET_BUTTON_CONFIG` | `double_click_action (u8)`, `triple_click_action (u8)` | `RESP_OK` |
| `0xE5` | `EZ_BLE_CONTROL` | `action (u8: 0=disconnect, 1=enter_pairing_60s, 2=clear_bonds)` | `RESP_OK` |
| `0xE6` | `EZ_ENTER_DFU` | `mode (u8: 0=usb_uf2, 1=usb_serial_dfu, 2=ble_ota_dfu)`, `force_low_batt (u8)` | `RESP_OK` (puis reboot après 150 ms) ou `RESP_ERR(0x10 = EZ_LOW_BATT)` |
| `0xE7` | `EZ_POWER_OFF` | *(vide)* | `RESP_OK` (puis System OFF après 150 ms) |
| `0xEF` | `EZ_PUSH_EVENT` *(Tag → Host)* | — | `event_id (u8: 1=usb_attached, 2=usb_detached, 3=button_pressed, 4=charge_changed, 5=low_batt)`, `arg (u8)` |

> **Vecteurs binaires partagés (contrat verrouillé)** : [`protocol/test_vectors.json`](../../protocol/test_vectors.json) — validé à la fois par `crates/ezcore-proto` (Rust) et par les tests unitaires natifs de `firmware/` (C++).

### Découverte côté App ezCORE
1. Connexion BLE ou USB → envoi de `CMD_APP_START` (`0x01`) pour récupérer la clé publique (identité unique du nœud).
2. Envoi de `EZ_GET_CAPS` (`0xE0`) avec timeout 500 ms.
3. Si réponse valide → **mode ezCORE complet** (affiche état dock, batterie fine, réglages LED/bouton, bouton OTA BLE).
4. Si erreur ou timeout → **mode MeshCore standard** (fonctionne quand même avec n'importe quel nœud MeshCore classique !).
