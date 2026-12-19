import { EzCoreLockup } from "@/components/ChirpMark";
import { soundEngine } from "@/lib/sound";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  CircleDashed,
  Compass,
  Copy,
  Github,
  Mountain,
  ShieldAlert,
  Terminal,
  WifiOff,
} from "lucide-react";
import { useEffect, useState } from "react";

interface BatchFooterSectionProps {
  simulatedOffline: boolean;
  onToggleOffline: () => void;
}

type PackOption = "Solo" | "Duo" | "Écosystème complet" | "Kit DIY";

interface BatchReservation {
  email: string;
  pack: PackOption;
  serial: string;
}

const STORAGE_KEY = "ezcore_batch01_reservation";

const PACK_OPTIONS: { id: PackOption; detail: string }[] = [
  { id: "Solo", detail: "1 galet + adaptateur Nomade" },
  { id: "Duo", detail: "2 galets + 2 Nomades" },
  { id: "Écosystème complet", detail: "2 galets + Dock 24° + Nomades" },
  { id: "Kit DIY", detail: "PCB assemblé + boîtier PA12" },
];

const PERSONAS = [
  {
    icon: Mountain,
    title: "Montagne & Outdoor",
    metric: "2–10 km · Sans relais 4G",
    copy: "Randonnée, ski de rando, parapente. Garde le contact dans les vallées blanches sans abonnement satellite.",
  },
  {
    icon: Compass,
    title: "Festivals & Groupes",
    metric: "0 saturation · Mesh local",
    copy: "Quand 40 000 téléphones saturent l'antenne locale, tes messages LoRa passent en quelques secondes.",
  },
  {
    icon: ShieldAlert,
    title: "Résilience & Off-Grid",
    metric: "> 12 mois en System OFF",
    copy: "Dans un sac d'urgence ou une boîte à gants : 5 µA en veille profonde, réveil instantané d'un clic.",
  },
  {
    icon: Terminal,
    title: "Makers & Hackers",
    metric: "KiCad 10 · MeshCore",
    copy: "Flash UF2 par les pogo Or, firmware open source, BOM sourcée et boîtier CadQuery librement modifiable.",
  },
];

const BUILD_LOG_STATS = [
  { value: "0 erreur DRC", label: "PCB V5 validé KiCad 10" },
  { value: "~40 € BOM proto", label: "Coût composants vérifié" },
  { value: "KiCad 10 + CadQuery", label: "Chaîne 100 % open source" },
];

const CHECKLIST_BEFORE_BATCH01 = [
  {
    title: "Antenne FPC 868 MHz",
    detail: "Accord d'impédance final dans le boîtier PA12 MJF au VNA.",
  },
  {
    title: "Résistances CC 5,1 kΩ (Dock & Nomade)",
    detail: "Compatibilité garantie avec tous les câbles USB-C vers USB-C.",
  },
  {
    title: "Firmware LED PWM",
    detail: "Courbes gamma NRF_PWM0 nuit/jour et indicateur de charge D1.",
  },
];

function computeDeterministicSerial(email: string): string {
  const clean = email.trim().toLowerCase();
  if (!clean) return "0042";
  let hash = 42;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) % 900;
  }
  const num = 42 + (hash % 450);
  return String(num).padStart(4, "0");
}

export function BatchFooterSection({ simulatedOffline, onToggleOffline }: BatchFooterSectionProps) {
  const [email, setEmail] = useState("");
  const [pack, setPack] = useState<PackOption>("Duo");
  const [reservation, setReservation] = useState<BatchReservation | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as BatchReservation;
        if (parsed?.email && parsed?.serial && parsed?.pack) {
          setReservation(parsed);
          setEmail(parsed.email);
          setPack(parsed.pack);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes("@")) return;
    const next: BatchReservation = {
      email: cleanEmail,
      pack,
      serial: computeDeterministicSerial(cleanEmail),
    };
    setReservation(next);
    soundEngine.playChirp(0.08);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  };

  const referralUrl = reservation
    ? `https://ezcore.fr/?ref=EZ-${reservation.serial}`
    : "https://ezcore.fr/?ref=EZ-0042";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopied(true);
      soundEngine.playButtonClick(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleResetReservation = () => {
    setReservation(null);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  return (
    <div id="batch" className="bg-carbone hairline-t">
      {/* Part A: 4 Use Cases (Personas) */}
      <section className="max-w-7xl mx-auto px-5 sm:px-8 pt-24 pb-16">
        <p className="font-mono text-[11px] tracking-[0.22em] uppercase text-cendre mb-3">
          07 / SUR LE TERRAIN
        </p>
        <h2 className="font-display text-3xl sm:text-5xl text-givre tracking-tight mb-10">
          CONÇU POUR SERVIR. PAS POUR BRILLER.
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {PERSONAS.map((item) => {
            const Icon = item.icon;
            return (
              <article
                key={item.title}
                className="surface-card rounded-xl p-6 flex flex-col justify-between gap-5"
              >
                <div>
                  <div className="w-9 h-9 rounded-lg bg-carbone border border-ardoise flex items-center justify-center mb-4">
                    <Icon className="w-4 h-4 text-givre" />
                  </div>
                  <h3 className="font-display-tight text-base text-givre mb-2">{item.title}</h3>
                  <p className="text-sm text-cendre leading-relaxed">{item.copy}</p>
                </div>
                <p className="font-mono text-[11px] text-givre pt-3 hairline-t">{item.metric}</p>
              </article>
            );
          })}
        </div>
      </section>

      {/* Part B: Radical Transparency (Build Log) */}
      <section className="max-w-7xl mx-auto px-5 sm:px-8 py-14">
        <div className="surface-card rounded-xl p-6 sm:p-8">
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.2fr] gap-8 items-start">
            <div>
              <p className="font-mono text-[11px] tracking-[0.2em] uppercase text-cendre mb-2">
                TRANSPARENCE RADICALE · BUILD LOG
              </p>
              <h3 className="font-display-tight text-2xl text-givre mb-3">
                OÙ EN EST LE PROTOTYPE V5 AUJOURD&apos;HUI.
              </h3>
              <p className="text-sm text-cendre leading-relaxed mb-6">
                ezCORE est un projet indépendant documenté publiquement. Pas de rendus irréalistes :
                voici ce qui est déjà validé et ce qui reste à verrouiller avant la petite série
                Batch 01.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {BUILD_LOG_STATS.map((stat) => (
                  <div
                    key={stat.value}
                    className="rounded-lg bg-carbone border border-ardoise p-3.5"
                  >
                    <p className="font-mono text-sm text-givre font-semibold">{stat.value}</p>
                    <p className="text-[11px] text-cendre mt-1">{stat.label}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg bg-carbone border border-ardoise p-5">
              <div className="flex items-center justify-between mb-4">
                <span className="font-mono text-[11px] uppercase tracking-wider text-givre">
                  EN COURS AVANT LE BATCH 01
                </span>
                <span className="font-mono text-[10px] px-2 py-0.5 rounded border border-pogo/50 text-pogo">
                  REV V5 → PROD
                </span>
              </div>

              <ul className="space-y-3.5">
                {CHECKLIST_BEFORE_BATCH01.map((item) => (
                  <li key={item.title} className="flex items-start gap-3">
                    <CircleDashed className="w-4 h-4 text-cendre shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm text-givre font-medium">{item.title}</p>
                      <p className="text-xs text-cendre mt-0.5">{item.detail}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Part C: Dual Conversion Block */}
      <section className="max-w-7xl mx-auto px-5 sm:px-8 pt-6 pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left Card: Join Batch 01 */}
          <div className="surface-card rounded-xl p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <div className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-pogo mb-2">
                <span className="w-1.5 h-1.5 rounded-full bg-pogo" />
                PETITE SÉRIE INITIALE
              </div>
              <h3 className="font-display-tight text-2xl text-givre mb-2">REJOINDRE LE BATCH 01</h3>
              <p className="text-sm text-cendre mb-6 leading-relaxed">
                Réserve ta place sur la liste d&apos;accès prioritaire. Zéro paiement
                aujourd&apos;hui — tu reçois un numéro provisoire et un mail uniquement quand le
                Batch 01 ouvre.
              </p>

              {!reservation ? (
                <form onSubmit={handleSubmit} className="space-y-5">
                  <div>
                    <span className="block font-mono text-[11px] uppercase text-cendre mb-2">
                      CHOISIS TON PACK
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {PACK_OPTIONS.map((opt) => {
                        const active = pack === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setPack(opt.id)}
                            className={`p-3 rounded-lg border text-left transition-colors ${
                              active
                                ? "bg-carbone border-givre/70 text-givre"
                                : "bg-carbone/40 border-ardoise text-cendre hover:text-givre"
                            }`}
                          >
                            <p className="text-sm font-semibold">{opt.id}</p>
                            <p className="text-[11px] text-cendre mt-0.5">{opt.detail}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="batch-email"
                      className="block font-mono text-[11px] uppercase text-cendre mb-2"
                    >
                      TON ADRESSE EMAIL
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        id="batch-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="toi@domaine.fr"
                        className="flex-1 bg-carbone border border-ardoise rounded-md px-3.5 py-2.5 text-sm text-givre placeholder:text-cendre/60 focus:outline-none focus:border-cendre"
                      />
                      <button
                        type="submit"
                        className="px-5 py-2.5 rounded-md bg-givre text-carbone font-mono text-xs font-semibold hover:bg-givre/90 transition-colors shrink-0"
                      >
                        Réserver mon numéro
                      </button>
                    </div>
                  </div>
                </form>
              ) : (
                <div className="rounded-lg bg-carbone border border-ardoise p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <CheckCircle2 className="w-5 h-5 text-led-green shrink-0" />
                      <div>
                        <p className="font-mono text-xs text-cendre">NUMÉRO DE SÉRIE PROVISOIRE</p>
                        <p className="font-mono text-2xl text-givre">#{reservation.serial}</p>
                      </div>
                    </div>
                    <span className="font-mono text-[11px] px-2.5 py-1 rounded bg-graphite border border-ardoise text-givre">
                      {reservation.pack}
                    </span>
                  </div>

                  <p className="text-sm text-givre leading-relaxed">
                    « Un réseau mesh commence toujours à deux. Invite 2 amis pour l&apos;accès
                    prioritaire Batch 01. »
                  </p>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={referralUrl}
                      aria-label="Lien d'invitation Batch 01"
                      className="flex-1 bg-graphite border border-ardoise rounded-md px-3 py-2 font-mono text-xs text-givre"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopy()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-givre text-carbone font-mono text-xs font-semibold hover:bg-givre/90 transition-colors shrink-0"
                    >
                      {copied ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Copié
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copier
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center justify-between pt-2 hairline-t text-[11px] font-mono text-cendre">
                    <span>Inscrit : {reservation.email}</span>
                    <button
                      type="button"
                      onClick={handleResetReservation}
                      className="hover:text-givre underline underline-offset-2"
                    >
                      Modifier
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Card: Build it yourself */}
          <div className="surface-card rounded-xl p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-wider text-cendre mb-2">
                OPEN HARDWARE · LICENCE LIBRE
              </p>
              <h3 className="font-display-tight text-2xl text-givre mb-2">LE FABRIQUER TOI-MÊME</h3>
              <p className="text-sm text-cendre mb-6 leading-relaxed">
                Tu préfères commander tes PCB chez JLCPCB, faire fritter le boîtier PA12 MJF et
                compiler le firmware ? Tout le dépôt est prêt.
              </p>

              <div className="space-y-2.5">
                {[
                  {
                    title: "Dépôt GitHub ezCore",
                    path: "github.com/arthurnbr/ezCore",
                    href: "https://github.com/arthurnbr/ezCore",
                  },
                  {
                    title: "Gerbers & BOM JLCPCB",
                    path: "hardware/fab/jlc/",
                    href: "https://github.com/arthurnbr/ezCore/tree/main/hardware/fab/jlc",
                  },
                  {
                    title: "Boîtier PA12 MJF (CadQuery / STEP)",
                    path: "hardware/enclosure_alt/",
                    href: "https://github.com/arthurnbr/ezCore/tree/main/hardware/enclosure_alt",
                  },
                  {
                    title: "Firmware MeshCore (nRF52840 + SX1262)",
                    path: "firmware/",
                    href: "https://github.com/arthurnbr/ezCore/tree/main/firmware",
                  },
                ].map((link) => (
                  <a
                    key={link.title}
                    href={link.href}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-carbone border border-ardoise hover:border-cendre/60 transition-colors group"
                  >
                    <div>
                      <p className="text-sm font-medium text-givre">{link.title}</p>
                      <p className="font-mono text-[11px] text-cendre mt-0.5">{link.path}</p>
                    </div>
                    <ArrowUpRight className="w-4 h-4 text-cendre group-hover:text-givre transition-colors shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Part D: Footer */}
      <footer className="hairline-t bg-carbone">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-12 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2">
            <EzCoreLockup
              onClick={() => {
                soundEngine.playChirp(0.08, true);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
            <p className="text-sm text-cendre">Le réseau, sans le réseau.</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onToggleOffline}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md border font-mono text-[11px] transition-colors ${
                simulatedOffline
                  ? "bg-graphite border-led-green/50 text-led-green"
                  : "bg-carbone border-ardoise text-cendre hover:text-givre hover:border-cendre/50"
              }`}
            >
              <WifiOff className="w-3.5 h-3.5" />
              {simulatedOffline ? "Coupure réseau active" : "Simuler une coupure réseau"}
            </button>

            <a
              href="https://github.com/arthurnbr/ezCore"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border border-ardoise font-mono text-[11px] text-cendre hover:text-givre hover:border-cendre/50 transition-colors"
            >
              <Github className="w-3.5 h-3.5" />
              GitHub
            </a>
          </div>
        </div>

        {/* Bottom Ardoise Technical Engraving */}
        <div className="hairline-t">
          <div className="max-w-7xl mx-auto px-5 sm:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 font-mono text-[11px] tracking-[0.14em] text-ardoise select-none">
            <span>FREQ: 868 MHz · MOD: LoRa CHIRP · REV: V5 · PA12 MJF</span>
            <span>ezCORE OPEN HARDWARE</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
