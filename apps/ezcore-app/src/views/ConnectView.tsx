import { ChirpMark } from "@/components/ChirpMark";
import { Wordmark } from "@/components/Wordmark";
import { EZ_EASE, EZ_SPRING, listItemVariants, listStaggerVariants } from "@/lib/motion";
import type { DiscoveredDevice } from "@/lib/types";
import { Button, Spinner } from "@heroui/react";
import { Bluetooth, RefreshCw, Usb } from "lucide-react";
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

function isDockedOrUsb(device: DiscoveredDevice): boolean {
  return Boolean(device.usbDocked) || device.transport === "usb";
}

function deviceSubtitle(device: DiscoveredDevice): string {
  if (isDockedOrUsb(device)) {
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
  const sortedDevices = [...devices].sort((a, b) => {
    const aUsb = isDockedOrUsb(a) ? 0 : 1;
    const bUsb = isDockedOrUsb(b) ? 0 : 1;
    return aUsb - bUsb;
  });

  const firstDockedId = sortedDevices.find((d) => isDockedOrUsb(d))?.id ?? null;

  return (
    <div className="flex h-full w-full items-center justify-center overflow-y-auto bg-carbone px-6 py-10 text-givre">
      <div className="mx-auto flex w-full max-w-md flex-col items-center">
        {/* Brand header */}
        <motion.header
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: EZ_EASE }}
          className="mb-10 flex flex-col items-center text-center"
        >
          <Wordmark size="lg" markMode="trace" />
          <p className="mt-2.5 text-[14px] text-cendre">Le réseau, sans le réseau.</p>
        </motion.header>

        {/* Main state area */}
        <div className="w-full">
          <AnimatePresence mode="wait" initial={false}>
            {scanning && sortedDevices.length === 0 ? (
              /* State 1: Scanning / Loading */
              <motion.section
                key="scanning"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.24, ease: EZ_EASE }}
                className="flex flex-col items-center py-10 text-center"
              >
                <ChirpMark mode="loading" size={32} className="text-givre" />
                <p className="mt-5 text-[14px] font-medium text-givre">
                  Recherche de ton ezCORE Traveler…
                </p>
                <p className="mt-1.5 text-[12px] text-cendre">USB &amp; Bluetooth à proximité</p>
              </motion.section>
            ) : sortedDevices.length > 0 ? (
              /* State 2: Devices detected */
              <motion.section
                key="devices"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.24, ease: EZ_EASE }}
                className="flex w-full flex-col"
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

                <motion.div
                  variants={listStaggerVariants}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                  className="flex flex-col gap-2"
                >
                  {sortedDevices.map((device) => {
                    const isUsb = isDockedOrUsb(device);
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
                            {isUsb ? (
                              <Usb className="h-4 w-4 text-givre/90" strokeWidth={1.75} />
                            ) : (
                              <Bluetooth className="h-4 w-4 text-cendre" strokeWidth={1.75} />
                            )}
                            {isUsb && (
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
              </motion.section>
            ) : (
              /* State 3: No device detected — pairing tutorial card */
              <motion.section
                key="empty"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.24, ease: EZ_EASE }}
                className="rounded-2xl border border-ardoise/80 bg-graphite/60 p-6"
              >
                <h2 className="text-[15px] font-medium text-givre">Aucun appareil détecté</h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-cendre">
                  Branche ton ezCORE Traveler ou passe-le en mode appairage (aucun code PIN requis).
                </p>

                <ol className="mt-5 flex flex-col gap-3.5">
                  <li className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ardoise/80 bg-carbone/80 text-givre/90">
                      <Usb className="h-4 w-4" strokeWidth={1.75} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-givre">Dock USB</p>
                      <p className="mt-0.5 text-[12px] leading-relaxed text-cendre">
                        Pose ton Traveler sur son dock magnétique relié au PC — la connexion est
                        immédiate.
                      </p>
                    </div>
                  </li>

                  <li className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ardoise/80 bg-carbone/80 text-cendre">
                      <Bluetooth className="h-4 w-4" strokeWidth={1.75} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-givre">Bluetooth</p>
                      <p className="mt-0.5 text-[12px] leading-relaxed text-cendre">
                        Maintiens le bouton principal pendant 2 secondes jusqu&apos;au clignotement,
                        puis relance la recherche.
                      </p>
                    </div>
                  </li>
                </ol>

                <Button
                  variant="primary"
                  size="md"
                  onPress={onScan}
                  className="mt-6 w-full rounded-xl text-[13px] font-medium"
                >
                  Rechercher à nouveau
                </Button>
              </motion.section>
            )}
          </AnimatePresence>

          {error && (
            <p className="mt-4 rounded-xl border border-led-red/40 bg-graphite/70 px-3.5 py-2.5 text-center font-mono text-[11px] text-led-red">
              {error}
            </p>
          )}
        </div>

        {/* Discreet footer */}
        <footer className="mt-8 flex items-center justify-center gap-3 text-[12px] text-cendre">
          {!isTauri && <span className="font-mono text-[11px]">Aperçu navigateur</span>}
          {!isTauri && !demoMode && (
            <span aria-hidden="true" className="text-ardoise">
              ·
            </span>
          )}
          {!demoMode ? (
            <button
              type="button"
              onClick={onEnableDemo}
              className="text-cendre transition-colors hover:text-givre"
            >
              Mode démo
            </button>
          ) : (
            isTauri && <span className="font-mono text-[11px]">Mode démo</span>
          )}
        </footer>
      </div>
    </div>
  );
}
