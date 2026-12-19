export type ActiveLink = "usb" | "ble" | "disconnected";
export type TransportKind = "usb" | "ble";
export type HardwareRev = "v5" | "devkit" | "meshcore_standard";

export type PowerProfile = "performance" | "balanced_watch" | "eco" | "deep_eco";

export type ButtonAction = "none" | "send_advert" | "toggle_ble" | "status_led";

export type BleControlAction = "disconnect" | "enter_pairing_60s" | "clear_bonds";

export type AdvertMode = "zero_hop" | "flood";

export type OtaTransport = "usb_serial_dfu" | "ble_ota_dfu" | "usb_uf2";

export type OtaStage =
  | "idle"
  | "preflight"
  | "bootloader"
  | "init_packet"
  | "flashing"
  | "verifying"
  | "rebooting"
  | "done"
  | "error";

export type AppSection = "messages" | "map" | "device";

export type DeviceSettingsTab = "general" | "update" | "power" | "controls" | "radio";

export interface OfficialFirmwareRelease {
  version: string;
  publishedAt: string;
  sizeBytes: number;
  sha256: string;
  channel: "stable";
  summary: string;
  highlights: string[];
  package: FirmwarePackage;
}

export interface DiscoveredDevice {
  id: string;
  name: string;
  transport: TransportKind;
  address: string;
  rssi?: number;
  hardwareRev: HardwareRev;
  usbDocked: boolean;
  paired?: boolean;
  publicKeyPrefix?: string;
}

export interface DeviceCaps {
  isEzCore: boolean;
  protoVer: number;
  hardwareRev: HardwareRev;
  firmwareVersion: string;
  features: {
    bleWatch: boolean;
    usbArbiter: boolean;
    bleOta: boolean;
    usbSerialDfu: boolean;
    pwmLeds: boolean;
    persistentQueue: boolean;
    hwWdt: boolean;
  };
}

export interface PowerFlags {
  vbus: boolean;
  usbCdc: boolean;
  charging: boolean;
  dockChargeOnly: boolean;
}

export interface DeviceStatus {
  battMv: number;
  battPct: number;
  powerFlags: PowerFlags;
  bleState: "disconnected" | "advertising" | "connected" | "pairing";
  unreadCount: number;
  activeLink: ActiveLink;
  bleStandbyReady: boolean;
  usbPort?: string;
  bleAddress?: string;
}

export interface RadioConfig {
  frequencyMhz: number;
  bandwidthKhz: number;
  spreadingFactor: number;
  codingRate: number;
  txPowerDbm: number;
  presetLabel: string;
  noiseFloorDbm?: number;
  rxPackets?: number;
  txPackets?: number;
}

export interface RadioPreset {
  id: string;
  label: string;
  freqKhz: number;
  bwHz: number;
  sf: number;
  cr: number;
}

export const RADIO_PRESETS: RadioPreset[] = [
  {
    id: "eu_narrow_cr8",
    label: "EU/UK Narrow · 869.618 · 62.5 kHz · SF8 · CR8 (France)",
    freqKhz: 869618,
    bwHz: 62500,
    sf: 8,
    cr: 8,
  },
  {
    id: "eu_narrow_cr5",
    label: "EU/UK Narrow · 869.618 · 62.5 kHz · SF8 · CR5",
    freqKhz: 869618,
    bwHz: 62500,
    sf: 8,
    cr: 5,
  },
  {
    id: "eu_wide",
    label: "EU/UK Wide · 869.525 · 250 kHz · SF11 · CR5",
    freqKhz: 869525,
    bwHz: 250000,
    sf: 11,
    cr: 5,
  },
  {
    id: "us_narrow",
    label: "US/CA Narrow · 910.525 · 62.5 kHz · SF7 · CR5",
    freqKhz: 910525,
    bwHz: 62500,
    sf: 7,
    cr: 5,
  },
];

export interface NodeInfo {
  name: string;
  publicKeyHex: string;
  lat?: number;
  lon?: number;
  radio: RadioConfig;
}

export interface LedConfig {
  enabled: boolean;
  brightness: number;
  unreadBlink: boolean;
}

export interface ButtonConfig {
  doubleClick: ButtonAction;
  tripleClick: ButtonAction;
}

export interface EzPeerCaps {
  richReply: boolean;
  reactions: boolean;
  richMeta: boolean;
  richProtoVer: number;
  hwFamily: "traveler" | "devkit" | "other";
}

export type RichKind = "reaction_add" | "reaction_remove" | "reply_link";

export interface RichReceivedEvent {
  targetKind: "direct" | "channel";
  conversationId: string;
  senderPrefix: string;
  kind: RichKind;
  targetMsgId: number;
  emoji?: string;
  replyMsgId?: number;
}

export interface Contact {
  id: string;
  name: string;
  publicKeyHex: string;
  lastSeenSec: number;
  hops: number;
  rssi?: number;
  snr?: number;
  unreadCount: number;
  nodeType: "companion" | "repeater" | "room";
  lat?: number;
  lon?: number;
  ezCoreCaps?: EzPeerCaps;
}

export interface Channel {
  index: number;
  name: string;
  unreadCount: number;
  memberCount?: number;
  encrypted: boolean;
}

export type DeliveryState = "sending" | "sent" | "confirmed" | "failed";

export interface ChatMessage {
  id: string;
  conversationId: string;
  conversationKind: "direct" | "channel";
  senderName: string;
  senderPubKeyPrefix?: string;
  outgoing: boolean;
  text: string;
  timestampMs: number;
  delivery?: DeliveryState;
  ackRttMs?: number;
  snr?: number;
  hops?: number;
  syncedFromOfflineQueue?: boolean;
  replyToId?: string;
  replyToPreview?: string;
  replyToSender?: string;
  reactions?: string[];
}

export interface FirmwarePackage {
  path: string;
  fileName: string;
  format: "dfu_zip" | "uf2";
  version: string;
  target: HardwareRev;
  sizeBytes: number;
  sha256: string;
  releaseNotes?: string;
}

export interface OtaProgressEvent {
  stage: OtaStage;
  progressPct: number;
  bytesSent: number;
  bytesTotal: number;
  message: string;
  error?: string;
}

export type EzPushEventKind =
  | "usb_attached"
  | "usb_detached"
  | "button_pressed"
  | "charge_changed"
  | "low_batt";

export interface EzPushEvent {
  kind: EzPushEventKind;
  arg: number;
  timestampMs: number;
}

export interface LinkChangedEvent {
  activeLink: ActiveLink;
  previousLink: ActiveLink;
  usbPort?: string;
  bleAddress?: string;
}

export interface DeliveryConfirmedEvent {
  messageId: string;
  rttMs: number;
}

export interface DeviceSnapshot {
  connected: boolean;
  deviceId: string | null;
  demoMode: boolean;
  node: NodeInfo;
  caps: DeviceCaps;
  status: DeviceStatus;
  powerProfile: PowerProfile;
  ledConfig: LedConfig;
  buttonConfig: ButtonConfig;
  contacts: Contact[];
  channels: Channel[];
  messages: ChatMessage[];
  offlineQueueSyncedCount: number;
}

export const MESHCORE_MAX_MSG_BYTES = 160;
export const OTA_MIN_BATT_PCT = 25;
