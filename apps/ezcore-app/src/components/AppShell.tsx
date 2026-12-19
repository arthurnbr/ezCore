import { EZ_SPRING, EZ_SPRING_SNAPPY } from "@/lib/motion";
import type { AppSection, DeviceSnapshot } from "@/lib/types";
import { Button, Kbd, Tooltip } from "@heroui/react";
import {
  Compass,
  Cpu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Zap,
} from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { ChirpMark } from "./ChirpMark";
import { Wordmark } from "./Wordmark";

export interface AppShellProps {
  snapshot: DeviceSnapshot;
  section: AppSection;
  sidebarCollapsed: boolean;
  updateAvailable?: boolean;
  onToggleSidebar: () => void;
  onSelectSection: (section: AppSection) => void;
  onOpenCommandPalette: () => void;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  id: AppSection;
  label: string;
  icon: typeof MessageSquare;
}> = [
  { id: "messages", label: "Messages", icon: MessageSquare },
  { id: "map", label: "Carte", icon: Compass },
  { id: "device", label: "Appareil", icon: Cpu },
];

export function AppShell({
  snapshot,
  section,
  sidebarCollapsed,
  updateAvailable = false,
  onToggleSidebar,
  onSelectSection,
  onOpenCommandPalette,
  children,
}: AppShellProps) {
  const { status, node } = snapshot;

  const totalUnread =
    snapshot.contacts.reduce((sum, c) => sum + c.unreadCount, 0) +
    snapshot.channels.reduce((sum, ch) => sum + ch.unreadCount, 0);

  const isUsb = status.activeLink === "usb";
  const isBle = status.activeLink === "ble";
  const linkLabel = isUsb ? "Dock USB" : isBle ? "Bluetooth 5" : "Hors ligne";
  const deviceLabel = node.name.trim() || "ezCORE Traveler";
  const battClamped = Math.max(0, Math.min(100, Math.round(status.battPct)));

  const ringRadius = 14;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - battClamped / 100);

  return (
    <div className="flex h-full w-full overflow-hidden bg-carbone text-givre">
      <motion.aside
        initial={false}
        animate={{ width: sidebarCollapsed ? 64 : 228 }}
        transition={EZ_SPRING}
        className="flex h-full shrink-0 flex-col overflow-hidden border-r border-ardoise bg-graphite/60"
      >
        {/* Top brand + collapse toggle */}
        <div
          className={`flex shrink-0 items-center ${
            sidebarCollapsed
              ? "flex-col justify-center gap-2 pt-3.5 pb-2"
              : "h-14 justify-between px-3.5"
          }`}
        >
          {sidebarCollapsed ? (
            <ChirpMark mode="static" size={20} className="text-givre" />
          ) : (
            <Wordmark size="sm" />
          )}

          <Tooltip delay={300}>
            <Button
              variant="ghost"
              size="sm"
              isIconOnly
              aria-label={
                sidebarCollapsed ? "Déplier la barre latérale" : "Réduire la barre latérale"
              }
              onPress={onToggleSidebar}
              className="h-7 w-7 min-w-0 rounded-lg text-cendre hover:bg-ardoise/60 hover:text-givre"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.75} />
              )}
            </Button>
            <Tooltip.Content
              placement="right"
              offset={8}
              className="flex items-center gap-2 rounded-lg border border-ardoise bg-graphite px-2.5 py-1.5 text-[11px] text-givre shadow-lg"
            >
              <span>{sidebarCollapsed ? "Déplier" : "Réduire"}</span>
              <Kbd
                variant="light"
                className="border border-ardoise bg-carbone px-1 py-0.5 font-mono text-[10px] text-cendre"
              >
                [
              </Kbd>
            </Tooltip.Content>
          </Tooltip>
        </div>

        {/* Command palette trigger */}
        <div className={`shrink-0 ${sidebarCollapsed ? "px-2.5 py-1.5" : "px-3 pb-2"}`}>
          {sidebarCollapsed ? (
            <Tooltip delay={300}>
              <Button
                variant="ghost"
                size="sm"
                isIconOnly
                aria-label="Rechercher (⌘K)"
                onPress={onOpenCommandPalette}
                className="mx-auto flex h-9 w-9 min-w-0 items-center justify-center rounded-lg border border-ardoise/70 bg-carbone/70 text-cendre hover:border-givre/25 hover:text-givre"
              >
                <Search className="h-4 w-4" strokeWidth={1.75} />
              </Button>
              <Tooltip.Content
                placement="right"
                offset={8}
                className="flex items-center gap-2 rounded-lg border border-ardoise bg-graphite px-2.5 py-1.5 text-[11px] text-givre shadow-lg"
              >
                <span>Rechercher</span>
                <Kbd
                  variant="light"
                  className="border border-ardoise bg-carbone px-1 py-0.5 font-mono text-[10px] text-cendre"
                >
                  ⌘K
                </Kbd>
              </Tooltip.Content>
            </Tooltip>
          ) : (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="flex w-full items-center justify-between gap-2 rounded-lg border border-ardoise/80 bg-carbone/70 px-2.5 py-1.5 text-[12px] text-cendre transition-colors hover:border-givre/25 hover:text-givre"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span className="truncate">Rechercher…</span>
              </span>
              <Kbd
                variant="light"
                className="shrink-0 border border-ardoise bg-graphite px-1.5 py-0.5 font-mono text-[10px] text-cendre"
              >
                ⌘K
              </Kbd>
            </button>
          )}
        </div>

        {/* 3-item main navigation */}
        <nav
          className={`flex flex-1 flex-col gap-1 ${sidebarCollapsed ? "px-2.5 pt-2" : "px-2.5 pt-1"}`}
          aria-label="Navigation principale"
        >
          {NAV_ITEMS.map((item) => {
            const active = section === item.id;
            const Icon = item.icon;
            const showUnread = item.id === "messages" && totalUnread > 0;
            const showUpdateDot = item.id === "device" && updateAvailable;

            const navButton = (
              <button
                type="button"
                onClick={() => onSelectSection(item.id)}
                aria-current={active ? "page" : undefined}
                aria-label={sidebarCollapsed ? item.label : undefined}
                className={`relative flex items-center rounded-lg text-left text-[13px] transition-colors ${
                  sidebarCollapsed
                    ? "mx-auto h-10 w-10 justify-center"
                    : "w-full justify-between px-3 py-2"
                } ${active ? "text-givre" : "text-cendre hover:text-givre"}`}
              >
                {active && (
                  <motion.div
                    layoutId="nav-active-pill"
                    transition={EZ_SPRING_SNAPPY}
                    className="absolute inset-0 rounded-lg border border-ardoise bg-carbone"
                  />
                )}

                <span className="relative z-10 flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  {!sidebarCollapsed && <span className="truncate font-medium">{item.label}</span>}
                </span>

                {!sidebarCollapsed && showUnread && (
                  <span className="relative z-10 rounded-full border border-ardoise bg-graphite px-1.5 py-0.5 font-mono text-[10px] text-givre">
                    {totalUnread}
                  </span>
                )}

                {!sidebarCollapsed && showUpdateDot && (
                  <span
                    className="relative z-10 h-1.5 w-1.5 shrink-0 rounded-full bg-pogo"
                    aria-label="Mise à jour disponible"
                  />
                )}

                {sidebarCollapsed && (showUnread || showUpdateDot) && (
                  <span
                    className={`absolute top-1.5 right-1.5 z-10 h-1.5 w-1.5 rounded-full ${
                      showUpdateDot ? "bg-pogo" : "bg-givre"
                    }`}
                  />
                )}
              </button>
            );

            if (sidebarCollapsed) {
              return (
                <Tooltip key={item.id} delay={250}>
                  <Tooltip.Trigger className="outline-none">{navButton}</Tooltip.Trigger>
                  <Tooltip.Content
                    placement="right"
                    offset={8}
                    className="flex items-center gap-2 rounded-lg border border-ardoise bg-graphite px-2.5 py-1.5 text-[11px] text-givre shadow-lg"
                  >
                    <span>{item.label}</span>
                    {showUnread && (
                      <span className="font-mono text-[10px] text-cendre">{totalUnread}</span>
                    )}
                    {showUpdateDot && (
                      <span className="font-mono text-[10px] text-pogo">Mise à jour</span>
                    )}
                  </Tooltip.Content>
                </Tooltip>
              );
            }

            return <div key={item.id}>{navButton}</div>;
          })}
        </nav>

        {/* Consolidated ezCORE Traveler status card */}
        <div
          className={`shrink-0 border-t border-ardoise/80 ${sidebarCollapsed ? "p-2.5" : "p-3"}`}
        >
          {sidebarCollapsed ? (
            <Tooltip delay={250}>
              <Tooltip.Trigger className="flex justify-center outline-none">
                <button
                  type="button"
                  onClick={() => onSelectSection("device")}
                  aria-label={`${deviceLabel} — ${linkLabel} · ${battClamped} %`}
                  className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-ardoise/80 bg-carbone/80 transition-colors hover:border-givre/25"
                >
                  <svg viewBox="0 0 36 36" className="h-8 w-8 -rotate-90" aria-hidden="true">
                    <circle
                      cx="18"
                      cy="18"
                      r={ringRadius}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      className="text-ardoise"
                    />
                    <circle
                      cx="18"
                      cy="18"
                      r={ringRadius}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringDashOffset}
                      className={
                        status.powerFlags.charging
                          ? "text-led-green"
                          : battClamped < 15
                            ? "text-led-red"
                            : "text-givre/80"
                      }
                    />
                  </svg>
                  <span
                    className={`absolute h-2 w-2 rounded-full ${
                      isUsb ? "bg-pogo" : isBle ? "bg-givre/80" : "bg-cendre/50"
                    }`}
                  />
                </button>
              </Tooltip.Trigger>
              <Tooltip.Content
                placement="right"
                offset={8}
                className="rounded-lg border border-ardoise bg-graphite px-2.5 py-1.5 text-[11px] text-givre shadow-lg"
              >
                <p className="font-medium text-givre">{deviceLabel}</p>
                <p className="mt-0.5 font-mono text-[10px] text-cendre">
                  {linkLabel} · {battClamped} %
                </p>
              </Tooltip.Content>
            </Tooltip>
          ) : (
            <button
              type="button"
              onClick={() => onSelectSection("device")}
              className={`w-full rounded-xl border p-3 text-left transition-colors ${
                section === "device"
                  ? "border-givre/25 bg-carbone"
                  : "border-ardoise/80 bg-carbone/80 hover:border-givre/25"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[13px] font-medium text-givre">{deviceLabel}</span>
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    isUsb ? "bg-pogo" : isBle ? "bg-givre/80" : "bg-cendre/50"
                  }`}
                  aria-label={linkLabel}
                />
              </div>

              <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-cendre">
                <span className="truncate">{linkLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-givre/90">
                  {status.powerFlags.charging && (
                    <Zap className="h-3 w-3 shrink-0 text-led-green" strokeWidth={2} />
                  )}
                  <span>{battClamped} %</span>
                </span>
              </div>
            </button>
          )}
        </div>
      </motion.aside>

      {/* Full-height main content area (no redundant top bar) */}
      <main className="h-full min-h-0 min-w-0 flex-1 overflow-hidden">{children}</main>
    </div>
  );
}
