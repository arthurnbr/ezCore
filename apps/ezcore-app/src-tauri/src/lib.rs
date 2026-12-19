use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use ezcore_core::{
    ActiveLink, BleNusTransport, ClientEvent, DeviceMode, DfuPackage, EzCoreClient, OtaProgress,
    OtaStage, SyncedMessage, Transport, TransportKind, TransportMux, UsbSerialTransport,
    check_ota_preconditions, copy_uf2_to_volume, run_ble_dfu, run_usb_serial_dfu, scan_ble_devices,
    scan_usb_devices, touch_1200_baud,
};
use ezcore_proto::{
    BleControlAction, ButtonConfig, DfuMode, EzEvent, EzFeatures, EzPeerCaps, EzRichKind,
    EzRichPayload, EzRichTarget, EzStatus, HardwareRev, LedConfig, PowerProfile,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::{RwLock, mpsc};

const EV_LINK_CHANGED: &str = "ezcore://link-changed";
const EV_STATUS_UPDATED: &str = "ezcore://status-updated";
const EV_MESSAGE_RECEIVED: &str = "ezcore://message-received";
const EV_DELIVERY_CONFIRMED: &str = "ezcore://delivery-confirmed";
const EV_OTA_PROGRESS: &str = "ezcore://ota-progress";
const EV_EZ_EVENT: &str = "ezcore://ez-event";
const EV_RICH_RECEIVED: &str = "ezcore://rich_received";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DiscoveredDeviceDto {
    id: String,
    name: String,
    transport: String,
    address: String,
    rssi: Option<i16>,
    hardware_rev: String,
    usb_docked: bool,
    paired: Option<bool>,
    public_key_prefix: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DeviceFeaturesDto {
    ble_watch: bool,
    usb_arbiter: bool,
    ble_ota: bool,
    usb_serial_dfu: bool,
    pwm_leds: bool,
    persistent_queue: bool,
    hw_wdt: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DeviceCapsDto {
    is_ez_core: bool,
    proto_ver: u8,
    hardware_rev: String,
    firmware_version: String,
    features: DeviceFeaturesDto,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PowerFlagsDto {
    vbus: bool,
    usb_cdc: bool,
    charging: bool,
    dock_charge_only: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DeviceStatusDto {
    batt_mv: u16,
    batt_pct: u8,
    power_flags: PowerFlagsDto,
    ble_state: String,
    unread_count: u16,
    active_link: String,
    ble_standby_ready: bool,
    usb_port: Option<String>,
    ble_address: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RadioConfigDto {
    frequency_mhz: f64,
    bandwidth_khz: f64,
    spreading_factor: u8,
    coding_rate: u8,
    tx_power_dbm: i8,
    preset_label: String,
    noise_floor_dbm: Option<i16>,
    rx_packets: Option<u32>,
    tx_packets: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct NodeInfoDto {
    name: String,
    public_key_hex: String,
    lat: Option<f64>,
    lon: Option<f64>,
    radio: RadioConfigDto,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LedConfigDto {
    enabled: bool,
    brightness: u8,
    unread_blink: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ButtonConfigDto {
    double_click: String,
    triple_click: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EzPeerCapsDto {
    rich_reply: bool,
    reactions: bool,
    rich_meta: bool,
    rich_proto_ver: u8,
    hw_family: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ContactDto {
    id: String,
    name: String,
    public_key_hex: String,
    last_seen_sec: u32,
    hops: u8,
    rssi: Option<i16>,
    snr: Option<f32>,
    unread_count: u16,
    node_type: String,
    lat: Option<f64>,
    lon: Option<f64>,
    ez_core_caps: Option<EzPeerCapsDto>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChannelDto {
    index: u8,
    name: String,
    unread_count: u16,
    member_count: Option<u16>,
    encrypted: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChatMessageDto {
    id: String,
    conversation_id: String,
    conversation_kind: String,
    sender_name: String,
    sender_pub_key_prefix: Option<String>,
    outgoing: bool,
    text: String,
    timestamp_ms: u64,
    delivery: Option<String>,
    ack_rtt_ms: Option<u32>,
    snr: Option<f32>,
    hops: Option<u8>,
    synced_from_offline_queue: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DeviceSnapshotDto {
    connected: bool,
    device_id: Option<String>,
    demo_mode: bool,
    node: NodeInfoDto,
    caps: DeviceCapsDto,
    status: DeviceStatusDto,
    power_profile: String,
    led_config: LedConfigDto,
    button_config: ButtonConfigDto,
    contacts: Vec<ContactDto>,
    channels: Vec<ChannelDto>,
    messages: Vec<ChatMessageDto>,
    offline_queue_synced_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FirmwarePackageDto {
    path: String,
    file_name: String,
    format: String,
    version: String,
    target: String,
    size_bytes: usize,
    sha256: String,
    release_notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OtaProgressDto {
    stage: String,
    progress_pct: u8,
    bytes_sent: usize,
    bytes_total: usize,
    message: String,
    error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LinkChangedDto {
    active_link: String,
    previous_link: String,
    usb_port: Option<String>,
    ble_address: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DeliveryConfirmedDto {
    message_id: String,
    rtt_ms: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EzPushEventDto {
    kind: String,
    arg: u8,
    timestamp_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RichReceivedDto {
    target_kind: String,
    conversation_id: String,
    sender_prefix: String,
    kind: String,
    target_msg_id: u32,
    emoji: Option<String>,
    reply_msg_id: Option<u32>,
}

struct SessionRuntime {
    device_id: Option<String>,
    usb_port: Option<String>,
    ble_address: Option<String>,
    previous_link: ActiveLink,
    power_profile: String,
    led_config: LedConfigDto,
    button_config: ButtonConfigDto,
    messages: Vec<ChatMessageDto>,
    pending_acks: HashMap<u32, String>,
    offline_synced_count: usize,
    next_msg_seq: u64,
    noise_floor_dbm: Option<i16>,
    rx_packets: Option<u32>,
    tx_packets: Option<u32>,
}

impl Default for SessionRuntime {
    fn default() -> Self {
        Self {
            device_id: None,
            usb_port: None,
            ble_address: None,
            previous_link: ActiveLink::Disconnected,
            power_profile: "balanced_watch".into(),
            led_config: LedConfigDto {
                enabled: true,
                brightness: 70,
                unread_blink: true,
            },
            button_config: ButtonConfigDto {
                double_click: "send_advert".into(),
                triple_click: "toggle_ble".into(),
            },
            messages: Vec::new(),
            pending_acks: HashMap::new(),
            offline_synced_count: 0,
            next_msg_seq: 1,
            noise_floor_dbm: None,
            rx_packets: None,
            tx_packets: None,
        }
    }
}

pub struct AppState {
    pub mux: Arc<TransportMux>,
    pub client: Arc<EzCoreClient>,
    runtime: Arc<RwLock<SessionRuntime>>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn active_link_str(link: ActiveLink) -> String {
    match link {
        ActiveLink::Usb => "usb".into(),
        ActiveLink::Ble => "ble".into(),
        ActiveLink::Disconnected => "disconnected".into(),
    }
}

fn ble_state_str(code: u8) -> String {
    match code {
        1 => "connected".into(),
        2 => "advertising".into(),
        3 => "pairing".into(),
        _ => "disconnected".into(),
    }
}

fn status_to_dto(
    st: Option<&EzStatus>,
    active: ActiveLink,
    usb_port: Option<String>,
    ble_address: Option<String>,
) -> DeviceStatusDto {
    match st {
        Some(s) => DeviceStatusDto {
            batt_mv: s.batt_mv,
            batt_pct: s.batt_pct,
            power_flags: PowerFlagsDto {
                vbus: s.power_flags.vbus_present(),
                usb_cdc: s.power_flags.usb_cdc_ready(),
                charging: s.power_flags.charging(),
                dock_charge_only: s.power_flags.dock_charge_only(),
            },
            ble_state: ble_state_str(s.ble_state),
            unread_count: s.unread_count,
            active_link: active_link_str(active),
            ble_standby_ready: ble_address.is_some(),
            usb_port,
            ble_address,
        },
        None => DeviceStatusDto {
            batt_mv: 0,
            batt_pct: 0,
            power_flags: PowerFlagsDto {
                vbus: active == ActiveLink::Usb,
                usb_cdc: active == ActiveLink::Usb,
                charging: false,
                dock_charge_only: false,
            },
            ble_state: if active == ActiveLink::Ble {
                "connected".into()
            } else {
                "disconnected".into()
            },
            unread_count: 0,
            active_link: active_link_str(active),
            ble_standby_ready: ble_address.is_some(),
            usb_port,
            ble_address,
        },
    }
}

fn ota_progress_to_dto(p: &OtaProgress) -> OtaProgressDto {
    let stage = match p.stage {
        OtaStage::Preflight => "preflight",
        OtaStage::EnteringDfu => "bootloader",
        OtaStage::ScanningBootloader => "bootloader",
        OtaStage::TransferringInit => "init_packet",
        OtaStage::TransferringFirmware => "flashing",
        OtaStage::Validating => "verifying",
        OtaStage::Completed => "done",
    };
    OtaProgressDto {
        stage: stage.into(),
        progress_pct: p.percent,
        bytes_sent: p.bytes_sent,
        bytes_total: p.total_bytes,
        message: p.message.clone(),
        error: None,
    }
}

fn peer_caps_to_dto(caps: EzPeerCaps) -> EzPeerCapsDto {
    let hw_family = match caps.hw_family() {
        1 => "traveler",
        2 => "devkit",
        _ => "other",
    };
    EzPeerCapsDto {
        rich_reply: caps.supports_rich_reply(),
        reactions: caps.supports_reactions(),
        rich_meta: caps.supports_rich_meta(),
        rich_proto_ver: caps.rich_proto_ver(),
        hw_family: hw_family.into(),
    }
}

fn action_to_code(action: &str) -> u8 {
    match action {
        "send_advert" => 1,
        "toggle_ble" => 2,
        "status_led" => 3,
        _ => 0,
    }
}

async fn build_snapshot(state: &AppState) -> DeviceSnapshotDto {
    let snap = state.client.snapshot().await;
    let rt = state.runtime.read().await;
    let connected = snap.active_link != ActiveLink::Disconnected;

    let node = match &snap.self_info {
        Some(info) => {
            let freq_mhz = f64::from(info.freq_khz) / 1000.0;
            let bw_khz = f64::from(info.bw_hz) / 1000.0;
            NodeInfoDto {
                name: info.node_name.clone(),
                public_key_hex: hex::encode(info.pub_key),
                lat: (info.lat_e6 != 0).then(|| f64::from(info.lat_e6) / 1_000_000.0),
                lon: (info.lon_e6 != 0).then(|| f64::from(info.lon_e6) / 1_000_000.0),
                radio: RadioConfigDto {
                    frequency_mhz: freq_mhz,
                    bandwidth_khz: bw_khz,
                    spreading_factor: info.sf,
                    coding_rate: info.cr,
                    tx_power_dbm: info.tx_power_dbm,
                    preset_label: format!("SF{} · CR4/{} · {:.1} kHz", info.sf, info.cr, bw_khz),
                    noise_floor_dbm: rt.noise_floor_dbm,
                    rx_packets: rt.rx_packets,
                    tx_packets: rt.tx_packets,
                },
            }
        }
        None => NodeInfoDto {
            name: "ezCORE".into(),
            public_key_hex: String::new(),
            lat: None,
            lon: None,
            radio: RadioConfigDto {
                frequency_mhz: 869.618,
                bandwidth_khz: 62.5,
                spreading_factor: 8,
                coding_rate: 8,
                tx_power_dbm: 22,
                preset_label: "EU/UK Narrow".into(),
                noise_floor_dbm: None,
                rx_packets: None,
                tx_packets: None,
            },
        },
    };

    let caps = match &snap.device_mode {
        Some(DeviceMode::EzCore(c)) => {
            let hw = match c.hw_rev {
                HardwareRev::EzCoreV5 => "v5",
                HardwareRev::DevKit => "devkit",
            };
            DeviceCapsDto {
                is_ez_core: true,
                proto_ver: c.proto_ver,
                hardware_rev: hw.into(),
                firmware_version: format!("v{}.{}.{}", c.fw_major, c.fw_minor, c.fw_patch),
                features: DeviceFeaturesDto {
                    ble_watch: (c.features_mask & EzFeatures::BLE_WATCH_LOW_POWER) != 0,
                    usb_arbiter: (c.features_mask & EzFeatures::USB_ARBITER) != 0,
                    ble_ota: (c.features_mask & EzFeatures::BLE_OTA_DFU) != 0,
                    usb_serial_dfu: (c.features_mask & EzFeatures::USB_SERIAL_DFU) != 0,
                    pwm_leds: (c.features_mask & EzFeatures::PWM_LEDS) != 0,
                    persistent_queue: (c.features_mask & EzFeatures::PERSISTENT_QUEUE) != 0,
                    hw_wdt: (c.features_mask & EzFeatures::HW_WATCHDOG) != 0,
                },
            }
        }
        _ => DeviceCapsDto {
            is_ez_core: false,
            proto_ver: 0,
            hardware_rev: "meshcore_standard".into(),
            firmware_version: snap
                .device_info
                .as_ref()
                .map(|d| d.firmware_version.clone())
                .unwrap_or_else(|| "MeshCore".into()),
            features: DeviceFeaturesDto {
                ble_watch: false,
                usb_arbiter: false,
                ble_ota: false,
                usb_serial_dfu: false,
                pwm_leds: false,
                persistent_queue: false,
                hw_wdt: false,
            },
        },
    };

    let now_secs = (now_ms() / 1000) as u32;
    let contacts = snap
        .contacts
        .iter()
        .map(|c| {
            let prefix = c.pub_key_prefix();
            let key_hex = hex::encode(c.pub_key);
            let node_type = match c.contact_type {
                2 => "repeater",
                3 => "room",
                _ => "companion",
            };
            let ez_core_caps = snap.peer_caps.get(&prefix).copied().map(peer_caps_to_dto);
            ContactDto {
                id: hex::encode(prefix),
                name: c.name.clone(),
                public_key_hex: key_hex,
                last_seen_sec: now_secs.saturating_sub(c.last_advert_timestamp),
                hops: if c.out_path_len == 0xFF {
                    0
                } else {
                    c.out_path_len
                },
                rssi: None,
                snr: None,
                unread_count: 0,
                node_type: node_type.into(),
                lat: (c.lat_e6 != 0).then(|| f64::from(c.lat_e6) / 1_000_000.0),
                lon: (c.lon_e6 != 0).then(|| f64::from(c.lon_e6) / 1_000_000.0),
                ez_core_caps,
            }
        })
        .collect();

    let mut channels: Vec<ChannelDto> = snap
        .channels
        .iter()
        .map(|ch| ChannelDto {
            index: ch.index,
            name: ch.name.clone(),
            unread_count: 0,
            member_count: None,
            encrypted: ch.secret.iter().any(|&b| b != 0),
        })
        .collect();
    if channels.is_empty() && connected {
        channels.push(ChannelDto {
            index: 0,
            name: "Public".into(),
            unread_count: 0,
            member_count: None,
            encrypted: true,
        });
    }

    let status = status_to_dto(
        snap.ez_status.as_ref(),
        snap.active_link,
        rt.usb_port.clone(),
        rt.ble_address.clone(),
    );

    DeviceSnapshotDto {
        connected,
        device_id: rt.device_id.clone(),
        demo_mode: false,
        node,
        caps,
        status,
        power_profile: rt.power_profile.clone(),
        led_config: rt.led_config.clone(),
        button_config: rt.button_config.clone(),
        contacts,
        channels,
        messages: rt.messages.clone(),
        offline_queue_synced_count: rt.offline_synced_count,
    }
}

#[tauri::command]
async fn get_active_link(state: State<'_, AppState>) -> Result<ActiveLink, String> {
    Ok(state.mux.active_link().await)
}

#[tauri::command]
async fn scan_devices() -> Result<Vec<DiscoveredDeviceDto>, String> {
    let mut devices = Vec::new();

    for port in scan_usb_devices() {
        let name = port
            .product
            .clone()
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("Port série {}", port.port_name));
        let hw = if port.is_ezcore_candidate {
            "devkit"
        } else {
            "meshcore_standard"
        };
        devices.push(DiscoveredDeviceDto {
            id: format!("usb:{}", port.port_name),
            name,
            transport: "usb".into(),
            address: port.port_name,
            rssi: None,
            hardware_rev: hw.into(),
            usb_docked: true,
            paired: None,
            public_key_prefix: None,
        });
    }

    if let Ok(ble_list) = scan_ble_devices(Duration::from_secs(3)).await {
        for dev in ble_list {
            if !dev.has_nus && !dev.is_ezcore_candidate {
                continue;
            }
            let name = dev.name.clone().unwrap_or_else(|| dev.address.clone());
            devices.push(DiscoveredDeviceDto {
                id: format!("ble:{}", dev.id),
                name,
                transport: "ble".into(),
                address: dev.address,
                rssi: dev.rssi,
                hardware_rev: if dev.is_ezcore_candidate {
                    "v5".into()
                } else {
                    "meshcore_standard".into()
                },
                usb_docked: false,
                paired: Some(false),
                public_key_prefix: None,
            });
        }
    }

    Ok(devices)
}

#[tauri::command]
async fn connect_device(
    state: State<'_, AppState>,
    device_id: String,
) -> Result<DeviceSnapshotDto, String> {
    if let Some(port) = device_id.strip_prefix("usb:") {
        let transport =
            UsbSerialTransport::open(port).map_err(|e| format!("Ouverture USB impossible : {e}"))?;
        state.mux.attach(Arc::new(transport)).await;
        let mut rt = state.runtime.write().await;
        rt.device_id = Some(device_id.clone());
        rt.usb_port = Some(port.to_string());
    } else if let Some(target) = device_id.strip_prefix("ble:") {
        let transport = BleNusTransport::connect(target, Duration::from_secs(6))
            .await
            .map_err(|e| format!("Connexion BLE impossible : {e}"))?;
        let addr = transport.device_id().to_string();
        state.mux.attach(Arc::new(transport)).await;
        let mut rt = state.runtime.write().await;
        rt.device_id = Some(device_id.clone());
        rt.ble_address = Some(addr);
    } else {
        return Err(format!("Identifiant appareil invalide : {device_id}"));
    }

    state
        .client
        .handshake()
        .await
        .map_err(|e| format!("Handshake MeshCore échoué : {e}"))?;
    let _ = state.client.sync_contacts().await;
    let _ = state.client.sync_channels(8).await;
    if let Ok(rs) = state.client.get_radio_stats().await {
        state.runtime.write().await.noise_floor_dbm = Some(rs.noise_floor_dbm);
    }
    if let Ok(ps) = state.client.get_packet_stats().await {
        let mut rt = state.runtime.write().await;
        rt.rx_packets = Some(ps.recv_packets);
        rt.tx_packets = Some(ps.sent_packets);
    }

    if let Ok(synced) = state.client.sync_offline_messages().await {
        let mut rt = state.runtime.write().await;
        rt.offline_synced_count = synced.len();
        for msg in synced {
            let seq = rt.next_msg_seq;
            rt.next_msg_seq += 1;
            match msg {
                SyncedMessage::Contact(m) => {
                    let prefix = hex::encode(m.pub_key_prefix);
                    rt.messages.push(ChatMessageDto {
                        id: format!("sync-{seq}"),
                        conversation_id: prefix.clone(),
                        conversation_kind: "direct".into(),
                        sender_name: prefix.clone(),
                        sender_pub_key_prefix: Some(prefix),
                        outgoing: false,
                        text: m.text,
                        timestamp_ms: u64::from(m.sender_timestamp) * 1000,
                        delivery: None,
                        ack_rtt_ms: None,
                        snr: m.snr_x4.map(|s| f32::from(s) / 4.0),
                        hops: if m.path_len == 0xFF {
                            None
                        } else {
                            Some(m.path_len)
                        },
                        synced_from_offline_queue: Some(true),
                    });
                }
                SyncedMessage::Channel(m) => {
                    rt.messages.push(ChatMessageDto {
                        id: format!("sync-{seq}"),
                        conversation_id: format!("channel-{}", m.channel_idx),
                        conversation_kind: "channel".into(),
                        sender_name: format!("Canal #{}", m.channel_idx),
                        sender_pub_key_prefix: None,
                        outgoing: false,
                        text: m.text,
                        timestamp_ms: u64::from(m.timestamp) * 1000,
                        delivery: None,
                        ack_rtt_ms: None,
                        snr: m.snr_x4.map(|s| f32::from(s) / 4.0),
                        hops: if m.path_len == 0xFF {
                            None
                        } else {
                            Some(m.path_len)
                        },
                        synced_from_offline_queue: Some(true),
                    });
                }
            }
        }
    }

    Ok(build_snapshot(&state).await)
}

#[tauri::command]
async fn disconnect_device(state: State<'_, AppState>) -> Result<(), String> {
    state.mux.detach(TransportKind::Usb).await;
    state.mux.detach(TransportKind::Ble).await;
    let mut rt = state.runtime.write().await;
    rt.device_id = None;
    rt.usb_port = None;
    rt.ble_address = None;
    Ok(())
}

#[tauri::command]
async fn get_snapshot(state: State<'_, AppState>) -> Result<Option<DeviceSnapshotDto>, String> {
    let snap = build_snapshot(&state).await;
    if !snap.connected {
        return Ok(None);
    }
    Ok(Some(snap))
}

#[tauri::command]
async fn sync_messages(state: State<'_, AppState>) -> Result<usize, String> {
    let _ = state.client.sync_contacts().await;
    let _ = state.client.sync_channels(8).await;
    if let Ok(rs) = state.client.get_radio_stats().await {
        state.runtime.write().await.noise_floor_dbm = Some(rs.noise_floor_dbm);
    }
    if let Ok(ps) = state.client.get_packet_stats().await {
        let mut rt = state.runtime.write().await;
        rt.rx_packets = Some(ps.recv_packets);
        rt.tx_packets = Some(ps.sent_packets);
    }
    let synced = state
        .client
        .sync_offline_messages()
        .await
        .map_err(|e| format!("Synchronisation échouée : {e}"))?;
    let count = synced.len();
    let mut rt = state.runtime.write().await;
    rt.offline_synced_count += count;
    for msg in synced {
        let seq = rt.next_msg_seq;
        rt.next_msg_seq += 1;
        match msg {
            SyncedMessage::Contact(m) => {
                let prefix = hex::encode(m.pub_key_prefix);
                rt.messages.push(ChatMessageDto {
                    id: format!("sync-{seq}"),
                    conversation_id: prefix.clone(),
                    conversation_kind: "direct".into(),
                    sender_name: prefix.clone(),
                    sender_pub_key_prefix: Some(prefix),
                    outgoing: false,
                    text: m.text,
                    timestamp_ms: u64::from(m.sender_timestamp) * 1000,
                    delivery: None,
                    ack_rtt_ms: None,
                    snr: m.snr_x4.map(|s| f32::from(s) / 4.0),
                    hops: if m.path_len == 0xFF {
                        None
                    } else {
                        Some(m.path_len)
                    },
                    synced_from_offline_queue: Some(true),
                });
            }
            SyncedMessage::Channel(m) => {
                rt.messages.push(ChatMessageDto {
                    id: format!("sync-{seq}"),
                    conversation_id: format!("channel-{}", m.channel_idx),
                    conversation_kind: "channel".into(),
                    sender_name: format!("Canal #{}", m.channel_idx),
                    sender_pub_key_prefix: None,
                    outgoing: false,
                    text: m.text,
                    timestamp_ms: u64::from(m.timestamp) * 1000,
                    delivery: None,
                    ack_rtt_ms: None,
                    snr: m.snr_x4.map(|s| f32::from(s) / 4.0),
                    hops: if m.path_len == 0xFF {
                        None
                    } else {
                        Some(m.path_len)
                    },
                    synced_from_offline_queue: Some(true),
                });
            }
        }
    }
    Ok(count)
}

#[tauri::command]
async fn send_direct_message(
    state: State<'_, AppState>,
    contact_id: String,
    text: String,
) -> Result<ChatMessageDto, String> {
    let raw = hex::decode(&contact_id).map_err(|_| "Clé contact invalide".to_string())?;
    if raw.len() < 6 {
        return Err("Préfixe de clé publique trop court (6 octets requis)".into());
    }
    let mut prefix = [0u8; 6];
    prefix.copy_from_slice(&raw[..6]);

    let ack = state
        .client
        .send_direct_message(prefix, &text)
        .await
        .map_err(|e| format!("Envoi direct échoué : {e}"))?;

    let mut rt = state.runtime.write().await;
    let seq = rt.next_msg_seq;
    rt.next_msg_seq += 1;
    let msg_id = format!("out-{seq}");
    if ack.expected_ack != 0 {
        rt.pending_acks.insert(ack.expected_ack, msg_id.clone());
    }

    let dto = ChatMessageDto {
        id: msg_id,
        conversation_id: contact_id,
        conversation_kind: "direct".into(),
        sender_name: "Toi".into(),
        sender_pub_key_prefix: None,
        outgoing: true,
        text,
        timestamp_ms: now_ms(),
        delivery: Some("sent".into()),
        ack_rtt_ms: None,
        snr: None,
        hops: None,
        synced_from_offline_queue: None,
    };
    rt.messages.push(dto.clone());
    Ok(dto)
}

#[tauri::command]
async fn send_channel_message(
    state: State<'_, AppState>,
    channel_index: u8,
    text: String,
) -> Result<ChatMessageDto, String> {
    state
        .client
        .send_channel_message(channel_index, &text)
        .await
        .map_err(|e| format!("Envoi canal échoué : {e}"))?;

    let mut rt = state.runtime.write().await;
    let seq = rt.next_msg_seq;
    rt.next_msg_seq += 1;
    let dto = ChatMessageDto {
        id: format!("ch-{seq}"),
        conversation_id: format!("channel-{channel_index}"),
        conversation_kind: "channel".into(),
        sender_name: "Toi".into(),
        sender_pub_key_prefix: None,
        outgoing: true,
        text,
        timestamp_ms: now_ms(),
        delivery: Some("sent".into()),
        ack_rtt_ms: None,
        snr: None,
        hops: None,
        synced_from_offline_queue: None,
    };
    rt.messages.push(dto.clone());
    Ok(dto)
}

#[tauri::command]
async fn send_rich_payload(
    state: State<'_, AppState>,
    target_kind: String,
    target_id: String,
    kind: String,
    target_msg_id: u32,
    emoji: Option<String>,
    reply_msg_id: Option<u32>,
) -> Result<(), String> {
    let target = match target_kind.as_str() {
        "channel" => {
            let idx_str = target_id.strip_prefix("channel-").unwrap_or(&target_id);
            let ch_idx = idx_str
                .parse::<u8>()
                .map_err(|_| format!("Index de canal invalide : {target_id}"))?;
            EzRichTarget::Channel(ch_idx)
        }
        "direct" => {
            let raw = hex::decode(&target_id).map_err(|_| "Clé contact invalide".to_string())?;
            if raw.len() < 6 {
                return Err("Préfixe de clé publique trop court (6 octets requis)".into());
            }
            let mut prefix = [0u8; 6];
            prefix.copy_from_slice(&raw[..6]);
            EzRichTarget::Direct(prefix)
        }
        _ => return Err(format!("Type de cible rich inconnu : {target_kind}")),
    };

    let payload = match kind.as_str() {
        "reaction_add" => {
            let e = emoji
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Emoji manquant pour reaction_add".to_string())?;
            EzRichPayload::reaction_add(target_msg_id, &e)
        }
        "reaction_remove" => {
            let e = emoji
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Emoji manquant pour reaction_remove".to_string())?;
            EzRichPayload::reaction_remove(target_msg_id, &e)
        }
        "reply_link" => {
            let reply_id =
                reply_msg_id.ok_or_else(|| "reply_msg_id manquant pour reply_link".to_string())?;
            EzRichPayload::reply_link(target_msg_id, reply_id)
        }
        _ => return Err(format!("Type de payload rich inconnu : {kind}")),
    };

    state
        .client
        .send_rich(target, payload)
        .await
        .map_err(|e| format!("Envoi rich échoué : {e}"))
}

#[tauri::command]
async fn send_self_advert(state: State<'_, AppState>, mode: String) -> Result<(), String> {
    let flood = mode == "flood";
    state
        .client
        .send_self_advert(flood)
        .await
        .map_err(|e| format!("Advert échoué : {e}"))
}

#[tauri::command]
async fn set_advert_name(state: State<'_, AppState>, name: String) -> Result<(), String> {
    state
        .client
        .set_advert_name(&name)
        .await
        .map_err(|e| format!("Renommage échoué : {e}"))
}

#[tauri::command]
async fn set_radio_params(
    state: State<'_, AppState>,
    freq_khz: u32,
    bw_hz: u32,
    sf: u8,
    cr: u8,
) -> Result<DeviceSnapshotDto, String> {
    state
        .client
        .set_radio_params(freq_khz, bw_hz, sf, cr)
        .await
        .map_err(|e| format!("Configuration radio échouée : {e}"))?;
    if let Ok(rs) = state.client.get_radio_stats().await {
        state.runtime.write().await.noise_floor_dbm = Some(rs.noise_floor_dbm);
    }
    Ok(build_snapshot(&state).await)
}

#[tauri::command]
async fn set_power_profile(state: State<'_, AppState>, profile: String) -> Result<(), String> {
    let parsed = match profile.as_str() {
        "performance" => PowerProfile::Performance,
        "balanced_watch" => PowerProfile::BalancedWatch,
        "eco" => PowerProfile::Eco,
        "deep_eco" => PowerProfile::DeepEco,
        _ => return Err(format!("Profil d'énergie inconnu : {profile}")),
    };
    state
        .client
        .set_power_profile(parsed)
        .await
        .map_err(|e| format!("Changement de profil échoué : {e}"))?;
    state.runtime.write().await.power_profile = profile;
    Ok(())
}

#[tauri::command]
async fn set_led_config(state: State<'_, AppState>, config: LedConfigDto) -> Result<(), String> {
    let proto_cfg = LedConfig {
        enabled: config.enabled,
        brightness: config.brightness.min(100),
        unread_blink: config.unread_blink,
    };
    state
        .client
        .set_led_config(proto_cfg)
        .await
        .map_err(|e| format!("Configuration LED échouée : {e}"))?;
    state.runtime.write().await.led_config = config;
    Ok(())
}

#[tauri::command]
async fn set_button_config(
    state: State<'_, AppState>,
    config: ButtonConfigDto,
) -> Result<(), String> {
    let proto_cfg = ButtonConfig {
        double_click_action: action_to_code(&config.double_click),
        triple_click_action: action_to_code(&config.triple_click),
    };
    state
        .client
        .set_button_config(proto_cfg)
        .await
        .map_err(|e| format!("Configuration bouton échouée : {e}"))?;
    state.runtime.write().await.button_config = config;
    Ok(())
}

#[tauri::command]
async fn ble_control(state: State<'_, AppState>, action: String) -> Result<(), String> {
    let parsed = match action.as_str() {
        "disconnect" => BleControlAction::Disconnect,
        "enter_pairing_60s" => BleControlAction::EnterPairing60s,
        "clear_bonds" => BleControlAction::ClearBonds,
        _ => return Err(format!("Action BLE inconnue : {action}")),
    };
    state
        .client
        .ble_control(parsed)
        .await
        .map_err(|e| format!("Contrôle BLE échoué : {e}"))
}

#[tauri::command]
async fn power_off_device(state: State<'_, AppState>) -> Result<(), String> {
    state
        .client
        .power_off()
        .await
        .map_err(|e| format!("Extinction échouée : {e}"))
}

#[tauri::command]
async fn pick_firmware_file(app: AppHandle) -> Result<Option<FirmwarePackageDto>, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("Paquet firmware ezCORE", &["zip", "uf2"])
        .blocking_pick_file();

    let Some(file_path) = picked else {
        return Ok(None);
    };
    let path_buf = file_path
        .into_path()
        .map_err(|e| format!("Chemin fichier invalide : {e}"))?;
    let file_name = path_buf
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("firmware")
        .to_string();
    let ext = path_buf
        .extension()
        .and_then(|s| s.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();

    let target = if file_name.contains("devkit") {
        "devkit"
    } else {
        "v5"
    };

    if ext == "zip" {
        let pkg = DfuPackage::from_zip_file(&path_buf)
            .map_err(|e| format!("Paquet DFU .zip invalide : {e}"))?;
        let crc_hex = format!("{:08x}", pkg.firmware_crc32);
        return Ok(Some(FirmwarePackageDto {
            path: path_buf.display().to_string(),
            file_name,
            format: "dfu_zip".into(),
            version: "DFU".into(),
            target: target.into(),
            size_bytes: pkg.firmware_image.len(),
            sha256: crc_hex,
            release_notes: None,
        }));
    }

    let meta = std::fs::metadata(&path_buf).map_err(|e| format!("Lecture fichier : {e}"))?;
    Ok(Some(FirmwarePackageDto {
        path: path_buf.display().to_string(),
        file_name,
        format: "uf2".into(),
        version: "UF2".into(),
        target: target.into(),
        size_bytes: meta.len() as usize,
        sha256: "uf2".into(),
        release_notes: None,
    }))
}

#[tauri::command]
async fn start_ota_update(
    app: AppHandle,
    state: State<'_, AppState>,
    package_path: String,
    transport: String,
    force_low_batt: bool,
) -> Result<(), String> {
    let path = Path::new(&package_path);
    let dfu_mode = match transport.as_str() {
        "usb_serial_dfu" => DfuMode::UsbSerialDfu,
        "ble_ota_dfu" => DfuMode::BleOtaDfu,
        "usb_uf2" => DfuMode::UsbUf2,
        _ => return Err(format!("Transport OTA inconnu : {transport}")),
    };

    if let Some(st) = state.client.snapshot().await.ez_status {
        check_ota_preconditions(&st, dfu_mode, force_low_batt).map_err(|e| e.to_string())?;
    }

    let (tx, mut rx) = mpsc::channel::<OtaProgress>(32);
    let app_clone = app.clone();
    let forwarder = tokio::spawn(async move {
        while let Some(prog) = rx.recv().await {
            let _ = app_clone.emit(EV_OTA_PROGRESS, ota_progress_to_dto(&prog));
        }
    });

    let result: Result<(), String> = match dfu_mode {
        DfuMode::UsbUf2 => {
            let _ = tx
                .send(OtaProgress::new(
                    OtaStage::EnteringDfu,
                    0,
                    1,
                    "Passage en bootloader UF2…",
                ))
                .await;
            let _ = state.client.enter_dfu(DfuMode::UsbUf2, force_low_batt).await;
            tokio::time::sleep(Duration::from_secs(3)).await;
            copy_uf2_to_volume(path, None)
                .map(|_| ())
                .map_err(|e| e.to_string())
        }
        DfuMode::UsbSerialDfu => {
            let pkg = DfuPackage::from_zip_file(path).map_err(|e| e.to_string())?;
            let port = {
                let rt = state.runtime.read().await;
                rt.usb_port.clone()
            }
            .or_else(|| {
                scan_usb_devices()
                    .into_iter()
                    .find(|p| p.is_ezcore_candidate)
                    .map(|p| p.port_name)
            })
            .ok_or_else(|| "Aucun port USB ezCORE détecté pour Serial DFU".to_string())?;

            let _ = tx
                .send(OtaProgress::new(
                    OtaStage::EnteringDfu,
                    0,
                    pkg.firmware_image.len(),
                    "Passage en Serial DFU…",
                ))
                .await;
            if state
                .client
                .enter_dfu(DfuMode::UsbSerialDfu, force_low_batt)
                .await
                .is_err()
            {
                let _ = touch_1200_baud(&port);
            }
            state.mux.detach(TransportKind::Usb).await;
            tokio::time::sleep(Duration::from_secs(2)).await;
            run_usb_serial_dfu(&port, &pkg, Some(tx))
                .await
                .map_err(|e| e.to_string())
        }
        DfuMode::BleOtaDfu => {
            let pkg = DfuPackage::from_zip_file(path).map_err(|e| e.to_string())?;
            let _ = tx
                .send(OtaProgress::new(
                    OtaStage::EnteringDfu,
                    0,
                    pkg.firmware_image.len(),
                    "Redémarrage en bootloader BLE DFU…",
                ))
                .await;
            state
                .client
                .enter_dfu(DfuMode::BleOtaDfu, force_low_batt)
                .await
                .map_err(|e| format!("Entrée BLE DFU refusée : {e}"))?;
            state.mux.detach(TransportKind::Ble).await;
            tokio::time::sleep(Duration::from_secs(2)).await;
            run_ble_dfu(&pkg, None, Duration::from_secs(15), Some(tx))
                .await
                .map_err(|e| e.to_string())
        }
    };

    let _ = forwarder.await;
    if let Err(ref err) = result {
        let _ = app.emit(
            EV_OTA_PROGRESS,
            OtaProgressDto {
                stage: "error".into(),
                progress_pct: 0,
                bytes_sent: 0,
                bytes_total: 0,
                message: err.clone(),
                error: Some(err.clone()),
            },
        );
    }
    result
}

fn spawn_event_bridge(
    app: AppHandle,
    client: Arc<EzCoreClient>,
    runtime: Arc<RwLock<SessionRuntime>>,
) {
    let client_for_wd = Arc::clone(&client);
    let runtime_for_wd = Arc::clone(&runtime);
    let mut rx = client.subscribe();
    tauri::async_runtime::spawn(async move {
        while let Ok(ev) = rx.recv().await {
            match ev {
                ClientEvent::LinkChanged(next) => {
                    let (prev, usb_port, ble_addr) = {
                        let mut rt = runtime.write().await;
                        let prev = rt.previous_link;
                        rt.previous_link = next;
                        let usb_port = rt.usb_port.clone();
                        let ble_addr = rt.ble_address.clone();
                        if next == ActiveLink::Disconnected {
                            rt.device_id = None;
                            rt.usb_port = None;
                            rt.ble_address = None;
                        }
                        (prev, usb_port, ble_addr)
                    };
                    let _ = app.emit(
                        EV_LINK_CHANGED,
                        LinkChangedDto {
                            active_link: active_link_str(next),
                            previous_link: active_link_str(prev),
                            usb_port,
                            ble_address: ble_addr,
                        },
                    );
                }
                ClientEvent::StatusUpdated(st) => {
                    let active = client.mux().active_link().await;
                    let rt = runtime.read().await;
                    let dto =
                        status_to_dto(Some(&st), active, rt.usb_port.clone(), rt.ble_address.clone());
                    let _ = app.emit(EV_STATUS_UPDATED, dto);
                }
                ClientEvent::ContactMessage(m) => {
                    let prefix = hex::encode(m.pub_key_prefix);
                    let mut rt = runtime.write().await;
                    let seq = rt.next_msg_seq;
                    rt.next_msg_seq += 1;
                    let dto = ChatMessageDto {
                        id: format!("in-{seq}"),
                        conversation_id: prefix.clone(),
                        conversation_kind: "direct".into(),
                        sender_name: prefix.clone(),
                        sender_pub_key_prefix: Some(prefix),
                        outgoing: false,
                        text: m.text,
                        timestamp_ms: u64::from(m.sender_timestamp) * 1000,
                        delivery: None,
                        ack_rtt_ms: None,
                        snr: m.snr_x4.map(|s| f32::from(s) / 4.0),
                        hops: if m.path_len == 0xFF {
                            None
                        } else {
                            Some(m.path_len)
                        },
                        synced_from_offline_queue: None,
                    };
                    rt.messages.push(dto.clone());
                    let _ = app.emit(EV_MESSAGE_RECEIVED, dto);
                }
                ClientEvent::ChannelMessage(m) => {
                    let mut rt = runtime.write().await;
                    let seq = rt.next_msg_seq;
                    rt.next_msg_seq += 1;
                    let dto = ChatMessageDto {
                        id: format!("in-ch-{seq}"),
                        conversation_id: format!("channel-{}", m.channel_idx),
                        conversation_kind: "channel".into(),
                        sender_name: format!("Canal #{}", m.channel_idx),
                        sender_pub_key_prefix: None,
                        outgoing: false,
                        text: m.text,
                        timestamp_ms: u64::from(m.timestamp) * 1000,
                        delivery: None,
                        ack_rtt_ms: None,
                        snr: m.snr_x4.map(|s| f32::from(s) / 4.0),
                        hops: if m.path_len == 0xFF {
                            None
                        } else {
                            Some(m.path_len)
                        },
                        synced_from_offline_queue: None,
                    };
                    rt.messages.push(dto.clone());
                    let _ = app.emit(EV_MESSAGE_RECEIVED, dto);
                }
                ClientEvent::DeliveryConfirmed(conf) => {
                    let msg_id = {
                        let mut rt = runtime.write().await;
                        rt.pending_acks.remove(&conf.ack_code)
                    };
                    if let Some(message_id) = msg_id {
                        let _ = app.emit(
                            EV_DELIVERY_CONFIRMED,
                            DeliveryConfirmedDto {
                                message_id,
                                rtt_ms: conf.round_trip_ms,
                            },
                        );
                    }
                }
                ClientEvent::EzEvent(ez_ev) => {
                    let (kind, arg) = match ez_ev {
                        EzEvent::UsbAttached => ("usb_attached", 0),
                        EzEvent::UsbDetached => ("usb_detached", 0),
                        EzEvent::ButtonPressed(c) => ("button_pressed", c),
                        EzEvent::ChargeChanged(ch) => ("charge_changed", u8::from(ch)),
                        EzEvent::LowBattery(pct) => ("low_batt", pct),
                    };
                    let _ = app.emit(
                        EV_EZ_EVENT,
                        EzPushEventDto {
                            kind: kind.into(),
                            arg,
                            timestamp_ms: now_ms(),
                        },
                    );
                }
                ClientEvent::RichReceived(push) => {
                    let (target_kind, conversation_id) = match push.target {
                        EzRichTarget::Channel(ch) => ("channel", format!("channel-{ch}")),
                        EzRichTarget::Direct(prefix) => ("direct", hex::encode(prefix)),
                    };
                    let kind = match push.payload.kind {
                        EzRichKind::ReactionAdd => "reaction_add",
                        EzRichKind::ReactionRemove => "reaction_remove",
                        EzRichKind::ReplyLink => "reply_link",
                    };
                    let _ = app.emit(
                        EV_RICH_RECEIVED,
                        RichReceivedDto {
                            target_kind: target_kind.into(),
                            conversation_id,
                            sender_prefix: hex::encode(push.sender_prefix),
                            kind: kind.into(),
                            target_msg_id: push.payload.target_msg_id,
                            emoji: push.payload.emoji_str().map(ToOwned::to_owned),
                            reply_msg_id: push.payload.reply_msg_id(),
                        },
                    );
                }
                ClientEvent::OtaProgress(p) => {
                    let _ = app.emit(EV_OTA_PROGRESS, ota_progress_to_dto(&p));
                }
                ClientEvent::MessagesWaiting => {
                    // Auto-drain incoming LoRa messages on PUSH_MSG_WAITING (0x83)
                    let client_bg = Arc::clone(&client);
                    let rt_bg = Arc::clone(&runtime);
                    let app_bg = app.clone();
                    tauri::async_runtime::spawn(async move {
                        if let Ok(synced) = client_bg.sync_offline_messages().await {
                            for msg in synced {
                                let mut rt = rt_bg.write().await;
                                let seq = rt.next_msg_seq;
                                rt.next_msg_seq += 1;
                                let dto = match msg {
                                    SyncedMessage::Contact(m) => {
                                        let prefix = hex::encode(m.pub_key_prefix);
                                        ChatMessageDto {
                                            id: format!("live-{seq}"),
                                            conversation_id: prefix.clone(),
                                            conversation_kind: "direct".into(),
                                            sender_name: prefix.clone(),
                                            sender_pub_key_prefix: Some(prefix),
                                            outgoing: false,
                                            text: m.text,
                                            timestamp_ms: u64::from(m.sender_timestamp) * 1000,
                                            delivery: None,
                                            ack_rtt_ms: None,
                                            snr: m.snr_x4.map(|s| f32::from(s) / 4.0),
                                            hops: if m.path_len == 0xFF {
                                                None
                                            } else {
                                                Some(m.path_len)
                                            },
                                            synced_from_offline_queue: None,
                                        }
                                    }
                                    SyncedMessage::Channel(m) => ChatMessageDto {
                                        id: format!("live-ch-{seq}"),
                                        conversation_id: format!("channel-{}", m.channel_idx),
                                        conversation_kind: "channel".into(),
                                        sender_name: format!("Canal #{}", m.channel_idx),
                                        sender_pub_key_prefix: None,
                                        outgoing: false,
                                        text: m.text,
                                        timestamp_ms: u64::from(m.timestamp) * 1000,
                                        delivery: None,
                                        ack_rtt_ms: None,
                                        snr: m.snr_x4.map(|s| f32::from(s) / 4.0),
                                        hops: if m.path_len == 0xFF {
                                            None
                                        } else {
                                            Some(m.path_len)
                                        },
                                        synced_from_offline_queue: None,
                                    },
                                };
                                rt.messages.push(dto.clone());
                                drop(rt);
                                let _ = app_bg.emit(EV_MESSAGE_RECEIVED, dto);
                            }
                        }
                    });
                }
                ClientEvent::AdvertReceived(_) => {
                    let client_bg = Arc::clone(&client);
                    tauri::async_runtime::spawn(async move {
                        let _ = client_bg.sync_contacts().await;
                    });
                }
                _ => {}
            }
        }
    });

    // Watchdog léger (2,5 s) : détecte un débranchement USB silencieux et détache proprement
    let client_wd = Arc::clone(&client_for_wd);
    let runtime_wd = Arc::clone(&runtime_for_wd);
    tauri::async_runtime::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_millis(2500));
        loop {
            ticker.tick().await;
            let active = client_wd.mux().active_link().await;
            if active == ActiveLink::Usb {
                let expected_port = runtime_wd.read().await.usb_port.clone();
                if let Some(port) = expected_port {
                    let still_present = tokio::task::spawn_blocking(move || {
                        scan_usb_devices().iter().any(|p| p.port_name == port)
                    })
                    .await
                    .unwrap_or(true);
                    if !still_present {
                        client_wd.mux().detach(TransportKind::Usb).await;
                    }
                }
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let mux = Arc::new(TransportMux::new());
            let client = tauri::async_runtime::block_on(async {
                Arc::new(EzCoreClient::new(Arc::clone(&mux)))
            });
            let runtime = Arc::new(RwLock::new(SessionRuntime::default()));

            app.manage(AppState {
                mux,
                client: Arc::clone(&client),
                runtime: Arc::clone(&runtime),
            });

            spawn_event_bridge(
                app.handle().clone(),
                Arc::clone(&client),
                Arc::clone(&runtime),
            );
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_active_link,
            scan_devices,
            connect_device,
            disconnect_device,
            get_snapshot,
            sync_messages,
            send_direct_message,
            send_channel_message,
            send_rich_payload,
            send_self_advert,
            set_advert_name,
            set_radio_params,
            set_power_profile,
            set_led_config,
            set_button_config,
            ble_control,
            power_off_device,
            pick_firmware_file,
            start_ota_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ezCORE application");
}
