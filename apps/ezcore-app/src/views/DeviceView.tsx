import { ConfirmDialog } from "@/components/ConfirmDialog";
import { truncatePubKey } from "@/lib/bridge";
import {
  type AdvertMode,
  type BleControlAction,
  type ButtonAction,
  type ButtonConfig,
  type DeviceSnapshot,
  type LedConfig,
  type PowerProfile,
  RADIO_PRESETS,
} from "@/lib/types";
import * as Select from "@radix-ui/react-select";
import * as Slider from "@radix-ui/react-slider";
import * as Switch from "@radix-ui/react-switch";
import {
  Bluetooth,
  Check,
  ChevronDown,
  Copy,
  Edit3,
  Power,
  Radio,
  Trash2,
  Usb,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";

export interface DeviceViewProps {
  snapshot: DeviceSnapshot;
  onSetName: (name: string) => Promise<void>;
  onSetRadioPreset: (
    freqKhz: number,
    bwHz: number,
    sf: number,
    cr: number,
    label: string,
  ) => Promise<void>;
  onSetPowerProfile: (profile: PowerProfile) => Promise<void>;
  onSetLedConfig: (config: LedConfig) => Promise<void>;
  onSetButtonConfig: (config: ButtonConfig) => Promise<void>;
  onSendAdvert: (mode: AdvertMode) => Promise<void>;
  onBleControl: (action: BleControlAction) => Promise<void>;
  onPowerOff: () => Promise<void>;
}

const POWER_PROFILES: Array<{
  id: PowerProfile;
  title: string;
  tag?: string;
  timing: string;
  autonomy: string;
}> = [
  {
    id: "performance",
    title: "Performance",
    timing: "15–30 ms · latence 0",
    autonomy: "~1,5 j · synchro rapide",
  },
  {
    id: "balanced_watch",
    title: "Montre",
    tag: "défaut",
    timing: "100–200 ms · latence 4",
    autonomy: "~2,5–3 j · notif < 200 ms",
  },
  {
    id: "eco",
    title: "Éco",
    timing: "400–500 ms · latence 4",
    autonomy: "~6–8 j · faible conso BLE",
  },
  {
    id: "deep_eco",
    title: "Éco profond",
    timing: "Écoute planifiée",
    autonomy: "~20 j · préambule long",
  },
];

const BUTTON_ACTIONS: Array<{ value: ButtonAction; label: string }> = [
  { value: "send_advert", label: "Envoyer un Advert LoRa" },
  { value: "toggle_ble", label: "Basculer le Bluetooth" },
  { value: "status_led", label: "Afficher l'état LED" },
  { value: "none", label: "Aucune action" },
];

export function DeviceView({
  snapshot,
  onSetName,
  onSetRadioPreset,
  onSetPowerProfile,
  onSetLedConfig,
  onSetButtonConfig,
  onSendAdvert,
  onBleControl,
  onPowerOff,
}: DeviceViewProps) {
  const { node, caps, status, powerProfile, ledConfig, buttonConfig } = snapshot;

  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(node.name);
  const [savingName, setSavingName] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);

  const [pairingRemainingSec, setPairingRemainingSec] = useState<number>(0);
  const [confirmClearBonds, setConfirmClearBonds] = useState(false);
  const [confirmPowerOff, setConfirmPowerOff] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    setNameDraft(node.name);
  }, [node.name]);

  useEffect(() => {
    if (status.bleState === "pairing" && pairingRemainingSec === 0) {
      setPairingRemainingSec(60);
    }
    if (status.bleState !== "pairing" && pairingRemainingSec > 0) {
      setPairingRemainingSec(0);
    }
  }, [status.bleState, pairingRemainingSec]);

  useEffect(() => {
    if (pairingRemainingSec <= 0) return;
    const id = setInterval(() => {
      setPairingRemainingSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [pairingRemainingSec]);

  const handleSaveName = async () => {
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === node.name) {
      setEditingName(false);
      setNameDraft(node.name);
      return;
    }
    setSavingName(true);
    try {
      await onSetName(trimmed);
      setEditingName(false);
    } finally {
      setSavingName(false);
    }
  };

  const handleCopyKey = async () => {
    try {
      await navigator.clipboard.writeText(node.publicKeyHex);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 1800);
    } catch {
      // ignore clipboard errors in restricted environments
    }
  };

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  const hwTitle =
    caps.hardwareRev === "v5"
      ? "ezCORE V5"
      : caps.hardwareRev === "devkit"
        ? "ezCORE DevKit"
        : "MeshCore standard";

  const ledAlpha = ledConfig.enabled ? Math.max(0.12, ledConfig.brightness / 100) : 0;

  return (
    <div className="h-full w-full overflow-y-auto bg-carbone px-6 py-6">
      <div className="mx-auto flex max-w-[820px] flex-col gap-5 pb-6">
        {/* En-tête de vue */}
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="ez-heading text-[16px] text-givre">Appareil</h1>
            <p className="mt-1 text-[13px] text-cendre">
              Paramètres matériels, alimentation et contrôles du tag.
            </p>
          </div>
          <span className="rounded-md border border-ardoise bg-graphite px-2.5 py-1 font-mono text-[11px] text-cendre">
            {hwTitle} · FW {caps.firmwareVersion}
          </span>
        </div>

        {/* Notice mode MeshCore standard (dégradation propre) */}
        {!caps.isEzCore && (
          <div className="rounded-xl border border-ardoise bg-graphite px-4 py-3">
            <p className="text-[13px] text-givre">Mode MeshCore standard actif</p>
            <p className="mt-1 text-[12px] text-cendre">
              Ce nœud n'expose pas les extensions ezCORE (0xE0–0xEF). La messagerie, la radio et
              l'Advert fonctionnent normalement ; les réglages LED, bouton SW1 et profil montre sont
              désactivés.
            </p>
          </div>
        )}

        {/* Carte 1 : Identité & Radio LoRa */}
        <section className="rounded-2xl border border-ardoise bg-graphite p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[10px] uppercase tracking-wider text-cendre">
                Nom du nœud
              </p>

              {editingName ? (
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    type="text"
                    value={nameDraft}
                    maxLength={24}
                    onChange={(e) => setNameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void handleSaveName();
                      if (e.key === "Escape") {
                        setEditingName(false);
                        setNameDraft(node.name);
                      }
                    }}
                    aria-label="Nom du nœud"
                    className="w-56 rounded-lg border border-givre/40 bg-carbone px-2.5 py-1 text-[15px] font-medium text-givre focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveName()}
                    disabled={savingName}
                    className="rounded-lg border border-givre/70 bg-givre px-2.5 py-1 text-[12px] font-medium text-carbone"
                  >
                    {savingName ? "…" : "Valider"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingName(false);
                      setNameDraft(node.name);
                    }}
                    className="rounded-lg border border-ardoise bg-carbone p-1.5 text-cendre hover:text-givre"
                    aria-label="Annuler"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="mt-1 flex items-center gap-2">
                  <h2 className="text-[18px] font-semibold text-givre">{node.name}</h2>
                  <button
                    type="button"
                    onClick={() => setEditingName(true)}
                    className="rounded-md p-1 text-cendre transition-colors hover:bg-carbone hover:text-givre"
                    aria-label="Renommer le tag"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <div className="mt-2 flex items-center gap-2 font-mono text-[11px] text-cendre">
                <span>Clé Ed25519 :</span>
                <span className="text-givre">{truncatePubKey(node.publicKeyHex)}</span>
                <button
                  type="button"
                  onClick={() => void handleCopyKey()}
                  className="inline-flex items-center gap-1 rounded border border-ardoise bg-carbone px-1.5 py-0.5 text-[10px] text-cendre transition-colors hover:border-givre/40 hover:text-givre"
                >
                  {copiedKey ? (
                    <>
                      <Check className="h-2.5 w-2.5" />
                      Copié
                    </>
                  ) : (
                    <>
                      <Copy className="h-2.5 w-2.5" />
                      Copier
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-ardoise bg-carbone px-3.5 py-2.5 font-mono text-[11px]">
              <p className="text-[10px] uppercase text-cendre">
                Radio LoRa · {node.radio.presetLabel}
              </p>
              <p className="mt-1 text-givre">
                {node.radio.frequencyMhz.toFixed(3)} MHz · SF{node.radio.spreadingFactor} · BW{" "}
                {node.radio.bandwidthKhz} kHz
              </p>
              <p className="mt-0.5 text-cendre">
                CR 4/{node.radio.codingRate} · TX {node.radio.txPowerDbm} dBm · SX1262
              </p>
              {node.radio.noiseFloorDbm !== undefined && (
                <p className="mt-1 text-[10px] text-cendre">
                  Bruit RF : <span className="text-givre">{node.radio.noiseFloorDbm} dBm</span>
                  {node.radio.rxPackets !== undefined && node.radio.txPackets !== undefined && (
                    <>
                      {" "}
                      · RX <span className="text-givre">{node.radio.rxPackets}</span> / TX{" "}
                      <span className="text-givre">{node.radio.txPackets}</span>
                    </>
                  )}
                </p>
              )}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {RADIO_PRESETS.map((preset) => {
                  const isActive =
                    Math.round(node.radio.frequencyMhz * 1000) === preset.freqKhz &&
                    Math.round(node.radio.bandwidthKhz * 1000) === preset.bwHz &&
                    node.radio.spreadingFactor === preset.sf &&
                    node.radio.codingRate === preset.cr;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void runAction(`radio-${preset.id}`, () =>
                          onSetRadioPreset(
                            preset.freqKhz,
                            preset.bwHz,
                            preset.sf,
                            preset.cr,
                            preset.label,
                          ),
                        )
                      }
                      className={`rounded border px-2 py-0.5 text-[10px] transition-colors ${
                        isActive
                          ? "border-givre/70 bg-graphite text-givre"
                          : "border-ardoise bg-carbone text-cendre hover:border-givre/40 hover:text-givre"
                      }`}
                    >
                      {preset.id === "eu_narrow_cr8"
                        ? "EU/FR Narrow (CR8)"
                        : preset.id === "eu_narrow_cr5"
                          ? "EU Narrow (CR5)"
                          : preset.id === "eu_wide"
                            ? "EU Wide (869.525)"
                            : "US/CA Narrow"}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Carte 2 : Alimentation & Dock (USB > BLE) */}
        <section className="rounded-2xl border border-ardoise bg-graphite p-5">
          <div className="flex items-center justify-between">
            <h2 className="ez-subheading text-[12px] text-givre">Alimentation & Dock</h2>
            <span className="font-mono text-[12px] text-givre">
              {status.battPct} % · <span className="text-cendre">{status.battMv} mV</span>
            </span>
          </div>

          {/* Barre batterie minimaliste */}
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-carbone border border-ardoise">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${Math.max(2, Math.min(100, status.battPct))}%`,
                backgroundColor:
                  status.battPct < 15
                    ? "var(--ez-led-red)"
                    : status.powerFlags.charging
                      ? "var(--ez-led-green)"
                      : "var(--ez-givre)",
              }}
            />
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <TelemetryFlag
              label="VBUS 5 V"
              active={status.powerFlags.vbus}
              valueOn="Présent"
              valueOff="Absent"
            />
            <TelemetryFlag
              label="USB-CDC"
              active={status.powerFlags.usbCdc}
              valueOn="Énuméré"
              valueOff="Inactif"
            />
            <TelemetryFlag
              label="Charge LiPo"
              active={status.powerFlags.charging}
              valueOn="En cours"
              valueOff="Batterie"
              ledGreenWhenActive
            />
            <TelemetryFlag
              label="Arbitrage"
              active={status.activeLink === "usb"}
              valueOn="USB prioritaire"
              valueOff="BLE actif"
            />
          </div>

          <div className="mt-3.5 flex items-center justify-between rounded-xl border border-ardoise bg-carbone px-3.5 py-2.5 font-mono text-[11px]">
            <span className="flex items-center gap-2 text-cendre">
              {status.activeLink === "usb" ? (
                <Usb className="h-3.5 w-3.5 text-givre" />
              ) : (
                <Bluetooth className="h-3.5 w-3.5 text-givre" />
              )}
              <span>
                {status.activeLink === "usb"
                  ? "Session compagnon routée sur le dock USB. BLE maintenu en veille."
                  : "Session compagnon active en Bluetooth 5. Pose le tag sur le dock pour basculer."}
              </span>
            </span>
          </div>
        </section>

        {/* Carte 3 : Profil d'énergie */}
        <section
          className={`rounded-2xl border border-ardoise bg-graphite p-5 ${
            !caps.isEzCore ? "opacity-50 pointer-events-none" : ""
          }`}
        >
          <div className="flex items-center justify-between">
            <h2 className="ez-subheading text-[12px] text-givre">Profil d'énergie</h2>
            <span className="font-mono text-[11px] text-cendre">
              LiPo 400 mAh · SoftDevice S140
            </span>
          </div>

          <fieldset
            aria-label="Profil d'énergie"
            className="mt-3.5 grid grid-cols-1 gap-2.5 border-0 p-0 sm:grid-cols-2 lg:grid-cols-4"
          >
            {POWER_PROFILES.map((item) => {
              const selected = powerProfile === item.id;
              return (
                <label
                  key={item.id}
                  className={`flex cursor-pointer flex-col items-start rounded-xl border p-3 text-left transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-1 has-[:focus-visible]:outline-givre ${
                    selected
                      ? "border-givre bg-carbone text-givre"
                      : "border-ardoise bg-carbone/60 text-cendre hover:border-givre/40 hover:text-givre"
                  }`}
                >
                  <input
                    type="radio"
                    name="ezcore-power-profile"
                    value={item.id}
                    checked={selected}
                    onChange={() => void onSetPowerProfile(item.id)}
                    className="sr-only"
                  />
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-givre">{item.title}</span>
                    {item.tag && (
                      <span className="rounded border border-ardoise px-1.5 py-0.5 font-mono text-[9px] text-cendre">
                        {item.tag}
                      </span>
                    )}
                  </div>
                  <span className="mt-1.5 font-mono text-[10px] text-cendre">{item.timing}</span>
                  <span className="mt-0.5 font-mono text-[10px] text-cendre/80">
                    {item.autonomy}
                  </span>
                </label>
              );
            })}
          </fieldset>
        </section>

        {/* Carte 4 : LED D1/D2 & Bouton SW1 */}
        <section
          className={`rounded-2xl border border-ardoise bg-graphite p-5 ${
            !caps.isEzCore ? "opacity-50 pointer-events-none" : ""
          }`}
        >
          <div className="flex items-center justify-between">
            <h2 className="ez-subheading text-[12px] text-givre">LED & Bouton SW1</h2>
            <span className="font-mono text-[11px] text-cendre">
              D1 Rouge (D6) · D2 Verte (D7) · SW1 (D0)
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
            {/* Colonne LED */}
            <div className="flex flex-col gap-4 rounded-xl border border-ardoise bg-carbone p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[13px] font-medium text-givre">Indicateurs LED</p>
                  <p className="text-[11px] text-cendre">
                    Éteintes au repos ; actives sur événement matériel.
                  </p>
                </div>
                <EzSwitch
                  checked={ledConfig.enabled}
                  onCheckedChange={(enabled) => void onSetLedConfig({ ...ledConfig, enabled })}
                  ariaLabel="Activer les LED"
                />
              </div>

              <div>
                <div className="flex items-center justify-between font-mono text-[11px]">
                  <span className="text-cendre">Intensité PWM</span>
                  <span className="text-givre">{ledConfig.brightness} %</span>
                </div>
                <Slider.Root
                  value={[ledConfig.brightness]}
                  min={0}
                  max={100}
                  step={5}
                  disabled={!ledConfig.enabled}
                  onValueChange={([value]) => {
                    if (value !== undefined) {
                      void onSetLedConfig({ ...ledConfig, brightness: value });
                    }
                  }}
                  aria-label="Intensité lumineuse des LED"
                  className="relative mt-2.5 flex h-5 w-full touch-none select-none items-center disabled:opacity-40"
                >
                  <Slider.Track className="relative h-[3px] grow rounded-full bg-ardoise">
                    <Slider.Range className="absolute h-full rounded-full bg-givre" />
                  </Slider.Track>
                  <Slider.Thumb className="block h-3.5 w-3.5 rounded-full border border-givre bg-carbone transition-transform hover:scale-110 focus:outline-none" />
                </Slider.Root>
              </div>

              {/* Aperçu matériel temps réel de l'axe dos D1 / D2 */}
              <div className="flex items-center justify-between rounded-lg border border-ardoise bg-graphite px-3.5 py-2.5">
                <span className="font-mono text-[10px] text-cendre">Aperçu dos (D1 / D2)</span>
                <div className="flex items-center gap-4">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-cendre">
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-ardoise transition-opacity"
                      style={{
                        backgroundColor: ledConfig.enabled ? "var(--ez-led-red)" : "#202022",
                        opacity: ledConfig.enabled ? ledAlpha : 0.4,
                        boxShadow: ledConfig.enabled
                          ? `0 0 ${Math.round(ledConfig.brightness / 12)}px rgba(217, 76, 76, ${ledAlpha})`
                          : "none",
                      }}
                    />
                    D1
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-cendre">
                    <span
                      className={`h-2.5 w-2.5 rounded-full border border-ardoise transition-opacity ${
                        ledConfig.enabled && status.bleState === "pairing" ? "ez-led-breathe" : ""
                      }`}
                      style={{
                        backgroundColor: ledConfig.enabled ? "var(--ez-led-green)" : "#202022",
                        opacity: ledConfig.enabled ? ledAlpha : 0.4,
                        boxShadow: ledConfig.enabled
                          ? `0 0 ${Math.round(ledConfig.brightness / 12)}px rgba(79, 184, 122, ${ledAlpha})`
                          : "none",
                      }}
                    />
                    D2
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-ardoise pt-3">
                <div>
                  <p className="text-[13px] text-givre">Micro-flash non lus</p>
                  <p className="font-mono text-[10px] text-cendre">D2 · 40 ms toutes les 5 s</p>
                </div>
                <EzSwitch
                  checked={ledConfig.unreadBlink}
                  disabled={!ledConfig.enabled}
                  onCheckedChange={(unreadBlink) =>
                    void onSetLedConfig({ ...ledConfig, unreadBlink })
                  }
                  ariaLabel="Micro-flash messages non lus"
                />
              </div>
            </div>

            {/* Colonne Bouton SW1 */}
            <div className="flex flex-col justify-between gap-4 rounded-xl border border-ardoise bg-carbone p-4">
              <div className="flex flex-col gap-3.5">
                <ActionSelect
                  label="Double clic SW1"
                  hint="Fenêtre 350 ms"
                  value={buttonConfig.doubleClick}
                  onValueChange={(doubleClick) =>
                    void onSetButtonConfig({ ...buttonConfig, doubleClick })
                  }
                />

                <ActionSelect
                  label="Triple clic SW1"
                  hint="Fenêtre 350 ms"
                  value={buttonConfig.tripleClick}
                  onValueChange={(tripleClick) =>
                    void onSetButtonConfig({ ...buttonConfig, tripleClick })
                  }
                />
              </div>

              <div className="rounded-lg border border-ardoise bg-graphite/60 px-3 py-2 font-mono text-[10px] leading-relaxed text-cendre">
                Gestes fixes : 1 clic = état · 2 s = appairage BLE · 3,5 s = extinction · 9 s = DFU
              </div>
            </div>
          </div>
        </section>

        {/* Carte 5 : Actions rapides */}
        <section className="rounded-2xl border border-ardoise bg-graphite p-5">
          <h2 className="ez-subheading text-[12px] text-givre">Actions rapides</h2>

          <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction("adv-0", () => onSendAdvert("zero_hop"))}
              className="flex items-center justify-between rounded-xl border border-ardoise bg-carbone px-3.5 py-3 text-left transition-colors hover:border-givre/50 disabled:opacity-50"
            >
              <div>
                <p className="text-[13px] font-medium text-givre">Advert local</p>
                <p className="font-mono text-[10px] text-cendre">0-hop · voisinage direct</p>
              </div>
              <Radio className="h-4 w-4 text-cendre" />
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction("adv-flood", () => onSendAdvert("flood"))}
              className="flex items-center justify-between rounded-xl border border-ardoise bg-carbone px-3.5 py-3 text-left transition-colors hover:border-givre/50 disabled:opacity-50"
            >
              <div>
                <p className="text-[13px] font-medium text-givre">Advert réseau</p>
                <p className="font-mono text-[10px] text-cendre">Flood · relayé sur le mesh</p>
              </div>
              <Radio className="h-4 w-4 text-cendre" />
            </button>

            <button
              type="button"
              disabled={!caps.isEzCore || busyAction !== null}
              onClick={() =>
                void runAction("pair", async () => {
                  await onBleControl("enter_pairing_60s");
                  setPairingRemainingSec(60);
                })
              }
              className="flex items-center justify-between rounded-xl border border-ardoise bg-carbone px-3.5 py-3 text-left transition-colors hover:border-givre/50 disabled:opacity-40"
            >
              <div>
                <p className="text-[13px] font-medium text-givre">
                  {pairingRemainingSec > 0
                    ? `Appairage ouvert (${pairingRemainingSec} s)`
                    : "Appairage BLE 60 s"}
                </p>
                <p className="font-mono text-[10px] text-cendre">Advertising rapide 100 ms</p>
              </div>
              <Bluetooth className="h-4 w-4 text-cendre" />
            </button>

            <button
              type="button"
              disabled={!caps.isEzCore || busyAction !== null}
              onClick={() => setConfirmClearBonds(true)}
              className="flex items-center justify-between rounded-xl border border-ardoise bg-carbone px-3.5 py-3 text-left transition-colors hover:border-led-red/60 disabled:opacity-40"
            >
              <div>
                <p className="text-[13px] font-medium text-givre">Oublier les appairages</p>
                <p className="font-mono text-[10px] text-cendre">Efface les clés BLE stockées</p>
              </div>
              <Trash2 className="h-4 w-4 text-cendre" />
            </button>

            <button
              type="button"
              disabled={!caps.isEzCore || busyAction !== null}
              onClick={() => setConfirmPowerOff(true)}
              className="flex items-center justify-between rounded-xl border border-ardoise bg-carbone px-3.5 py-3 text-left transition-colors hover:border-led-red/60 disabled:opacity-40"
            >
              <div>
                <p className="text-[13px] font-medium text-givre">Éteindre (System OFF)</p>
                <p className="font-mono text-[10px] text-cendre">~5 µA · réveil par clic SW1</p>
              </div>
              <Power className="h-4 w-4 text-cendre" />
            </button>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={confirmClearBonds}
        onOpenChange={setConfirmClearBonds}
        title="Oublier les appairages BLE"
        description="Tous les téléphones et ordinateurs appairés seront effacés de la mémoire du tag. Tu devras réappairer ton appareil via un appui de 2 s sur SW1."
        confirmLabel="Effacer les appairages"
        destructive
        onConfirm={() => void onBleControl("clear_bonds")}
      />

      <ConfirmDialog
        open={confirmPowerOff}
        onOpenChange={setConfirmPowerOff}
        title="Éteindre le tag"
        description="Le tag passe en veille profonde System OFF (~5 µA). La radio LoRa et le Bluetooth sont coupés jusqu'au prochain appui court sur SW1."
        confirmLabel="Éteindre maintenant"
        destructive
        onConfirm={() => void onPowerOff()}
      />
    </div>
  );
}

function TelemetryFlag({
  label,
  active,
  valueOn,
  valueOff,
  ledGreenWhenActive = false,
}: {
  label: string;
  active: boolean;
  valueOn: string;
  valueOff: string;
  ledGreenWhenActive?: boolean;
}) {
  return (
    <div className="rounded-xl border border-ardoise bg-carbone px-3 py-2.5">
      <p className="font-mono text-[10px] text-cendre">{label}</p>
      <p className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-givre">
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            active ? (ledGreenWhenActive ? "bg-led-green" : "bg-givre") : "bg-ardoise"
          }`}
        />
        <span>{active ? valueOn : valueOff}</span>
      </p>
    </div>
  );
}

function EzSwitch({
  checked,
  disabled,
  onCheckedChange,
  ariaLabel,
}: {
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
  ariaLabel: string;
}) {
  return (
    <Switch.Root
      checked={checked}
      disabled={disabled}
      onCheckedChange={onCheckedChange}
      aria-label={ariaLabel}
      className="relative h-5 w-9 shrink-0 rounded-full border border-ardoise bg-graphite transition-colors data-[state=checked]:border-givre/70 data-[state=checked]:bg-givre/20 disabled:opacity-40"
    >
      <Switch.Thumb className="block h-3.5 w-3.5 translate-x-0.5 rounded-full bg-cendre transition-transform data-[state=checked]:translate-x-[17px] data-[state=checked]:bg-givre" />
    </Switch.Root>
  );
}

function ActionSelect({
  label,
  hint,
  value,
  onValueChange,
}: {
  label: string;
  hint: string;
  value: ButtonAction;
  onValueChange: (val: ButtonAction) => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-medium text-givre">{label}</span>
        <span className="font-mono text-[10px] text-cendre">{hint}</span>
      </div>

      <Select.Root value={value} onValueChange={(v) => onValueChange(v as ButtonAction)}>
        <Select.Trigger
          aria-label={label}
          className="mt-1.5 flex w-full items-center justify-between rounded-lg border border-ardoise bg-graphite px-3 py-2 text-[12.5px] text-givre transition-colors hover:border-givre/40 focus:outline-none"
        >
          <Select.Value />
          <Select.Icon>
            <ChevronDown className="h-3.5 w-3.5 text-cendre" />
          </Select.Icon>
        </Select.Trigger>

        <Select.Portal>
          <Select.Content
            position="popper"
            sideOffset={4}
            className="z-50 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-lg border border-ardoise bg-graphite p-1 shadow-xl"
          >
            <Select.Viewport>
              {BUTTON_ACTIONS.map((opt) => (
                <Select.Item
                  key={opt.value}
                  value={opt.value}
                  className="flex cursor-pointer items-center justify-between rounded-md px-2.5 py-2 text-[12.5px] text-givre outline-none data-[highlighted]:bg-carbone"
                >
                  <Select.ItemText>{opt.label}</Select.ItemText>
                  <Select.ItemIndicator>
                    <Check className="h-3.5 w-3.5 text-givre" />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}
