import type { ActiveLink } from "@/lib/types";
import { AnimatePresence, motion } from "motion/react";

export interface TransportIndicatorProps {
  activeLink: ActiveLink;
  bleStandbyReady?: boolean;
  usbPort?: string;
  bleAddress?: string;
}

/**
 * Seul élément portant l'accent Or pogo (#C9A54C) par écran (brand/BRANDING.md §4).
 * Jamais d'aplat doré : filet fin + contacts pogo + texte mono précis.
 */
export function TransportIndicator({
  activeLink,
  bleStandbyReady = false,
  usbPort,
  bleAddress,
}: TransportIndicatorProps) {
  const isConnected = activeLink !== "disconnected";
  const label =
    activeLink === "usb" ? "USB · Dock" : activeLink === "ble" ? "BLE · Montre" : "Déconnecté";

  const detail =
    activeLink === "usb"
      ? usbPort
        ? `${usbPort}${bleStandbyReady ? " · BLE veille" : ""}`
        : "Priorité USB"
      : activeLink === "ble"
        ? (bleAddress ?? "Bluetooth 5")
        : "En attente";

  return (
    <div
      className={`inline-flex items-center gap-2.5 rounded-full border px-3 py-1 transition-colors duration-200 ${
        isConnected
          ? "border-pogo/60 bg-carbone text-pogo"
          : "border-ardoise bg-carbone text-cendre"
      }`}
      title={detail}
    >
      {/* Contacts pogo dorés (2 broches sur dock USB, 1 point actif en BLE) */}
      <span className="inline-flex items-center gap-1" aria-hidden="true">
        <span className={`h-1.5 w-1.5 rounded-full ${isConnected ? "bg-pogo" : "bg-cendre/50"}`} />
        {activeLink === "usb" && <span className="h-1.5 w-1.5 rounded-full bg-pogo" />}
      </span>

      <div className="relative flex h-4 items-center overflow-hidden">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={activeLink}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="font-mono text-[11px] font-medium tracking-[0.02em] whitespace-nowrap"
          >
            {label}
          </motion.span>
        </AnimatePresence>
      </div>

      {isConnected && (
        <span className="hidden border-l border-ardoise pl-2 font-mono text-[10px] text-cendre md:inline">
          {detail}
        </span>
      )}
    </div>
  );
}
