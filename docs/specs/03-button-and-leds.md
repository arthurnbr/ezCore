# 03 — Machine à états Bouton (`SW1`) & LED (`D1` / `D2`)

## 1. Brochage matériel

| Signal | PCB fini (`ezcore_v5`) | Kit de dev (`ezcore_devkit`) | Polarité / Note |
|---|---|---|---|
| Bouton `SW1` | `D0` (`P0.02`), pull-up interne | `D0` (`P0.02`), pull-up interne (optionnel) | Actif bas (`LOW` = appuyé) |
| LED Rouge `D1` | `D6` (`P1.11`), R1 = 330 Ω (~4 mA) | LED Rouge interne du XIAO (`LED_RED`) | Actif bas, sortie **High Drive (`H0D1`)** |
| LED Verte `D2` | `D7` (`P1.12`), R2 = 1 kΩ (~0,6 mA) | LED Verte interne du XIAO (`LED_GREEN`) | Actif bas, sortie **High Drive (`H0D1`)** |

> Sur `ezcore_v5`, le firmware **désactive l'I2C** sur `D6`/`D7` dès le boot afin de piloter `D1`/`D2` en PWM matériel (`NRF_PWM0`) pour des fondus doux sans charge CPU.

## 2. Gestes bouton (`SW1`)

### Paramètres temporels
- **Anti-rebond (debounce)** : `25 ms`
- **Fenêtre multi-clic** : `350 ms` entre deux appuis
- **Seuil appui moyen (appairage)** : `1,5 s – 2,5 s`
- **Seuil extinction** : `3,5 s` (feedback dès 3,5 s, extinction au relâchement pour éviter un réveil immédiat !)
- **Seuil DFU / secours** : `9,0 s` (ou maintenu enfoncé pendant le boot)

### Tableau des actions

| État courant | Geste | Action | Feedback LED |
|---|---|---|---|
| **Éteint (System OFF)** | 1 clic court | Allumage normal | Montée douce vert (400 ms) |
| **Éteint (System OFF)** | Maintenu au boot (> 3 s) | Boot en **mode DFU** (USB UF2 + BLE DFU) | Alternance rouge / vert (250 ms) |
| **Allumé** | **1 clic court** | Affiche l'état courant (+ acquitte le clignotement "message non lu") | • Connecté (USB ou BLE) : vert fixe 800 ms<br>• Déconnecté (BLE en veille) : 2 flashs verts<br>• Batterie < 15 % : 2 flashs rouges |
| **Allumé** | **2 clics** | Envoie un **Advert** LoRa (`CMD_SEND_SELF_ADVERT`) | Double impulsion verte vive |
| **Allumé** | **3 clics** | **Bascule BLE** (si connecté → déconnecte / coupe radio BLE ; si coupé → relance advertising) | Vert → Rouge (coupé) ou Rouge → Vert (activé) |
| **Allumé** | **Appui 2 s** | **Mode Appairage BLE** (advertising rapide 100 ms + pairing ouvert pendant 60 s) | Respiration verte lente (période 1,6 s) pendant 60 s ; vert fixe 1 s dès appairé |
| **Allumé** | **Appui 3,5 s** | **Extinction (System OFF)** (`GPREGRET = FLAG_USER_OFF`) | Rouge fixe 500 ms puis fondu vers noir ; coupure au relâchement du bouton |
| **Allumé** | **Appui 9 s** | **Redémarrage en mode DFU** | Alternance rouge / vert rapide |
| **En charge seule (dock, tag éteint)** | 1 clic court | Sort du mode charge seule → **allume le tag** | Montée douce vert |

### Sécurité "bouton coincé" (poche / poussoir trop long)
- Si `SW1` est détecté appuyé en continu pendant **> 15 s** (ex. écrasé dans une poche ou poussoir imprimé trop long), le firmware ignore le bouton jusqu'au prochain relâchement au lieu de boucler en extinction/DFU.

## 3. Indicateurs passifs (sans appui bouton)

Conformément à [`brand/BRANDING.md`](../../brand/BRANDING.md) (*« un objet calme qui ne montre que ce qui sert »*), **les LED restent éteintes au repos**. Elles ne s'allument que dans ces cas précis :

| Situation | LED Rouge `D1` | LED Verte `D2` |
|---|---|---|
| Normal (connecté ou veille calme) | Éteinte | Éteinte |
| Message LoRa reçu non lu (téléphone déconnecté) | Éteinte | 1 micro-flash (40 ms) toutes les 5 s |
| Batterie critique (< 10 %) | 1 micro-flash (40 ms) toutes les 10 s | Éteinte |
| En charge sur dock (`VBUS = 1`, charge active) | Respiration très douce (20 % max) | Éteinte |
| Charge terminée sur dock | Éteinte | Fixe très doux (15 % max) |
| Mode appairage BLE (60 s) | Éteinte | Respiration lente (1,6 s) |
| Mise à jour OTA en cours | Éteinte | Clignotement rapide (200 ms) |
| Mode DFU / Erreur critique | Alternance rouge / vert | Alternance rouge / vert |
