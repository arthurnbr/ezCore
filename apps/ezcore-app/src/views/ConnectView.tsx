import { ChirpMark } from "@/components/ChirpMark";
import { Traveler3DViewer } from "@/components/Traveler3DViewer";
import { Wordmark } from "@/components/Wordmark";
import { EZ_EASE, EZ_SPRING, listItemVariants, listStaggerVariants } from "@/lib/motion";
import type { DiscoveredDevice } from "@/lib/types";
import { Button, Spinner } from "@heroui/react";
import { Bluetooth, Radio, RefreshCw, Usb } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

export interface ConnectViewProps {
  devices: DiscoveredDevice[];
  scanning: boolean;
  connectingId: string | null;
  demoMode: boolean;
  isTauri: boolean;
  error: string | null;
  onScan: () => void;
  onConnect: (id: string) => void;
  onEnableDemo: () => void;
}

function deviceSubtitle(device: DiscoveredDevice): string {
  if (device.usbDocked || device.transport === "usb") {
    return "Dock USB";
  }
  if (device.rssi === undefined) {
    return "Bluetooth";
  }
  if (device.rssi >= -65) {
    return "Bluetooth · Signal fort";
  }
  if (device.rssi >= -80) {
    return "Bluetooth · Signal bon";
  }
  return "Bluetooth · Signal faible";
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
  const hasDocked = devices.some((d) => d.usbDocked);
  const firstDockedId = devices.find((d) => d.usbDocked)?.id ?? null;

  return (
    <div className="flex h-full w-full items-center justify-center overflow-y-auto bg-carbone px-6 py-10 text-givre">
      <div className="grid w-full max-w-[980px] grid-cols-1 items-center gap-10 lg:grid-cols-[1.15fr_0.85fr] lg:gap-12">
        {/* Hero 3D studio panel */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: EZ_EASE }}
          className="relative flex flex-col items-center text-center"
        >
          <div className="relative flex h-[320px] w-full max-w-[460px] items-center justify-center sm:h-[380px]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full bg-[radial-gradient(circle_at_50%_48%,rgba(236,236,234,0.07)_0%,rgba(21,21,23,0.35)_45%,transparent_72%)]"
            />
            <Traveler3DViewer
              cameraPreset="connect"
              docked={hasDocked}
              pulsing={Boolean(connectingId) || scanning}
              interactive
              className="relative z-10 h-full w-full"
            />
          </div>

          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.18, ease: EZ_EASE }}
            className="mt-2 flex flex-col items-center"
          >
            <Wordmark size="lg" markMode="trace" />
            <p className="mt-2.5 text-[15px] text-givre">Le réseau, sans le réseau.</p>
            <p className="mt-1 text-[13px] text-cendre">
              Pose ton tag sur le dock ou rapproche-le.
            </p>
          </motion.div>
        </motion.section>

        {/* Minimal device list */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.24, ease: EZ_EASE }}
          className="mx-auto flex w-full max-w-[400px] flex-col lg:mx-0"
        >
          <div className="mb-3 flex items-center justify-between px-1">
            <div className="flex items-center gap-2.5">
              <h2 className="text-[13px] font-medium text-givre">Appareils à proximité</h2>
              {scanning && <ChirpMark mode="loading" size={13} className="text-cendre" />}
            </div>

            <Button
              variant="ghost"
              size="sm"
              isIconOnly
              isDisabled={scanning}
              aria-label="Actualiser les appareils à proximité"
              onPress={onScan}
              className="h-7 w-7 min-w-0 rounded-lg text-cendre hover:bg-graphite hover:text-givre"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${scanning ? "animate-spin" : ""}`}
                strokeWidth={1.75}
              />
            </Button>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            {devices.length === 0 ? (
              <motion.div
                key={scanning ? "scanning" : "empty"}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: EZ_EASE }}
                className="flex flex-col items-center rounded-xl border border-ardoise/70 bg-graphite/50 px-6 py-10 text-center"
              >
                {scanning ? (
                  <>
                    <ChirpMark mode="loading" size={24} className="text-givre" />
                    <p className="mt-4 text-[13px] text-givre">Recherche en cours…</p>
                    <p className="mt-1 text-[12px] text-cendre">
                      Écoute du dock USB et du Bluetooth 5.
                    </p>
                  </>
                ) : (
                  <>
                    <Radio className="h-4 w-4 text-cendre" strokeWidth={1.75} />
                    <p className="mt-3 text-[13px] text-givre">Aucun appareil détecté</p>
                    <p className="mt-1 max-w-[30ch] text-[12px] text-cendre">
                      Branche le dock en USB-C ou appuie 2 s sur le bouton du tag.
                    </p>
                  </>
                )}
              </motion.div>
            ) : (
              <motion.div
                key="device-list"
                variants={listStaggerVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="flex flex-col gap-2"
              >
                {devices.map((device) => {
                  const isConnecting = connectingId === device.id;
                  const isPrimaryDock = device.id === firstDockedId;

                  return (
                    <motion.div
                      key={device.id}
                      variants={listItemVariants}
                      whileHover={{ y: -2, scale: 1.006, transition: EZ_SPRING }}
                      whileTap={{ scale: 0.996, transition: EZ_SPRING }}
                      className="flex items-center justify-between gap-3 rounded-xl border border-ardoise/70 bg-graphite/70 px-4 py-3.5 transition-[border-color,background-color,box-shadow] duration-200 hover:border-givre/30 hover:bg-graphite hover:shadow-[0_10px_28px_rgba(0,0,0,0.42)] focus-within:border-givre/35 focus-within:bg-graphite focus-within:shadow-[0_10px_28px_rgba(0,0,0,0.42)]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-ardoise/80 bg-carbone/80 text-cendre">
                          {device.transport === "usb" || device.usbDocked ? (
                            <Usb className="h-4 w-4 text-givre/90" strokeWidth={1.75} />
                          ) : (
                            <Bluetooth className="h-4 w-4 text-cendre" strokeWidth={1.75} />
                          )}
                          {isPrimaryDock && (
                            <span
                              className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-pogo ring-2 ring-graphite"
                              aria-label="Posé sur le dock USB"
                            />
                          )}
                        </div>

                        <div className="min-w-0">
                          <p className="truncate text-[14px] font-medium text-givre">
                            {device.name}
                          </p>
                          <p className="mt-0.5 truncate font-mono text-[11px] text-cendre">
                            {deviceSubtitle(device)}
                          </p>
                        </div>
                      </div>

                      <Button
                        size="sm"
                        variant={isPrimaryDock ? "primary" : "secondary"}
                        isDisabled={connectingId !== null}
                        onPress={() => onConnect(device.id)}
                        className="shrink-0 rounded-lg px-3.5 text-[12px] font-medium"
                      >
                        {isConnecting ? <Spinner size="sm" color="current" /> : "Connecter"}
                      </Button>
                    </motion.div>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>

          {error && (
            <p className="mt-3 rounded-xl border border-led-red/40 bg-graphite/70 px-3.5 py-2 font-mono text-[11px] text-led-red">
              {error}
            </p>
          )}

          <div className="mt-5 flex items-center justify-between px-1">
            <span className="font-mono text-[11px] text-cendre">
              {demoMode ? (isTauri ? "Mode démo" : "Aperçu navigateur") : "USB Dock · Bluetooth 5"}
            </span>

            {!demoMode && (
              <button
                type="button"
                onClick={onEnableDemo}
                className="text-[12px] text-cendre transition-colors hover:text-givre"
              >
                Mode démo
              </button>
            )}
          </div>
        </motion.section>
      </div>
    </div>
  );
}
