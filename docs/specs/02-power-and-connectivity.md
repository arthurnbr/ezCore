# 02 — Gestion énergie (BLE montre connectée) & Priorité USB > BLE

## 1. BLE basse consommation sans perte de données

### A. Paramètres de connexion BLE 5 (nRF52840 / SoftDevice S140)
Le tag négocie dynamiquement ses paramètres BLE (`sd_ble_gap_conn_param_update`) selon l'activité :

| Profil | Conn. Interval | Slave Latency | Supervision Timeout | Conso BLE moy. | Latence notif |
|---|---|---|---|---|---|
| **Actif** (app ouverte / sync en cours) | `15–30 ms` | `0` | `4 s` | ~250 µA | < 30 ms |
| **Veille montre (`balanced_watch`)** *(défaut)* | `100–200 ms` | `4` (réveil ttes ~0,8–1 s) | `6 s` | **~20–35 µA** | < 200 ms (le tag peut pousser immédiatement sans attendre la latency !) |
| **Éco (`eco`)** | `400–500 ms` | `4` | `8 s` | ~12–18 µA | < 500 ms |
| **Déconnecté (advertising)** | `1000 ms` (lent après 60 s) | — | — | ~15–25 µA | Reconnexion ~1–2 s |

> **Clé du fonctionnement "montre connectée"** : avec `Slave Latency = 4`, le nRF52840 n'allume sa radio BLE que toutes les ~0,8 s tant qu'il n'a rien à envoyer. Dès qu'une interruption `DIO1` du Wio-SX1262 signale un paquet LoRa entrant, le tag **ignore la latency** et pousse `PUSH_MSG_WAITING` au tout prochain intervalle (≤ 200 ms).

### B. Zéro perte de données (Store-and-Forward interne)
- Si le téléphone est hors de portée, en mode avion ou tué par l'OS, le tag stocke tous les messages reçus dans une **file persistante (RAM + Flash LittleFS, min. 64 messages)**.
- À la reconnexion BLE (ou pose sur le dock USB), le tag envoie `PUSH_MSG_WAITING` et l'app dépile tout via `CMD_SYNC_NEXT_MESSAGE`.

### C. Budget énergie LoRa (LiPo 702030 — 400 mAh)

| Mode | État SX1262 | Conso totale estimée | Autonomie (400 mAh) | Compatibilité réseau |
|---|---|---|---|---|
| `balanced_watch` *(défaut)* | RX continu (~5,5 mA) + CPU en `__WFE()` | ~5,8 mA | **~2,5 – 3 jours** | 100 % MeshCore standard |
| `eco` (écoute planifiée / CAD privé) | RX Duty-Cycle (10 % actif) | ~0,7 mA | **~20 jours** | Préambule long requis (entre ezCORE) |
| `System OFF` (éteint bouton `SW1`) | Sleep (~1,6 µA) + nRF52 (~2 µA) | **~5 µA** | **> 1 an** | Réveil par clic `SW1` |
| `SW3 = OFF` (stockage) | Batterie déconnectée | **0 µA** | Autodécharge pile | — |

## 2. Arbitrage USB > BLE (Desktop & Dock)

### A. Distinction Chargeur mural vs PC (Firmware)
Le nRF52840 permet de distinguer précisément 3 états électriques :
1. **Sur batterie** : `VBUS = 0`. Session active = BLE.
2. **Sur chargeur mural / powerbank** : `VBUS = 1`, `USB_CDC_READY = 0` (pas d'énumération D+/D−).
   - Si le tag était **allumé** : la charge se fait normalement et le **BLE reste actif**.
   - Si le tag était **éteint (`GPREGRET == FLAG_USER_OFF`)** : le tag démarre en **mode Charge Seule** (radio LoRa & BLE coupées, LED charge active). Dès que `VBUS` retombe à `0`, il retourne immédiatement en `System OFF`.
3. **Sur PC (Dock USB connecté)** : `VBUS = 1`, `USB_CDC_READY = 1` (port série ouvert par l'app).
   - **L'USB prend la priorité absolue** sur la session compagnon.
   - Le tag envoie `EZ_PUSH_EVENT(USB_ATTACHED)` sur le canal BLE (si connecté) puis met en pause le routage des commandes compagnon sur BLE (pour éviter qu'une app mobile et l'app desktop ne dépilent la même file en double).
   - Au retrait du dock (`USB_CDC_READY = 0`), le tag reprend automatiquement la session BLE.

### B. `TransportMux` dans `ezcore-core`
Côté Desktop (et Web Chromium) :
1. Un scanner léger surveille en parallèle les ports série USB (VID/PID ezCORE/XIAO) et les périphériques BLE (NUS).
2. Un tag connecté en BLE et branché sur le dock est reconnu comme le **même appareil** grâce à sa clé publique (ou son ID matériel).
3. **Règle de priorité** : `USB > BLE`.
   - Tag en BLE → posé sur le dock → `TransportMux` ouvre l'USB, vérifie la clé publique, bascule l'état actif sur `ActiveLink::Usb`, passe le lien BLE en veille, émet un événement UI `TransportChanged(Usb)` (icône **Or pogo** `#C9A54C`).
   - Tag soulevé du dock → perte USB détectée → `TransportMux` réactive immédiatement `ActiveLink::Ble` sans fermer la conversation en cours.
4. Sur **Desktop**, si l'utilisateur n'a pas de Bluetooth (PC fixe), l'app fonctionne à 100 % en USB seul.
