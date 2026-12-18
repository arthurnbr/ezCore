import { ChirpMark } from "@/components/ChirpMark";
import { formatBytes } from "@/lib/bridge";
import {
  type DeviceSnapshot,
  type FirmwarePackage,
  OTA_MIN_BATT_PCT,
  type OtaProgressEvent,
  type OtaStage,
  type OtaTransport,
} from "@/lib/types";
import * as Switch from "@radix-ui/react-switch";
import {
  AlertTriangle,
  Bluetooth,
  Check,
  FileArchive,
  FolderOpen,
  HardDrive,
  RotateCcw,
  ShieldCheck,
  Usb,
} from "lucide-react";
import { useEffect, useState } from "react";

export interface OtaViewProps {
  snapshot: DeviceSnapshot;
  progress: OtaProgressEvent | null;
  onPickPackage: () => Promise<FirmwarePackage | null>;
  onStartOta: (
    pkg: FirmwarePackage,
    transport: OtaTransport,
    forceLowBatt: boolean,
  ) => Promise<void>;
  onResetOta: () => void;
  onToggleDemoLowBattery?: () => void;
}

const TIMELINE_STEPS: Array<{ id: OtaStage; label: string }> = [
  { id: "preflight", label: "Pré-vérif" },
  { id: "bootloader", label: "Bootloader" },
  { id: "init_packet", label: "Init Packet" },
  { id: "flashing", label: "Flash" },
  { id: "verifying", label: "Vérification CRC" },
  { id: "rebooting", label: "Redémarrage" },
];

const STAGE_ORDER: Record<OtaStage, number> = {
  idle: -1,
  preflight: 0,
  bootloader: 1,
  init_packet: 2,
  flashing: 3,
  verifying: 4,
  rebooting: 5,
  done: 6,
  error: -2,
};

export function OtaView({
  snapshot,
  progress,
  onPickPackage,
  onStartOta,
  onResetOta,
  onToggleDemoLowBattery,
}: OtaViewProps) {
  const { status, caps, demoMode } = snapshot;
  const isDocked = status.activeLink === "usb";

  const [selectedPkg, setSelectedPkg] = useState<FirmwarePackage | null>(null);
  const [transport, setTransport] = useState<OtaTransport>(() =>
    isDocked ? "usb_serial_dfu" : "ble_ota_dfu",
  );
  const [forceLowBatt, setForceLowBatt] = useState(false);
  const [picking, setPicking] = useState(false);

  // Aligne le transport recommandé si un paquet .uf2 est choisi
  useEffect(() => {
    if (selectedPkg?.format === "uf2") {
      setTransport("usb_uf2");
    } else if (selectedPkg?.format === "dfu_zip" && transport === "usb_uf2") {
      setTransport(isDocked ? "usb_serial_dfu" : "ble_ota_dfu");
    }
  }, [selectedPkg, isDocked, transport]);

  const isRunning =
    progress !== null &&
    progress.stage !== "idle" &&
    progress.stage !== "done" &&
    progress.stage !== "error";

  const battOk = status.battPct >= OTA_MIN_BATT_PCT || status.powerFlags.charging;
  const needsBattGuard = transport === "ble_ota_dfu" && !battOk;
  const battCheckPassed = !needsBattGuard || forceLowBatt;

  const linkReady =
    transport === "ble_ota_dfu"
      ? status.activeLink === "ble" || status.bleStandbyReady
      : status.activeLink === "usb";

  const formatMatches =
    selectedPkg === null
      ? false
      : transport === "usb_uf2"
        ? selectedPkg.format === "uf2"
        : selectedPkg.format === "dfu_zip";

  const canStart =
    selectedPkg !== null &&
    formatMatches &&
    linkReady &&
    battCheckPassed &&
    !isRunning &&
    caps.isEzCore;

  const handlePick = async () => {
    setPicking(true);
    try {
      const pkg = await onPickPackage();
      if (pkg) {
        setSelectedPkg(pkg);
        if (progress?.stage === "done" || progress?.stage === "error") {
          onResetOta();
        }
      }
    } finally {
      setPicking(false);
    }
  };

  const handleStart = async () => {
    if (!selectedPkg || !canStart) return;
    await onStartOta(selectedPkg, transport, forceLowBatt);
  };

  const currentStageIdx = progress ? STAGE_ORDER[progress.stage] : -1;

  return (
    <div className="h-full w-full overflow-y-auto bg-carbone px-6 py-6">
      <div className="mx-auto flex max-w-[820px] flex-col gap-5 pb-6">
        {/* En-tête */}
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="ez-heading text-[16px] text-givre">Mise à jour OTA</h1>
            <p className="mt-1 text-[13px] text-cendre">
              Flashe un nouveau firmware sur ton tag via le dock USB ou en Bluetooth.
            </p>
          </div>
          <span className="rounded-md border border-ardoise bg-graphite px-2.5 py-1 font-mono text-[11px] text-cendre">
            Installé : v{caps.firmwareVersion}
          </span>
        </div>

        {!caps.isEzCore && (
          <div className="rounded-xl border border-ardoise bg-graphite px-4 py-3">
            <p className="text-[13px] text-givre">OTA intégrée non disponible sur ce nœud</p>
            <p className="mt-1 text-[12px] text-cendre">
              La bascule automatique en bootloader (EZ_ENTER_DFU · 0xE6) nécessite un firmware
              ezCORE. Utilise le mode UF2 manuel (double reset) pour flasher ce matériel.
            </p>
          </div>
        )}

        {/* Étape 1 : Paquet firmware */}
        <section className="rounded-2xl border border-ardoise bg-graphite p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <StepNumber n={1} done={selectedPkg !== null} />
              <h2 className="ez-subheading text-[12px] text-givre">Paquet firmware</h2>
            </div>

            <button
              type="button"
              onClick={() => void handlePick()}
              disabled={picking || isRunning}
              className="inline-flex items-center gap-2 rounded-lg border border-ardoise bg-carbone px-3 py-1.5 text-[12px] font-medium text-givre transition-colors hover:border-givre/50 disabled:opacity-50"
            >
              <FolderOpen className="h-3.5 w-3.5 text-cendre" />
              <span>{selectedPkg ? "Changer de fichier" : "Choisir .zip ou .uf2"}</span>
            </button>
          </div>

          {selectedPkg ? (
            <div className="mt-4 rounded-xl border border-ardoise bg-carbone p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <FileArchive className="mt-0.5 h-4 w-4 shrink-0 text-cendre" />
                  <div>
                    <p className="font-mono text-[12.5px] font-medium text-givre">
                      {selectedPkg.fileName}
                    </p>
                    {selectedPkg.releaseNotes && (
                      <p className="mt-1 text-[12px] text-cendre">{selectedPkg.releaseNotes}</p>
                    )}
                  </div>
                </div>
                <span className="rounded border border-ardoise bg-graphite px-2 py-0.5 font-mono text-[10px] uppercase text-givre">
                  {selectedPkg.format === "dfu_zip" ? "DFU ZIP" : "UF2"}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-ardoise pt-3 font-mono text-[11px] sm:grid-cols-4">
                <div>
                  <span className="text-cendre">Version</span>
                  <p className="mt-0.5 text-givre">v{selectedPkg.version}</p>
                </div>
                <div>
                  <span className="text-cendre">Cible</span>
                  <p className="mt-0.5 text-givre">
                    {selectedPkg.target === "v5" ? "ezCORE V5" : "DevKit"}
                  </p>
                </div>
                <div>
                  <span className="text-cendre">Taille</span>
                  <p className="mt-0.5 text-givre">{formatBytes(selectedPkg.sizeBytes)}</p>
                </div>
                <div>
                  <span className="text-cendre">SHA-256</span>
                  <p className="mt-0.5 truncate text-givre" title={selectedPkg.sha256}>
                    {selectedPkg.sha256.slice(0, 12)}…
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handlePick()}
              disabled={picking || isRunning}
              className="mt-3.5 flex w-full flex-col items-center justify-center rounded-xl border border-dashed border-ardoise bg-carbone/60 px-4 py-6 text-center transition-colors hover:border-givre/40 disabled:opacity-50"
            >
              <FileArchive className="h-5 w-5 text-cendre" />
              <p className="mt-2 text-[13px] text-givre">Sélectionne un paquet firmware ezCORE</p>
              <p className="mt-0.5 font-mono text-[11px] text-cendre">
                *_dfu.zip (USB Serial DFU / BLE OTA) ou *.uf2 (Secours USB)
              </p>
            </button>
          )}
        </section>

        {/* Étape 2 : Transport */}
        <section className="rounded-2xl border border-ardoise bg-graphite p-5">
          <div className="flex items-center gap-2.5">
            <StepNumber n={2} done={selectedPkg !== null && formatMatches} />
            <h2 className="ez-subheading text-[12px] text-givre">Transport de mise à jour</h2>
          </div>

          <div className="mt-3.5 grid grid-cols-1 gap-2.5 md:grid-cols-3">
            <TransportCard
              selected={transport === "usb_serial_dfu"}
              disabled={isRunning}
              onClick={() => setTransport("usb_serial_dfu")}
              icon={Usb}
              title="USB Dock (Serial DFU)"
              badge={isDocked ? "Recommandé" : undefined}
              meta="GPREGRET 0x4E · .zip · rapide"
              description="Flash filaire sans fenêtre de clé USB."
            />

            <TransportCard
              selected={transport === "ble_ota_dfu"}
              disabled={isRunning}
              onClick={() => setTransport("ble_ota_dfu")}
              icon={Bluetooth}
              title="Bluetooth OTA"
              badge={!isDocked ? "Sans fil" : undefined}
              meta="0xFE59 / 0x1530 · .zip"
              description="Transfert sans fil avec contrôle PRN + CRC32."
            />

            <TransportCard
              selected={transport === "usb_uf2"}
              disabled={isRunning}
              onClick={() => setTransport("usb_uf2")}
              icon={HardDrive}
              title="Secours UF2"
              meta="GPREGRET 0x57 · .uf2"
              description="Monte le volume ezCORE-BOOT et copie l'image."
            />
          </div>
        </section>

        {/* Étape 3 : Pré-vérifications */}
        <section className="rounded-2xl border border-ardoise bg-graphite p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <StepNumber n={3} done={battCheckPassed && linkReady && formatMatches} />
              <h2 className="ez-subheading text-[12px] text-givre">Pré-vérifications</h2>
            </div>

            {demoMode && onToggleDemoLowBattery && (
              <button
                type="button"
                disabled={isRunning}
                onClick={onToggleDemoLowBattery}
                className="rounded-md border border-ardoise bg-carbone px-2.5 py-1 font-mono text-[10px] text-cendre transition-colors hover:border-givre/40 hover:text-givre disabled:opacity-40"
              >
                {status.battPct < OTA_MIN_BATT_PCT
                  ? "Rétablir batterie (74 %)"
                  : "Simuler batterie basse (18 %)"}
              </button>
            )}
          </div>

          <div className="mt-3.5 flex flex-col gap-2.5">
            {/* Check batterie >= 25 % ou en charge */}
            <PreflightRow
              ok={battOk}
              overridden={needsBattGuard && forceLowBatt}
              title={`Batterie ≥ ${OTA_MIN_BATT_PCT} % ou en charge`}
              detail={
                status.powerFlags.charging
                  ? `${status.battPct} % · en charge sur dock (${status.battMv} mV)`
                  : `${status.battPct} % · ${status.battMv} mV`
              }
              warning={
                needsBattGuard
                  ? "OTA Bluetooth bloquée sous 25 % pour éviter toute coupure pendant le flash. Pose ton tag sur le dock ou recharge-le."
                  : undefined
              }
            />

            {needsBattGuard && (
              <div className="flex items-center justify-between rounded-xl border border-ardoise bg-carbone px-3.5 py-2.5">
                <div>
                  <p className="text-[12px] text-givre">Forcer malgré la batterie basse (dev)</p>
                  <p className="font-mono text-[10px] text-cendre">
                    Envoie EZ_ENTER_DFU avec force_low_batt = 1
                  </p>
                </div>
                <Switch.Root
                  checked={forceLowBatt}
                  disabled={isRunning}
                  onCheckedChange={setForceLowBatt}
                  aria-label="Forcer la mise à jour malgré la batterie basse"
                  className="relative h-5 w-9 shrink-0 rounded-full border border-ardoise bg-graphite transition-colors data-[state=checked]:border-givre/70 data-[state=checked]:bg-givre/20"
                >
                  <Switch.Thumb className="block h-3.5 w-3.5 translate-x-0.5 rounded-full bg-cendre transition-transform data-[state=checked]:translate-x-[17px] data-[state=checked]:bg-givre" />
                </Switch.Root>
              </div>
            )}

            {/* Check liaison prête */}
            <PreflightRow
              ok={linkReady}
              title="Liaison matérielle prête"
              detail={
                transport === "ble_ota_dfu"
                  ? linkReady
                    ? "Bluetooth 5 disponible pour bascule 0xFE59"
                    : "Bluetooth inactif sur ce tag"
                  : linkReady
                    ? `Dock USB connecté (${status.usbPort ?? "USB-CDC"})`
                    : "Pose ton tag sur le dock USB pour ce transport"
              }
            />

            {/* Check format du paquet */}
            <PreflightRow
              ok={formatMatches}
              title="Format du paquet compatible"
              detail={
                selectedPkg === null
                  ? "En attente d'un fichier .zip ou .uf2"
                  : formatMatches
                    ? `${selectedPkg.fileName} prêt pour ${
                        transport === "usb_uf2" ? "Secours UF2" : "DFU"
                      }`
                    : `Ce transport attend un fichier ${
                        transport === "usb_uf2" ? ".uf2" : "_dfu.zip"
                      }`
              }
            />
          </div>
        </section>

        {/* Étape 4 : Transfert & Chronologie */}
        <section className="rounded-2xl border border-ardoise bg-graphite p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <StepNumber n={4} done={progress?.stage === "done"} />
              <h2 className="ez-subheading text-[12px] text-givre">Transfert & Vérification</h2>
            </div>

            {progress?.stage === "error" ? (
              <button
                type="button"
                onClick={() => void handleStart()}
                disabled={!canStart}
                className="inline-flex items-center gap-2 rounded-lg border border-givre bg-givre px-4 py-2 text-[12.5px] font-medium text-carbone transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Réessayer</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleStart()}
                disabled={!canStart}
                className="inline-flex items-center gap-2 rounded-lg border border-givre bg-givre px-4 py-2 text-[12.5px] font-medium text-carbone transition-opacity hover:opacity-90 disabled:border-ardoise disabled:bg-carbone disabled:text-cendre disabled:opacity-50"
              >
                <span>{isRunning ? "Mise à jour en cours…" : "Lancer la mise à jour"}</span>
              </button>
            )}
          </div>

          {/* Barre de progression + Chirp loading */}
          {progress && progress.stage !== "idle" && (
            <div className="mt-4 rounded-xl border border-ardoise bg-carbone p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {isRunning ? (
                    <ChirpMark mode="loading" size={20} className="text-givre" />
                  ) : progress.stage === "done" ? (
                    <ShieldCheck className="h-5 w-5 text-led-green" />
                  ) : (
                    <AlertTriangle className="h-5 w-5 text-led-red" />
                  )}
                  <div>
                    <p className="text-[13px] font-medium text-givre">{progress.message}</p>
                    {progress.error && (
                      <p className="mt-0.5 font-mono text-[11px] text-led-red">{progress.error}</p>
                    )}
                  </div>
                </div>

                <div className="text-right font-mono text-[11px]">
                  <p className="text-givre">{progress.progressPct} %</p>
                  <p className="text-cendre">
                    {formatBytes(progress.bytesSent)} / {formatBytes(progress.bytesTotal)}
                  </p>
                </div>
              </div>

              <div className="mt-3.5 h-1.5 w-full overflow-hidden rounded-full bg-graphite">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.max(2, Math.min(100, progress.progressPct))}%`,
                    backgroundColor:
                      progress.stage === "error"
                        ? "var(--ez-led-red)"
                        : progress.stage === "done"
                          ? "var(--ez-led-green)"
                          : "var(--ez-givre)",
                  }}
                />
              </div>
            </div>
          )}

          {/* Chronologie des 6 étapes */}
          <ol className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {TIMELINE_STEPS.map((step, idx) => {
              const isCompleted =
                progress?.stage === "done" || (currentStageIdx >= 0 && idx < currentStageIdx);
              const isCurrent = progress?.stage === step.id;
              return (
                <li
                  key={step.id}
                  className={`rounded-lg border px-2.5 py-2 font-mono text-[10px] transition-colors ${
                    isCurrent
                      ? "border-givre bg-carbone text-givre"
                      : isCompleted
                        ? "border-ardoise bg-carbone text-givre"
                        : "border-ardoise/60 bg-carbone/40 text-cendre"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span>0{idx + 1}</span>
                    {isCompleted && <Check className="h-3 w-3 text-led-green" />}
                  </div>
                  <p className="mt-1 truncate">{step.label}</p>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </div>
  );
}

function StepNumber({ n, done }: { n: number; done: boolean }) {
  return (
    <span
      className={`inline-flex h-5 w-5 items-center justify-center rounded-full border font-mono text-[10px] ${
        done ? "border-givre bg-givre text-carbone" : "border-ardoise bg-carbone text-cendre"
      }`}
    >
      {done ? <Check className="h-3 w-3" /> : n}
    </span>
  );
}

function TransportCard({
  selected,
  disabled,
  onClick,
  icon: Icon,
  title,
  badge,
  meta,
  description,
}: {
  selected: boolean;
  disabled: boolean;
  onClick: () => void;
  icon: typeof Usb;
  title: string;
  badge?: string;
  meta: string;
  description: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition-colors disabled:opacity-50 ${
        selected
          ? "border-givre bg-carbone text-givre"
          : "border-ardoise bg-carbone/60 text-cendre hover:border-givre/40 hover:text-givre"
      }`}
    >
      <div className="flex w-full items-center justify-between gap-2">
        <Icon className="h-4 w-4 text-givre" />
        {badge && (
          <span className="rounded border border-ardoise px-1.5 py-0.5 font-mono text-[9px] text-givre">
            {badge}
          </span>
        )}
      </div>
      <p className="mt-2.5 text-[13px] font-medium text-givre">{title}</p>
      <p className="mt-0.5 font-mono text-[10px] text-cendre">{meta}</p>
      <p className="mt-1.5 text-[11.5px] leading-snug text-cendre">{description}</p>
    </button>
  );
}

function PreflightRow({
  ok,
  overridden = false,
  title,
  detail,
  warning,
}: {
  ok: boolean;
  overridden?: boolean;
  title: string;
  detail: string;
  warning?: string;
}) {
  return (
    <div className="rounded-xl border border-ardoise bg-carbone px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              ok ? "bg-led-green" : overridden ? "bg-givre" : "bg-led-red"
            }`}
          />
          <span className="text-[12.5px] font-medium text-givre">{title}</span>
        </div>
        <span className="font-mono text-[11px] text-cendre">{detail}</span>
      </div>
      {warning && !overridden && (
        <p className="mt-1.5 pl-4 text-[11.5px] text-led-red">{warning}</p>
      )}
    </div>
  );
}
