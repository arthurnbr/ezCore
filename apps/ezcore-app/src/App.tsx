import { AppShell } from "@/components/AppShell";
import { bridge, isTauriRuntime } from "@/lib/bridge";
import type {
  AdvertMode,
  AppSection,
  BleControlAction,
  ButtonConfig,
  DeviceSnapshot,
  DiscoveredDevice,
  FirmwarePackage,
  LedConfig,
  OtaProgressEvent,
  OtaTransport,
  PowerProfile,
} from "@/lib/types";
import { ConnectView } from "@/views/ConnectView";
import { DeviceView } from "@/views/DeviceView";
import { MessagesView } from "@/views/MessagesView";
import { OtaView } from "@/views/OtaView";
import * as Tooltip from "@radix-ui/react-tooltip";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";

interface ToastNotice {
  id: number;
  text: string;
}

export function App() {
  const [devices, setDevices] = useState<DiscoveredDevice[]>([]);
  const [scanning, setScanning] = useState(false);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [demoMode, setDemoMode] = useState<boolean>(bridge.isDemoMode());

  const [snapshot, setSnapshot] = useState<DeviceSnapshot | null>(null);
  const [section, setSection] = useState<AppSection>("messages");
  const [syncing, setSyncing] = useState(false);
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

  // Initialisation + abonnement aux événements backend Tauri / simulateur
  useEffect(() => {
    let active = true;

    const init = async () => {
      const existing = await bridge.getSnapshot();
      if (!active) return;
      if (existing?.connected) {
        setSnapshot(existing);
      } else {
        await runScan();
      }
    };
    void init();

    const unsubscribe = bridge.subscribe({
      onLinkChanged: (ev) => {
        if (ev.activeLink === "disconnected") {
          setSnapshot(null);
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
              ? "Bascule automatique sur le dock USB (BLE en veille)."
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
            if (fresh) setSnapshot(fresh);
          });
          notify(ev.message);
        }
      },
      onEzEvent: (ev) => {
        if (ev.kind === "low_batt") {
          notify(`Batterie faible (${ev.arg} %) — pense à recharger ton tag.`);
        } else if (ev.kind === "button_pressed") {
          notify("Bouton SW1 pressé sur le tag.");
        }
      },
    });

    return () => {
      active = false;
      unsubscribe();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [notify, runScan]);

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
      setOtaProgress(null);
      notify(`Connecté à ${snap.node.name}`);
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnectingId(null);
    }
  };

  const handleDisconnect = async () => {
    await bridge.disconnectDevice();
    setSnapshot(null);
    setOtaProgress(null);
    await runScan();
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const count = await bridge.syncMessages();
      const fresh = await bridge.getSnapshot();
      if (fresh) setSnapshot(fresh);
      notify(
        count > 0
          ? `${count} message${count > 1 ? "s" : ""} synchronisé${count > 1 ? "s" : ""}.`
          : "Contacts, canaux et file à jour.",
      );
    } finally {
      setSyncing(false);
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

  const handleSendDirect = async (contactId: string, text: string) => {
    const sent = await bridge.sendDirectMessage(contactId, text);
    setSnapshot((prev) => {
      if (!prev) return prev;
      return { ...prev, messages: [...prev.messages, sent] };
    });
  };

  const handleSendChannel = async (channelIndex: number, text: string) => {
    const sent = await bridge.sendChannelMessage(channelIndex, text);
    setSnapshot((prev) => {
      if (!prev) return prev;
      return { ...prev, messages: [...prev.messages, sent] };
    });
  };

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
    notify("Profil d'énergie enregistré sur le tag.");
  };

  const handleSetLedConfig = async (ledConfig: LedConfig) => {
    setSnapshot((prev) => (prev ? { ...prev, ledConfig } : prev));
    await bridge.setLedConfig(ledConfig);
  };

  const handleSetButtonConfig = async (buttonConfig: ButtonConfig) => {
    setSnapshot((prev) => (prev ? { ...prev, buttonConfig } : prev));
    await bridge.setButtonConfig(buttonConfig);
    notify("Gestes SW1 mis à jour.");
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
    notify("Tag éteint (System OFF).");
    await runScan();
  };

  const handlePickPackage = async (): Promise<FirmwarePackage | null> => {
    return bridge.pickFirmwareFile();
  };

  const handleStartOta = async (
    pkg: FirmwarePackage,
    transport: OtaTransport,
    forceLowBatt: boolean,
  ) => {
    await bridge.startOtaUpdate(pkg, transport, forceLowBatt);
  };

  return (
    <MotionConfig reducedMotion="user">
      <Tooltip.Provider delayDuration={250}>
        <div className="relative h-full w-full overflow-hidden bg-carbone">
          <AnimatePresence mode="wait">
            {!snapshot ? (
              <motion.div
                key="connect"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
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
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="h-full w-full"
              >
                <AppShell
                  snapshot={snapshot}
                  section={section}
                  onSelectSection={setSection}
                  onSync={() => void handleSync()}
                  syncing={syncing}
                  onDisconnect={() => void handleDisconnect()}
                  onToggleDemoDock={
                    snapshot.demoMode ? () => bridge.toggleDemoDockHandoff() : undefined
                  }
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={section}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="h-full w-full"
                    >
                      {section === "messages" && (
                        <MessagesView
                          snapshot={snapshot}
                          onSendDirect={handleSendDirect}
                          onSendChannel={handleSendChannel}
                          onSendAdvert={handleSendAdvert}
                          onSync={handleSync}
                          onMarkConversationRead={handleMarkConversationRead}
                        />
                      )}

                      {section === "device" && (
                        <DeviceView
                          snapshot={snapshot}
                          onSetName={handleSetName}
                          onSetRadioPreset={handleSetRadioPreset}
                          onSetPowerProfile={handleSetPowerProfile}
                          onSetLedConfig={handleSetLedConfig}
                          onSetButtonConfig={handleSetButtonConfig}
                          onSendAdvert={handleSendAdvert}
                          onBleControl={handleBleControl}
                          onPowerOff={handlePowerOff}
                        />
                      )}

                      {section === "ota" && (
                        <OtaView
                          snapshot={snapshot}
                          progress={otaProgress}
                          onPickPackage={handlePickPackage}
                          onStartOta={handleStartOta}
                          onResetOta={() => setOtaProgress(null)}
                          onToggleDemoLowBattery={
                            snapshot.demoMode ? () => bridge.toggleDemoLowBattery() : undefined
                          }
                        />
                      )}
                    </motion.div>
                  </AnimatePresence>
                </AppShell>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Notification discrète en bas à droite (Graphite / Ardoise / Givre) */}
          <AnimatePresence>
            {toast && (
              <motion.output
                key={toast.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                aria-live="polite"
                className="pointer-events-none fixed bottom-4 right-4 z-50 rounded-xl border border-ardoise bg-graphite px-3.5 py-2.5 font-mono text-[11px] text-givre shadow-xl"
              >
                {toast.text}
              </motion.output>
            )}
          </AnimatePresence>
        </div>
      </Tooltip.Provider>
    </MotionConfig>
  );
}
