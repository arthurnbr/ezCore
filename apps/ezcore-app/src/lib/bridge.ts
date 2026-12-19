import { HardwareSimulator } from "./simulator";
import type {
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
  HardwareRev,
  LedConfig,
  LinkChangedEvent,
  OfficialFirmwareRelease,
  OtaProgressEvent,
  OtaTransport,
  PowerProfile,
  RichKind,
  RichReceivedEvent,
} from "./types";

export const TAURI_EVENTS = {
  LINK_CHANGED: "ezcore://link-changed",
  STATUS_UPDATED: "ezcore://status-updated",
  MESSAGE_RECEIVED: "ezcore://message-received",
  DELIVERY_CONFIRMED: "ezcore://delivery-confirmed",
  OTA_PROGRESS: "ezcore://ota-progress",
  EZ_EVENT: "ezcore://ez-event",
  RICH_RECEIVED: "ezcore://rich_received",
} as const;

export interface BridgeEventListeners {
  onLinkChanged?: (event: LinkChangedEvent) => void;
  onStatusUpdated?: (status: DeviceStatus) => void;
  onMessageReceived?: (message: ChatMessage) => void;
  onDeliveryConfirmed?: (event: DeliveryConfirmedEvent) => void;
  onOtaProgress?: (event: OtaProgressEvent) => void;
  onEzEvent?: (event: EzPushEvent) => void;
  onRichReceived?: (event: RichReceivedEvent) => void;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

const CRC32_POLY = 0xedb88320;

function crc32Update(crcInit: number, bytes: Uint8Array): number {
  let crc = crcInit;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i] ?? 0;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 1) !== 0) {
        crc = (crc >>> 1) ^ CRC32_POLY;
      } else {
        crc = crc >>> 1;
      }
    }
  }
  return crc;
}

/**
 * Compute deterministic 32-bit message identifier (`msg_id_32`) matching
 * `ezcore_proto::compute_msg_id_32` byte-for-byte:
 * IEEE 802.3 CRC32 over `sender_prefix[0..6] || timestamp_u32_le || utf8_text_bytes`.
 */
export function computeMsgId32(
  senderPubKeyPrefixHex: string,
  timestampMs: number,
  text: string,
): number {
  const prefix = new Uint8Array(6);
  const cleanHex = senderPubKeyPrefixHex.replace(/[^0-9a-fA-F]/g, "");
  for (let i = 0; i < 6; i += 1) {
    const pair = cleanHex.slice(i * 2, i * 2 + 2);
    if (pair.length === 2) {
      prefix[i] = Number.parseInt(pair, 16);
    }
  }

  const tsSec = Math.floor(timestampMs / 1000) >>> 0;
  const tsBytes = new Uint8Array(4);
  tsBytes[0] = tsSec & 0xff;
  tsBytes[1] = (tsSec >>> 8) & 0xff;
  tsBytes[2] = (tsSec >>> 16) & 0xff;
  tsBytes[3] = (tsSec >>> 24) & 0xff;

  const textBytes = new TextEncoder().encode(text);

  let crc = 0xffffffff;
  crc = crc32Update(crc, prefix);
  crc = crc32Update(crc, tsBytes);
  crc = crc32Update(crc, textBytes);
  return (crc ^ 0xffffffff) >>> 0;
}

export function truncatePubKey(hex: string): string {
  if (hex.length <= 16) return hex;
  return `${hex.slice(0, 8)}…${hex.slice(-6)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

export function formatRelativeSec(seconds: number): string {
  if (seconds < 60) return `il y a ${seconds} s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `il y a ${mins} min`;
  const hrs = Math.floor(mins / 60);
  return `il y a ${hrs} h`;
}

export function formatClock(timestampMs: number): string {
  return new Date(timestampMs).toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

class EzCoreBridge {
  private simulator = new HardwareSimulator();
  private demoMode = !isTauriRuntime();
  private listeners = new Set<BridgeEventListeners>();
  private tauriUnsubscribers: Array<() => void> = [];
  private tauriEventsBound = false;

  constructor() {
    this.simulator.bindHandlers({
      onLinkChanged: (e) => {
        for (const l of this.listeners) l.onLinkChanged?.(e);
      },
      onStatusUpdated: (s) => {
        for (const l of this.listeners) l.onStatusUpdated?.(s);
      },
      onMessageReceived: (m) => {
        for (const l of this.listeners) l.onMessageReceived?.(m);
      },
      onDeliveryConfirmed: (c) => {
        for (const l of this.listeners) l.onDeliveryConfirmed?.(c);
      },
      onOtaProgress: (p) => {
        for (const l of this.listeners) l.onOtaProgress?.(p);
      },
      onEzEvent: (ev) => {
        for (const l of this.listeners) l.onEzEvent?.(ev);
      },
      onRichReceived: (ev) => {
        for (const l of this.listeners) l.onRichReceived?.(ev);
      },
    });
  }

  public isDemoMode(): boolean {
    return this.demoMode;
  }

  public setDemoMode(enabled: boolean): void {
    this.demoMode = !isTauriRuntime() ? true : enabled;
  }

  public subscribe(listener: BridgeEventListeners): () => void {
    this.listeners.add(listener);
    if (isTauriRuntime() && !this.tauriEventsBound) {
      void this.bindTauriEvents();
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  private async bindTauriEvents(): Promise<void> {
    this.tauriEventsBound = true;
    try {
      const { listen } = await import("@tauri-apps/api/event");
      const unsubs = await Promise.all([
        listen<LinkChangedEvent>(TAURI_EVENTS.LINK_CHANGED, (e) => {
          if (this.demoMode) return;
          for (const l of this.listeners) l.onLinkChanged?.(e.payload);
        }),
        listen<DeviceStatus>(TAURI_EVENTS.STATUS_UPDATED, (e) => {
          if (this.demoMode) return;
          for (const l of this.listeners) l.onStatusUpdated?.(e.payload);
        }),
        listen<ChatMessage>(TAURI_EVENTS.MESSAGE_RECEIVED, (e) => {
          if (this.demoMode) return;
          for (const l of this.listeners) l.onMessageReceived?.(e.payload);
        }),
        listen<DeliveryConfirmedEvent>(TAURI_EVENTS.DELIVERY_CONFIRMED, (e) => {
          if (this.demoMode) return;
          for (const l of this.listeners) l.onDeliveryConfirmed?.(e.payload);
        }),
        listen<OtaProgressEvent>(TAURI_EVENTS.OTA_PROGRESS, (e) => {
          if (this.demoMode) return;
          for (const l of this.listeners) l.onOtaProgress?.(e.payload);
        }),
        listen<EzPushEvent>(TAURI_EVENTS.EZ_EVENT, (e) => {
          if (this.demoMode) return;
          for (const l of this.listeners) l.onEzEvent?.(e.payload);
        }),
        listen<RichReceivedEvent>(TAURI_EVENTS.RICH_RECEIVED, (e) => {
          if (this.demoMode) return;
          for (const l of this.listeners) l.onRichReceived?.(e.payload);
        }),
      ]);
      this.tauriUnsubscribers.push(...unsubs);
    } catch {
      this.tauriEventsBound = false;
    }
  }

  private async invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<T>(cmd, args);
  }

  public async scanDevices(): Promise<DiscoveredDevice[]> {
    if (this.demoMode) return this.simulator.scanDevices();
    try {
      return await this.invokeTauri<DiscoveredDevice[]>("scan_devices");
    } catch {
      return [];
    }
  }

  public async connectDevice(deviceId: string): Promise<DeviceSnapshot> {
    if (this.demoMode) return this.simulator.connectDevice(deviceId);
    return this.invokeTauri<DeviceSnapshot>("connect_device", { deviceId });
  }

  public async disconnectDevice(): Promise<void> {
    if (this.demoMode) return this.simulator.disconnectDevice();
    await this.invokeTauri<void>("disconnect_device");
  }

  public async getSnapshot(): Promise<DeviceSnapshot | null> {
    if (this.demoMode) return this.simulator.getSnapshot();
    try {
      return await this.invokeTauri<DeviceSnapshot | null>("get_snapshot");
    } catch {
      return null;
    }
  }

  public async syncMessages(): Promise<number> {
    if (this.demoMode) return this.simulator.syncMessages();
    return this.invokeTauri<number>("sync_messages");
  }

  public async sendDirectMessage(contactId: string, text: string): Promise<ChatMessage> {
    if (this.demoMode) return this.simulator.sendDirectMessage(contactId, text);
    return this.invokeTauri<ChatMessage>("send_direct_message", { contactId, text });
  }

  public async sendChannelMessage(channelIndex: number, text: string): Promise<ChatMessage> {
    if (this.demoMode) return this.simulator.sendChannelMessage(channelIndex, text);
    return this.invokeTauri<ChatMessage>("send_channel_message", { channelIndex, text });
  }

  public async sendRichPayload(params: {
    targetKind: "direct" | "channel";
    targetId: string;
    kind: RichKind;
    targetMsgId: number;
    emoji?: string;
    replyMsgId?: number;
  }): Promise<void> {
    if (this.demoMode) {
      return this.simulator.sendRichPayload(params);
    }
    await this.invokeTauri<void>("send_rich_payload", params);
  }

  public async sendSelfAdvert(mode: AdvertMode): Promise<void> {
    if (this.demoMode) return this.simulator.sendSelfAdvert(mode);
    await this.invokeTauri<void>("send_self_advert", { mode });
  }

  public async setAdvertName(name: string): Promise<void> {
    if (this.demoMode) return this.simulator.setAdvertName(name);
    await this.invokeTauri<void>("set_advert_name", { name });
  }

  public async setRadioParams(
    freqKhz: number,
    bwHz: number,
    sf: number,
    cr: number,
  ): Promise<DeviceSnapshot | null> {
    if (this.demoMode) return this.simulator.getSnapshot();
    return this.invokeTauri<DeviceSnapshot>("set_radio_params", { freqKhz, bwHz, sf, cr });
  }

  public async setPowerProfile(profile: PowerProfile): Promise<void> {
    if (this.demoMode) return this.simulator.setPowerProfile(profile);
    await this.invokeTauri<void>("set_power_profile", { profile });
  }

  public async setLedConfig(config: LedConfig): Promise<void> {
    if (this.demoMode) return this.simulator.setLedConfig(config);
    await this.invokeTauri<void>("set_led_config", { config });
  }

  public async setButtonConfig(config: ButtonConfig): Promise<void> {
    if (this.demoMode) return this.simulator.setButtonConfig(config);
    await this.invokeTauri<void>("set_button_config", { config });
  }

  public async bleControl(action: BleControlAction): Promise<void> {
    if (this.demoMode) return this.simulator.bleControl(action);
    await this.invokeTauri<void>("ble_control", { action });
  }

  public async powerOffDevice(): Promise<void> {
    if (this.demoMode) return this.simulator.powerOffDevice();
    await this.invokeTauri<void>("power_off_device");
  }

  public async checkOfficialFirmwareUpdate(
    currentVersion: string,
    target: HardwareRev,
  ): Promise<OfficialFirmwareRelease | null> {
    // Simule une requête vers le serveur officiel updates.ezcore.io
    await new Promise((resolve) => setTimeout(resolve, 650));

    const latestVersion = "0.4.2";
    const normalized = currentVersion.replace(/^v/i, "").trim();
    if (normalized === latestVersion) {
      return null;
    }

    const pkg: FirmwarePackage = {
      path: `/firmware/dist/ezcore_${target}_v${latestVersion}_dfu.zip`,
      fileName: `ezcore_${target}_v${latestVersion}_dfu.zip`,
      format: "dfu_zip",
      version: latestVersion,
      target,
      sizeBytes: 318_420,
      sha256: "8d4a2f7e9c01b63e5210a94d7f3e8c21a5b9d0f4e6c78123a4b5c6d7e8f9012a",
      releaseNotes: "Optimisation veille BLE montre (-14 % conso) et bascule dock instantanée.",
    };

    return {
      version: latestVersion,
      publishedAt: "19 déc. 2026",
      sizeBytes: pkg.sizeBytes,
      sha256: pkg.sha256,
      channel: "stable",
      summary:
        "Améliore l'autonomie en veille Bluetooth, réduit la latence sur dock magnétique et affine la courbe PWM des LEDs.",
      highlights: [
        "Veille Bluetooth 5 optimisée (-14 % de consommation au repos)",
        "Bascule USB ↔ BLE sans perte de trame au retrait du dock",
        "Préréglage radio EU/FR Narrow CR8 par défaut",
        "Correctif de stabilité sur la file hors-ligne LittleFS",
      ],
      package: pkg,
    };
  }

  public async pickFirmwareFile(): Promise<FirmwarePackage | null> {
    if (this.demoMode) return this.simulator.pickFirmwareFile();
    return this.invokeTauri<FirmwarePackage | null>("pick_firmware_file");
  }

  public async startOtaUpdate(
    pkg: FirmwarePackage,
    transport: OtaTransport,
    forceLowBatt: boolean,
  ): Promise<void> {
    if (this.demoMode) {
      return this.simulator.startOtaUpdate(pkg, transport, forceLowBatt);
    }
    await this.invokeTauri<void>("start_ota_update", {
      packagePath: pkg.path,
      transport,
      forceLowBatt,
    });
  }

  /** Contrôles interactifs du simulateur (mode démo uniquement) */
  public toggleDemoDockHandoff(): void {
    if (this.demoMode) {
      this.simulator.toggleDockHandoff();
    }
  }

  public toggleDemoLowBattery(): void {
    if (this.demoMode) {
      this.simulator.toggleLowBatteryDemo();
    }
  }

  public dispose(): void {
    for (const unsub of this.tauriUnsubscribers) unsub();
    this.tauriUnsubscribers = [];
    this.tauriEventsBound = false;
  }
}

export const bridge = new EzCoreBridge();
