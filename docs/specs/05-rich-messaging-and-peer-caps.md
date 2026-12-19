# 05 — Messagerie enrichie ezCORE & Détection des pairs (100 % rétrocompatible MeshCore)

> **Statut** : Spécification V1 (verrouillée pour implémentation firmware + `ezcore-proto` + apps)  
> **Objectif** : permettre les **réponses citées**, les **réactions emoji** et de futures extensions riches entre utilisateurs **ezCORE**, tout en :
> 1. étant **relayé à 100 % par tous les répéteurs MeshCore existants** ;
> 2. restant **totalement invisible** dans le chat des clients MeshCore classiques ;
> 3. **détectant automatiquement** si un contact possède un firmware ezCORE ou un firmware MeshCore standard, afin de **masquer dans l'UI** les fonctions riches non supportées par le destinataire.

---

## 1. Détection de capacité pair-à-pair (`ezCORE` vs `MeshCore standard`)

### 1.1 Annonce dans `ADVERT` via `ADV_FEAT1` & `ADV_FEAT2` (zéro casse)

Le format `ADVERT` de MeshCore ([`AdvertDataHelpers.cpp`](../../firmware/upstream/meshcore/src/helpers/AdvertDataHelpers.cpp)) prévoit déjà nativement deux champs 16 bits optionnels avant le nom du nœud :
- `ADV_FEAT1_MASK` (`0x20`) → `uint16_t _extra1` (2 octets little-endian)
- `ADV_FEAT2_MASK` (`0x40`) → `uint16_t _extra2` (2 octets little-endian)

Tout client et tout répéteur MeshCore existant **lit et saute déjà ces 4 octets** avant de décoder le nom et la position GPS : aucune pollution du nom, aucune incompatibilité réseau.

Un firmware **ezCORE** renseigne systématiquement ces deux champs dans son `AdvertDataBuilder` :

| Champ | Masque `flags` | Valeur (LE) | Signification |
|---|---|---|---|
| `_extra1` | `ADV_FEAT1_MASK` (`0x20`) | `0x455A` (`"EZ"`) | Signature magique identifiant un nœud **ezCORE** |
| `_extra2` | `ADV_FEAT2_MASK` (`0x40`) | `uint16_t` bitmask | Capacités & famille matérielle ezCORE |

### 1.2 Bitmask `_extra2` (`ez_peer_caps`, 16 bits)

| Bits | Masque | Nom | Description |
|---|---|---|---|
| `0` | `0x0001` | `EZ_CAP_RICH_REPLY` | Supporte les réponses citées (lien vers `msg_id`) |
| `1` | `0x0002` | `EZ_CAP_REACTIONS` | Supporte les réactions emoji (`GRP_DATA` / `RESPONSE`) |
| `2` | `0x0004` | `EZ_CAP_RICH_META` | Supporte les métadonnées riches futures (position ponctuelle, pin, etc.) |
| `3..7` | `0x00F8` | `reserved` | Réservé (`0`) |
| `8..11` | `0x0F00` | `rich_proto_ver` | Version du sous-protocole Rich Messaging (`1` = V1) |
| `12..15` | `0xF000` | `hw_family` | Famille matérielle : `0x1` = **ezCORE Traveler**, `0x2` = DevKit, `0xF` = autre |

Exemple pour un **ezCORE Traveler V1** :
- `_extra1 = 0x455A`
- `_extra2 = 0x1103` (`hw_family=1`, `rich_proto_ver=1`, `RICH_REPLY | REACTIONS`)

### 1.3 Stockage côté firmware & exposition à l'app

- À chaque `onAdvertRecv`, le firmware ezCORE vérifie `_extra1 == 0x455A` et stocke en table de pairs (`pub_key_prefix[6]` → `ez_peer_caps: u16`, persisté en LittleFS avec les contacts).
- Nouveaux opcodes vendor (`0xE0..0xEF`, voir [`01-protocol.md`](01-protocol.md)) :
  - **`0xE8` (`EZ_GET_PEER_CAPS`)** : l'app demande la liste des pairs ezCORE connus → réponse `0xE8` contenant `[count: u8, (pub_key_prefix[6], ez_peer_caps: u16_le) * count]`.
  - **`0xE9` (`EZ_SEND_RICH`)** : envoie un paquet binaire Rich Messaging (canal via `PAYLOAD_TYPE_GRP_DATA`, ou direct 1-à-1 via `PAYLOAD_TYPE_RESPONSE`).
  - **`0xEA` (`EZ_PUSH_RICH`)** : push asynchrone firmware → app dès réception d'un paquet Rich Messaging décodé.

---

## 2. Transport LoRa : relayé par tous les répéteurs, invisible sur MeshCore classique

Vérifié dans [`firmware/upstream/meshcore/src/Mesh.cpp`](../../firmware/upstream/meshcore/src/Mesh.cpp#L225-L299) :

| Contexte | Type de paquet MeshCore | Relayé par les répéteurs MeshCore ? | Visible dans le chat MeshCore standard ? |
|---|---|---|---|
| **Canaux / Groupes** (`#Public`, privés) | `PAYLOAD_TYPE_GRP_DATA` (`0x06`) | **Oui** (`routeRecvPacket`, même chiffrement de canal) | **Non** (ignoré par l'UI MeshCore) |
| **Direct 1-à-1** | `PAYLOAD_TYPE_RESPONSE` (`0x01`) | **Oui** (routage direct & flood, chiffré ECDH de bout en bout) | **Non** (ignoré par l'UI chat MeshCore) |
| *(À éviter)* | `PAYLOAD_TYPE_RAW_CUSTOM` (`0x0F`) | **Non** (`routeRecvPacket` désactivé) | Non |

> **Règle d'or pour les réponses avec texte** :
> - Le texte de la réponse est toujours envoyé en `PAYLOAD_TYPE_TXT_MSG` (1-à-1) ou `PAYLOAD_TYPE_GRP_TXT` (canal) normal, pour rester lisible et fiable.
> - Le lien de citation (`reply_to_msg_id`) est envoyé dans le paquet compagnon ezCORE (`RESPONSE` ou `GRP_DATA`, ~12 octets) **uniquement si le destinataire (ou le canal) supporte ezCORE**, ou combiné en une seule trame enrichie entre deux pairs ezCORE.

---

## 3. Format binaire compact (`EZR1` — ezCORE Rich Payload v1)

Pour minimiser le temps d'antenne LoRa, chaque charge utile Rich Messaging tient en **10 à 18 octets** :

```
Offset  Taille  Champ         Description
------  ------  ------------  ----------------------------------------------------
0       2       magic         0x45, 0x5A ("EZ")
2       1       ver_kind      bits 7..4 = version (1), bits 3..0 = rich_kind
3       4       target_id     msg_id_32 du message ciblé (voir §3.1)
7       1       payload_len   longueur N des données spécifiques (0..32)
8       N       payload       données selon rich_kind
```

### 3.1 Identifiant déterministe de message (`msg_id_32`, 4 octets)

MeshCore n'attribue pas d'UUID global aux messages. Pour cibler sans ambiguïté un message existant (en 1-à-1 comme en canal) avec seulement 4 octets :

```
msg_id_32 = CRC32(sender_pub_key_prefix[0..6] || timestamp_u32_le || utf8_text_bytes)
```

- Calculé identiquement par l'expéditeur et le destinataire à partir des champs déjà présents dans `TXT_MSG` / `GRP_TXT`.
- Zéro octet supplémentaire sur les messages texte normaux.

### 3.2 Types `rich_kind` (V1)

| `rich_kind` | Nom | `payload` (N octets) | Taille totale |
|---|---|---|---|
| `0x1` | `REACTION_ADD` | `emoji_utf8` (1..8 octets, ex. `👍` = 4 octets) | **12 octets** |
| `0x2` | `REACTION_REMOVE` | `emoji_utf8` (1..8 octets) | **12 octets** |
| `0x3` | `REPLY_LINK` | `reply_msg_id_32` (4 octets LE : le `msg_id_32` du message de réponse envoyé juste avant) | **12 octets** |

---

## 4. Comportement UX adaptatif dans les apps (Desktop, Mobile, Web)

L'interface s'adapte **automatiquement** aux capacités détectées (`contact.ezCoreCaps`) :

### 4.1 Conversation directe (1-à-1)

| Contact | Réactions emoji (`SmilePlus`) | Réponse citée (`Reply`) | Comportement à l'envoi |
|---|---|---|---|
| **Pair ezCORE** (`EZ_CAP_REACTIONS` / `EZ_CAP_RICH_REPLY`) | **Affiché** | **Affiché** | Réactions envoyées via `EZ_SEND_RICH` (`RESPONSE`), réponses liées via `REPLY_LINK` + `TXT_MSG` |
| **Pair MeshCore standard** (pas de signature `0x455A` reçue) | **Masqué** | **Masqué** *(ou citation texte plain optionnelle)* | Texte UTF-8 pur uniquement (les emojis tapés dans le texte restent autorisés). Zéro paquet invisible envoyé inutilement. |

### 4.2 Canaux (`#Public`, canaux privés)

- Les réactions et liens de réponse transitent sur `PAYLOAD_TYPE_GRP_DATA` : les utilisateurs **MeshCore classiques** du canal ne voient aucun bruit ni texte parasite, tandis que tous les utilisateurs **ezCORE** du canal voient les réactions et citations en temps réel.
- Dans l'UI, si aucun pair ezCORE n'est détecté sur un canal privé, l'app peut afficher les réactions discrètement ou les activer dès qu'un premier pair ezCORE ou paquet `GRP_DATA` est vu sur le canal.

### 4.3 Indicateur visuel (sobre, conforme `BRANDING.md`)

- **Zéro spam de badges** : pas de gros tag « ezCORE » sur chaque contact.
- Les capacités riches apparaissent simplement **au survol d'un message** (la barre d'actions inclut `Réagir` et `Répondre` uniquement si le destinataire le supporte ; sinon seuls `Copier` et `Infos RF` s'affichent).

---

## 5. Plan d'implémentation par couches

1. **`crates/ezcore-proto`** :
   - Codec `EzRichPayload` (`encode` / `decode`), calcul `msg_id_32` (CRC32), opcodes `0xE8` / `0xE9` / `0xEA` + vecteurs dans `protocol/test_vectors.json`.
2. **`firmware/src/ezcore/`** :
   - Ajouter `_extra1 = 0x455A` + `_extra2 = 0x1103` dans l'advert ezCORE.
   - Décoder `_extra1`/`_extra2` dans `onAdvertRecv`, maintenir la table `peer_caps`.
   - Implémenter `0xE8` (`EZ_GET_PEER_CAPS`), `0xE9` (`EZ_SEND_RICH` → `GRP_DATA` / `RESPONSE`) et `0xEA` (`EZ_PUSH_RICH` dans `onGroupDataRecv` / `onPeerDataRecv`).
3. **`crates/ezcore-core` & `apps/ezcore-app`** :
   - Exposer `ezCoreCaps?: { richReply: boolean; reactions: boolean; hwFamily?: string }` sur `Contact`.
   - Dans `MessagesView.tsx`, conditionner l'affichage de `Réagir` / `Répondre` à `activeContact.ezCoreCaps` (et envoyer réellement via `bridge.sendRichPayload` au lieu de l'état local seul).
