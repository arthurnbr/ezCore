export interface BomItem {
  ref: string;
  value: string;
  footprint: string;
  qty: number;
  lcsc: string;
  mpn: string;
  manufacturer: string;
  assembly: string;
  role: string;
  hotspot?: { x: number; y: number; label: string };
}

export const BOM_ITEMS: BomItem[] = [
  {
    ref: "U1",
    value: "XIAO-nRF52840-SMD",
    footprint: "XIAO-nRF52840-SMD",
    qty: 1,
    lcsc: "—",
    mpn: "102010448",
    manufacturer: "Seeed Studio",
    assembly: "Soudé main (castellated)",
    role: "Cœur MCU ARM Cortex-M4F, BLE 5.0 (SoftDevice S140), USB CDC natif et gestion charge LiPo.",
    hotspot: { x: 46, y: 46, label: "U1 · XIAO nRF52840" },
  },
  {
    ref: "U2",
    value: "Wio-SX1262",
    footprint: "Wio-SX1262-Module",
    qty: 1,
    lcsc: "—",
    mpn: "114993390",
    manufacturer: "Seeed Studio",
    assembly: "Soudé main",
    role: "Transceiver LoRa sub-GHz EU868 (+22 dBm TX, RX continu 5,8 mA, interruption DIO1 réveil rapide).",
    hotspot: { x: 56, y: 54, label: "U2 · Wio-SX1262" },
  },
  {
    ref: "BT1",
    value: "LiPo 702030 400 mAh PCM",
    footprint: "Batt_WirePads_2x",
    qty: 1,
    lcsc: "—",
    mpn: "702030 3,7 V 400 mAh",
    manufacturer: "Cellule PCM",
    assembly: "Fils soudés + / −",
    role: "Cellule 400 mAh protégée PCM. Jusqu'à 3 jours en écoute continue ou 20 jours en mode Éco.",
    hotspot: { x: 35, y: 60, label: "BT1 · LiPo 400 mAh" },
  },
  {
    ref: "J5",
    value: "Pogo magnétique 4P 2,54 mm",
    footprint: "MagPogo_4P_P2.54mm_THT",
    qty: 1,
    lcsc: "—",
    mpn: "4Pin 2.54mm femelle",
    manufacturer: "MagPogo",
    assembly: "Soudé main THT",
    role: "4 contacts Or ENIG en retrait 0,57 mm : VBUS, GND, USB D+ et D−. Charge, série et flash UF2 sans port USB.",
    hotspot: { x: 64, y: 36, label: "J5 · Pogo Or 4P" },
  },
  {
    ref: "U3",
    value: "USBLC6-2SC6",
    footprint: "SOT-23-6",
    qty: 1,
    lcsc: "C7519",
    mpn: "USBLC6-2SC6",
    manufacturer: "STMicroelectronics",
    assembly: "Face avant — JLCPCB",
    role: "Protection ESD ±15 kV sur les lignes USB D+/D− exposées aux contacts pogo extérieurs.",
    hotspot: { x: 53, y: 34, label: "U3 · ESD USBLC6" },
  },
  {
    ref: "SW1",
    value: "KMR221GLFS",
    footprint: "SW_Push_1P1T",
    qty: 1,
    lcsc: "C72443",
    mpn: "KMR221GLFS",
    manufacturer: "C&K",
    assembly: "Dos — soudé main",
    role: "Bouton tactile unique sur D0 : état, advert LoRa, BLE, appairage, veille System OFF et DFU.",
    hotspot: { x: 25, y: 41, label: "SW1 · C&K KMR221" },
  },
  {
    ref: "SW3",
    value: "PCM12SMTR",
    footprint: "SW_SPDT_PCM12",
    qty: 1,
    lcsc: "C221841",
    mpn: "PCM12SMTR",
    manufacturer: "C&K",
    assembly: "Face avant — JLCPCB",
    role: "Interrupteur matériel interne de coupure batterie (0 µA pour le stockage longue durée).",
  },
  {
    ref: "D1 / D2",
    value: "XL-1005SURC / XL-1005UGC",
    footprint: "LED_0402",
    qty: 2,
    lcsc: "C25503345 / C965793",
    mpn: "XL-1005 0402",
    manufacturer: "XINGLIGHT",
    assembly: "Dos — soudé main",
    role: "Deux micro-LEDs affleurantes (rouge charge / vert état) pilotées en PWM matériel NRF_PWM0.",
    hotspot: { x: 30, y: 31, label: "D1/D2 · LEDs PWM" },
  },
  {
    ref: "C1,C2,C5,C6",
    value: "10 µF + 100 nF 0402",
    footprint: "C_0402_1005Metric",
    qty: 4,
    lcsc: "C15525 / C1525",
    mpn: "CL05A / CL05B",
    manufacturer: "Samsung",
    assembly: "Face avant — JLCPCB",
    role: "Découplage alimentation rail 3,3 V et filtrage radio.",
  },
  {
    ref: "R1, R2",
    value: "330 Ω / 1 kΩ 1 %",
    footprint: "R_0402",
    qty: 2,
    lcsc: "C25104 / C11702",
    mpn: "0402WGF",
    manufacturer: "UNI-ROYAL",
    assembly: "Face avant — JLCPCB",
    role: "Limitation de courant calibrée des LEDs D1 et D2 pour un halo nocturne non éblouissant.",
  },
];

export interface PowerProfile {
  id: "performance" | "balanced" | "eco" | "system_off" | "storage";
  label: string;
  subtitle: string;
  baseCurrentMa: number;
  bleLatencyMs: string;
  rxMode: string;
  description: string;
}

export const POWER_PROFILES: PowerProfile[] = [
  {
    id: "performance",
    label: "Performance",
    subtitle: "BLE 15–30 ms · RX continu",
    baseCurrentMa: 9.2,
    bleLatencyMs: "15–30 ms",
    rxMode: "LoRa RX continu (5,8 mA) + BLE actif",
    description: "Réactivité instantanée en conversation active ou en session de terrain intense.",
  },
  {
    id: "balanced",
    label: "Équilibré (Défaut)",
    subtitle: "BLE 100–200 ms · Slave Latency 4",
    baseCurrentMa: 6.1,
    bleLatencyMs: "≤ 200 ms",
    rxMode: "LoRa RX continu + contournement DIO1",
    description:
      "Profil montre connectée : aucun paquet LoRa manqué et réveil BLE immédiat sur interruption DIO1.",
  },
  {
    id: "eco",
    label: "Éco (Duty-Cycle)",
    subtitle: "RX 10 % · BLE veille",
    baseCurrentMa: 0.82,
    bleLatencyMs: "≤ 400 ms",
    rxMode: "SX1262 Duty-Cycle 10 % (~0,7 mA)",
    description:
      "Idéal pour un trek de plusieurs semaines : écoute périodique et stockage interne LittleFS ≥ 64 messages.",
  },
  {
    id: "system_off",
    label: "System OFF (SW1)",
    subtitle: "Appui long 3,5 s",
    baseCurrentMa: 0.005,
    bleLatencyMs: "Réveil 1 clic",
    rxMode: "Radios coupées (~5 µA)",
    description:
      "Veille profonde nRF52840 : tient plus d'un an dans une poche ou un sac d'urgence.",
  },
  {
    id: "storage",
    label: "Stockage (SW3 OFF)",
    subtitle: "Coupure matérielle",
    baseCurrentMa: 0,
    bleLatencyMs: "—",
    rxMode: "Déconnexion physique batterie (0 µA)",
    description: "Pour l'expédition ou le stockage longue durée sans autodécharge circuit.",
  },
];
