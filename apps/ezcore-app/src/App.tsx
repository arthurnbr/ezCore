import { AppShell } from "@/components/AppShell";
import { CommandPalette } from "@/components/CommandPalette";
import { bridge, computeMsgId32, isTauriRuntime } from "@/lib/bridge";
import { EZ_EASE, pageVariants } from "@/lib/motion";
import type {
  AdvertMode,
  AppSection,
  BleControlAction,
  ButtonConfig,
  ChatMessage,
  DeviceSettingsTab,
  DeviceSnapshot,
  DiscoveredDevice,
  LedConfig,
  OfficialFirmwareRelease,
  OtaProgressEvent,
  PowerProfile,
} from "@/lib/types";
import { ConnectView } from "@/views/ConnectView";
import { DeviceView } from "@/views/DeviceView";
import { MapView } from "@/views/MapView";
import { MessagesView } from "@/views/MessagesView";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";

interface ToastNotice {
  id: number;
  text: string;
}

function messageId32(msg: ChatMessage, nodePubKeyHex: string): number {
  const senderPrefix =
    msg.senderPubKeyPrefix ?? (msg.outgoing ? nodePubKeyHex.slice(0, 12) : msg.conversationId);
  return computeMsgId32(senderPrefix, msg.timestampMs, msg.text);
}

export function App() {
  const [devices, setDevices] = useState<DiscoveredDevice[]>([]);
  const [scanning, setScanning] = useState(false);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [demoMode, setDemoMode] = useState<boolean>(bridge.isDemoMode());

  const [snapshot, setSnapshot] = useState<DeviceSnapshot | null>(null);
  const [section, setSection] = useState<AppSection>("messages");
  const [deviceTab, setDeviceTab] = useState<DeviceSettingsTab | null>(null);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [contactsCollapsed, setContactsCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [composerFocusToken, setComposerFocusToken] = useState(0);

  const [refreshingNetwork, setRefreshingNetwork] = useState(false);
  const [officialUpdate, setOfficialUpdate] = useState<OfficialFirmwareRelease | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [otaProgress, setOtaProgress] = useState<OtaProgressEvent | null>(null);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((text: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), text });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 3200);
  }, []);

  const runScan = useCallback(async () => {
    setScanning(true);
    setConnectError(null);
    try {
      const found = await bridge.scanDevices();
      setDevices(found);
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : String(err));
    } finally {
      setScanning(false);
    }
  }, []);

  const checkOfficialUpdate = useCallback(async (snap: DeviceSnapshot) => {
    setCheckingUpdate(true);
    try {
      const release = await bridge.checkOfficialFirmwareUpdate(
        snap.caps.firmwareVersion,
        snap.caps.hardwareRev,
      );
      setOfficialUpdate(release);
    } finally {
      setCheckingUpdate(false);
    }
  }, []);

  // Initialisation + abonnement aux événements backend Tauri / simulateur
  useEffect(() => {
    let active = true;

    const init = async () => {
      const existing = await bridge.getSnapshot();
      if (!active) return;
      if (existing?.connected) {
        setSnapshot(existing);
        void checkOfficialUpdate(existing);
      } else {
        await runScan();
      }
    };
    void init();

    const unsubscribe = bridge.subscribe({
      onLinkChanged: (ev) => {
        if (ev.activeLink === "disconnected") {
          setSnapshot(null);
          setOfficialUpdate(null);
          setOtaProgress(null);
          setDeviceTab(null);
          setSelectedConversationId(null);
          setPaletteOpen(false);
          notify("ezCORE Traveler déconnecté.");
          void runScan();
          return;
        }
        setSnapshot((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            status: {
              ...prev.status,
              activeLink: ev.activeLink,
              usbPort: ev.usbPort,
              bleAddress: ev.bleAddress ?? prev.status.bleAddress,
            },
          };
        });
        if (ev.previousLink !== "disconnected" && ev.previousLink !== ev.activeLink) {
          notify(
            ev.activeLink === "usb"
              ? "Bascule automatique sur le dock USB."
              : "Dock retiré — reprise transparente en Bluetooth 5.",
          );
        }
      },
      onStatusUpdated: (nextStatus) => {
        setSnapshot((prev) => (prev ? { ...prev, status: nextStatus } : prev));
      },
      onMessageReceived: (message) => {
        setSnapshot((prev) => {
          if (!prev) return prev;
          const exists = prev.messages.some((m) => m.id === message.id);
          if (exists) return prev;
          const contacts = prev.contacts.map((c) =>
            c.id === message.conversationId
              ? { ...c, unreadCount: c.unreadCount + 1, lastSeenSec: 0 }
              : c,
          );
          return {
            ...prev,
            contacts,
            messages: [...prev.messages, message],
          };
        });
        notify(`Nouveau message de ${message.senderName}`);
      },
      onDeliveryConfirmed: ({ messageId, rttMs }) => {
        setSnapshot((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            messages: prev.messages.map((m) =>
              m.id === messageId ? { ...m, delivery: "confirmed", ackRttMs: rttMs } : m,
            ),
          };
        });
      },
      onOtaProgress: (ev) => {
        setOtaProgress(ev);
        if (ev.stage === "done") {
          void bridge.getSnapshot().then((fresh) => {
            if (fresh) {
              setSnapshot(fresh);
              setOfficialUpdate(null);
            }
          });
          notify(ev.message);
        }
      },
      onEzEvent: (ev) => {
        if (ev.kind === "low_batt") {
          notify(`Batterie faible (${ev.arg} %) — pose ton Traveler sur son dock.`);
        } else if (ev.kind === "button_pressed") {
          notify("Bouton pressé sur ton ezCORE Traveler.");
        }
      },
      onRichReceived: (ev) => {
        setSnapshot((prev) => {
          if (!prev) return prev;
          const nodeKey = prev.node.publicKeyHex;

          if (ev.kind === "reaction_add" || ev.kind === "reaction_remove") {
            const emoji = ev.emoji;
            if (!emoji) return prev;
            let changed = false;
            const messages = prev.messages.map((m) => {
              if (messageId32(m, nodeKey) !== ev.targetMsgId) return m;
              const current = m.reactions ?? [];
              if (ev.kind === "reaction_add") {
                if (current.includes(emoji)) return m;
                changed = true;
                return { ...m, reactions: [...current, emoji] };
              }
              if (!current.includes(emoji)) return m;
              changed = true;
              return { ...m, reactions: current.filter((e) => e !== emoji) };
            });
            return changed ? { ...prev, messages } : prev;
          }

          if (ev.kind === "reply_link" && ev.replyMsgId !== undefined) {
            const targetMsg = prev.messages.find((m) => messageId32(m, nodeKey) === ev.targetMsgId);
            if (!targetMsg) return prev;
            const preview = targetMsg.text.replace(/\s+/g, " ").trim().slice(0, 110);
            const sender = targetMsg.outgoing ? "Toi" : targetMsg.senderName;
            let changed = false;
            const messages = prev.messages.map((m) => {
              if (messageId32(m, nodeKey) !== ev.replyMsgId) return m;
              if (m.replyToId === targetMsg.id) return m;
              changed = true;
              return {
                ...m,
                replyToId: targetMsg.id,
                replyToPreview: preview,
                replyToSender: sender,
              };
            });
            return changed ? { ...prev, messages } : prev;
          }

          return prev;
        });
      },
    });

    return () => {
      active = false;
      unsubscribe();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [checkOfficialUpdate, notify, runScan]);

  // Sécurité déconnexion silencieuse (mode natif Tauri) : vérifie que le lien reste actif
  useEffect(() => {
    if (!snapshot || snapshot.demoMode || !isTauriRuntime()) return;
    const timer = setInterval(() => {
      void bridge.getSnapshot().then((fresh) => {
        if (!fresh || !fresh.connected) {
          setSnapshot(null);
          setOfficialUpdate(null);
          setOtaProgress(null);
          setDeviceTab(null);
          setSelectedConversationId(null);
          setPaletteOpen(false);
          notify("ezCORE Traveler déconnecté.");
          void runScan();
        }
      });
    }, 4000);
    return () => clearInterval(timer);
  }, [snapshot, notify, runScan]);

  // Raccourcis clavier globaux : [ (sidebar), ] (contacts)
  useEffect(() => {
    if (!snapshot) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (isEditable || event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === "[") {
        event.preventDefault();
        setSidebarCollapsed((prev) => !prev);
      } else if (event.key === "]") {
        event.preventDefault();
        setContactsCollapsed((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [snapshot]);

  const handleEnableDemo = async () => {
    bridge.setDemoMode(true);
    setDemoMode(true);
    await runScan();
  };

  const handleConnect = async (deviceId: string) => {
    setConnectingId(deviceId);
    setConnectError(null);
    try {
      const snap = await bridge.connectDevice(deviceId);
      setSnapshot(snap);
      setSection("messages");
      setDeviceTab(null);
      setOtaProgress(null);
      notify(`Connecté à ${snap.node.name}`);
      void checkOfficialUpdate(snap);
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnectingId(null);
    }
  };

  const handleDisconnect = async () => {
    await bridge.disconnectDevice();
    setSnapshot(null);
    setOfficialUpdate(null);
    setOtaProgress(null);
    setDeviceTab(null);
    setSelectedConversationId(null);
    await runScan();
  };

  // Action unifiée : synchronise contacts/canaux/messages + annonce locale silencieuse
  const handleRefreshNetwork = async () => {
    setRefreshingNetwork(true);
    try {
      await bridge.sendSelfAdvert("zero_hop");
      const count = await bridge.syncMessages();
      const fresh = await bridge.getSnapshot();
      if (fresh) setSnapshot(fresh);
      notify(
        count > 0
          ? `Réseau actualisé — ${count} nouveau${count > 1 ? "x" : ""} message${count > 1 ? "s" : ""}.`
          : "Réseau actualisé et présence annoncée.",
      );
    } finally {
      setRefreshingNetwork(false);
    }
  };

  const handleMarkConversationRead = useCallback((conversationId: string) => {
    setSnapshot((prev) => {
      if (!prev) return prev;
      let changed = false;
      const contacts = prev.contacts.map((c) => {
        if (c.id === conversationId && c.unreadCount > 0) {
          changed = true;
          return { ...c, unreadCount: 0 };
        }
        return c;
      });
      const channels = prev.channels.map((ch) => {
        if (`channel-${ch.index}` === conversationId && ch.unreadCount > 0) {
          changed = true;
          return { ...ch, unreadCount: 0 };
        }
        return ch;
      });
      return changed ? { ...prev, contacts, channels } : prev;
    });
  }, []);

  const handleSendDirect = async (
    contactId: string,
    text: string,
    replyTo?: { id: string; preview: string; sender: string },
  ) => {
    const contact = snapshot?.contacts.find((c) => c.id === contactId);
    const supportsRichReply = Boolean(contact?.ezCoreCaps?.richReply);
    const effectiveReply = supportsRichReply ? replyTo : undefined;

    const sent = await bridge.sendDirectMessage(contactId, text);
    const enriched = effectiveReply
      ? {
          ...sent,
          replyToId: effectiveReply.id,
          replyToPreview: effectiveReply.preview,
          replyToSender: effectiveReply.sender,
        }
      : sent;
    setSnapshot((prev) => {
      if (!prev) return prev;
      return { ...prev, messages: [...prev.messages, enriched] };
    });

    if (effectiveReply && snapshot) {
      const targetMsg = snapshot.messages.find((m) => m.id === effectiveReply.id);
      if (targetMsg) {
        const targetMsgId = messageId32(targetMsg, snapshot.node.publicKeyHex);
        const replyMsgId = messageId32(sent, snapshot.node.publicKeyHex);
        void bridge
          .sendRichPayload({
            targetKind: "direct",
            targetId: contactId,
            kind: "reply_link",
            targetMsgId,
            replyMsgId,
          })
          .catch(() => {
            // Non-fatal: the text message itself was already sent
          });
      }
    }
  };

  const handleSendChannel = async (
    channelIndex: number,
    text: string,
    replyTo?: { id: string; preview: string; sender: string },
  ) => {
    const sent = await bridge.sendChannelMessage(channelIndex, text);
    const enriched = replyTo
      ? {
          ...sent,
          replyToId: replyTo.id,
          replyToPreview: replyTo.preview,
          replyToSender: replyTo.sender,
        }
      : sent;
    setSnapshot((prev) => {
      if (!prev) return prev;
      return { ...prev, messages: [...prev.messages, enriched] };
    });

    if (replyTo && snapshot) {
      const targetMsg = snapshot.messages.find((m) => m.id === replyTo.id);
      if (targetMsg) {
        const targetMsgId = messageId32(targetMsg, snapshot.node.publicKeyHex);
        const replyMsgId = messageId32(sent, snapshot.node.publicKeyHex);
        void bridge
          .sendRichPayload({
            targetKind: "channel",
            targetId: `channel-${channelIndex}`,
            kind: "reply_link",
            targetMsgId,
            replyMsgId,
          })
          .catch(() => {
            // Non-fatal: the channel text message was already sent
          });
      }
    }
  };

  const handleToggleReaction = useCallback(
    async (
      conversationId: string,
      conversationKind: "direct" | "channel",
      targetMsg: ChatMessage,
      emoji: string,
      added: boolean,
    ) => {
      if (!snapshot) return;
      setSnapshot((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          messages: prev.messages.map((m) => {
            if (m.id !== targetMsg.id) return m;
            const current = m.reactions ?? [];
            const next = added
              ? current.includes(emoji)
                ? current
                : [...current, emoji]
              : current.filter((e) => e !== emoji);
            return { ...m, reactions: next };
          }),
        };
      });

      const targetMsgId = messageId32(targetMsg, snapshot.node.publicKeyHex);
      try {
        await bridge.sendRichPayload({
          targetKind: conversationKind,
          targetId: conversationId,
          kind: added ? "reaction_add" : "reaction_remove",
          targetMsgId,
          emoji,
        });
      } catch {
        // Keep optimistic UI state on transient radio error
      }
    },
    [snapshot],
  );

  const handleSendAdvert = async (mode: AdvertMode) => {
    await bridge.sendSelfAdvert(mode);
    notify(mode === "zero_hop" ? "Advert local (0-hop) envoyé." : "Advert réseau (Flood) diffusé.");
  };

  const handleSetName = async (name: string) => {
    await bridge.setAdvertName(name);
    setSnapshot((prev) => (prev ? { ...prev, node: { ...prev.node, name } } : prev));
    notify(`Nom mis à jour : ${name}`);
  };

  const handleSetRadioPreset = async (
    freqKhz: number,
    bwHz: number,
    sf: number,
    cr: number,
    label: string,
  ) => {
    const fresh = await bridge.setRadioParams(freqKhz, bwHz, sf, cr);
    if (fresh) {
      setSnapshot(fresh);
    } else {
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              node: {
                ...prev.node,
                radio: {
                  ...prev.node.radio,
                  frequencyMhz: freqKhz / 1000,
                  bandwidthKhz: bwHz / 1000,
                  spreadingFactor: sf,
                  codingRate: cr,
                  presetLabel: label,
                },
              },
            }
          : prev,
      );
    }
    notify(`Preset radio appliqué : ${label}`);
  };

  const handleSetPowerProfile = async (powerProfile: PowerProfile) => {
    await bridge.setPowerProfile(powerProfile);
    setSnapshot((prev) => (prev ? { ...prev, powerProfile } : prev));
    notify("Profil d'énergie enregistré.");
  };

  const handleSetLedConfig = async (ledConfig: LedConfig) => {
    setSnapshot((prev) => (prev ? { ...prev, ledConfig } : prev));
    await bridge.setLedConfig(ledConfig);
  };

  const handleSetButtonConfig = async (buttonConfig: ButtonConfig) => {
    setSnapshot((prev) => (prev ? { ...prev, buttonConfig } : prev));
    await bridge.setButtonConfig(buttonConfig);
    notify("Gestes du bouton mis à jour.");
  };

  const handleBleControl = async (action: BleControlAction) => {
    await bridge.bleControl(action);
    if (action === "enter_pairing_60s") {
      notify("Appairage Bluetooth ouvert pendant 60 s.");
    } else if (action === "clear_bonds") {
      notify("Appairages Bluetooth effacés.");
    } else {
      notify("Bluetooth déconnecté.");
    }
  };

  const handlePowerOff = async () => {
    await bridge.powerOffDevice();
    setSnapshot(null);
    setOfficialUpdate(null);
    setDeviceTab(null);
    notify("ezCORE Traveler éteint.");
    await runScan();
  };

  const handleStartOfficialOta = async (release: OfficialFirmwareRelease) => {
    if (!snapshot) return;
    const transport = snapshot.status.activeLink === "usb" ? "usb_serial_dfu" : "ble_ota_dfu";
    await bridge.startOtaUpdate(release.package, transport, false);
  };

  const handleOpenConversation = useCallback((conversationId: string) => {
    setSelectedConversationId(conversationId);
    setSection("messages");
    setComposerFocusToken((t) => t + 1);
  }, []);

  const handleSelectSection = useCallback((next: AppSection) => {
    setSection(next);
    if (next === "device") {
      setDeviceTab(null);
    }
  }, []);

  const handleSelectDeviceTabFromPalette = useCallback((tab: DeviceSettingsTab) => {
    setSection("device");
    setDeviceTab(tab);
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative h-full w-full overflow-hidden bg-carbone text-givre">
        <AnimatePresence mode="wait">
          {!snapshot ? (
            <motion.div
              key="connect"
              initial={{ opacity: 0, scale: 0.99 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.985 }}
              transition={{ duration: 0.28, ease: EZ_EASE }}
              className="h-full w-full"
            >
              <ConnectView
                devices={devices}
                scanning={scanning}
                connectingId={connectingId}
                demoMode={demoMode}
                isTauri={isTauriRuntime()}
                error={connectError}
                onScan={() => void runScan()}
                onConnect={(id) => void handleConnect(id)}
                onEnableDemo={() => void handleEnableDemo()}
              />
            </motion.div>
          ) : (
            <motion.div
              key="workspace"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.26, ease: EZ_EASE }}
              className="h-full w-full"
            >
              <AppShell
                snapshot={snapshot}
                section={section}
                sidebarCollapsed={sidebarCollapsed}
                updateAvailable={Boolean(officialUpdate)}
                onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
                onSelectSection={handleSelectSection}
                onOpenCommandPalette={() => setPaletteOpen(true)}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={section}
                    variants={pageVariants}
                    initial="initial"
                    animate="animate"
                    exit="exit"
                    className="h-full w-full"
                  >
                    {section === "messages" && (
                      <MessagesView
                        snapshot={snapshot}
                        selectedConversationId={selectedConversationId}
                        onSelectConversation={(id) => {
                          setSelectedConversationId(id);
                          setComposerFocusToken((t) => t + 1);
                        }}
                        composerFocusToken={composerFocusToken}
                        contactsCollapsed={contactsCollapsed}
                        onToggleContacts={() => setContactsCollapsed((prev) => !prev)}
                        refreshingNetwork={refreshingNetwork}
                        onRefreshNetwork={handleRefreshNetwork}
                        onSendDirect={handleSendDirect}
                        onSendChannel={handleSendChannel}
                        onToggleReaction={handleToggleReaction}
                        onMarkConversationRead={handleMarkConversationRead}
                        onOpenCommandPalette={() => setPaletteOpen(true)}
                      />
                    )}

                    {section === "map" && (
                      <MapView
                        snapshot={snapshot}
                        onOpenConversation={handleOpenConversation}
                        onRefreshNetwork={handleRefreshNetwork}
                        refreshingNetwork={refreshingNetwork}
                      />
                    )}

                    {section === "device" && (
                      <DeviceView
                        snapshot={snapshot}
                        activeTab={deviceTab}
                        onSelectTab={setDeviceTab}
                        officialUpdate={officialUpdate}
                        checkingUpdate={checkingUpdate}
                        onCheckOfficialUpdate={() => checkOfficialUpdate(snapshot)}
                        otaProgress={otaProgress}
                        onStartOfficialOta={handleStartOfficialOta}
                        onResetOta={() => setOtaProgress(null)}
                        onSetName={handleSetName}
                        onSetRadioPreset={handleSetRadioPreset}
                        onSetPowerProfile={handleSetPowerProfile}
                        onSetLedConfig={handleSetLedConfig}
                        onSetButtonConfig={handleSetButtonConfig}
                        onSendAdvert={handleSendAdvert}
                        onBleControl={handleBleControl}
                        onPowerOff={handlePowerOff}
                        onDisconnect={handleDisconnect}
                        onToggleDemoDock={
                          snapshot.demoMode ? () => bridge.toggleDemoDockHandoff() : undefined
                        }
                        onToggleDemoLowBattery={
                          snapshot.demoMode ? () => bridge.toggleDemoLowBattery() : undefined
                        }
                      />
                    )}
                  </motion.div>
                </AnimatePresence>
              </AppShell>

              <CommandPalette
                open={paletteOpen}
                onOpenChange={setPaletteOpen}
                snapshot={snapshot}
                onSelectSection={handleSelectSection}
                onSelectConversation={handleOpenConversation}
                onSelectDeviceTab={handleSelectDeviceTabFromPalette}
                onRefreshNetwork={() => void handleRefreshNetwork()}
                onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
                onToggleContacts={() => setContactsCollapsed((prev) => !prev)}
                onToggleDemoDock={
                  snapshot.demoMode ? () => bridge.toggleDemoDockHandoff() : undefined
                }
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Notification discrète en bas à droite */}
        <AnimatePresence>
          {toast && (
            <motion.output
              key={toast.id}
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.22, ease: EZ_EASE }}
              aria-live="polite"
              className="pointer-events-none fixed right-5 bottom-5 z-50 rounded-xl border border-ardoise/90 bg-graphite/95 px-3.5 py-2.5 font-mono text-[11px] text-givre shadow-2xl backdrop-blur-xl"
            >
              {toast.text}
            </motion.output>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
