import { ChirpMark } from "@/components/ChirpMark";
import { Wordmark } from "@/components/Wordmark";
import type { DiscoveredDevice } from "@/lib/types";
import { Bluetooth, Radio, RefreshCw, Usb } from "lucide-react";
import { motion } from "motion/react";

export interface ConnectViewProps {
  devices: DiscoveredDevice[];
  scanning: boolean;
  connectingId: string | null;
  demoMode: boolean;
  isTauri: boolean;
  error: string | null;
  onScan: () => void;
  onConnect: (deviceId: string) => void;
  onEnableDemo: () => void;
}

function hardwareLabel(rev: DiscoveredDevice["hardwareRev"]): string {
  switch (rev) {
    case "v5":
      return "ezCORE V5";
    case "devkit":
      return "DevKit";
    case "meshcore_standard":
      return "MeshCore";
  }
}

export function ConnectView({
  devices,
  scanning,
  connectingId,
  demoMode,
  isTauri,
  error,
  onScan,
  onConnect,
  onEnableDemo,
}: ConnectViewProps) {
  // Un seul élément Or pogo maximum par écran : le premier tag posé sur le dock USB.
  const firstDockedId = devices.find((d) => d.usbDocked)?.id ?? null;

  return (
    <div className="flex h-full w-full flex-col items-center justify-center overflow-y-auto bg-carbone px-6 py-10 text-givre">
      <div className="w-full max-w-[560px]">
        {/* En-tête de marque : Chirp tracé à l'ouverture (900ms, cubic-bezier(0.22,1,0.36,1)) */}
        <div className="flex flex-col items-center text-center">
          <ChirpMark mode="trace" size={68} className="text-givre" />

          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="mt-5 flex flex-col items-center"
          >
            <Wordmark size="lg" showMark={false} />
            <p className="mt-2 text-[15px] text-givre">Le réseau, sans le réseau.</p>
            <p className="mt-1 text-[13px] text-cendre">
              Pose ton tag sur le dock ou rapproche-le.
            </p>
          </motion.div>
        </div>

        {/* Panneau de découverte USB + BLE */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="mt-8 rounded-2xl border border-ardoise bg-graphite"
        >
          <div className="flex items-center justify-between border-b border-ardoise px-4 py-3">
            <div className="flex items-center gap-2.5">
              <span className="ez-subheading text-[11px] text-givre">Tags à proximité</span>
              {scanning && <ChirpMark mode="loading" size={14} className="text-cendre" />}
            </div>

            <button
              type="button"
              onClick={onScan}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 rounded-lg border border-ardoise bg-carbone px-2.5 py-1 font-mono text-[11px] text-cendre transition-colors hover:border-givre/40 hover:text-givre disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${scanning ? "animate-spin" : ""}`} />
              <span>{scanning ? "Recherche…" : "Actualiser"}</span>
            </button>
          </div>

          <div className="divide-y divide-ardoise">
            {devices.length === 0 ? (
              <div className="flex flex-col items-center px-6 py-10 text-center">
                {scanning ? (
                  <>
                    <ChirpMark mode="loading" size={28} className="text-givre" />
                    <p className="mt-4 text-[13px] text-givre">Écoute USB série et Bluetooth 5…</p>
                    <p className="mt-1 font-mono text-[11px] text-cendre">
                      Service NUS · 6E400001 · VID/PID XIAO nRF52840
                    </p>
                  </>
                ) : (
                  <>
                    <Radio className="h-5 w-5 text-cendre" />
                    <p className="mt-3 text-[13px] text-givre">Aucun tag détecté</p>
                    <p className="mt-1 max-w-[36ch] text-[12px] text-cendre">
                      Branche le dock en USB-C ou appuie 2 s sur SW1 pour ouvrir l'appairage
                      Bluetooth.
                    </p>
                  </>
                )}
              </div>
            ) : (
              devices.map((device) => {
                const isConnecting = connectingId === device.id;
                const isPrimaryDock = device.id === firstDockedId;

                return (
                  <div
                    key={device.id}
                    className="flex items-center justify-between gap-4 px-4 py-3.5 transition-colors hover:bg-carbone/40"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {device.transport === "usb" ? (
                          <Usb
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isPrimaryDock ? "text-pogo" : "text-cendre"
                            }`}
                          />
                        ) : (
                          <Bluetooth className="h-3.5 w-3.5 shrink-0 text-cendre" />
                        )}
                        <span className="truncate text-[14px] font-medium text-givre">
                          {device.name}
                        </span>
                        <span className="rounded border border-ardoise bg-carbone px-1.5 py-0.5 font-mono text-[10px] text-cendre">
                          {hardwareLabel(device.hardwareRev)}
                        </span>
                        {isPrimaryDock && (
                          <span className="rounded-full border border-pogo/60 bg-carbone px-2 py-0.5 font-mono text-[10px] text-pogo">
                            Dock USB
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-cendre">
                        <span>{device.address}</span>
                        {device.rssi !== undefined && <span>{device.rssi} dBm</span>}
                        {device.publicKeyPrefix && <span>#{device.publicKeyPrefix}</span>}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={connectingId !== null}
                      onClick={() => onConnect(device.id)}
                      className="shrink-0 rounded-lg border border-ardoise bg-carbone px-3.5 py-2 text-[12px] font-medium text-givre transition-colors hover:border-givre disabled:opacity-50"
                    >
                      {isConnecting ? "Connexion…" : "Connecter"}
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between border-t border-ardoise px-4 py-2.5 font-mono text-[11px] text-cendre">
            <span>Priorité automatique : USB Dock &gt; Bluetooth</span>
            <span>EU868 · MeshCore</span>
          </div>
        </motion.section>

        {error && (
          <p className="mt-3 rounded-lg border border-led-red/50 bg-graphite px-3.5 py-2 font-mono text-[11px] text-led-red">
            {error}
          </p>
        )}

        {/* Pied discret : mode démo si matériel absent */}
        <div className="mt-5 flex items-center justify-between px-1">
          <span className="font-mono text-[11px] text-cendre">
            {demoMode
              ? isTauri
                ? "Mode démo actif (matériel simulé)"
                : "Aperçu navigateur (matériel simulé)"
              : "Runtime natif Tauri · USB + BLE"}
          </span>

          {!demoMode ? (
            <button
              type="button"
              onClick={onEnableDemo}
              className="font-mono text-[11px] text-cendre underline decoration-ardoise underline-offset-4 transition-colors hover:text-givre"
            >
              Tester sans matériel
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                const first = devices[0];
                if (first) onConnect(first.id);
              }}
              disabled={devices.length === 0 || connectingId !== null}
              className="font-mono text-[11px] text-cendre underline decoration-ardoise underline-offset-4 transition-colors hover:text-givre disabled:opacity-40"
            >
              Ouvrir la démo ezCORE V5 →
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
