import type {
  ActiveLink,
  AdvertMode,
  BleControlAction,
  ButtonConfig,
  ChatMessage,
  DeliveryConfirmedEvent,
  DeviceSnapshot,
  DeviceStatus,
  DiscoveredDevice,
  EzPushEvent,
  FirmwarePackage,
  LedConfig,
  LinkChangedEvent,
  OtaProgressEvent,
  OtaTransport,
  PowerProfile,
  RichKind,
  RichReceivedEvent,
} from "./types";

export interface SimulatorEventHandlers {
  onLinkChanged: (event: LinkChangedEvent) => void;
  onStatusUpdated: (status: DeviceStatus) => void;
  onMessageReceived: (message: ChatMessage) => void;
  onDeliveryConfirmed: (event: DeliveryConfirmedEvent) => void;
  onOtaProgress: (event: OtaProgressEvent) => void;
  onEzEvent: (event: EzPushEvent) => void;
  onRichReceived: (event: RichReceivedEvent) => void;
}

const NOW = () => Date.now();

const SIMULATED_DEVICES: DiscoveredDevice[] = [
  {
    id: "ezcore-v5-usb",
    name: "ezCORE Traveler",
    transport: "usb",
    address: "/dev/ttyACM0",
    hardwareRev: "v5",
    usbDocked: true,
    paired: true,
    publicKeyPrefix: "7A4F9C2B",
  },
  {
    id: "ezcore-v5-ble",
    name: "ezCORE Traveler",
    transport: "ble",
    address: "E4:91:2A:08:7C:1F",
    rssi: -52,
    hardwareRev: "v5",
    usbDocked: false,
    paired: true,
    publicKeyPrefix: "7A4F9C2B",
  },
  {
    id: "ezcore-devkit-ble",
    name: "ezCORE DevKit",
    transport: "ble",
    address: "D2:4B:11:9F:3A:02",
    rssi: -64,
    hardwareRev: "devkit",
    usbDocked: false,
    paired: false,
    publicKeyPrefix: "3C8E11D4",
  },
  {
    id: "meshcore-std-ble",
    name: "MeshCore Relais-04",
    transport: "ble",
    address: "C8:10:6E:55:B2:41",
    rssi: -79,
    hardwareRev: "meshcore_standard",
    usbDocked: false,
    paired: false,
    publicKeyPrefix: "9B12E0A5",
  },
];

const SIMULATED_PACKAGES: FirmwarePackage[] = [
  {
    path: "/firmware/dist/ezcore_v5_v0.4.2_dfu.zip",
    fileName: "ezcore_v5_v0.4.2_dfu.zip",
    format: "dfu_zip",
    version: "0.4.2",
    target: "v5",
    sizeBytes: 318_420,
    sha256: "8d4a2f7e9c01b63e5210a94d7f3e8c21a5b9d0f4e6c78123a4b5c6d7e8f9012a",
    releaseNotes: "Optimisation veille BLE montre (-14 % conso), arbitrage dock instantané.",
  },
  {
    path: "/firmware/dist/ezcore_v5_v0.4.2.uf2",
    fileName: "ezcore_v5_v0.4.2.uf2",
    format: "uf2",
    version: "0.4.2",
    target: "v5",
    sizeBytes: 636_928,
    sha256: "3f91b4c8a205d71e9044c2e18b5f6a7d8c9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a",
    releaseNotes: "Image UF2 complète pour flash secours sur volume USB ezCORE-BOOT.",
  },
];

function createInitialSnapshot(device: DiscoveredDevice): DeviceSnapshot {
  const isEzCore = device.hardwareRev !== "meshcore_standard";
  const isUsb = device.transport === "usb";
  const now = NOW();

  return {
    connected: true,
    deviceId: device.id,
    demoMode: true,
    node: {
      name: device.name,
      lat: 45.1885,
      lon: 5.7245,
      publicKeyHex:
        device.hardwareRev === "v5"
          ? "7A4F9C2B8810E3D14F2A99C0B6318D4E55F1A2B3C4D5E6F708192A3B4C5D6E7F"
          : device.hardwareRev === "devkit"
            ? "3C8E11D4A92B7045E1128C4D90FA231B66E0C1D2E3F405162738495A6B7C8D9E"
            : "9B12E0A55F441C8B2D3E4F5A6B7C8D9E0F1A2B3C4D5E6F708192A3B4C5D6E7F8",
      radio: {
        frequencyMhz: 869.618,
        bandwidthKhz: 62.5,
        spreadingFactor: 8,
        codingRate: 8,
        txPowerDbm: 22,
        presetLabel: "EU/UK Narrow",
      },
    },
    caps: {
      isEzCore,
      protoVer: isEzCore ? 1 : 0,
      hardwareRev: device.hardwareRev,
      firmwareVersion: isEzCore ? "0.4.1" : "1.6.0-meshcore",
      features: {
        bleWatch: isEzCore,
        usbArbiter: isEzCore,
        bleOta: isEzCore,
        usbSerialDfu: isEzCore,
        pwmLeds: device.hardwareRev === "v5",
        persistentQueue: isEzCore,
        hwWdt: isEzCore,
      },
    },
    status: {
      battMv: 3942,
      battPct: 74,
      powerFlags: {
        vbus: isUsb,
        usbCdc: isUsb,
        charging: isUsb,
        dockChargeOnly: false,
      },
      bleState: isUsb ? "connected" : "connected",
      unreadCount: 2,
      activeLink: isUsb ? "usb" : "ble",
      bleStandbyReady: true,
      usbPort: isUsb ? device.address : undefined,
      bleAddress: isUsb ? "E4:91:2A:08:7C:1F" : device.address,
    },
    powerProfile: "balanced_watch",
    ledConfig: {
      enabled: true,
      brightness: 65,
      unreadBlink: true,
    },
    buttonConfig: {
      doubleClick: "send_advert",
      tripleClick: "toggle_ble",
    },
    contacts: [
      {
        id: "contact-leo",
        name: "Léo · Crête Nord",
        publicKeyHex: "A19C44E2B7081F3D55A092C8E410F7B3D28E1C4A9B056F7D8E9A0B1C2D3E4F50",
        lastSeenSec: 45,
        hops: 0,
        rssi: -78,
        snr: 9.5,
        unreadCount: 1,
        nodeType: "companion",
        lat: 45.1462,
        lon: 5.6388,
        ezCoreCaps: {
          richReply: true,
          reactions: true,
          richMeta: false,
          richProtoVer: 1,
          hwFamily: "traveler",
        },
      },
      {
        id: "contact-camille",
        name: "Camille",
        publicKeyHex: "5D2E88B140C9A3F2187E6B5D4C3A2918F0E1D2C3B4A5968778695A4B3C2D1E0F",
        lastSeenSec: 320,
        hops: 1,
        rssi: -94,
        snr: 4.2,
        unreadCount: 1,
        nodeType: "companion",
        lat: 45.2148,
        lon: 5.7582,
        ezCoreCaps: {
          richReply: true,
          reactions: true,
          richMeta: false,
          richProtoVer: 1,
          hwFamily: "traveler",
        },
      },
      {
        id: "contact-malo",
        name: "Malo · Refuge",
        publicKeyHex: "E710B3C592D48A1F6C3E5B7D9A1C3E5F7A9B1C3D5E7F9A1B3C5D7E9F1A3B5C7D",
        lastSeenSec: 1840,
        hops: 2,
        rssi: -108,
        snr: -2.5,
        unreadCount: 0,
        nodeType: "companion",
        lat: 45.0984,
        lon: 5.5812,
      },
      {
        id: "contact-relais-vercors",
        name: "Relais-Moucherotte",
        publicKeyHex: "11FA8C2094E5D3B2A1908F7E6D5C4B3A291807F6E5D4C3B2A1908F7E6D5C4B3A",
        lastSeenSec: 110,
        hops: 1,
        rssi: -86,
        snr: 6.8,
        unreadCount: 0,
        nodeType: "repeater",
        lat: 45.1479,
        lon: 5.6391,
      },
    ],
    channels: [
      {
        index: 0,
        name: "#Public",
        unreadCount: 0,
        memberCount: 14,
        encrypted: false,
      },
      {
        index: 1,
        name: "#Rando-Vercors",
        unreadCount: 0,
        memberCount: 5,
        encrypted: true,
      },
    ],
    messages: [
      {
        id: "msg-1",
        conversationId: "contact-leo",
        conversationKind: "direct",
        senderName: "Léo · Crête Nord",
        senderPubKeyPrefix: "A19C44",
        outgoing: false,
        text: "Bien arrivé au col. Zéro barre 4G ici, le relais du Moucherotte passe à +9,5 dB.",
        timestampMs: now - 1000 * 60 * 18,
        snr: 9.5,
        hops: 0,
      },
      {
        id: "msg-2",
        conversationId: "contact-leo",
        conversationKind: "direct",
        senderName: device.name,
        outgoing: true,
        text: "Reçu net ! On monte par le sentier est, compte 25 min.",
        timestampMs: now - 1000 * 60 * 14,
        delivery: "confirmed",
        ackRttMs: 384,
      },
      {
        id: "msg-3",
        conversationId: "contact-leo",
        conversationKind: "direct",
        senderName: "Léo · Crête Nord",
        senderPubKeyPrefix: "A19C44",
        outgoing: false,
        text: "Parfait, j'ai gardé le thermos au chaud. Ping-moi quand tu sors des arbres.",
        timestampMs: now - 1000 * 60 * 3,
        snr: 8.8,
        hops: 0,
        syncedFromOfflineQueue: true,
      },
      {
        id: "msg-4",
        conversationId: "contact-camille",
        conversationKind: "direct",
        senderName: "Camille",
        senderPubKeyPrefix: "5D2E88",
        outgoing: false,
        text: "Le tag a tenu 3 jours complets en profil Montre, encore 41 % ce matin.",
        timestampMs: now - 1000 * 60 * 24,
        snr: 4.2,
        hops: 1,
        syncedFromOfflineQueue: true,
      },
      {
        id: "msg-5",
        conversationId: "channel-0",
        conversationKind: "channel",
        senderName: "Relais-Moucherotte",
        senderPubKeyPrefix: "11FA8C",
        outgoing: false,
        text: "Balise météo : vent N 22 km/h, visibilité dégagée sur la vallée.",
        timestampMs: now - 1000 * 60 * 48,
        snr: 6.8,
        hops: 1,
      },
      {
        id: "msg-6",
        conversationId: "channel-1",
        conversationKind: "channel",
        senderName: "Malo · Refuge",
        senderPubKeyPrefix: "E710B3",
        outgoing: false,
        text: "Eau disponible à la source du refuge, débit faible mais propre.",
        timestampMs: now - 1000 * 60 * 65,
        snr: -2.5,
        hops: 2,
      },
    ],
    offlineQueueSyncedCount: 2,
  };
}

export class HardwareSimulator {
  private snapshot: DeviceSnapshot | null = null;
  private handlers: SimulatorEventHandlers | null = null;
  private packageIndex = 0;
  private activeOtaTimer: ReturnType<typeof setInterval> | null = null;

  public bindHandlers(handlers: SimulatorEventHandlers): void {
    this.handlers = handlers;
  }

  public async scanDevices(): Promise<DiscoveredDevice[]> {
    await this.delay(380);
    return SIMULATED_DEVICES.map((d) => ({ ...d }));
  }

  public async connectDevice(deviceId: string): Promise<DeviceSnapshot> {
    await this.delay(320);
    const device = SIMULATED_DEVICES.find((d) => d.id === deviceId) ?? SIMULATED_DEVICES[0];
    if (!device) {
      throw new Error("Aucun appareil trouvé.");
    }
    this.snapshot = createInitialSnapshot(device);
    const snap = this.cloneSnapshot();
    this.handlers?.onLinkChanged({
      activeLink: snap.status.activeLink,
      previousLink: "disconnected",
      usbPort: snap.status.usbPort,
      bleAddress: snap.status.bleAddress,
    });
    this.handlers?.onStatusUpdated(snap.status);
    return snap;
  }

  public async disconnectDevice(): Promise<void> {
    const prev = this.snapshot?.status.activeLink ?? "disconnected";
    this.clearOtaTimer();
    this.snapshot = null;
    this.handlers?.onLinkChanged({
      activeLink: "disconnected",
      previousLink: prev,
    });
  }

  public getSnapshot(): DeviceSnapshot | null {
    return this.snapshot ? this.cloneSnapshot() : null;
  }

  public async syncMessages(): Promise<number> {
    await this.delay(450);
    if (!this.snapshot) return 0;
    const synced = this.snapshot.status.unreadCount;
    this.snapshot.status.unreadCount = 0;
    this.handlers?.onStatusUpdated({ ...this.snapshot.status });
    return synced;
  }

  public async sendDirectMessage(contactId: string, text: string): Promise<ChatMessage> {
    if (!this.snapshot) throw new Error("Aucun tag connecté.");
    const msg: ChatMessage = {
      id: `msg-${NOW()}-${Math.random().toString(16).slice(2, 6)}`,
      conversationId: contactId,
      conversationKind: "direct",
      senderName: this.snapshot.node.name,
      outgoing: true,
      text,
      timestampMs: NOW(),
      delivery: "sending",
    };
    this.snapshot.messages.push(msg);

    // Progression réaliste : Envoi… -> Envoyé -> Confirmé · XXX ms
    const rttMs = Math.round(280 + Math.random() * 290);
    setTimeout(() => {
      if (!this.snapshot) return;
      const target = this.snapshot.messages.find((m) => m.id === msg.id);
      if (target) {
        target.delivery = "sent";
      }
    }, 180);

    setTimeout(() => {
      if (!this.snapshot) return;
      const target = this.snapshot.messages.find((m) => m.id === msg.id);
      if (target) {
        target.delivery = "confirmed";
        target.ackRttMs = rttMs;
        this.handlers?.onDeliveryConfirmed({ messageId: msg.id, rttMs });
      }
    }, 180 + rttMs);

    // Réponse simulée discrète si on écrit à Léo
    if (contactId === "contact-leo") {
      setTimeout(() => {
        if (!this.snapshot) return;
        const reply: ChatMessage = {
          id: `msg-reply-${NOW()}`,
          conversationId: "contact-leo",
          conversationKind: "direct",
          senderName: "Léo · Crête Nord",
          senderPubKeyPrefix: "A19C44",
          outgoing: false,
          text: "Bien reçu sur le mesh. Signal propre (+9,2 dB).",
          timestampMs: NOW(),
          snr: 9.2,
          hops: 0,
        };
        this.snapshot.messages.push(reply);
        this.handlers?.onMessageReceived(reply);
      }, 2400);
    }

    return { ...msg };
  }

  public async sendChannelMessage(channelIndex: number, text: string): Promise<ChatMessage> {
    if (!this.snapshot) throw new Error("Aucun tag connecté.");
    const msg: ChatMessage = {
      id: `msg-ch-${NOW()}-${Math.random().toString(16).slice(2, 6)}`,
      conversationId: `channel-${channelIndex}`,
      conversationKind: "channel",
      senderName: this.snapshot.node.name,
      outgoing: true,
      text,
      timestampMs: NOW(),
      delivery: "sending",
    };
    this.snapshot.messages.push(msg);
    setTimeout(() => {
      if (!this.snapshot) return;
      const target = this.snapshot.messages.find((m) => m.id === msg.id);
      if (target) {
        target.delivery = "sent";
        this.handlers?.onDeliveryConfirmed({ messageId: msg.id, rttMs: 210 });
      }
    }, 320);
    return { ...msg };
  }

  public async sendRichPayload(params: {
    targetKind: "direct" | "channel";
    targetId: string;
    kind: RichKind;
    targetMsgId: number;
    emoji?: string;
    replyMsgId?: number;
  }): Promise<void> {
    if (!this.snapshot) throw new Error("Aucun tag connecté.");
    await this.delay(90);
    if (!this.snapshot) return;

    // En mode démo, confirme proprement les liens de réponse sans dupliquer les auto-réactions
    if (params.kind === "reply_link" && params.replyMsgId !== undefined) {
      this.handlers?.onRichReceived({
        targetKind: params.targetKind,
        conversationId: params.targetId,
        senderPrefix: this.snapshot.node.publicKeyHex.slice(0, 12),
        kind: "reply_link",
        targetMsgId: params.targetMsgId,
        replyMsgId: params.replyMsgId,
      });
    }
  }

  public async sendSelfAdvert(_mode: AdvertMode): Promise<void> {
    await this.delay(220);
  }

  public async setAdvertName(name: string): Promise<void> {
    await this.delay(180);
    if (!this.snapshot) return;
    this.snapshot.node.name = name;
  }

  public async setPowerProfile(profile: PowerProfile): Promise<void> {
    await this.delay(160);
    if (!this.snapshot) return;
    this.snapshot.powerProfile = profile;
  }

  public async setLedConfig(config: LedConfig): Promise<void> {
    await this.delay(100);
    if (!this.snapshot) return;
    this.snapshot.ledConfig = { ...config };
  }

  public async setButtonConfig(config: ButtonConfig): Promise<void> {
    await this.delay(140);
    if (!this.snapshot) return;
    this.snapshot.buttonConfig = { ...config };
  }

  public async bleControl(action: BleControlAction): Promise<void> {
    await this.delay(200);
    if (!this.snapshot) return;
    if (action === "enter_pairing_60s") {
      this.snapshot.status.bleState = "pairing";
      this.handlers?.onStatusUpdated({ ...this.snapshot.status });
      setTimeout(() => {
        if (!this.snapshot) return;
        this.snapshot.status.bleState = "connected";
        this.handlers?.onStatusUpdated({ ...this.snapshot.status });
      }, 60_000);
    } else if (action === "disconnect") {
      if (this.snapshot.status.activeLink === "ble") {
        await this.disconnectDevice();
      } else {
        this.snapshot.status.bleState = "disconnected";
        this.snapshot.status.bleStandbyReady = false;
        this.handlers?.onStatusUpdated({ ...this.snapshot.status });
      }
    } else if (action === "clear_bonds") {
      this.snapshot.status.bleState = "advertising";
      this.handlers?.onStatusUpdated({ ...this.snapshot.status });
    }
  }

  public async powerOffDevice(): Promise<void> {
    await this.delay(250);
    await this.disconnectDevice();
  }

  public async pickFirmwareFile(): Promise<FirmwarePackage | null> {
    await this.delay(180);
    const pkg = SIMULATED_PACKAGES[this.packageIndex % SIMULATED_PACKAGES.length];
    this.packageIndex += 1;
    return pkg ? { ...pkg } : null;
  }

  public async startOtaUpdate(
    pkg: FirmwarePackage,
    transport: OtaTransport,
    forceLowBatt: boolean,
  ): Promise<void> {
    if (!this.snapshot) throw new Error("Aucun tag connecté.");
    this.clearOtaTimer();

    const { battPct, powerFlags } = this.snapshot.status;
    if (transport === "ble_ota_dfu" && battPct < 25 && !powerFlags.charging && !forceLowBatt) {
      this.handlers?.onOtaProgress({
        stage: "error",
        progressPct: 0,
        bytesSent: 0,
        bytesTotal: pkg.sizeBytes,
        message: "Batterie insuffisante pour l'OTA Bluetooth",
        error: "EZ_LOW_BATT (0x10) — Recharge ton tag au-dessus de 25 % ou pose-le sur le dock.",
      });
      return;
    }

    const total = pkg.sizeBytes;
    const emit = (event: OtaProgressEvent) => this.handlers?.onOtaProgress(event);

    emit({
      stage: "preflight",
      progressPct: 4,
      bytesSent: 0,
      bytesTotal: total,
      message: "Vérification batterie et signature du paquet…",
    });

    await this.delay(650);
    emit({
      stage: "bootloader",
      progressPct: 12,
      bytesSent: 0,
      bytesTotal: total,
      message:
        transport === "usb_serial_dfu"
          ? "Redémarrage en Serial DFU (GPREGRET 0x4E)…"
          : transport === "ble_ota_dfu"
            ? "Passage en BLE DFU (0xFE59 · ezCORE-DFU)…"
            : "Montage du volume UF2 ezCORE-BOOT (0x57)…",
    });

    await this.delay(800);
    emit({
      stage: "init_packet",
      progressPct: 20,
      bytesSent: 512,
      bytesTotal: total,
      message: "Envoi de l'Init Packet (.dat) et contrôle compatibilité…",
    });

    await this.delay(600);
    let pct = 20;
    this.activeOtaTimer = setInterval(() => {
      pct = Math.min(90, pct + (transport === "usb_serial_dfu" ? 9 : 6));
      const sent = Math.round(((pct - 20) / 70) * total);
      emit({
        stage: "flashing",
        progressPct: pct,
        bytesSent: sent,
        bytesTotal: total,
        message:
          transport === "usb_serial_dfu"
            ? "Écriture flash via USB Dock (SLIP DFU)…"
            : transport === "ble_ota_dfu"
              ? "Transfert paquets BLE DFU (PRN 12)…"
              : "Copie de l'image UF2 en mémoire…",
      });

      if (pct >= 90) {
        this.clearOtaTimer();
        setTimeout(() => {
          emit({
            stage: "verifying",
            progressPct: 94,
            bytesSent: total,
            bytesTotal: total,
            message: "Vérification CRC32 de la banque applicative…",
          });
          setTimeout(() => {
            emit({
              stage: "rebooting",
              progressPct: 98,
              bytesSent: total,
              bytesTotal: total,
              message: "Redémarrage du tag sur le nouveau firmware…",
            });
            setTimeout(() => {
              if (this.snapshot) {
                this.snapshot.caps.firmwareVersion = pkg.version;
              }
              emit({
                stage: "done",
                progressPct: 100,
                bytesSent: total,
                bytesTotal: total,
                message: `Firmware ${pkg.version} installé et vérifié.`,
              });
            }, 850);
          }, 700);
        }, 450);
      }
    }, 260);
  }

  /** Helper démo : bascule live Dock USB <-> BLE Montre */
  public toggleDockHandoff(): void {
    if (!this.snapshot) return;
    const prev: ActiveLink = this.snapshot.status.activeLink;
    const nextIsUsb = prev !== "usb";
    const nextLink: ActiveLink = nextIsUsb ? "usb" : "ble";

    this.snapshot.status = {
      ...this.snapshot.status,
      activeLink: nextLink,
      usbPort: nextIsUsb ? "/dev/ttyACM0" : undefined,
      powerFlags: {
        ...this.snapshot.status.powerFlags,
        vbus: nextIsUsb,
        usbCdc: nextIsUsb,
        charging: nextIsUsb,
      },
    };

    this.handlers?.onLinkChanged({
      activeLink: nextLink,
      previousLink: prev,
      usbPort: this.snapshot.status.usbPort,
      bleAddress: this.snapshot.status.bleAddress,
    });
    this.handlers?.onStatusUpdated({ ...this.snapshot.status });
    this.handlers?.onEzEvent({
      kind: nextIsUsb ? "usb_attached" : "usb_detached",
      arg: 0,
      timestampMs: NOW(),
    });
  }

  /** Helper démo : simule batterie basse (<25%) pour tester le garde-fou OTA */
  public toggleLowBatteryDemo(): void {
    if (!this.snapshot) return;
    const isLow = this.snapshot.status.battPct < 25;
    this.snapshot.status = {
      ...this.snapshot.status,
      battPct: isLow ? 74 : 18,
      battMv: isLow ? 3942 : 3520,
      powerFlags: {
        ...this.snapshot.status.powerFlags,
        charging: isLow ? this.snapshot.status.activeLink === "usb" : false,
      },
    };
    this.handlers?.onStatusUpdated({ ...this.snapshot.status });
    if (!isLow) {
      this.handlers?.onEzEvent({
        kind: "low_batt",
        arg: 18,
        timestampMs: NOW(),
      });
    }
  }

  private clearOtaTimer(): void {
    if (this.activeOtaTimer) {
      clearInterval(this.activeOtaTimer);
      this.activeOtaTimer = null;
    }
  }

  private cloneSnapshot(): DeviceSnapshot {
    if (!this.snapshot) {
      throw new Error("No snapshot");
    }
    return structuredClone(this.snapshot);
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
