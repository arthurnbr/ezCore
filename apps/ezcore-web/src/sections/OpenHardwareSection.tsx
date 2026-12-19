import { BOM_ITEMS, type BomItem, POWER_PROFILES } from "@/lib/bomData";
import { soundEngine } from "@/lib/sound";
import {
  Battery,
  Bluetooth,
  ChevronDown,
  ChevronUp,
  Cpu,
  ExternalLink,
  Play,
  Radio,
  Usb,
  Waves,
} from "lucide-react";
import { useMemo, useState } from "react";

interface SerialNavigator extends Navigator {
  serial?: {
    requestPort: () => Promise<{ getInfo?: () => { usbVendorId?: number; usbProductId?: number } }>;
  };
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices: boolean;
      optionalServices?: string[];
    }) => Promise<{ name?: string; id?: string }>;
  };
}

function buildChirpWavePath(text: string): string {
  const clean = (text.trim() || "ezCORE").slice(0, 14);
  const width = 320;
  const midY = 36;
  const amp = 22;
  const steps = 160;
  const points: string[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const charIdx = Math.min(clean.length - 1, Math.floor(t * clean.length));
    const code = clean.charCodeAt(charIdx) % 32;
    const localT = (t * clean.length) % 1;
    // Frequency-swept chirp modulated per character
    const freq = 1.6 + (code / 32) * 3.2 + localT * 5.2;
    const env = Math.sin(Math.PI * localT);
    const y = midY - Math.sin(localT * Math.PI * 2 * freq) * amp * (0.35 + 0.65 * env);
    const x = t * width;
    points.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`);
  }

  return points.join(" ");
}

export function OpenHardwareSection() {
  // Module 1: Exploded BOM Explorer
  const hotspotItems = useMemo(() => BOM_ITEMS.filter((item) => Boolean(item.hotspot)), []);
  const [selectedBom, setSelectedBom] = useState<BomItem>(hotspotItems[0]);
  const [showFullBom, setShowFullBom] = useState(false);

  // Module 2: LiPo 400 mAh Battery Calculator
  const [profileId, setProfileId] = useState(POWER_PROFILES[1].id);
  const [messagesPerDay, setMessagesPerDay] = useState(24);
  const [hoursOffPhone, setHoursOffPhone] = useState(6);

  const selectedProfile = POWER_PROFILES.find((p) => p.id === profileId) ?? POWER_PROFILES[1];

  const batteryEstimate = useMemo(() => {
    const capacityMah = 400;
    if (selectedProfile.id === "storage") {
      return {
        avgCurrentLabel: "0 µA",
        durationLabel: "> 2 ans",
        subLabel: "Coupure mécanique SW3 (autodécharge cellule seule)",
      };
    }
    if (selectedProfile.id === "system_off") {
      return {
        avgCurrentLabel: "5 µA",
        durationLabel: "> 12 mois",
        subLabel: "Veille profonde nRF52840 · réveil 1 clic sur SW1",
      };
    }

    // TX LoRa +22 dBm: ~120 mA for 1.2s ≈ 0.04 mAh per message
    const txDailyMah = messagesPerDay * 0.045;
    // Hours off phone reduce BLE active overhead slightly while keeping LittleFS Store-and-Forward
    const bleSavingsFactor =
      selectedProfile.id === "performance" ? 0.16 : selectedProfile.id === "balanced" ? 0.08 : 0.03;
    const baseDailyMah = selectedProfile.baseCurrentMa * (24 - hoursOffPhone * bleSavingsFactor);
    const totalDailyMah = Math.max(0.5, baseDailyMah + txDailyMah);
    const avgMa = totalDailyMah / 24;
    const totalHours = capacityMah / avgMa;
    const days = totalHours / 24;

    const durationLabel =
      days >= 2 ? `${days.toFixed(1).replace(".", ",")} jours` : `${Math.round(totalHours)} heures`;

    return {
      avgCurrentLabel: `${avgMa.toFixed(2).replace(".", ",")} mA`,
      durationLabel,
      subLabel:
        hoursOffPhone > 0
          ? `Tampon LittleFS actif ${hoursOffPhone} h/j (≥ 64 msg hors téléphone)`
          : "Connecté BLE en continu avec le téléphone",
    };
  }, [selectedProfile, messagesPerDay, hoursOffPhone]);

  // Module 3: 3-Year Cost Comparator
  const [groupSize, setGroupSize] = useState(4);
  const [years, setYears] = useState(3);

  const costComparison = useMemo(() => {
    const ezCoreTotal = groupSize * 79;
    const garminTotal = groupSize * (380 + 18 * 12 * years);
    const diyTotal = groupSize * 45;
    const savingsVsGarmin = garminTotal - ezCoreTotal;
    return { ezCoreTotal, garminTotal, diyTotal, savingsVsGarmin };
  }, [groupSize, years]);

  // Module 4: Radio Lab (Chirp Encoder + WebSerial/WebBLE)
  const [callsign, setCallsign] = useState("EZ-VERCORS");
  const chirpPath = useMemo(() => buildChirpWavePath(callsign), [callsign]);

  const nav = typeof navigator !== "undefined" ? (navigator as SerialNavigator) : null;
  const hasWebSerial = Boolean(nav?.serial);
  const hasWebBluetooth = Boolean(nav?.bluetooth);
  const [connStatus, setConnStatus] = useState<string>(
    "Aucun appareil connecté. Branche ton ezCORE sur son dock ou active le BLE.",
  );

  const handleTestSerial = async () => {
    if (!nav?.serial) {
      setConnStatus(
        "WebSerial indisponible sur ce navigateur (Firefox/Safari). Utilise Chromium ou l'app native apps/ezcore-app.",
      );
      return;
    }
    try {
      setConnStatus("Ouverture du sélecteur de port USB série...");
      const port = await nav.serial.requestPort();
      const info = port.getInfo?.();
      const vid = info?.usbVendorId ? `0x${info.usbVendorId.toString(16).toUpperCase()}` : "USB";
      setConnStatus(`Port détecté (${vid}) — prêt pour le protocole série MeshCore.`);
      soundEngine.playChirp(0.06, true);
    } catch {
      setConnStatus("Sélection WebSerial annulée par l'utilisateur.");
    }
  };

  const handleTestBle = async () => {
    if (!nav?.bluetooth) {
      setConnStatus(
        "WebBluetooth indisponible sur ce navigateur. Utilise Chromium ou l'app native apps/ezcore-app.",
      );
      return;
    }
    try {
      setConnStatus("Recherche des galets ezCORE BLE à proximité...");
      const device = await nav.bluetooth.requestDevice({
        acceptAllDevices: true,
      });
      setConnStatus(`Périphérique sélectionné : ${device.name || device.id || "nRF52840"}.`);
      soundEngine.playChirp(0.06, true);
    } catch {
      setConnStatus("Sélection WebBluetooth annulée par l'utilisateur.");
    }
  };

  return (
    <section
      id="open-source"
      className="relative bg-carbone hairline-t py-24"
      aria-labelledby="open-source-title"
    >
      <div className="max-w-7xl mx-auto px-5 sm:px-8 space-y-16">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div>
            <p className="font-mono text-[11px] tracking-[0.22em] uppercase text-cendre mb-3">
              06 / 100 % OPEN HARDWARE
            </p>
            <h2
              id="open-source-title"
              className="font-display text-3xl sm:text-5xl text-givre tracking-tight"
            >
              RIEN À CACHER.
            </h2>
          </div>
          <p className="text-cendre text-sm sm:text-base max-w-xl leading-relaxed">
            Schémas KiCad 10, fichiers de fabrication JLCPCB, CAO paramétrique CadQuery et firmware
            MeshCore : tout est auditable, réparable et fabricable toi-même.
          </p>
        </div>

        {/* Module 1: Exploded View & BOM Explorer */}
        <div className="surface-card rounded-xl overflow-hidden">
          <div className="px-6 py-4 bg-carbone/70 hairline-b flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Cpu className="w-4 h-4 text-givre" />
              <h3 className="font-display-tight text-base text-givre">
                EXPLORATEUR ÉCLATÉ &amp; BOM V5
              </h3>
            </div>
            <span className="font-mono text-[11px] text-cendre">
              100 % reproductible · 0 erreur DRC · ~40 € BOM proto
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr]">
            {/* Exploded image + clickable hotspots */}
            <div className="relative bg-carbone aspect-[16/10] lg:aspect-auto lg:min-h-[400px] overflow-hidden border-b lg:border-b-0 lg:border-r border-ardoise">
              <img
                src="/media/stills/exploded_open_source.webp"
                alt="Vue éclatée du PCB et boîtier ezCORE V5"
                loading="lazy"
                className="w-full h-full object-cover"
              />
              <div className="pointer-events-none absolute inset-0 bg-carbone/20" />

              {hotspotItems.map((item) => {
                if (!item.hotspot) return null;
                const active = selectedBom.ref === item.ref;
                return (
                  <button
                    key={item.ref}
                    type="button"
                    onClick={() => {
                      setSelectedBom(item);
                      soundEngine.playButtonClick(true);
                    }}
                    style={{
                      left: `${item.hotspot.x}%`,
                      top: `${item.hotspot.y}%`,
                    }}
                    aria-label={`Inspecter ${item.hotspot.label}`}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1.5 px-2 py-1 rounded-full border font-mono text-[10px] transition-all ${
                      active
                        ? "bg-givre text-carbone border-givre scale-105 z-20 shadow-lg"
                        : "bg-carbone/90 text-givre border-ardoise hover:border-givre/70 z-10"
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${active ? "bg-carbone" : "bg-pogo"}`}
                    />
                    <span>{item.ref}</span>
                  </button>
                );
              })}
            </div>

            {/* Selected component details */}
            <div className="p-6 flex flex-col justify-between gap-6">
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-carbone border border-ardoise text-pogo">
                    {selectedBom.ref}
                  </span>
                  <span className="font-mono text-[11px] text-cendre">Qté : {selectedBom.qty}</span>
                </div>
                <h4 className="font-display-tight text-xl text-givre">{selectedBom.value}</h4>
                <p className="text-sm text-cendre mt-3 leading-relaxed">{selectedBom.role}</p>

                <dl className="mt-5 space-y-2.5 text-xs font-mono">
                  <div className="flex justify-between gap-4 py-1.5 hairline-b">
                    <dt className="text-cendre">MPN</dt>
                    <dd className="text-givre text-right">{selectedBom.mpn}</dd>
                  </div>
                  <div className="flex justify-between gap-4 py-1.5 hairline-b">
                    <dt className="text-cendre">FABRICANT</dt>
                    <dd className="text-givre text-right">{selectedBom.manufacturer}</dd>
                  </div>
                  <div className="flex justify-between gap-4 py-1.5 hairline-b">
                    <dt className="text-cendre">LCSC</dt>
                    <dd className="text-givre text-right">{selectedBom.lcsc}</dd>
                  </div>
                  <div className="flex justify-between gap-4 py-1.5 hairline-b">
                    <dt className="text-cendre">EMPREINTE</dt>
                    <dd className="text-givre text-right">{selectedBom.footprint}</dd>
                  </div>
                  <div className="flex justify-between gap-4 py-1.5">
                    <dt className="text-cendre">ASSEMBLAGE</dt>
                    <dd className="text-givre text-right">{selectedBom.assembly}</dd>
                  </div>
                </dl>
              </div>

              <button
                type="button"
                onClick={() => setShowFullBom((v) => !v)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-carbone border border-ardoise text-xs font-mono text-givre hover:border-cendre/60 transition-colors"
              >
                {showFullBom ? (
                  <>
                    <ChevronUp className="w-4 h-4" />
                    Masquer la BOM complète ({BOM_ITEMS.length} lignes)
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-4 h-4" />
                    Voir la BOM complète ({BOM_ITEMS.length} lignes)
                  </>
                )}
              </button>
            </div>
          </div>

          {showFullBom && (
            <div className="overflow-x-auto hairline-t bg-carbone/50">
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead>
                  <tr className="hairline-b text-cendre">
                    <th className="py-3 px-4">REF</th>
                    <th className="py-3 px-4">COMPOSANT</th>
                    <th className="py-3 px-4">MPN</th>
                    <th className="py-3 px-4">LCSC</th>
                    <th className="py-3 px-4">ASSEMBLAGE</th>
                  </tr>
                </thead>
                <tbody>
                  {BOM_ITEMS.map((item) => {
                    const active = selectedBom.ref === item.ref;
                    return (
                      <tr
                        key={item.ref}
                        onClick={() => setSelectedBom(item)}
                        className={`hairline-b last:border-b-0 cursor-pointer transition-colors ${
                          active
                            ? "bg-graphite text-givre"
                            : "text-cendre hover:bg-graphite/60 hover:text-givre"
                        }`}
                      >
                        <td className="py-2.5 px-4 text-givre">{item.ref}</td>
                        <td className="py-2.5 px-4">{item.value}</td>
                        <td className="py-2.5 px-4">{item.mpn}</td>
                        <td className="py-2.5 px-4">{item.lcsc}</td>
                        <td className="py-2.5 px-4">{item.assembly}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Modules 2 & 3 side by side */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Module 2: LiPo 400 mAh Battery Calculator */}
          <div className="surface-card rounded-xl p-6 flex flex-col justify-between gap-6">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-cendre">
                  <Battery className="w-4 h-4 text-givre" />
                  CALCULATEUR LIPO 400 MAH
                </span>
                <span className="font-mono text-[11px] text-cendre">702030 · 3,7 V PCM</span>
              </div>
              <h3 className="font-display-tight text-xl text-givre mb-4">
                AUTONOMIE ESTIMÉE SUR LE TERRAIN
              </h3>

              {/* Profile Selector */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-5">
                {POWER_PROFILES.map((profile) => {
                  const active = profile.id === selectedProfile.id;
                  return (
                    <button
                      key={profile.id}
                      type="button"
                      onClick={() => setProfileId(profile.id)}
                      className={`px-3 py-2 rounded-lg border text-left transition-colors ${
                        active
                          ? "bg-carbone border-givre/70 text-givre"
                          : "bg-carbone/40 border-ardoise text-cendre hover:text-givre"
                      }`}
                    >
                      <p className="text-xs font-semibold leading-tight">{profile.label}</p>
                      <p className="font-mono text-[10px] text-cendre mt-0.5 truncate">
                        {profile.subtitle}
                      </p>
                    </button>
                  );
                })}
              </div>

              <p className="text-xs text-cendre mb-5 leading-relaxed">
                {selectedProfile.description}
              </p>

              {/* Sliders */}
              <div className="space-y-4">
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <label htmlFor="slider-msg" className="text-cendre">
                      Messages LoRa / jour
                    </label>
                    <span className="font-mono text-givre">{messagesPerDay} msg/j</span>
                  </div>
                  <input
                    id="slider-msg"
                    type="range"
                    min={0}
                    max={100}
                    value={messagesPerDay}
                    onChange={(e) => setMessagesPerDay(Number(e.target.value))}
                    className="w-full accent-givre cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <label htmlFor="slider-offphone" className="text-cendre">
                      Heures hors téléphone / jour (LittleFS ≥ 64 msg)
                    </label>
                    <span className="font-mono text-givre">{hoursOffPhone} h/j</span>
                  </div>
                  <input
                    id="slider-offphone"
                    type="range"
                    min={0}
                    max={24}
                    value={hoursOffPhone}
                    onChange={(e) => setHoursOffPhone(Number(e.target.value))}
                    className="w-full accent-givre cursor-pointer"
                  />
                </div>
              </div>
            </div>

            {/* Readout */}
            <div className="rounded-lg bg-carbone border border-ardoise p-4 grid grid-cols-3 gap-3">
              <div>
                <p className="font-mono text-[10px] text-cendre uppercase">AUTONOMIE</p>
                <p className="font-mono text-xl sm:text-2xl text-led-green mt-1">
                  {batteryEstimate.durationLabel}
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] text-cendre uppercase">CONSO MOY.</p>
                <p className="font-mono text-base sm:text-lg text-givre mt-1">
                  {batteryEstimate.avgCurrentLabel}
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] text-cendre uppercase">LATENCE BLE</p>
                <p className="font-mono text-base sm:text-lg text-givre mt-1">
                  {selectedProfile.bleLatencyMs}
                </p>
              </div>
              <p className="col-span-3 text-[11px] font-mono text-cendre pt-2 hairline-t">
                {batteryEstimate.subLabel}
              </p>
            </div>
          </div>

          {/* Module 3: 3-Year Cost Comparator */}
          <div className="surface-card rounded-xl p-6 flex flex-col justify-between gap-6">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-wider text-cendre mb-1">
                COMPARATEUR · COÛT SUR {years} AN{years > 1 ? "S" : ""}
              </p>
              <h3 className="font-display-tight text-xl text-givre mb-5">
                ZÉRO ABONNEMENT. POUR TOUT LE GROUPE.
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <label htmlFor="slider-group" className="text-cendre">
                      Taille du groupe
                    </label>
                    <span className="font-mono text-givre">{groupSize} pers.</span>
                  </div>
                  <input
                    id="slider-group"
                    type="range"
                    min={2}
                    max={10}
                    value={groupSize}
                    onChange={(e) => setGroupSize(Number(e.target.value))}
                    className="w-full accent-givre cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <label htmlFor="slider-years" className="text-cendre">
                      Durée
                    </label>
                    <span className="font-mono text-givre">
                      {years} an{years > 1 ? "s" : ""}
                    </span>
                  </div>
                  <input
                    id="slider-years"
                    type="range"
                    min={1}
                    max={5}
                    value={years}
                    onChange={(e) => setYears(Number(e.target.value))}
                    className="w-full accent-givre cursor-pointer"
                  />
                </div>
              </div>

              {/* Comparison rows */}
              <div className="space-y-2.5">
                <div className="rounded-lg bg-carbone border border-givre/50 p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-givre">ezCORE · 0 €/mois</p>
                    <p className="text-xs text-cendre">
                      ~79 €/unité estimé · prêt à l&apos;emploi, dock magnétique
                    </p>
                  </div>
                  <span className="font-mono text-lg text-givre shrink-0">
                    {costComparison.ezCoreTotal.toLocaleString("fr-FR")} €
                  </span>
                </div>

                <div className="rounded-lg bg-carbone/60 border border-ardoise p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-givre">Garmin inReach (satellite)</p>
                    <p className="text-xs text-cendre">
                      380 €/unité + 18 €/mois/pers. · couverture globale
                    </p>
                  </div>
                  <span className="font-mono text-base text-cendre shrink-0">
                    {costComparison.garminTotal.toLocaleString("fr-FR")} €
                  </span>
                </div>

                <div className="rounded-lg bg-carbone/60 border border-ardoise p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-givre">Meshtastic DIY brut</p>
                    <p className="text-xs text-cendre">
                      Antenne SMA encombrante, pas de dock, boîtier à imprimer
                    </p>
                  </div>
                  <span className="font-mono text-base text-cendre shrink-0">
                    ~{costComparison.diyTotal.toLocaleString("fr-FR")} €
                  </span>
                </div>

                <div className="rounded-lg bg-carbone/40 border border-ardoise p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-cendre">Smartphone seul</p>
                    <p className="text-xs text-cendre">
                      Hors service dès que la 4G disparaît ou sature
                    </p>
                  </div>
                  <span className="font-mono text-xs text-led-red shrink-0">HORS SERVICE</span>
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-carbone border border-ardoise px-4 py-3 flex items-center justify-between font-mono text-xs">
              <span className="text-cendre">
                ÉCONOMIE VS SATELLITE ({groupSize} PERS. / {years} AN
                {years > 1 ? "S" : ""})
              </span>
              <span className="text-led-green font-semibold">
                −{costComparison.savingsVsGarmin.toLocaleString("fr-FR")} €
              </span>
            </div>
          </div>
        </div>

        {/* Module 4: Radio Lab (2 cards side-by-side) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Card 4A: Chirp Encoder */}
          <div className="surface-card rounded-xl p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-cendre mb-1">
                <Waves className="w-4 h-4 text-givre" />
                LABO RADIO · ENCODEUR CHIRP LORA
              </div>
              <h3 className="font-display-tight text-lg text-givre mb-2">
                ENTENDS TON INDICATIF EN CHIRP
              </h3>
              <p className="text-xs text-cendre leading-relaxed mb-4">
                LoRa module chaque symbole par un balayage de fréquence continu (chirp). Saisis ton
                indicatif pour en synthétiser la signature acoustique.
              </p>

              {/* Modulated SVG Wave */}
              <div className="rounded-lg bg-carbone border border-ardoise px-4 py-3 mb-4">
                <svg
                  viewBox="0 0 320 72"
                  className="w-full h-16 block"
                  role="img"
                  aria-label={`Onde chirp LoRa pour ${callsign || "ezCORE"}`}
                >
                  <line x1="0" y1="36" x2="320" y2="36" stroke="#2B2B2E" strokeWidth="1" />
                  <path
                    d={chirpPath}
                    fill="none"
                    stroke="#ECECEA"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={callsign}
                onChange={(e) => setCallsign(e.target.value)}
                maxLength={14}
                placeholder="Ton indicatif ou pseudo"
                aria-label="Ton indicatif ou pseudo"
                className="flex-1 bg-carbone border border-ardoise rounded-md px-3 py-2 font-mono text-sm text-givre placeholder:text-cendre/60 focus:outline-none focus:border-cendre"
              />
              <button
                type="button"
                onClick={() => soundEngine.playEncodedText(callsign || "ezCORE")}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-givre text-carbone text-xs font-mono font-semibold hover:bg-givre/90 transition-colors shrink-0"
              >
                <Play className="w-3.5 h-3.5" />
                Jouer le Chirp
              </button>
            </div>
          </div>

          {/* Card 4B: WebSerial / WebBluetooth */}
          <div className="surface-card rounded-xl p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-cendre mb-1">
                <Radio className="w-4 h-4 text-givre" />
                LABO RADIO · WEBSERIAL &amp; WEBBLE
              </div>
              <h3 className="font-display-tight text-lg text-givre mb-2">CONNECTE TON ezCORE</h3>
              <p className="text-xs text-cendre leading-relaxed mb-4">
                Tu as déjà un prototype V5 sous la main ? Teste la détection directement depuis le
                navigateur en USB (via le dock) ou en Bluetooth Low Energy.
              </p>

              <div className="flex flex-wrap gap-2 mb-4 font-mono text-[11px]">
                <span
                  className={`px-2.5 py-1 rounded border ${
                    hasWebSerial
                      ? "border-led-green/40 text-led-green bg-carbone"
                      : "border-ardoise text-cendre bg-carbone/50"
                  }`}
                >
                  WebSerial : {hasWebSerial ? "Supporté" : "Non supporté"}
                </span>
                <span
                  className={`px-2.5 py-1 rounded border ${
                    hasWebBluetooth
                      ? "border-led-green/40 text-led-green bg-carbone"
                      : "border-ardoise text-cendre bg-carbone/50"
                  }`}
                >
                  WebBLE : {hasWebBluetooth ? "Supporté" : "Non supporté"}
                </span>
              </div>

              <div className="rounded-lg bg-carbone border border-ardoise p-3 font-mono text-[11px] text-cendre leading-relaxed">
                {connStatus}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleTestSerial()}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-carbone border border-ardoise text-xs font-mono text-givre hover:border-givre/60 transition-colors"
              >
                <Usb className="w-3.5 h-3.5" />
                Tester WebSerial
              </button>
              <button
                type="button"
                onClick={() => void handleTestBle()}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-carbone border border-ardoise text-xs font-mono text-givre hover:border-givre/60 transition-colors"
              >
                <Bluetooth className="w-3.5 h-3.5" />
                Tester WebBLE
              </button>
              {(!hasWebSerial || !hasWebBluetooth) && (
                <a
                  href="https://github.com/arthurnbr/ezCore/tree/main/apps/ezcore-app"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-mono text-cendre hover:text-givre transition-colors ml-auto"
                >
                  apps/ezcore-app
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
