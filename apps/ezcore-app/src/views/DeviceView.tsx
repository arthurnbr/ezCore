import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Traveler3DViewer } from "@/components/Traveler3DViewer";
import { formatBytes, truncatePubKey } from "@/lib/bridge";
import { EZ_EASE, EZ_SPRING, EZ_TRANSITION_FAST, listItemVariants } from "@/lib/motion";
import {
  type AdvertMode,
  type BleControlAction,
  type ButtonAction,
  type ButtonConfig,
  type DeviceSettingsTab,
  type DeviceSnapshot,
  type LedConfig,
  OTA_MIN_BATT_PCT,
  type OfficialFirmwareRelease,
  type OtaProgressEvent,
  type OtaStage,
  type PowerProfile,
  RADIO_PRESETS,
} from "@/lib/types";
import { Button, Input, Slider, Spinner, Switch } from "@heroui/react";
import {
  AlertTriangle,
  ArrowLeft,
  BatteryCharging,
  Bluetooth,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  DownloadCloud,
  Lightbulb,
  LogOut,
  Power,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Usb,
} from "lucide-react";
import { AnimatePresence, type Variants, motion } from "motion/react";
import { useEffect, useState } from "react";

export interface DeviceViewProps {
  snapshot: DeviceSnapshot;
  activeTab: DeviceSettingsTab | null;
  onSelectTab: (tab: DeviceSettingsTab | null) => void;
  officialUpdate: OfficialFirmwareRelease | null;
  checkingUpdate: boolean;
  onCheckOfficialUpdate: () => Promise<void>;
  otaProgress: OtaProgressEvent | null;
  onStartOfficialOta: (release: OfficialFirmwareRelease) => Promise<void>;
  onResetOta: () => void;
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
  onDisconnect: () => Promise<void>;
  onToggleDemoDock?: () => void;
  onToggleDemoLowBattery?: () => void;
}

const POWER_PROFILES: Array<{
  id: PowerProfile;
  title: string;
  badge?: string;
  description: string;
  spec: string;
}> = [
  {
    id: "performance",
    title: "Performance",
    description: "Synchro immédiate, latence minimale en Bluetooth.",
    spec: "15–30 ms · ~1,5 j",
  },
  {
    id: "balanced_watch",
    title: "Équilibré",
    badge: "recommandé",
    description: "Profil montre : notifications rapides et veille sobre.",
    spec: "100–200 ms · ~3 j",
  },
  {
    id: "eco",
    title: "Éco",
    description: "Faible consommation Bluetooth pour sorties prolongées.",
    spec: "400–500 ms · ~7 j",
  },
  {
    id: "deep_eco",
    title: "Éco profond",
    description: "Écoute planifiée avec préambule long, autonomie maximale.",
    spec: "Planifié · ~20 j",
  },
];

const BUTTON_ACTIONS: Array<{ value: ButtonAction; label: string }> = [
  { value: "send_advert", label: "Advert LoRa" },
  { value: "toggle_ble", label: "Basculer BLE" },
  { value: "status_led", label: "État LED" },
  { value: "none", label: "Aucune" },
];

const TAB_TITLES: Record<DeviceSettingsTab, string> = {
  general: "Général",
  update: "Mise à jour logicielle",
  power: "Énergie & Dock",
  controls: "Bouton & LEDs",
  radio: "Radio & Avancé",
};

const OTA_STAGE_LABELS: Record<OtaStage, string> = {
  idle: "Prêt",
  preflight: "Vérification de l'appareil…",
  bootloader: "Passage en mode bootloader…",
  init_packet: "Envoi de la signature officielle…",
  flashing: "Installation du firmware…",
  verifying: "Vérification de l'intégrité…",
  rebooting: "Redémarrage du ezCORE Traveler…",
  done: "Mise à jour installée",
  error: "Échec de la mise à jour",
};

const PRESET_SHORT_META: Record<string, { name: string; detail: string }> = {
  eu_narrow_cr8: {
    name: "EU/UK Narrow · France",
    detail: "869.618 MHz · 62.5 kHz · SF8 · CR8",
  },
  eu_narrow_cr5: {
    name: "EU/UK Narrow · Standard",
    detail: "869.618 MHz · 62.5 kHz · SF8 · CR5",
  },
  eu_wide: {
    name: "EU/UK Wide",
    detail: "869.525 MHz · 250 kHz · SF11 · CR5",
  },
  us_narrow: {
    name: "US/CA Narrow",
    detail: "910.525 MHz · 62.5 kHz · SF7 · CR5",
  },
};

const SETTINGS_MENU_VARIANTS: Variants = {
  initial: { opacity: 0, x: -12 },
  animate: {
    opacity: 1,
    x: 0,
    transition: {
      ...EZ_SPRING,
      staggerChildren: 0.038,
      delayChildren: 0.02,
    },
  },
  exit: {
    opacity: 0,
    x: -12,
    transition: EZ_TRANSITION_FAST,
  },
};

const SETTINGS_SUBPAGE_VARIANTS: Variants = {
  initial: { opacity: 0, x: 16 },
  animate: {
    opacity: 1,
    x: 0,
    transition: EZ_SPRING,
  },
  exit: {
    opacity: 0,
    x: 16,
    transition: EZ_TRANSITION_FAST,
  },
};

function getPowerProfileLabel(profile: PowerProfile): string {
  return POWER_PROFILES.find((p) => p.id === profile)?.title ?? "Équilibré";
}

export function DeviceView({
  snapshot,
  activeTab,
  onSelectTab,
  officialUpdate,
  checkingUpdate,
  onCheckOfficialUpdate,
  otaProgress,
  onStartOfficialOta,
  onResetOta,
  onSetName,
  onSetRadioPreset,
  onSetPowerProfile,
  onSetLedConfig,
  onSetButtonConfig,
  onSendAdvert,
  onBleControl,
  onPowerOff,
  onDisconnect,
  onToggleDemoDock,
  onToggleDemoLowBattery,
}: DeviceViewProps) {
  const { node, caps, status, powerProfile, ledConfig, buttonConfig, demoMode } = snapshot;

  const [nameDraft, setNameDraft] = useState(node.name);
  const [savingName, setSavingName] = useState(false);
  const [nameSaved, setNameSaved] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [pairingRemainingSec, setPairingRemainingSec] = useState(0);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmClearBonds, setConfirmClearBonds] = useState(false);
  const [confirmPowerOff, setConfirmPowerOff] = useState(false);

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
      setNameDraft(node.name);
      return;
    }
    setSavingName(true);
    try {
      await onSetName(trimmed);
      setNameSaved(true);
      setTimeout(() => setNameSaved(false), 1800);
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

  const isDocked = status.activeLink === "usb" || status.powerFlags.vbus;
  const isOtaRunning = Boolean(
    otaProgress &&
      otaProgress.stage !== "idle" &&
      otaProgress.stage !== "done" &&
      otaProgress.stage !== "error",
  );
  const isLowBattery = status.battPct < OTA_MIN_BATT_PCT;

  const cameraPreset =
    activeTab === "controls"
      ? "back"
      : activeTab === "power"
        ? "dock"
        : activeTab === "update"
          ? "update"
          : "hero";

  const hwTitle =
    caps.hardwareRev === "v5"
      ? "ezCORE V5"
      : caps.hardwareRev === "devkit"
        ? "ezCORE DevKit"
        : "MeshCore standard";

  const trimmedDraft = nameDraft.trim();
  const canSaveName = Boolean(trimmedDraft) && trimmedDraft !== node.name && !savingName;

  return (
    <div className="h-full w-full overflow-y-auto bg-carbone px-5 py-6 sm:px-8">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 pb-10">
        {/* Top Hero 3D Status Card — ALWAYS visible */}
        <section className="overflow-hidden rounded-2xl border border-ardoise/90 bg-graphite/70">
          <div className="grid grid-cols-1 sm:grid-cols-[1.15fr_1fr]">
            {/* Left/Center 3D Stage */}
            <div className="group relative h-[248px] w-full overflow-hidden border-b border-ardoise/60 bg-carbone/50 sm:h-[260px] sm:border-b-0 sm:border-r">
              <Traveler3DViewer
                cameraPreset={cameraPreset}
                docked={isDocked}
                charging={status.powerFlags.charging}
                ledEnabled={ledConfig.enabled}
                ledBrightness={ledConfig.brightness}
                ledGreenActive={
                  status.powerFlags.charging || (activeTab === "controls" && ledConfig.enabled)
                }
                ledRedActive={status.battPct < 15}
                pulsing={isOtaRunning || checkingUpdate}
                interactive
                className="h-full w-full"
              />
              <span className="pointer-events-none absolute bottom-3 left-3.5 rounded-full border border-ardoise/70 bg-carbone/75 px-2.5 py-1 font-mono text-[10px] text-cendre opacity-0 backdrop-blur-sm transition-opacity duration-200 group-hover:opacity-100">
                Glisser pour pivoter
              </span>
            </div>

            {/* Right Status Summary */}
            <div className="flex flex-col justify-between gap-5 p-5 sm:p-6">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h1 className="truncate text-[18px] font-semibold tracking-tight text-givre">
                      ezCORE Traveler
                    </h1>
                    {node.name !== "ezCORE Traveler" && (
                      <p className="mt-0.5 truncate text-[13px] text-cendre">{node.name}</p>
                    )}
                  </div>
                  <span className="shrink-0 rounded-md border border-ardoise/80 bg-carbone/70 px-2 py-0.5 font-mono text-[11px] text-cendre">
                    v{caps.firmwareVersion}
                  </span>
                </div>

                {/* Connection status line */}
                <div className="mt-3.5 flex items-center gap-2 text-[12.5px] text-givre/90">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      status.activeLink === "usb" ? "bg-pogo" : "bg-givre"
                    }`}
                  />
                  <span>
                    {status.activeLink === "usb"
                      ? "Connecté sur dock USB"
                      : "Connecté en Bluetooth 5"}
                  </span>
                </div>
              </div>

              {/* Battery bar + details */}
              <div className="flex flex-col gap-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono text-[13px] font-medium text-givre">
                    {status.battPct} %
                  </span>
                  <span className="text-[12px] text-cendre">
                    {status.powerFlags.charging ? "En charge" : "Sur batterie"}
                  </span>
                </div>

                <div className="h-1.5 w-full overflow-hidden rounded-full bg-carbone">
                  <motion.div
                    className="h-full w-full origin-left rounded-full"
                    initial={false}
                    animate={{ scaleX: Math.max(0.03, Math.min(1, status.battPct / 100)) }}
                    transition={{ duration: 0.45, ease: EZ_EASE }}
                    style={{
                      backgroundColor:
                        status.battPct < 15
                          ? "var(--ez-led-red)"
                          : status.powerFlags.charging
                            ? "var(--ez-led-green)"
                            : "var(--ez-givre)",
                    }}
                  />
                </div>

                <div className="flex items-center justify-between pt-0.5 font-mono text-[11px] text-cendre">
                  <span>{hwTitle}</span>
                  <span>{status.battMv} mV</span>
                </div>

                {demoMode && onToggleDemoDock && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={onToggleDemoDock}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-ardoise/80 bg-carbone/70 px-2.5 py-1.5 font-mono text-[11px] text-cendre transition-colors hover:border-givre/40 hover:text-givre"
                    >
                      {isDocked ? (
                        <>
                          <Bluetooth className="h-3 w-3" />
                          <span>Retirer du dock (démo)</span>
                        </>
                      ) : (
                        <>
                          <Usb className="h-3 w-3 text-pogo" />
                          <span>Poser sur le dock (démo)</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Notice mode MeshCore standard */}
        {!caps.isEzCore && (
          <div className="rounded-2xl border border-ardoise/80 bg-graphite/50 px-4 py-3.5">
            <p className="text-[13px] font-medium text-givre">Mode MeshCore standard</p>
            <p className="mt-1 text-[12px] leading-relaxed text-cendre">
              Ce nœud n&apos;expose pas les extensions matérielles ezCORE. La messagerie et la radio
              fonctionnent normalement ; les réglages LED, bouton SW1 et profils d&apos;énergie sont
              désactivés.
            </p>
          </div>
        )}

        {/* Settings Menu OR Drilled-down Sub-page */}
        <AnimatePresence mode="wait">
          {activeTab === null ? (
            <motion.div
              key="settings-menu"
              variants={SETTINGS_MENU_VARIANTS}
              initial="initial"
              animate="animate"
              exit="exit"
              className="overflow-hidden rounded-2xl border border-ardoise/80 bg-graphite/50 divide-y divide-ardoise/60"
            >
              <SettingsMenuRow
                icon={<SlidersHorizontal className="h-4 w-4" />}
                title="Général"
                value={`${node.name} · v${caps.firmwareVersion}`}
                onClick={() => onSelectTab("general")}
              />
              <SettingsMenuRow
                icon={<DownloadCloud className="h-4 w-4" />}
                title="Mise à jour logicielle"
                value={
                  isOtaRunning
                    ? `${otaProgress?.progressPct ?? 0} %`
                    : checkingUpdate
                      ? "Vérification…"
                      : officialUpdate
                        ? `v${officialUpdate.version} disponible`
                        : "À jour"
                }
                highlightDot={Boolean(officialUpdate) && !isOtaRunning}
                onClick={() => onSelectTab("update")}
              />
              <SettingsMenuRow
                icon={<BatteryCharging className="h-4 w-4" />}
                title="Énergie & Dock"
                value={getPowerProfileLabel(powerProfile)}
                onClick={() => onSelectTab("power")}
              />
              <SettingsMenuRow
                icon={<Lightbulb className="h-4 w-4" />}
                title="Bouton & LEDs"
                value={ledConfig.enabled ? `LEDs ${ledConfig.brightness} %` : "LEDs éteintes"}
                onClick={() => onSelectTab("controls")}
              />
              <SettingsMenuRow
                icon={<Radio className="h-4 w-4" />}
                title="Radio & Avancé"
                value={`${node.radio.frequencyMhz.toFixed(3)} MHz · SF${node.radio.spreadingFactor}`}
                onClick={() => onSelectTab("radio")}
              />
            </motion.div>
          ) : (
            <motion.div
              key={`subpage-${activeTab}`}
              variants={SETTINGS_SUBPAGE_VARIANTS}
              initial="initial"
              animate="animate"
              exit="exit"
              className="flex flex-col gap-4"
            >
              {/* Sub-page header */}
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Button
                    variant="ghost"
                    size="sm"
                    onPress={() => onSelectTab(null)}
                    className="gap-1.5 px-2.5 text-cendre hover:text-givre"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Appareil</span>
                  </Button>
                  <span className="h-4 w-px bg-ardoise/80" aria-hidden="true" />
                  <h2 className="text-[15px] font-semibold tracking-tight text-givre">
                    {TAB_TITLES[activeTab]}
                  </h2>
                </div>
              </div>

              {/* Sub-page body */}
              {activeTab === "general" && (
                <div className="flex flex-col gap-4">
                  {/* Rename node */}
                  <div className="rounded-2xl border border-ardoise/80 bg-graphite/50 p-5">
                    <p className="text-[13px] font-medium text-givre">Nom du nœud</p>
                    <p className="mt-0.5 text-[12px] text-cendre">
                      Visible par tes contacts et les relais sur le réseau MeshCore.
                    </p>
                    <div className="mt-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-center">
                      <Input
                        value={nameDraft}
                        maxLength={24}
                        onChange={(e) => setNameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && canSaveName) {
                            void handleSaveName();
                          }
                        }}
                        aria-label="Nom du nœud"
                        placeholder="ezCORE Traveler"
                        className="flex-1 bg-carbone text-[13.5px] text-givre"
                      />
                      <Button
                        variant="primary"
                        size="md"
                        isDisabled={!canSaveName}
                        onPress={() => void handleSaveName()}
                        className="shrink-0"
                      >
                        {savingName ? "Enregistrement…" : nameSaved ? "Enregistré" : "Enregistrer"}
                      </Button>
                    </div>
                  </div>

                  {/* Hardware identity */}
                  <div className="overflow-hidden rounded-2xl border border-ardoise/80 bg-graphite/50 divide-y divide-ardoise/60">
                    <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                      <span className="text-[13px] text-cendre">Clé publique Ed25519</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[12px] text-givre">
                          {truncatePubKey(node.publicKeyHex)}
                        </span>
                        <Button
                          variant="secondary"
                          size="sm"
                          onPress={() => void handleCopyKey()}
                          className="h-7 gap-1 px-2 font-mono text-[11px]"
                        >
                          {copiedKey ? (
                            <>
                              <Check className="h-3 w-3 text-led-green" />
                              <span>Copié</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copier</span>
                            </>
                          )}
                        </Button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                      <span className="text-[13px] text-cendre">Révision matérielle</span>
                      <span className="font-mono text-[12px] text-givre">{hwTitle}</span>
                    </div>

                    <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                      <span className="text-[13px] text-cendre">Firmware</span>
                      <span className="font-mono text-[12px] text-givre">
                        v{caps.firmwareVersion}
                      </span>
                    </div>
                  </div>

                  {/* Session & Power danger group */}
                  <div className="overflow-hidden rounded-2xl border border-ardoise/80 bg-graphite/50 divide-y divide-ardoise/60">
                    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                      <div>
                        <p className="text-[13px] font-medium text-givre">
                          Déconnecter l&apos;appareil
                        </p>
                        <p className="mt-0.5 text-[12px] text-cendre">
                          Ferme la session sur cet ordinateur sans éteindre le tag.
                        </p>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        isDisabled={busyAction !== null}
                        onPress={() => void runAction("disconnect", onDisconnect)}
                        className="gap-1.5"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Déconnecter</span>
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                      <div>
                        <p className="text-[13px] font-medium text-givre">
                          Éteindre le tag (System OFF)
                        </p>
                        <p className="mt-0.5 text-[12px] text-cendre">
                          Veille profonde (~5 µA). Réveil par appui court sur SW1.
                        </p>
                      </div>
                      <Button
                        variant="danger-soft"
                        size="sm"
                        isDisabled={!caps.isEzCore || busyAction !== null}
                        onPress={() => setConfirmPowerOff(true)}
                        className="gap-1.5"
                      >
                        <Power className="h-3.5 w-3.5" />
                        <span>Éteindre</span>
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "update" && (
                <div className="flex flex-col gap-4">
                  {checkingUpdate ? (
                    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-ardoise/80 bg-graphite/50 px-6 py-12 text-center">
                      <Spinner size="md" color="current" />
                      <p className="text-[13.5px] font-medium text-givre">
                        Vérification sur les serveurs ezCORE…
                      </p>
                      <p className="font-mono text-[11px] text-cendre">
                        Version actuelle v{caps.firmwareVersion}
                      </p>
                    </div>
                  ) : otaProgress && otaProgress.stage !== "idle" ? (
                    <div className="rounded-2xl border border-ardoise/80 bg-graphite/50 p-6">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-center gap-2.5">
                          {otaProgress.stage === "done" ? (
                            <CheckCircle2 className="h-5 w-5 text-pogo" />
                          ) : otaProgress.stage === "error" ? (
                            <AlertTriangle className="h-5 w-5 text-led-red" />
                          ) : (
                            <Spinner size="sm" color="current" />
                          )}
                          <div>
                            <p className="text-[14px] font-semibold text-givre">
                              {OTA_STAGE_LABELS[otaProgress.stage]}
                            </p>
                            <p className="mt-0.5 text-[12px] text-cendre">
                              {otaProgress.error || otaProgress.message}
                            </p>
                          </div>
                        </div>
                        <span className="font-mono text-[13px] font-medium text-givre">
                          {Math.round(otaProgress.progressPct)} %
                        </span>
                      </div>

                      <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-carbone">
                        <motion.div
                          className={`h-full w-full origin-left rounded-full ${
                            otaProgress.stage === "error"
                              ? "bg-led-red"
                              : otaProgress.stage === "done"
                                ? "bg-pogo"
                                : "bg-givre"
                          }`}
                          initial={false}
                          animate={{
                            scaleX: Math.max(0.02, Math.min(1, otaProgress.progressPct / 100)),
                          }}
                          transition={{ duration: 0.25, ease: EZ_EASE }}
                        />
                      </div>

                      <div className="mt-3 flex items-center justify-between font-mono text-[11px] text-cendre">
                        <span>
                          {otaProgress.bytesTotal > 0
                            ? `${formatBytes(otaProgress.bytesSent)} / ${formatBytes(otaProgress.bytesTotal)}`
                            : "Canal officiel signé"}
                        </span>
                        <span>{status.activeLink === "usb" ? "USB-CDC DFU" : "Bluetooth OTA"}</span>
                      </div>

                      {(otaProgress.stage === "done" || otaProgress.stage === "error") && (
                        <div className="mt-5 flex items-center justify-end gap-2.5">
                          {otaProgress.stage === "error" && officialUpdate && (
                            <Button
                              variant="primary"
                              size="sm"
                              isDisabled={isLowBattery}
                              onPress={() => void onStartOfficialOta(officialUpdate)}
                            >
                              Réessayer
                            </Button>
                          )}
                          <Button
                            variant={otaProgress.stage === "done" ? "primary" : "secondary"}
                            size="sm"
                            onPress={onResetOta}
                          >
                            {otaProgress.stage === "done" ? "Terminé" : "Fermer"}
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : officialUpdate ? (
                    <div className="rounded-2xl border border-ardoise/80 bg-graphite/50 p-6">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="h-2 w-2 rounded-full bg-pogo" />
                            <h3 className="text-[16px] font-semibold tracking-tight text-givre">
                              ezCORE OS {officialUpdate.version}
                            </h3>
                          </div>
                          <p className="mt-1 font-mono text-[11px] text-cendre">
                            Publiée le {officialUpdate.publishedAt} ·{" "}
                            {formatBytes(officialUpdate.sizeBytes)} · Canal stable
                          </p>
                        </div>
                        <span className="rounded-md border border-ardoise/80 bg-carbone/70 px-2 py-0.5 font-mono text-[10px] text-cendre">
                          Signé ezCORE
                        </span>
                      </div>

                      <p className="mt-4 text-[13px] leading-relaxed text-givre/90">
                        {officialUpdate.summary}
                      </p>

                      {officialUpdate.highlights.length > 0 && (
                        <ul className="mt-4 flex flex-col gap-2 border-t border-ardoise/60 pt-4">
                          {officialUpdate.highlights.map((item) => (
                            <li
                              key={item}
                              className="flex items-start gap-2.5 text-[12.5px] leading-relaxed text-cendre"
                            >
                              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-givre/60" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {isLowBattery && (
                        <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-led-red/40 bg-carbone/80 px-3.5 py-3">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-led-red" />
                          <p className="text-[12.5px] leading-relaxed text-givre/90">
                            Batterie inférieure à {OTA_MIN_BATT_PCT} %. Pose ton ezCORE Traveler sur
                            son dock avant de lancer la mise à jour.
                          </p>
                        </div>
                      )}

                      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 pt-1">
                        {demoMode && onToggleDemoLowBattery ? (
                          <button
                            type="button"
                            onClick={onToggleDemoLowBattery}
                            className="font-mono text-[11px] text-cendre underline-offset-4 transition-colors hover:text-givre hover:underline"
                          >
                            {isLowBattery
                              ? "Restaurer la batterie (démo)"
                              : "Simuler batterie faible (démo)"}
                          </button>
                        ) : (
                          <span className="font-mono text-[11px] text-cendre">
                            {status.activeLink === "usb"
                              ? "Transfert via dock USB"
                              : "Transfert via Bluetooth 5"}
                          </span>
                        )}

                        <Button
                          variant="primary"
                          size="md"
                          isDisabled={isLowBattery || busyAction !== null}
                          onPress={() => void onStartOfficialOta(officialUpdate)}
                          className="gap-2"
                        >
                          <DownloadCloud className="h-4 w-4" />
                          <span>Télécharger et installer</span>
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-ardoise/80 bg-graphite/50 px-6 py-12 text-center">
                      <CheckCircle2 className="h-6 w-6 text-givre/80" />
                      <div>
                        <p className="text-[14.5px] font-semibold text-givre">
                          Ton ezCORE Traveler est à jour
                        </p>
                        <p className="mt-1 font-mono text-[11.5px] text-cendre">
                          ezCORE OS v{caps.firmwareVersion}
                        </p>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        onPress={() => void onCheckOfficialUpdate()}
                        className="mt-2 gap-1.5"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Vérifier à nouveau</span>
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {activeTab === "power" && (
                <div
                  className={`flex flex-col gap-4 ${
                    !caps.isEzCore ? "pointer-events-none opacity-50" : ""
                  }`}
                >
                  {/* 4-option PowerProfile list */}
                  <div className="overflow-hidden rounded-2xl border border-ardoise/80 bg-graphite/50 divide-y divide-ardoise/60">
                    {POWER_PROFILES.map((item) => {
                      const selected = powerProfile === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => void onSetPowerProfile(item.id)}
                          className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors hover:bg-carbone/40"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-[13.5px] font-medium text-givre">
                                {item.title}
                              </span>
                              {item.badge && (
                                <span className="rounded border border-ardoise/80 bg-carbone/80 px-1.5 py-0.5 font-mono text-[9.5px] text-cendre">
                                  {item.badge}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[12px] text-cendre">{item.description}</p>
                          </div>

                          <div className="flex shrink-0 items-center gap-3">
                            <span className="hidden font-mono text-[11px] text-cendre sm:inline">
                              {item.spec}
                            </span>
                            <span
                              className={`flex h-5 w-5 items-center justify-center rounded-full border transition-colors ${
                                selected
                                  ? "border-givre bg-givre text-carbone"
                                  : "border-ardoise bg-carbone/60 text-transparent"
                              }`}
                            >
                              <Check className="h-3 w-3 stroke-[2.5]" />
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* 2-metric hardware readout */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-2xl border border-ardoise/80 bg-graphite/50 px-5 py-4">
                      <p className="font-mono text-[10.5px] uppercase tracking-wider text-cendre">
                        Tension batterie
                      </p>
                      <p className="mt-1.5 font-mono text-[16px] font-medium text-givre">
                        {status.battMv} mV
                      </p>
                      <p className="mt-0.5 text-[11.5px] text-cendre">
                        LiPo 400 mAh · {status.powerFlags.charging ? "Charge active" : "Décharge"}
                      </p>
                    </div>

                    <div className="rounded-2xl border border-ardoise/80 bg-graphite/50 px-5 py-4">
                      <p className="font-mono text-[10.5px] uppercase tracking-wider text-cendre">
                        Arbitrage dock
                      </p>
                      <p className="mt-1.5 flex items-center gap-2 font-mono text-[14px] font-medium text-givre">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            status.activeLink === "usb" ? "bg-pogo" : "bg-givre"
                          }`}
                        />
                        <span>{status.activeLink === "usb" ? "USB > BLE actif" : "BLE actif"}</span>
                      </p>
                      <p className="mt-0.5 text-[11.5px] text-cendre">
                        {status.activeLink === "usb"
                          ? "Bascule instantanée au retrait du dock."
                          : "Pose le tag sur son dock pour prioriser l'USB."}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "controls" && (
                <div
                  className={`flex flex-col gap-4 ${
                    !caps.isEzCore ? "pointer-events-none opacity-50" : ""
                  }`}
                >
                  {/* LED controls */}
                  <div className="overflow-hidden rounded-2xl border border-ardoise/80 bg-graphite/50 divide-y divide-ardoise/60">
                    <div className="flex items-center justify-between gap-4 px-5 py-4">
                      <div>
                        <p className="text-[13.5px] font-medium text-givre">LEDs actives</p>
                        <p className="mt-0.5 text-[12px] text-cendre">
                          Indicateurs dorsaux D1 (rouge) et D2 (verte) sur événement matériel.
                        </p>
                      </div>
                      <Switch
                        isSelected={ledConfig.enabled}
                        isDisabled={!caps.isEzCore}
                        onChange={(enabled) => void onSetLedConfig({ ...ledConfig, enabled })}
                        aria-label="LEDs actives"
                      >
                        <Switch.Content>
                          <Switch.Control>
                            <Switch.Thumb />
                          </Switch.Control>
                        </Switch.Content>
                      </Switch>
                    </div>

                    <div className="px-5 py-4">
                      <div className="mb-3 flex items-center justify-between">
                        <span className="text-[13.5px] font-medium text-givre">Luminosité PWM</span>
                        <span className="font-mono text-[12px] text-cendre">
                          {ledConfig.brightness} %
                        </span>
                      </div>
                      <Slider
                        value={ledConfig.brightness}
                        minValue={0}
                        maxValue={100}
                        step={5}
                        isDisabled={!caps.isEzCore || !ledConfig.enabled}
                        onChange={(val) => {
                          const next = Array.isArray(val) ? val[0] : val;
                          if (next !== undefined) {
                            void onSetLedConfig({ ...ledConfig, brightness: next });
                          }
                        }}
                        aria-label="Luminosité PWM"
                        className="w-full"
                      >
                        <Slider.Track className="h-1.5 rounded-full bg-ardoise/80">
                          <Slider.Fill className="rounded-full bg-givre" />
                          <Slider.Thumb className="h-4 w-4 rounded-full border-2 border-carbone bg-givre shadow-md" />
                        </Slider.Track>
                      </Slider>
                    </div>

                    <div className="flex items-center justify-between gap-4 px-5 py-4">
                      <div>
                        <p className="text-[13.5px] font-medium text-givre">
                          Clignotement messages non lus
                        </p>
                        <p className="mt-0.5 text-[12px] text-cendre">
                          Micro-flash D2 de 40 ms toutes les 5 s tant qu&apos;un message attend.
                        </p>
                      </div>
                      <Switch
                        isSelected={ledConfig.unreadBlink}
                        isDisabled={!caps.isEzCore || !ledConfig.enabled}
                        onChange={(unreadBlink) =>
                          void onSetLedConfig({ ...ledConfig, unreadBlink })
                        }
                        aria-label="Clignotement messages non lus"
                      >
                        <Switch.Content>
                          <Switch.Control>
                            <Switch.Thumb />
                          </Switch.Control>
                        </Switch.Content>
                      </Switch>
                    </div>
                  </div>

                  {/* SW1 Button gestures */}
                  <div className="overflow-hidden rounded-2xl border border-ardoise/80 bg-graphite/50 divide-y divide-ardoise/60">
                    <ButtonActionRow
                      label="Double-clic SW1"
                      value={buttonConfig.doubleClick}
                      onChange={(doubleClick) =>
                        void onSetButtonConfig({ ...buttonConfig, doubleClick })
                      }
                    />
                    <ButtonActionRow
                      label="Triple-clic SW1"
                      value={buttonConfig.tripleClick}
                      onChange={(tripleClick) =>
                        void onSetButtonConfig({ ...buttonConfig, tripleClick })
                      }
                    />
                    <div className="px-5 py-3 font-mono text-[10.5px] text-cendre">
                      Gestes fixes : 1 clic = état · 2 s = appairage BLE · 3,5 s = extinction · 9 s
                      = DFU
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "radio" && (
                <div className="flex flex-col gap-4">
                  {/* 1-click LoRa presets */}
                  <div className="overflow-hidden rounded-2xl border border-ardoise/80 bg-graphite/50 divide-y divide-ardoise/60">
                    {RADIO_PRESETS.map((preset) => {
                      const isActive =
                        Math.round(node.radio.frequencyMhz * 1000) === preset.freqKhz &&
                        Math.round(node.radio.bandwidthKhz * 1000) === preset.bwHz &&
                        node.radio.spreadingFactor === preset.sf &&
                        node.radio.codingRate === preset.cr;
                      const meta = PRESET_SHORT_META[preset.id];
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
                          className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors hover:bg-carbone/40 disabled:opacity-50"
                        >
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-medium text-givre">
                              {meta?.name ?? preset.label}
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] text-cendre">
                              {meta?.detail ?? preset.label}
                            </p>
                          </div>
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                              isActive
                                ? "border-givre bg-givre text-carbone"
                                : "border-ardoise bg-carbone/60 text-transparent"
                            }`}
                          >
                            <Check className="h-3 w-3 stroke-[2.5]" />
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Live RF telemetry strip */}
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-2xl border border-ardoise/80 bg-graphite/50 px-4 py-3.5">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-cendre">
                        Bruit RF
                      </p>
                      <p className="mt-1 font-mono text-[15px] font-medium text-givre">
                        {node.radio.noiseFloorDbm !== undefined
                          ? `${node.radio.noiseFloorDbm} dBm`
                          : "—"}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-ardoise/80 bg-graphite/50 px-4 py-3.5">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-cendre">
                        Paquets RX
                      </p>
                      <p className="mt-1 font-mono text-[15px] font-medium text-givre">
                        {node.radio.rxPackets ?? 0}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-ardoise/80 bg-graphite/50 px-4 py-3.5">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-cendre">
                        Paquets TX
                      </p>
                      <p className="mt-1 font-mono text-[15px] font-medium text-givre">
                        {node.radio.txPackets ?? 0}
                      </p>
                    </div>
                  </div>

                  {/* Manual Advert & Bluetooth management */}
                  <div className="overflow-hidden rounded-2xl border border-ardoise/80 bg-graphite/50 divide-y divide-ardoise/60">
                    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                      <div>
                        <p className="text-[13.5px] font-medium text-givre">Annonce LoRa</p>
                        <p className="mt-0.5 text-[12px] text-cendre">
                          Diffuse manuellement ta présence sur le voisinage ou le mesh.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          isDisabled={busyAction !== null}
                          onPress={() => void runAction("adv-0", () => onSendAdvert("zero_hop"))}
                        >
                          Advert local 0-hop
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          isDisabled={busyAction !== null}
                          onPress={() => void runAction("adv-flood", () => onSendAdvert("flood"))}
                        >
                          Advert réseau Flood
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                      <div>
                        <p className="text-[13.5px] font-medium text-givre">Appairage Bluetooth</p>
                        <p className="mt-0.5 text-[12px] text-cendre">
                          Rend le tag découvrable pendant 60 s pour un nouvel appareil.
                        </p>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        isDisabled={!caps.isEzCore || busyAction !== null}
                        onPress={() =>
                          void runAction("pair", async () => {
                            await onBleControl("enter_pairing_60s");
                            setPairingRemainingSec(60);
                          })
                        }
                        className="gap-1.5"
                      >
                        <Bluetooth className="h-3.5 w-3.5" />
                        <span>
                          {pairingRemainingSec > 0
                            ? `Appairage ouvert (${pairingRemainingSec} s)`
                            : "Ouvrir appairage 60 s"}
                        </span>
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                      <div>
                        <p className="text-[13.5px] font-medium text-givre">
                          Effacer les appairages
                        </p>
                        <p className="mt-0.5 text-[12px] text-cendre">
                          Supprime toutes les clés Bluetooth enregistrées dans le tag.
                        </p>
                      </div>
                      <Button
                        variant="danger-soft"
                        size="sm"
                        isDisabled={!caps.isEzCore || busyAction !== null}
                        onPress={() => setConfirmClearBonds(true)}
                        className="gap-1.5"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Effacer les appairages</span>
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <ConfirmDialog
        open={confirmClearBonds}
        onOpenChange={setConfirmClearBonds}
        title="Effacer les appairages BLE"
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

function SettingsMenuRow({
  icon,
  title,
  value,
  highlightDot = false,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  value: string;
  highlightDot?: boolean;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      variants={listItemVariants}
      onClick={onClick}
      className="group flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors hover:bg-carbone/45"
    >
      <div className="flex min-w-0 items-center gap-3.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ardoise/80 bg-carbone/80 text-cendre transition-colors group-hover:border-givre/30 group-hover:text-givre">
          {icon}
        </span>
        <span className="truncate text-[14px] font-medium text-givre">{title}</span>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        {highlightDot && <span className="h-2 w-2 rounded-full bg-pogo" />}
        <span className="max-w-[200px] truncate font-mono text-[11.5px] text-cendre sm:max-w-none">
          {value}
        </span>
        <ChevronRight className="h-4 w-4 text-cendre/70 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-givre" />
      </div>
    </motion.button>
  );
}

function ButtonActionRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: ButtonAction;
  onChange: (next: ButtonAction) => void;
}) {
  return (
    <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <span className="text-[13.5px] font-medium text-givre">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {BUTTON_ACTIONS.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              className={`rounded-lg border px-2.5 py-1.5 text-[12px] transition-colors ${
                active
                  ? "border-givre/80 bg-givre text-carbone font-medium"
                  : "border-ardoise/80 bg-carbone/70 text-cendre hover:border-givre/40 hover:text-givre"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
