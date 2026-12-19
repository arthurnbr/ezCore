import { EZ_EASE, EZ_SPRING_SNAPPY } from "@/lib/motion";
import type { AppSection, Contact, DeviceSettingsTab, DeviceSnapshot } from "@/lib/types";
import { Kbd } from "@heroui/react";
import { Command } from "cmdk";
import {
  Compass,
  Cpu,
  Download,
  Hash,
  MessageSquare,
  PanelLeft,
  Radio,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Usb,
  User,
  Users,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect } from "react";

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  snapshot: DeviceSnapshot;
  onSelectSection: (section: AppSection) => void;
  onSelectConversation: (conversationId: string) => void;
  onSelectDeviceTab: (tab: DeviceSettingsTab) => void;
  onRefreshNetwork: () => void;
  onToggleSidebar: () => void;
  onToggleContacts: () => void;
  onToggleDemoDock?: () => void;
}

function ContactTypeIcon({ nodeType }: { nodeType: Contact["nodeType"] }) {
  switch (nodeType) {
    case "repeater":
      return <Radio className="h-3.5 w-3.5 shrink-0 text-cendre" strokeWidth={1.75} />;
    case "room":
      return <Users className="h-3.5 w-3.5 shrink-0 text-cendre" strokeWidth={1.75} />;
    default:
      return <User className="h-3.5 w-3.5 shrink-0 text-cendre" strokeWidth={1.75} />;
  }
}

const ITEM_CLASS =
  "flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-[13px] text-cendre outline-none transition-colors data-[selected=true]:bg-ardoise/75 data-[selected=true]:text-givre";

const GROUP_CLASS =
  "overflow-hidden py-1 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.06em] [&_[cmdk-group-heading]]:text-cendre";

export function CommandPalette({
  open,
  onOpenChange,
  snapshot,
  onSelectSection,
  onSelectConversation,
  onSelectDeviceTab,
  onRefreshNetwork,
  onToggleSidebar,
  onToggleContacts,
  onToggleDemoDock,
}: CommandPaletteProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenChange(!open);
      } else if (event.key === "Escape" && open) {
        event.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onOpenChange]);

  const runAndClose = (action: () => void) => {
    action();
    onOpenChange(false);
  };

  return (
    <AnimatePresence>
      {open && (
        <dialog
          open
          aria-modal="true"
          aria-label="Palette de commandes"
          className="fixed inset-0 z-50 m-0 flex h-full max-h-none w-full max-w-none items-start justify-center border-0 bg-transparent px-4 pt-[13vh]"
        >
          <motion.button
            type="button"
            tabIndex={-1}
            aria-label="Fermer la palette de commandes"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: EZ_EASE }}
            onClick={() => onOpenChange(false)}
            className="fixed inset-0 cursor-default bg-carbone/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -4 }}
            transition={EZ_SPRING_SNAPPY}
            className="relative z-10 w-full max-w-[540px] overflow-hidden rounded-2xl border border-ardoise bg-graphite/95 shadow-2xl backdrop-blur-xl"
          >
            <Command label="Palette de commandes ezCORE" loop className="flex flex-col">
              <div className="flex items-center gap-2.5 border-b border-ardoise px-3.5 py-3">
                <Search className="h-4 w-4 shrink-0 text-cendre" strokeWidth={1.75} />
                <Command.Input
                  autoFocus
                  placeholder="Rechercher un canal, un contact ou une action…"
                  className="w-full bg-transparent text-[13px] text-givre placeholder:text-cendre focus:outline-none"
                />
                <Kbd
                  variant="light"
                  className="shrink-0 border border-ardoise bg-carbone px-1.5 py-0.5 font-mono text-[10px] text-cendre"
                >
                  Esc
                </Kbd>
              </div>

              <Command.List className="max-h-[360px] overflow-y-auto p-1.5">
                <Command.Empty className="py-10 text-center text-[13px] text-cendre">
                  Aucun résultat.
                </Command.Empty>

                {snapshot.channels.length > 0 && (
                  <Command.Group heading="Canaux" className={GROUP_CLASS}>
                    {snapshot.channels.map((channel) => (
                      <Command.Item
                        key={`channel-${channel.index}`}
                        value={`canal ${channel.name} #${channel.index}`}
                        keywords={["canal", "channel", channel.name]}
                        onSelect={() =>
                          runAndClose(() => {
                            onSelectSection("messages");
                            onSelectConversation(`channel-${channel.index}`);
                          })
                        }
                        className={ITEM_CLASS}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Hash className="h-3.5 w-3.5 shrink-0 text-cendre" strokeWidth={1.75} />
                          <span className="truncate font-medium">{channel.name}</span>
                        </span>
                        {channel.unreadCount > 0 && (
                          <span className="shrink-0 rounded-full border border-ardoise bg-carbone px-1.5 py-0.5 font-mono text-[10px] text-givre">
                            {channel.unreadCount}
                          </span>
                        )}
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}

                {snapshot.contacts.length > 0 && (
                  <Command.Group heading="Contacts" className={GROUP_CLASS}>
                    {snapshot.contacts.map((contact) => (
                      <Command.Item
                        key={contact.id}
                        value={`contact ${contact.name} ${contact.publicKeyHex.slice(0, 8)}`}
                        keywords={["contact", contact.name, contact.nodeType]}
                        onSelect={() =>
                          runAndClose(() => {
                            onSelectSection("messages");
                            onSelectConversation(contact.id);
                          })
                        }
                        className={ITEM_CLASS}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <ContactTypeIcon nodeType={contact.nodeType} />
                          <span className="truncate font-medium">{contact.name}</span>
                        </span>
                        {contact.unreadCount > 0 && (
                          <span className="shrink-0 rounded-full border border-ardoise bg-carbone px-1.5 py-0.5 font-mono text-[10px] text-givre">
                            {contact.unreadCount}
                          </span>
                        )}
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}

                <Command.Separator className="my-1 h-px bg-ardoise/80" />

                <Command.Group heading="Navigation" className={GROUP_CLASS}>
                  <Command.Item
                    value="Messages"
                    keywords={["chat", "discussion", "conversations"]}
                    onSelect={() => runAndClose(() => onSelectSection("messages"))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <MessageSquare
                        className="h-3.5 w-3.5 shrink-0 text-cendre"
                        strokeWidth={1.75}
                      />
                      <span className="font-medium">Messages</span>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="Carte"
                    keywords={["map", "gps", "position", "noeuds", "mesh"]}
                    onSelect={() => runAndClose(() => onSelectSection("map"))}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Compass className="h-3.5 w-3.5 shrink-0 text-cendre" strokeWidth={1.75} />
                      <span className="font-medium">Carte</span>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="Appareil"
                    keywords={["device", "tag", "traveler", "general", "batterie"]}
                    onSelect={() =>
                      runAndClose(() => {
                        onSelectSection("device");
                        onSelectDeviceTab("general");
                      })
                    }
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Cpu className="h-3.5 w-3.5 shrink-0 text-cendre" strokeWidth={1.75} />
                      <span className="font-medium">Appareil</span>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="Mise à jour logicielle"
                    keywords={["ota", "firmware", "dfu", "update", "version"]}
                    onSelect={() =>
                      runAndClose(() => {
                        onSelectSection("device");
                        onSelectDeviceTab("update");
                      })
                    }
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Download className="h-3.5 w-3.5 shrink-0 text-cendre" strokeWidth={1.75} />
                      <span className="font-medium">Mise à jour logicielle</span>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="Bouton & LEDs"
                    keywords={["bouton", "sw1", "led", "lumiere", "controls", "clic"]}
                    onSelect={() =>
                      runAndClose(() => {
                        onSelectSection("device");
                        onSelectDeviceTab("controls");
                      })
                    }
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <SlidersHorizontal
                        className="h-3.5 w-3.5 shrink-0 text-cendre"
                        strokeWidth={1.75}
                      />
                      <span className="font-medium">Bouton &amp; LEDs</span>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="Radio & Avancé"
                    keywords={["lora", "frequence", "eu868", "preset", "tx", "radio"]}
                    onSelect={() =>
                      runAndClose(() => {
                        onSelectSection("device");
                        onSelectDeviceTab("radio");
                      })
                    }
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Radio className="h-3.5 w-3.5 shrink-0 text-cendre" strokeWidth={1.75} />
                      <span className="font-medium">Radio &amp; Avancé</span>
                    </span>
                  </Command.Item>
                </Command.Group>

                <Command.Separator className="my-1 h-px bg-ardoise/80" />

                <Command.Group heading="Actions" className={GROUP_CLASS}>
                  <Command.Item
                    value="Actualiser le réseau"
                    keywords={["sync", "synchroniser", "refresh", "advert", "mesh"]}
                    onSelect={() => runAndClose(onRefreshNetwork)}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <RefreshCw className="h-3.5 w-3.5 shrink-0 text-cendre" strokeWidth={1.75} />
                      <span className="font-medium">Actualiser le réseau</span>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="Afficher/Masquer la barre latérale"
                    keywords={["sidebar", "rail", "reduire", "deplier", "navigation"]}
                    onSelect={() => runAndClose(onToggleSidebar)}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <PanelLeft className="h-3.5 w-3.5 shrink-0 text-cendre" strokeWidth={1.75} />
                      <span className="font-medium">Afficher/Masquer la barre latérale</span>
                    </span>
                    <Kbd
                      variant="light"
                      className="shrink-0 border border-ardoise bg-carbone px-1.5 py-0.5 font-mono text-[10px] text-cendre"
                    >
                      [
                    </Kbd>
                  </Command.Item>

                  <Command.Item
                    value="Afficher/Masquer la liste des contacts"
                    keywords={["contacts", "conversations", "panneau", "liste"]}
                    onSelect={() => runAndClose(onToggleContacts)}
                    className={ITEM_CLASS}
                  >
                    <span className="flex items-center gap-2.5">
                      <Users className="h-3.5 w-3.5 shrink-0 text-cendre" strokeWidth={1.75} />
                      <span className="font-medium">Afficher/Masquer la liste des contacts</span>
                    </span>
                  </Command.Item>

                  {snapshot.demoMode && onToggleDemoDock && (
                    <Command.Item
                      value={
                        snapshot.status.activeLink === "usb"
                          ? "Simuler retrait du dock"
                          : "Simuler pose sur le dock"
                      }
                      keywords={["dock", "usb", "ble", "simuler", "demo", "pose", "retrait"]}
                      onSelect={() => runAndClose(onToggleDemoDock)}
                      className={ITEM_CLASS}
                    >
                      <span className="flex items-center gap-2.5">
                        <Usb className="h-3.5 w-3.5 shrink-0 text-cendre" strokeWidth={1.75} />
                        <span className="font-medium">
                          {snapshot.status.activeLink === "usb"
                            ? "Simuler retrait du dock"
                            : "Simuler pose sur le dock"}
                        </span>
                      </span>
                    </Command.Item>
                  )}
                </Command.Group>
              </Command.List>

              <div className="flex items-center justify-between border-t border-ardoise px-3.5 py-2 font-mono text-[10px] text-cendre">
                <span className="flex items-center gap-2">
                  <Kbd
                    variant="light"
                    className="border border-ardoise bg-carbone px-1 py-0.5 text-[10px] text-cendre"
                  >
                    ↑↓
                  </Kbd>
                  <span>naviguer</span>
                </span>
                <span className="flex items-center gap-2">
                  <Kbd
                    variant="light"
                    className="border border-ardoise bg-carbone px-1 py-0.5 text-[10px] text-cendre"
                  >
                    ↵
                  </Kbd>
                  <span>ouvrir</span>
                </span>
              </div>
            </Command>
          </motion.div>
        </dialog>
      )}
    </AnimatePresence>
  );
}
