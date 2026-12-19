import { ScrollCanvasScrubber } from "@/components/ScrollCanvasScrubber";
import { soundEngine } from "@/lib/sound";
import {
  BatteryCharging,
  Check,
  Cpu,
  MapPin,
  MessageSquare,
  Radio,
  RefreshCw,
  Send,
  Sliders,
  Sparkles,
  Usb,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

const DOCK_FRAME_COUNT = 60;
const DOCK_CLACK_FRAME = 33;

const dockFramePath = (i: number) => `/media/seq_dock/frame_${String(i).padStart(3, "0")}.webp`;

type CompanionTab = "messages" | "carte" | "appareil" | "ota";

interface ChatMessage {
  id: string;
  sender: string;
  device: string;
  text: string;
  time: string;
  meta: string;
  outgoing?: boolean;
}

const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: "m1",
    sender: "Léo",
    device: "ezCORE",
    text: "On est au refuge du Col. Plus de 4G depuis 1 800 m, mais le mesh passe propre.",
    time: "14:18",
    meta: "1 saut · −94 dBm",
  },
  {
    id: "m2",
    sender: "Camille",
    device: "MeshCore",
    text: "Bien reçu ! Je vous attends au cairn avec le thermos.",
    time: "14:19",
    meta: "Direct · −78 dBm",
  },
];

const QUICK_REPLIES = [
  "Bien reçu, j'arrive dans 15 min.",
  "Position OK · batterie 84 %.",
  "On se retrouve au point haut.",
];

interface MeshNode {
  id: string;
  name: string;
  role: string;
  x: number;
  y: number;
  hops: string;
  rssi: string;
  distance: string;
  self?: boolean;
}

const MESH_NODES: MeshNode[] = [
  {
    id: "self",
    name: "Toi · ezCORE",
    role: "Compagnon · USB Dock",
    x: 24,
    y: 56,
    hops: "Local",
    rssi: "TX +22 dBm",
    distance: "0 m",
    self: true,
  },
  {
    id: "camille",
    name: "Camille",
    role: "MeshCore",
    x: 49,
    y: 34,
    hops: "Direct (0 saut)",
    rssi: "−78 dBm · SNR +9,5",
    distance: "840 m",
  },
  {
    id: "relais",
    name: "Relais Crête",
    role: "Répéteur solaire",
    x: 62,
    y: 66,
    hops: "Direct (0 saut)",
    rssi: "−86 dBm · SNR +6,0",
    distance: "3,4 km",
  },
  {
    id: "leo",
    name: "Léo · ezCORE",
    role: "Galet V5",
    x: 82,
    y: 38,
    hops: "1 saut via Relais",
    rssi: "−94 dBm · SNR +3,2",
    distance: "5,2 km",
  },
];

type OtaStage = "idle" | "preflight" | "bootloader" | "flashing" | "verifying" | "done";

const OTA_STEPS: {
  id: Exclude<OtaStage, "idle">;
  label: string;
  detail: string;
  progress: number;
}[] = [
  {
    id: "preflight",
    label: "Preflight",
    detail: "Batterie 84 % ≥ 25 % · Dock USB détecté · CRC OK",
    progress: 18,
  },
  {
    id: "bootloader",
    label: "Bootloader UF2",
    detail: "Redémarrage nRF52840 DFU (double-reset virtuel)",
    progress: 38,
  },
  {
    id: "flashing",
    label: "Flashing",
    detail: "Écriture ezcore_v0.4.2_eu868.uf2 (248 Ko) sur QSPI",
    progress: 74,
  },
  {
    id: "verifying",
    label: "Vérification",
    detail: "Empreinte SHA-256 validée · Radio SX1262 initialisée",
    progress: 92,
  },
  {
    id: "done",
    label: "Terminé",
    detail: "ezCORE v0.4.2 actif · aucun message perdu (LittleFS)",
    progress: 100,
  },
];

const HARDWARE_CARDS = [
  {
    title: "Dock de bureau (24°)",
    dims: "USB-C · 4 pogo Or",
    image: "/media/stills/dock_hero.webp",
    alt: "Dock de bureau ezCORE incliné à 24 degrés",
    description:
      "Incliné à 24° pour lire les micro-LEDs d'un coup d'œil. Charge, liaison série USB et station de base fixe sur le bureau.",
  },
  {
    title: "Adaptateur Nomade",
    dims: "24,6 × 23,3 mm",
    image: "/media/stills/nomade_hero.webp",
    alt: "Adaptateur Nomade magnétique ezCORE",
    description:
      "Aimanté sur un porte-clés. Branche n'importe quel câble USB-C pour recharger ou flasher en UF2 loin du bureau.",
  },
  {
    title: "ezCORE Galet",
    dims: "43,0 × 52,5 × 9,96 mm",
    image: "/media/stills/hero_control.webp",
    alt: "Galet ezCORE en PA12 MJF noir mat",
    description:
      "34 g en nylon PA12 MJF. Aucun port exposé, zéro câble qui force, 1 bouton tactile C&K et 2 micro-LEDs affleurantes.",
  },
];

export function EcosystemSection() {
  // Part A: Scroll-scrubbed dock drop
  const scrubRef = useRef<HTMLDivElement | null>(null);
  const [dockProgress, setDockProgress] = useState(0);
  const [isDocked, setIsDocked] = useState(false);
  const prevFrameRef = useRef(0);

  useEffect(() => {
    let rafId = 0;
    const update = () => {
      rafId = 0;
      const el = scrubRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const totalScroll = rect.height - window.innerHeight;
      if (totalScroll <= 0) {
        setDockProgress(0);
        return;
      }
      const p = Math.max(0, Math.min(1, -rect.top / totalScroll));
      setDockProgress(p);
    };

    const onScroll = () => {
      if (!rafId) rafId = requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  const handleDockFrameChange = useCallback((frameIdx: number) => {
    const prev = prevFrameRef.current;
    if (prev < DOCK_CLACK_FRAME && frameIdx >= DOCK_CLACK_FRAME) {
      soundEngine.playDockClack();
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        navigator.vibrate?.(12);
      }
    }
    prevFrameRef.current = frameIdx;
    setIsDocked(frameIdx >= DOCK_CLACK_FRAME);
  }, []);

  // Part C: Companion App preview state
  const [activeTab, setActiveTab] = useState<CompanionTab>("messages");
  const [messages, setMessages] = useState<ChatMessage[]>(INITIAL_MESSAGES);
  const [draft, setDraft] = useState("");
  const [selectedNodeId, setSelectedNodeId] = useState<string>("leo");
  const [ledBrightness, setLedBrightness] = useState(65);
  const [otaStage, setOtaStage] = useState<OtaStage>("idle");
  const otaTimersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const t of otaTimersRef.current) window.clearTimeout(t);
    };
  }, []);

  const sendMessage = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    setMessages((prev) => [
      ...prev,
      {
        id: `out-${Date.now()}`,
        sender: "Toi",
        device: "ezCORE",
        text: clean,
        time: `${hh}:${mm}`,
        meta: "Envoyé · LoRa EU868 · ACK reçu",
        outgoing: true,
      },
    ]);
    setDraft("");
    soundEngine.playChirp(0.05);
  };

  const runOtaSimulation = () => {
    for (const t of otaTimersRef.current) window.clearTimeout(t);
    otaTimersRef.current = [];
    setOtaStage("preflight");
    soundEngine.playButtonClick();

    const schedule: { stage: OtaStage; delay: number }[] = [
      { stage: "bootloader", delay: 850 },
      { stage: "flashing", delay: 1750 },
      { stage: "verifying", delay: 3000 },
      { stage: "done", delay: 3900 },
    ];

    for (const step of schedule) {
      const id = window.setTimeout(() => {
        setOtaStage(step.stage);
        if (step.stage === "done") {
          soundEngine.playChirp(0.07);
        }
      }, step.delay);
      otaTimersRef.current.push(id);
    }
  };

  const selectedNode = MESH_NODES.find((n) => n.id === selectedNodeId) ?? MESH_NODES[0];
  const currentOtaStep = OTA_STEPS.find((s) => s.id === otaStage);
  const currentOtaIndex = OTA_STEPS.findIndex((s) => s.id === otaStage);

  return (
    <section
      id="ecosysteme"
      className="relative bg-carbone hairline-t"
      aria-labelledby="ecosysteme-title"
    >
      {/* Section Header */}
      <div className="max-w-7xl mx-auto px-5 sm:px-8 pt-24 pb-10">
        <p className="font-mono text-[11px] tracking-[0.22em] uppercase text-cendre mb-3">
          05 / L&apos;ÉCOSYSTÈME
        </p>
        <h2
          id="ecosysteme-title"
          className="font-display text-3xl sm:text-5xl text-givre tracking-tight max-w-3xl"
        >
          UN MÊME GALET. QUATRE MOMENTS.
        </h2>
        <p className="mt-4 text-cendre text-base sm:text-lg max-w-2xl leading-relaxed">
          Dans la poche en randonnée, aimanté sur le dock au bureau, rechargé au vol par
          l&apos;adaptateur Nomade et piloté depuis l&apos;app compagnon.
        </p>
      </div>

      {/* Part A: Scroll-scrubbed seq_dock_drop */}
      <div ref={scrubRef} className="h-[190vh] relative">
        <div className="sticky top-14 h-[calc(100vh-3.5rem)] w-full overflow-hidden bg-carbone">
          <ScrollCanvasScrubber
            frameCount={DOCK_FRAME_COUNT}
            framePath={dockFramePath}
            posterSrc="/media/stills/dock_hero.webp"
            alt="Le galet ezCORE vient s'aimanter sur le dock de bureau à 24 degrés"
            progress={dockProgress}
            onFrameChange={handleDockFrameChange}
          />

          {/* Subtle vignette for text legibility */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-carbone via-carbone/15 to-carbone/40" />

          {/* Overlay concise caption + magnetic dock telemetry */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 max-w-7xl mx-auto px-5 sm:px-8 pb-10 sm:pb-14 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
            <div className="max-w-xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-carbone/80 border border-ardoise mb-4 backdrop-blur-sm">
                <span
                  className={`w-2 h-2 rounded-full transition-colors duration-300 ${
                    isDocked ? "bg-pogo shadow-[0_0_8px_#C9A54C]" : "bg-cendre/50"
                  }`}
                />
                <span className="font-mono text-[11px] tracking-wider uppercase text-givre">
                  {isDocked ? "CONTACT POGO OR · CHARGE + USB CDC" : "APPROCHE MAGNÉTIQUE · 24°"}
                </span>
              </div>
              <p className="text-xl sm:text-2xl text-givre font-medium leading-snug">
                « Pose-le à 24°. Les aimants l&apos;alignent. Il charge et reste connecté en USB. »
              </p>
            </div>

            <div className="flex items-center gap-4 font-mono text-[11px] text-cendre bg-carbone/75 border border-ardoise rounded-md px-3.5 py-2 backdrop-blur-sm self-start sm:self-end">
              <span>ANGLE: 24°</span>
              <span className="text-ardoise">·</span>
              <span>4 POGO ENIG</span>
              <span className="text-ardoise">·</span>
              <span>{Math.round(dockProgress * 100)} %</span>
            </div>
          </div>
        </div>
      </div>

      {/* Part B: 3 Hardware Cards */}
      <div className="max-w-7xl mx-auto px-5 sm:px-8 py-20">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {HARDWARE_CARDS.map((card) => (
            <article
              key={card.title}
              className="surface-card rounded-xl overflow-hidden flex flex-col group"
            >
              <div className="aspect-[4/3] w-full bg-carbone overflow-hidden hairline-b">
                <img
                  src={card.image}
                  alt={card.alt}
                  loading="lazy"
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                />
              </div>
              <div className="p-6 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-baseline justify-between gap-3 mb-2">
                    <h3 className="font-display-tight text-lg text-givre">{card.title}</h3>
                  </div>
                  <p className="font-mono text-[11px] text-cendre mb-3">{card.dims}</p>
                  <p className="text-sm text-cendre leading-relaxed">{card.description}</p>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>

      {/* Part C: Interactive Companion App Preview (apps/ezcore-app) */}
      <div className="max-w-7xl mx-auto px-5 sm:px-8 pb-24">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <p className="font-mono text-[11px] tracking-[0.2em] uppercase text-cendre mb-2">
              APP COMPAGNON · APPS/EZCORE-APP
            </p>
            <h3 className="font-display-tight text-2xl sm:text-3xl text-givre">
              CLAIRE EN PLEIN SOLEIL. DISCRÈTE LA NUIT.
            </h3>
          </div>
          <p className="text-sm text-cendre max-w-md">
            Teste l&apos;interface de l&apos;application compagnon directement ici : messagerie
            mesh, topologie locale, réglages matériel et mise à jour OTA sécurisée.
          </p>
        </div>

        {/* Desktop Window Frame */}
        <div className="rounded-xl border border-ardoise bg-graphite overflow-hidden shadow-2xl">
          {/* Window Titlebar */}
          <div className="px-4 sm:px-5 h-11 bg-carbone hairline-b flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="w-2.5 h-2.5 rounded-full bg-ardoise" />
                <span className="w-2.5 h-2.5 rounded-full bg-ardoise" />
                <span className="w-2.5 h-2.5 rounded-full bg-ardoise" />
              </div>
              <span className="font-mono text-[11px] text-cendre">ezCORE Companion · v0.4.2</span>
            </div>

            <div className="flex items-center gap-3 font-mono text-[11px]">
              <span className="hidden sm:inline-flex items-center gap-1.5 text-pogo">
                <Usb className="w-3.5 h-3.5" />
                USB Dock
              </span>
              <span className="inline-flex items-center gap-1.5 text-led-green">
                <BatteryCharging className="w-3.5 h-3.5" />
                84 %
              </span>
            </div>
          </div>

          {/* Window Body: Sidebar tabs + Content */}
          <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] min-h-[430px]">
            {/* Tab Navigation */}
            <div
              role="tablist"
              aria-label="Onglets de l'application compagnon ezCORE"
              className="flex lg:flex-col overflow-x-auto lg:overflow-visible bg-carbone/60 border-b lg:border-b-0 lg:border-r border-ardoise p-2 gap-1"
            >
              {(
                [
                  {
                    id: "messages",
                    label: "Messages",
                    icon: MessageSquare,
                    badge: String(messages.length),
                  },
                  {
                    id: "carte",
                    label: "Carte",
                    icon: MapPin,
                    badge: `${MESH_NODES.length}`,
                  },
                  {
                    id: "appareil",
                    label: "Appareil",
                    icon: Sliders,
                    badge: "EU868",
                  },
                  {
                    id: "ota",
                    label: "OTA v0.4.2",
                    icon: RefreshCw,
                    badge: otaStage === "done" ? "OK" : "NEW",
                  },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setActiveTab(tab.id);
                      soundEngine.playButtonClick(true);
                    }}
                    className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-left text-sm transition-colors whitespace-nowrap ${
                      active
                        ? "bg-graphite text-givre border border-ardoise"
                        : "text-cendre hover:text-givre border border-transparent"
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{tab.label}</span>
                    </span>
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-carbone text-cendre border border-ardoise">
                      {tab.badge}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Active Tab Panel */}
            <div className="p-5 sm:p-6 flex flex-col justify-between bg-graphite">
              {activeTab === "messages" && (
                <div className="flex flex-col h-full justify-between gap-5">
                  <div>
                    <div className="flex items-center justify-between pb-3 mb-4 hairline-b">
                      <div>
                        <p className="text-sm font-medium text-givre">Canal #Rando-Vercors</p>
                        <p className="font-mono text-[11px] text-cendre">
                          Chiffré AES-256 · EU868 · 3 nœuds à portée
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-led-green">
                        <span className="w-1.5 h-1.5 rounded-full bg-led-green" />
                        RX ACTIF
                      </span>
                    </div>

                    <div className="space-y-3 max-h-[240px] overflow-y-auto pr-1">
                      {messages.map((msg) => (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${msg.outgoing ? "items-end" : "items-start"}`}
                        >
                          <div
                            className={`max-w-md rounded-lg px-3.5 py-2.5 border ${
                              msg.outgoing
                                ? "bg-carbone border-cendre/40 text-givre"
                                : "bg-carbone/70 border-ardoise text-givre"
                            }`}
                          >
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-xs font-semibold text-givre">{msg.sender}</span>
                              <span className="font-mono text-[10px] text-cendre">
                                · {msg.device}
                              </span>
                              <span className="font-mono text-[10px] text-cendre ml-auto">
                                {msg.time}
                              </span>
                            </div>
                            <p className="text-sm text-givre/95 leading-snug">{msg.text}</p>
                            <p className="font-mono text-[10px] text-cendre mt-1.5">{msg.meta}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Quick replies + Composer */}
                  <div className="space-y-2.5 pt-3 hairline-t">
                    <div className="flex flex-wrap gap-2">
                      {QUICK_REPLIES.map((qr) => (
                        <button
                          key={qr}
                          type="button"
                          onClick={() => sendMessage(qr)}
                          className="text-xs px-2.5 py-1 rounded-md bg-carbone border border-ardoise text-cendre hover:text-givre hover:border-cendre/60 transition-colors"
                        >
                          {qr}
                        </button>
                      ))}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        sendMessage(draft);
                      }}
                      className="flex gap-2"
                    >
                      <input
                        type="text"
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        placeholder="Écrire un message LoRa (max 160 octets)..."
                        maxLength={160}
                        className="flex-1 bg-carbone border border-ardoise rounded-md px-3 py-2 text-sm text-givre placeholder:text-cendre/60 focus:outline-none focus:border-cendre"
                      />
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-givre text-carbone text-xs font-mono font-semibold hover:bg-givre/90 transition-colors"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Envoyer
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {activeTab === "carte" && (
                <div className="grid grid-cols-1 md:grid-cols-[1.4fr_1fr] gap-5 h-full">
                  <div className="relative rounded-lg bg-carbone border border-ardoise overflow-hidden min-h-[280px]">
                    {/* Topographic grid lines */}
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="w-full h-full block"
                      role="img"
                      aria-label="Topologie des nœuds mesh ezCORE"
                    >
                      <defs>
                        <pattern
                          id="mesh-grid"
                          width="10"
                          height="10"
                          patternUnits="userSpaceOnUse"
                        >
                          <path
                            d="M 10 0 L 0 0 0 10"
                            fill="none"
                            stroke="#2B2B2E"
                            strokeWidth="0.25"
                          />
                        </pattern>
                      </defs>
                      <rect width="100" height="100" fill="url(#mesh-grid)" />

                      {/* Radio links */}
                      <line
                        x1="24"
                        y1="56"
                        x2="49"
                        y2="34"
                        stroke="#22C55E"
                        strokeOpacity="0.6"
                        strokeWidth="0.6"
                      />
                      <line
                        x1="24"
                        y1="56"
                        x2="62"
                        y2="66"
                        stroke="#22C55E"
                        strokeOpacity="0.55"
                        strokeWidth="0.6"
                      />
                      <line
                        x1="62"
                        y1="66"
                        x2="82"
                        y2="38"
                        stroke="#ECECEA"
                        strokeOpacity="0.45"
                        strokeDasharray="2 1.5"
                        strokeWidth="0.6"
                      />
                      <line
                        x1="49"
                        y1="34"
                        x2="82"
                        y2="38"
                        stroke="#8E8D89"
                        strokeOpacity="0.3"
                        strokeDasharray="1.5 2"
                        strokeWidth="0.45"
                      />
                    </svg>

                    {/* Interactive node markers */}
                    {MESH_NODES.map((node) => {
                      const active = node.id === selectedNode.id;
                      return (
                        <button
                          key={node.id}
                          type="button"
                          onClick={() => setSelectedNodeId(node.id)}
                          style={{ left: `${node.x}%`, top: `${node.y}%` }}
                          className="absolute -translate-x-1/2 -translate-y-1/2 group focus:outline-none"
                        >
                          <span
                            className={`flex items-center justify-center w-4 h-4 rounded-full border transition-transform ${
                              node.self
                                ? "bg-pogo border-carbone scale-110"
                                : active
                                  ? "bg-led-green border-carbone scale-125"
                                  : "bg-graphite border-givre/70 group-hover:scale-110"
                            }`}
                          />
                          <span className="mt-1 block whitespace-nowrap font-mono text-[10px] px-1.5 py-0.5 rounded bg-carbone/90 border border-ardoise text-givre">
                            {node.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Selected Node Inspector */}
                  <div className="rounded-lg bg-carbone border border-ardoise p-4 flex flex-col justify-between">
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-wider text-cendre mb-1">
                        NŒUD SÉLECTIONNÉ
                      </p>
                      <h4 className="font-display-tight text-lg text-givre">{selectedNode.name}</h4>
                      <p className="text-xs text-cendre mb-4">{selectedNode.role}</p>

                      <dl className="space-y-2.5 text-xs font-mono">
                        <div className="flex justify-between py-1.5 hairline-b">
                          <dt className="text-cendre">ROUTAGE</dt>
                          <dd className="text-givre">{selectedNode.hops}</dd>
                        </div>
                        <div className="flex justify-between py-1.5 hairline-b">
                          <dt className="text-cendre">SIGNAL</dt>
                          <dd className="text-led-green">{selectedNode.rssi}</dd>
                        </div>
                        <div className="flex justify-between py-1.5">
                          <dt className="text-cendre">DISTANCE EST.</dt>
                          <dd className="text-givre">{selectedNode.distance}</dd>
                        </div>
                      </dl>
                    </div>

                    <p className="text-[11px] text-cendre mt-4 leading-relaxed">
                      Les coordonnées GPS ne sont partagées que sur action volontaire. Aucun serveur
                      central ne stocke ta trace.
                    </p>
                  </div>
                </div>
              )}

              {activeTab === "appareil" && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="rounded-lg bg-carbone border border-ardoise p-4 space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] uppercase text-cendre">
                        ALIMENTATION &amp; DOCK
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-pogo/50 bg-pogo/10 font-mono text-[11px] text-pogo">
                        <Usb className="w-3 h-3" />
                        USB Dock · Or pogo
                      </span>
                    </div>

                    <div>
                      <div className="flex items-baseline justify-between mb-1.5">
                        <span className="text-2xl font-mono text-givre">84 %</span>
                        <span className="font-mono text-xs text-cendre">
                          3,98 V · LiPo 400 mAh PCM
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-graphite overflow-hidden border border-ardoise">
                        <div
                          className="h-full bg-led-green rounded-full"
                          style={{ width: "84%" }}
                        />
                      </div>
                    </div>

                    <div className="pt-2 hairline-t space-y-2 text-xs font-mono">
                      <div className="flex justify-between">
                        <span className="text-cendre">PRESET RADIO</span>
                        <span className="text-givre">EU868 · 869,525 MHz</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-cendre">MODULATION</span>
                        <span className="text-givre">LoRa SF11 · BW 250 kHz</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-cendre">STOCKAGE INTERNE</span>
                        <span className="text-givre">LittleFS · 12 / 64+ msg</span>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg bg-carbone border border-ardoise p-4 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-mono text-[11px] uppercase text-cendre">
                          MICRO-LEDS PWM (NRF_PWM0)
                        </span>
                        <span className="font-mono text-xs text-givre">{ledBrightness} %</span>
                      </div>
                      <p className="text-xs text-cendre mb-4">
                        Ajuste la luminosité des LEDs D1 (charge) et D2 (état) pour rester invisible
                        de nuit ou lisible en plein midi.
                      </p>

                      <input
                        type="range"
                        min={5}
                        max={100}
                        value={ledBrightness}
                        onChange={(e) => setLedBrightness(Number(e.target.value))}
                        aria-label="Luminosité des micro-LEDs"
                        className="w-full accent-givre cursor-pointer"
                      />
                    </div>

                    {/* Visual LED preview */}
                    <div className="rounded-md bg-graphite border border-ardoise p-4 flex items-center justify-between">
                      <div className="flex items-center gap-4">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full bg-led-red transition-all"
                            style={{
                              opacity: Math.max(0.15, ledBrightness / 100),
                              boxShadow: `0 0 ${Math.round(ledBrightness / 8)}px #D93025`,
                            }}
                          />
                          <span className="font-mono text-[11px] text-cendre">D1 Charge</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full bg-led-green transition-all"
                            style={{
                              opacity: Math.max(0.15, ledBrightness / 100),
                              boxShadow: `0 0 ${Math.round(ledBrightness / 8)}px #22C55E`,
                            }}
                          />
                          <span className="font-mono text-[11px] text-cendre">D2 État</span>
                        </div>
                      </div>
                      <Radio className="w-4 h-4 text-cendre" />
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "ota" && (
                <div className="flex flex-col justify-between h-full gap-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 hairline-b">
                    <div>
                      <div className="inline-flex items-center gap-2 mb-1">
                        <Cpu className="w-4 h-4 text-givre" />
                        <h4 className="font-mono text-sm text-givre">
                          Firmware MeshCore · v0.4.2-ezcore
                        </h4>
                      </div>
                      <p className="text-xs text-cendre">
                        Mise à jour sécurisée : contrôle batterie ≥ 25 %, vérification SHA-256 et
                        conservation des messages.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={runOtaSimulation}
                      disabled={otaStage !== "idle" && otaStage !== "done"}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-givre text-carbone text-xs font-mono font-semibold hover:bg-givre/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {otaStage === "idle"
                        ? "Simuler la mise à jour OTA"
                        : otaStage === "done"
                          ? "Relancer la simulation"
                          : "Mise à jour en cours..."}
                    </button>
                  </div>

                  {/* Progress Bar */}
                  <div className="space-y-2">
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="text-cendre">
                        {currentOtaStep
                          ? `${currentOtaStep.label} — ${currentOtaStep.detail}`
                          : "Prêt · Version actuelle v0.4.1 → v0.4.2"}
                      </span>
                      <span className="text-givre">
                        {currentOtaStep ? `${currentOtaStep.progress} %` : "0 %"}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-carbone border border-ardoise overflow-hidden">
                      <div
                        className={`h-full transition-all duration-500 ${
                          otaStage === "done" ? "bg-led-green" : "bg-givre"
                        }`}
                        style={{
                          width: `${currentOtaStep ? currentOtaStep.progress : 0}%`,
                        }}
                      />
                    </div>
                  </div>

                  {/* Pipeline Steps */}
                  <ol className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                    {OTA_STEPS.map((step, idx) => {
                      const completed = currentOtaIndex > idx || otaStage === "done";
                      const active = currentOtaIndex === idx && otaStage !== "done";
                      return (
                        <li
                          key={step.id}
                          className={`rounded-lg p-3 border font-mono text-[11px] transition-colors ${
                            completed
                              ? "bg-carbone border-led-green/40 text-givre"
                              : active
                                ? "bg-carbone border-givre/60 text-givre"
                                : "bg-carbone/50 border-ardoise text-cendre"
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span>0{idx + 1}</span>
                            {completed && <Check className="w-3.5 h-3.5 text-led-green" />}
                          </div>
                          <p className="font-semibold">{step.label}</p>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
