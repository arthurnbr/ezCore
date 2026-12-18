import type { AppSection, DeviceSnapshot } from "@/lib/types";
import * as Tooltip from "@radix-ui/react-tooltip";
import {
  BatteryCharging,
  Cpu,
  Download,
  LogOut,
  MessageSquare,
  RefreshCw,
  Usb,
  Zap,
} from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { TransportIndicator } from "./TransportIndicator";
import { Wordmark } from "./Wordmark";

export interface AppShellProps {
  snapshot: DeviceSnapshot;
  section: AppSection;
  onSelectSection: (section: AppSection) => void;
  onSync: () => void;
  syncing: boolean;
  onDisconnect: () => void;
  onToggleDemoDock?: () => void;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  id: AppSection;
  label: string;
  icon: typeof MessageSquare;
}> = [
  { id: "messages", label: "Messages", icon: MessageSquare },
  { id: "device", label: "Appareil", icon: Cpu },
  { id: "ota", label: "Mise à jour", icon: Download },
];

export function AppShell({
  snapshot,
  section,
  onSelectSection,
  onSync,
  syncing,
  onDisconnect,
  onToggleDemoDock,
  children,
}: AppShellProps) {
  const { status, node, caps, demoMode } = snapshot;
  const totalUnread =
    snapshot.contacts.reduce((sum, c) => sum + c.unreadCount, 0) +
    snapshot.channels.reduce((sum, ch) => sum + ch.unreadCount, 0);

  const hwBadge =
    caps.hardwareRev === "v5" ? "ezCORE V5" : caps.hardwareRev === "devkit" ? "DevKit" : "MeshCore";

  return (
    <div className="flex h-full w-full overflow-hidden bg-carbone text-givre">
      {/* Rail de navigation gauche */}
      <aside className="flex w-[212px] shrink-0 flex-col border-r border-ardoise bg-graphite/60">
        <div className="flex h-14 items-center border-b border-ardoise px-4">
          <Wordmark size="sm" />
        </div>

        <nav className="flex flex-1 flex-col gap-1 p-2.5" aria-label="Navigation principale">
          {NAV_ITEMS.map((item) => {
            const active = section === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                className={`relative flex items-center justify-between rounded-lg px-3 py-2.5 text-left text-[13px] transition-colors ${
                  active ? "text-givre" : "text-cendre hover:text-givre"
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="nav-active-pill"
                    transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute inset-0 rounded-lg border border-ardoise bg-carbone"
                  />
                )}
                <span className="relative z-10 flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  <span className="font-medium">{item.label}</span>
                </span>
                {item.id === "messages" && totalUnread > 0 && (
                  <span className="relative z-10 rounded-full border border-ardoise bg-graphite px-1.5 py-0.5 font-mono text-[10px] text-givre">
                    {totalUnread}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Carte identité tag en pied de rail */}
        <div className="border-t border-ardoise p-3">
          <div className="rounded-lg border border-ardoise bg-carbone p-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-[13px] font-medium text-givre">{node.name}</p>
              <span className="shrink-0 font-mono text-[10px] text-cendre">{hwBadge}</span>
            </div>
            <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-cendre">
              <span>FW {caps.firmwareVersion}</span>
              {demoMode && <span>Démo</span>}
            </div>
          </div>

          <button
            type="button"
            onClick={onDisconnect}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-ardoise bg-carbone px-3 py-1.5 text-[12px] text-cendre transition-colors hover:border-givre/40 hover:text-givre"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Déconnecter</span>
          </button>
        </div>
      </aside>

      {/* Colonne principale : barre matérielle haute + vue active */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-ardoise bg-carbone px-5">
          <div className="flex items-center gap-3">
            <TransportIndicator
              activeLink={status.activeLink}
              bleStandbyReady={status.bleStandbyReady}
              usbPort={status.usbPort}
              bleAddress={status.bleAddress}
            />

            {demoMode && onToggleDemoDock && (
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <button
                    type="button"
                    onClick={onToggleDemoDock}
                    className="inline-flex items-center gap-1.5 rounded-full border border-ardoise bg-graphite px-2.5 py-1 font-mono text-[11px] text-cendre transition-colors hover:border-givre/40 hover:text-givre"
                  >
                    <Usb className="h-3 w-3" />
                    <span>
                      {status.activeLink === "usb" ? "Soulever du dock" : "Poser sur le dock"}
                    </span>
                  </button>
                </Tooltip.Trigger>
                <Tooltip.Content
                  sideOffset={6}
                  className="z-50 rounded-md border border-ardoise bg-graphite px-2.5 py-1.5 font-mono text-[11px] text-givre"
                >
                  Simule la bascule automatique USB &gt; BLE
                </Tooltip.Content>
              </Tooltip.Root>
            )}
          </div>

          <div className="flex items-center gap-4">
            {/* Batterie mV / % */}
            <div
              className="flex items-center gap-2 font-mono text-[11px]"
              title={status.powerFlags.charging ? "En charge sur dock" : "Sur batterie LiPo"}
            >
              {status.powerFlags.charging ? (
                <BatteryCharging className="h-3.5 w-3.5 text-led-green" />
              ) : (
                <Zap
                  className={`h-3.5 w-3.5 ${status.battPct < 15 ? "text-led-red" : "text-cendre"}`}
                />
              )}
              <span className="text-givre">{status.battPct} %</span>
              <span className="text-cendre">{status.battMv} mV</span>
            </div>

            <div className="h-4 w-px bg-ardoise" aria-hidden="true" />

            {/* File d'attente / Sync rapide */}
            <button
              type="button"
              onClick={onSync}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-ardoise bg-graphite px-2.5 py-1.5 font-mono text-[11px] text-cendre transition-colors hover:border-givre/40 hover:text-givre disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`} />
              <span>
                {syncing
                  ? "Synchro…"
                  : status.unreadCount > 0
                    ? `Sync (${status.unreadCount})`
                    : "Synchroniser"}
              </span>
            </button>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-hidden">{children}</main>
      </div>
    </div>
  );
}
