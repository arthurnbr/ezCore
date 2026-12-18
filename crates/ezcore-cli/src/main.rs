//! Developer CLI for ezCORE (`ezcore`).
//!
//! Supports USB/BLE discovery, status inspection, LoRa adverts, MeshCore chat,
//! ezCORE vendor configuration, DFU triggers, and end-to-end USB/BLE/UF2 OTA updates.

use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

use clap::{Args, Parser, Subcommand, ValueEnum};
use ezcore_core::{
    BleNusTransport, ClientEvent, DeviceMode, DfuPackage, EzCoreClient, HandshakeResult,
    MIN_OTA_BATTERY_PCT, OtaProgress, SyncedMessage, TransportMux, UsbSerialTransport,
    check_ota_preconditions, copy_uf2_to_volume, find_uf2_mountpoints, run_ble_dfu,
    run_usb_serial_dfu, scan_ble_devices, scan_usb_devices, touch_1200_baud,
};
use ezcore_proto::uuids::{
    BATTERY_SERVICE_UUID, LEGACY_DFU_SERVICE_UUID, NORDIC_DFU_SERVICE_UUID, NUS_RX_CHAR_UUID,
    NUS_SERVICE_UUID, NUS_TX_CHAR_UUID,
};
use ezcore_proto::{
    BleControlAction, DfuMode, EzCommand, FrameDirection, LedConfig, MeshCoreCommand,
    PUB_KEY_PREFIX_SIZE, PowerProfile, encode_usb_frame,
};
use serde_json::json;
use tokio::sync::mpsc;

#[derive(Debug, Parser)]
#[command(
    name = "ezcore",
    version,
    about = "ezCORE companion CLI — USB > BLE MeshCore & ezCORE developer tool"
)]
struct Cli {
    /// Enable verbose diagnostic logs on stderr
    #[arg(short, long, global = true)]
    verbose: bool,

    #[command(subcommand)]
    command: Commands,
}

#[derive(Debug, Args, Clone)]
struct LinkArgs {
    /// USB serial port path (e.g. /dev/ttyACM0, COM5)
    #[arg(long)]
    usb: Option<String>,

    /// BLE peripheral ID, MAC address, or name fragment
    #[arg(long)]
    ble: Option<String>,
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum PowerArg {
    Performance,
    Watch,
    Eco,
    DeepEco,
}

impl From<PowerArg> for PowerProfile {
    fn from(v: PowerArg) -> Self {
        match v {
            PowerArg::Performance => Self::Performance,
            PowerArg::Watch => Self::BalancedWatch,
            PowerArg::Eco => Self::Eco,
            PowerArg::DeepEco => Self::DeepEco,
        }
    }
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum BleActionArg {
    Disconnect,
    Pairing,
    ClearBonds,
}

impl From<BleActionArg> for BleControlAction {
    fn from(v: BleActionArg) -> Self {
        match v {
            BleActionArg::Disconnect => Self::Disconnect,
            BleActionArg::Pairing => Self::EnterPairing60s,
            BleActionArg::ClearBonds => Self::ClearBonds,
        }
    }
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum DfuModeArg {
    Uf2,
    Serial,
    Ble,
}

impl From<DfuModeArg> for DfuMode {
    fn from(v: DfuModeArg) -> Self {
        match v {
            DfuModeArg::Uf2 => Self::UsbUf2,
            DfuModeArg::Serial => Self::UsbSerialDfu,
            DfuModeArg::Ble => Self::BleOtaDfu,
        }
    }
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum OtaModeArg {
    Usb,
    Ble,
    Uf2,
}

#[derive(Debug, Subcommand)]
enum Commands {
    /// Scan for USB serial ports and nearby BLE ezCORE / MeshCore devices
    Scan {
        /// BLE scan duration in seconds (0 skips BLE scanning)
        #[arg(long, default_value_t = 4)]
        ble_secs: u64,

        /// Emit machine-readable JSON output
        #[arg(long)]
        json: bool,
    },

    /// Connect to a tag, run handshake, and display node + ezCORE status
    Status {
        #[command(flatten)]
        link: LinkArgs,

        /// Emit machine-readable JSON output
        #[arg(long)]
        json: bool,
    },

    /// Broadcast a LoRa self-advertisement from the connected node
    Advert {
        /// Flood the advert across the entire mesh
        #[arg(long)]
        flood: bool,

        #[command(flatten)]
        link: LinkArgs,
    },

    /// Sync messages, send DMs/channel messages, or stream live incoming traffic
    Chat {
        #[command(flatten)]
        link: LinkArgs,

        /// Drain all queued offline messages from the node
        #[arg(long)]
        sync: bool,

        /// Send a direct text message: --to <12-hex-char-prefix> <message>
        #[arg(long, num_args = 2, value_names = ["HEX_PREFIX", "MSG"])]
        to: Option<Vec<String>>,

        /// Send a channel text message: --channel <idx> <message>
        #[arg(long, num_args = 2, value_names = ["IDX", "MSG"])]
        channel: Option<Vec<String>>,
    },

    /// Configure ezCORE power profile, LEDs, BLE actions, or advertised node name
    Config {
        #[command(flatten)]
        link: LinkArgs,

        /// Set ezCORE power profile
        #[arg(long, value_enum)]
        power: Option<PowerArg>,

        /// Enable or disable LEDs (true/false)
        #[arg(long)]
        led_enabled: Option<bool>,

        /// LED brightness percentage (0..=100)
        #[arg(long, value_parser = clap::value_parser!(u8).range(0..=100))]
        led_brightness: Option<u8>,

        /// Enable or disable unread message micro-blink (true/false)
        #[arg(long)]
        led_unread_blink: Option<bool>,

        /// Trigger a BLE control action
        #[arg(long, value_enum)]
        ble_action: Option<BleActionArg>,

        /// Update MeshCore advertised node name
        #[arg(long)]
        name: Option<String>,
    },

    /// Reboot the connected ezCORE tag into DFU bootloader mode
    Dfu {
        /// Target bootloader mode
        #[arg(value_enum)]
        mode: DfuModeArg,

        /// Bypass low-battery guard (dev only)
        #[arg(long)]
        force: bool,

        #[command(flatten)]
        link: LinkArgs,
    },

    /// Flash a firmware image (.zip DFU package or .uf2) over USB Serial DFU, BLE OTA, or UF2
    Ota {
        /// Path to Nordic DFU .zip package or .uf2 image
        path: PathBuf,

        /// Transfer mode (auto-detected from file extension / link if omitted)
        #[arg(long, value_enum)]
        mode: Option<OtaModeArg>,

        /// Bypass low-battery guard (dev only)
        #[arg(long)]
        force: bool,

        #[command(flatten)]
        link: LinkArgs,
    },

    /// Print protocol specification summary, GATT UUIDs, and reference binary frames
    Inspect,
}

#[tokio::main]
async fn main() -> ExitCode {
    let cli = Cli::parse();

    let default_filter = if cli.verbose { "debug" } else { "warn" };
    let env_filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new(default_filter));
    tracing_subscriber::fmt()
        .with_env_filter(env_filter)
        .with_writer(std::io::stderr)
        .init();

    let res = match cli.command {
        Commands::Scan { ble_secs, json } => cmd_scan(ble_secs, json).await,
        Commands::Status { link, json } => cmd_status(&link, json).await,
        Commands::Advert { flood, link } => cmd_advert(&link, flood).await,
        Commands::Chat {
            link,
            sync,
            to,
            channel,
        } => cmd_chat(&link, sync, to, channel).await,
        Commands::Config {
            link,
            power,
            led_enabled,
            led_brightness,
            led_unread_blink,
            ble_action,
            name,
        } => {
            cmd_config(
                &link,
                power,
                led_enabled,
                led_brightness,
                led_unread_blink,
                ble_action,
                name,
            )
            .await
        }
        Commands::Dfu { mode, force, link } => cmd_dfu(&link, mode.into(), force).await,
        Commands::Ota {
            path,
            mode,
            force,
            link,
        } => cmd_ota(&link, &path, mode, force).await,
        Commands::Inspect => {
            cmd_inspect();
            Ok(())
        }
    };

    match res {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("error: {err}");
            ExitCode::FAILURE
        }
    }
}

async fn connect_client(link: &LinkArgs) -> Result<(EzCoreClient, HandshakeResult), String> {
    let mux = Arc::new(TransportMux::new());

    if let Some(port) = &link.usb {
        let usb = UsbSerialTransport::open(port).map_err(|e| format!("open USB {port}: {e}"))?;
        mux.attach(Arc::new(usb)).await;
    }

    if let Some(ble_id) = &link.ble {
        let ble = BleNusTransport::connect(ble_id, Duration::from_secs(6))
            .await
            .map_err(|e| format!("connect BLE {ble_id}: {e}"))?;
        mux.attach(Arc::new(ble)).await;
    }

    if link.usb.is_none() && link.ble.is_none() {
        // Auto-discover: prefer ezCORE USB candidate first (USB > BLE priority).
        let usb_ports = scan_usb_devices();
        if let Some(port) = usb_ports.into_iter().find(|p| p.is_ezcore_candidate) {
            let usb = UsbSerialTransport::open(&port.port_name)
                .map_err(|e| format!("auto-open USB {}: {e}", port.port_name))?;
            mux.attach(Arc::new(usb)).await;
        } else {
            let ble_devs = scan_ble_devices(Duration::from_secs(4))
                .await
                .map_err(|e| format!("auto-scan BLE failed: {e}"))?;
            let dev = ble_devs.into_iter().find(|d| d.has_nus).ok_or_else(|| {
                "no ezCORE USB port or BLE NUS device found (pass --usb <port> or --ble <id>)"
                    .to_string()
            })?;
            let ble = BleNusTransport::connect(&dev.id, Duration::from_secs(5))
                .await
                .map_err(|e| format!("auto-connect BLE {}: {e}", dev.id))?;
            mux.attach(Arc::new(ble)).await;
        }
    }

    let client = EzCoreClient::new(mux);
    let handshake = client
        .handshake()
        .await
        .map_err(|e| format!("handshake failed: {e}"))?;
    Ok((client, handshake))
}

async fn cmd_scan(ble_secs: u64, as_json: bool) -> Result<(), String> {
    let usb_ports = scan_usb_devices();
    let (ble_devices, ble_err) = if ble_secs > 0 {
        match scan_ble_devices(Duration::from_secs(ble_secs)).await {
            Ok(list) => (list, None),
            Err(err) => (Vec::new(), Some(err.to_string())),
        }
    } else {
        (Vec::new(), None)
    };
    let uf2_volumes = find_uf2_mountpoints();

    if as_json {
        let payload = json!({
            "usb": usb_ports,
            "ble": ble_devices,
            "ble_error": ble_err,
            "uf2_volumes": uf2_volumes,
        });
        println!(
            "{}",
            serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?
        );
        return Ok(());
    }

    println!("=== USB Serial Ports ({}) ===", usb_ports.len());
    for p in &usb_ports {
        let tag = if p.is_ezcore_candidate {
            "[ezCORE]"
        } else {
            "        "
        };
        let vid_pid = match (p.vid, p.pid) {
            (Some(v), Some(pid)) => format!("{v:04X}:{pid:04X}"),
            _ => "----:----".to_string(),
        };
        println!(
            "  {tag} {:<18} {vid_pid}  {}",
            p.port_name,
            p.product.as_deref().unwrap_or("-")
        );
    }

    println!("\n=== BLE Devices ({}) ===", ble_devices.len());
    if let Some(err) = ble_err {
        println!("  (BLE scan unavailable: {err})");
    } else if ble_devices.is_empty() {
        println!("  (none discovered)");
    } else {
        for d in &ble_devices {
            let flags = match (d.has_nus, d.has_dfu) {
                (true, true) => "NUS+DFU",
                (true, false) => "NUS    ",
                (false, true) => "DFU    ",
                (false, false) => "NAME   ",
            };
            let rssi = d
                .rssi
                .map(|r| format!("{r} dBm"))
                .unwrap_or_else(|| "n/a".into());
            println!(
                "  [{flags}] {:<20} {:<18} {rssi:>8}  id={}",
                d.name.as_deref().unwrap_or("(unnamed)"),
                d.address,
                d.id
            );
        }
    }

    if !uf2_volumes.is_empty() {
        println!("\n=== Mounted UF2 Volumes ({}) ===", uf2_volumes.len());
        for v in &uf2_volumes {
            println!("  {}", v.display());
        }
    }
    Ok(())
}

async fn cmd_status(link: &LinkArgs, as_json: bool) -> Result<(), String> {
    let (client, hs) = connect_client(link).await?;
    let batt_storage = client.get_batt_and_storage().await.ok();
    let snapshot = client.snapshot().await;

    if as_json {
        let out = json!({
            "active_link": snapshot.active_link,
            "device_mode": hs.device_mode,
            "self_info": hs.self_info,
            "device_info": hs.device_info,
            "ez_status": hs.ez_status,
            "batt_and_storage": batt_storage,
        });
        println!(
            "{}",
            serde_json::to_string_pretty(&out).map_err(|e| e.to_string())?
        );
        return Ok(());
    }

    println!("Active link : {:?}", snapshot.active_link);
    println!("Node name   : {}", hs.self_info.node_name);
    println!("Public key  : {}", hex::encode(hs.self_info.pub_key));
    println!(
        "Radio       : {:.3} MHz | BW {} Hz | SF{} CR4/{} | {} dBm",
        f64::from(hs.self_info.freq_khz) / 1000.0,
        hs.self_info.bw_hz,
        hs.self_info.sf,
        hs.self_info.cr,
        hs.self_info.tx_power_dbm
    );

    match &hs.device_mode {
        DeviceMode::EzCore(caps) => {
            println!(
                "Firmware    : ezCORE v{}.{}.{} ({:?}, proto v{}, mask 0x{:08X})",
                caps.fw_major,
                caps.fw_minor,
                caps.fw_patch,
                caps.hw_rev,
                caps.proto_ver,
                caps.features_mask
            );
        }
        DeviceMode::StandardMeshCore => {
            println!("Firmware    : Standard MeshCore (compatibility mode)");
        }
    }

    if let Some(st) = &hs.ez_status {
        println!(
            "Battery     : {}% ({} mV) | vbus={} cdc={} charging={} dock_only={}",
            st.batt_pct,
            st.batt_mv,
            st.power_flags.vbus_present(),
            st.power_flags.usb_cdc_ready(),
            st.power_flags.charging(),
            st.power_flags.dock_charge_only()
        );
        println!(
            "Tag state   : transport={:?} | ble_state={} | unread={}",
            st.active_transport, st.ble_state, st.unread_count
        );
    } else if let Some(bs) = batt_storage {
        println!(
            "Battery     : {} mV | storage: {} / {} KB",
            bs.batt_mv, bs.used_kb, bs.total_kb
        );
    }

    Ok(())
}

async fn cmd_advert(link: &LinkArgs, flood: bool) -> Result<(), String> {
    let (client, hs) = connect_client(link).await?;
    client
        .send_self_advert(flood)
        .await
        .map_err(|e| format!("send advert failed: {e}"))?;
    println!(
        "Sent {} advert for '{}'",
        if flood { "flood" } else { "zero-hop" },
        hs.self_info.node_name
    );
    Ok(())
}

fn parse_pub_key_prefix(hex_str: &str) -> Result<[u8; PUB_KEY_PREFIX_SIZE], String> {
    let bytes = hex::decode(hex_str.trim())
        .map_err(|e| format!("invalid hex pub_key prefix '{hex_str}': {e}"))?;
    if bytes.len() < PUB_KEY_PREFIX_SIZE {
        return Err(format!(
            "pub_key prefix must be at least {PUB_KEY_PREFIX_SIZE} bytes (12 hex chars), got {}",
            bytes.len()
        ));
    }
    let mut prefix = [0u8; PUB_KEY_PREFIX_SIZE];
    prefix.copy_from_slice(&bytes[..PUB_KEY_PREFIX_SIZE]);
    Ok(prefix)
}

async fn cmd_chat(
    link: &LinkArgs,
    sync: bool,
    to: Option<Vec<String>>,
    channel: Option<Vec<String>>,
) -> Result<(), String> {
    let (client, hs) = connect_client(link).await?;
    let mut events = client.subscribe();
    let mut did_action = false;

    if sync {
        did_action = true;
        let msgs = client
            .sync_offline_messages()
            .await
            .map_err(|e| format!("sync offline messages failed: {e}"))?;
        if msgs.is_empty() {
            println!("No queued offline messages.");
        } else {
            for msg in msgs {
                match msg {
                    SyncedMessage::Contact(m) => {
                        println!(
                            "[DM {}] (ts={}) {}",
                            hex::encode(m.pub_key_prefix),
                            m.sender_timestamp,
                            m.text
                        );
                    }
                    SyncedMessage::Channel(m) => {
                        println!("[CH #{}] (ts={}) {}", m.channel_idx, m.timestamp, m.text);
                    }
                }
            }
        }
    }

    if let Some(args) = to {
        did_action = true;
        let prefix_hex = args.first().ok_or("missing --to hex prefix")?;
        let text = args.get(1).ok_or("missing --to message text")?;
        let prefix = parse_pub_key_prefix(prefix_hex)?;
        let ack = client
            .send_direct_message(prefix, text)
            .await
            .map_err(|e| format!("send DM failed: {e}"))?;
        println!(
            "Sent DM to {} (ack=0x{:08X}, flood={}, est_timeout={}ms)",
            hex::encode(prefix),
            ack.expected_ack,
            ack.is_flood,
            ack.est_timeout_ms
        );
    }

    if let Some(args) = channel {
        did_action = true;
        let ch_str = args.first().ok_or("missing --channel index")?;
        let text = args.get(1).ok_or("missing --channel message text")?;
        let ch_idx: u8 = ch_str
            .parse()
            .map_err(|e| format!("invalid channel index '{ch_str}': {e}"))?;
        client
            .send_channel_message(ch_idx, text)
            .await
            .map_err(|e| format!("send channel message failed: {e}"))?;
        println!("Sent message to channel #{ch_idx}");
    }

    if !did_action {
        println!(
            "Listening for live messages on '{}' (Ctrl+C to exit)...",
            hs.self_info.node_name
        );
        loop {
            match events.recv().await {
                Ok(ClientEvent::ContactMessage(m)) => {
                    println!("[DM {}] {}", hex::encode(m.pub_key_prefix), m.text);
                }
                Ok(ClientEvent::ChannelMessage(m)) => {
                    println!("[CH #{}] {}", m.channel_idx, m.text);
                }
                Ok(ClientEvent::DeliveryConfirmed(sc)) => {
                    println!(
                        "[ACK] 0x{:08X} confirmed in {} ms",
                        sc.ack_code, sc.round_trip_ms
                    );
                }
                Ok(ClientEvent::MessagesWaiting) => {
                    if let Ok(drained) = client.sync_offline_messages().await {
                        for msg in drained {
                            match msg {
                                SyncedMessage::Contact(m) => {
                                    println!("[DM {}] {}", hex::encode(m.pub_key_prefix), m.text);
                                }
                                SyncedMessage::Channel(m) => {
                                    println!("[CH #{}] {}", m.channel_idx, m.text);
                                }
                            }
                        }
                    }
                }
                Ok(ClientEvent::EzEvent(ev)) => {
                    println!("[EVENT] {ev:?}");
                }
                Ok(ClientEvent::LinkChanged(link)) => {
                    println!("[LINK] active link changed to {link:?}");
                }
                Ok(_) => {}
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {}
                Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
            }
        }
    }

    Ok(())
}

#[allow(clippy::too_many_arguments)]
async fn cmd_config(
    link: &LinkArgs,
    power: Option<PowerArg>,
    led_enabled: Option<bool>,
    led_brightness: Option<u8>,
    led_unread_blink: Option<bool>,
    ble_action: Option<BleActionArg>,
    name: Option<String>,
) -> Result<(), String> {
    if power.is_none()
        && led_enabled.is_none()
        && led_brightness.is_none()
        && led_unread_blink.is_none()
        && ble_action.is_none()
        && name.is_none()
    {
        return Err(
            "no configuration flags provided (try --power, --led-enabled, --led-brightness, --ble-action, or --name)".into(),
        );
    }

    let (client, _hs) = connect_client(link).await?;

    if let Some(p) = power {
        let profile: PowerProfile = p.into();
        client
            .set_power_profile(profile)
            .await
            .map_err(|e| format!("set power profile failed: {e}"))?;
        println!("Power profile set to {profile:?}");
    }

    if led_enabled.is_some() || led_brightness.is_some() || led_unread_blink.is_some() {
        let cfg = LedConfig {
            enabled: led_enabled.unwrap_or(true),
            brightness: led_brightness.unwrap_or(80),
            unread_blink: led_unread_blink.unwrap_or(true),
        };
        client
            .set_led_config(cfg)
            .await
            .map_err(|e| format!("set LED config failed: {e}"))?;
        println!(
            "LED config updated (enabled={}, brightness={}%, unread_blink={})",
            cfg.enabled, cfg.brightness, cfg.unread_blink
        );
    }

    if let Some(a) = ble_action {
        let action: BleControlAction = a.into();
        client
            .ble_control(action)
            .await
            .map_err(|e| format!("BLE control failed: {e}"))?;
        println!("BLE control action executed: {action:?}");
    }

    if let Some(n) = name {
        client
            .set_advert_name(&n)
            .await
            .map_err(|e| format!("set advert name failed: {e}"))?;
        println!("Advertised node name updated to '{n}'");
    }

    Ok(())
}

async fn cmd_dfu(link: &LinkArgs, mode: DfuMode, force: bool) -> Result<(), String> {
    let (client, _hs) = connect_client(link).await?;
    client
        .enter_dfu(mode, force)
        .await
        .map_err(|e| format!("enter DFU failed: {e}"))?;
    println!("Tag accepted EZ_ENTER_DFU({mode:?}); rebooting into bootloader...");
    Ok(())
}

async fn cmd_ota(
    link: &LinkArgs,
    path: &Path,
    mode_arg: Option<OtaModeArg>,
    force: bool,
) -> Result<(), String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();

    let mode = mode_arg.unwrap_or_else(|| {
        if ext == "uf2" {
            OtaModeArg::Uf2
        } else if link.usb.is_some() {
            OtaModeArg::Usb
        } else {
            OtaModeArg::Ble
        }
    });

    match mode {
        OtaModeArg::Uf2 => {
            if link.usb.is_some() || link.ble.is_some() {
                if let Ok((client, _)) = connect_client(link).await {
                    let _ = client.enter_dfu(DfuMode::UsbUf2, force).await;
                    println!("Triggered UF2 bootloader; waiting for volume mount...");
                    tokio::time::sleep(Duration::from_secs(3)).await;
                } else if let Some(port) = &link.usb {
                    let _ = touch_1200_baud(port);
                    tokio::time::sleep(Duration::from_secs(3)).await;
                }
            }
            let dest = copy_uf2_to_volume(path, None).map_err(|e| e.to_string())?;
            println!("Copied UF2 image to {}", dest.display());
            Ok(())
        }
        OtaModeArg::Usb => {
            let pkg = DfuPackage::from_zip_file(path).map_err(|e| e.to_string())?;
            let port_name = if let Some(p) = &link.usb {
                p.clone()
            } else {
                scan_usb_devices()
                    .into_iter()
                    .find(|p| p.is_ezcore_candidate)
                    .map(|p| p.port_name)
                    .ok_or("no USB port found for Serial DFU (pass --usb <port>)")?
            };

            // Try clean EZ_ENTER_DFU(UsbSerialDfu); fall back to 1200-baud touch if needed.
            let single_usb = LinkArgs {
                usb: Some(port_name.clone()),
                ble: None,
            };
            if let Ok((client, hs)) = connect_client(&single_usb).await {
                if let Some(st) = &hs.ez_status {
                    check_ota_preconditions(st, DfuMode::UsbSerialDfu, force)
                        .map_err(|e| e.to_string())?;
                }
                let _ = client.enter_dfu(DfuMode::UsbSerialDfu, force).await;
                drop(client);
                println!("Waiting for Serial DFU bootloader re-enumeration...");
                tokio::time::sleep(Duration::from_secs(2)).await;
            } else {
                let _ = touch_1200_baud(&port_name);
                tokio::time::sleep(Duration::from_secs(2)).await;
            }

            let (tx, rx) = mpsc::channel::<OtaProgress>(32);
            let printer = tokio::spawn(print_ota_progress(rx));
            let res = run_usb_serial_dfu(&port_name, &pkg, Some(tx))
                .await
                .map_err(|e| e.to_string());
            let _ = printer.await;
            res
        }
        OtaModeArg::Ble => {
            let pkg = DfuPackage::from_zip_file(path).map_err(|e| e.to_string())?;

            // If we can connect to the running app first, check battery and trigger BLE DFU cleanly.
            if (link.ble.is_some() || link.usb.is_some())
                && let Ok((client, hs)) = connect_client(link).await
            {
                if let Some(st) = &hs.ez_status {
                    check_ota_preconditions(st, DfuMode::BleOtaDfu, force)
                        .map_err(|e| e.to_string())?;
                }
                client
                    .enter_dfu(DfuMode::BleOtaDfu, force)
                    .await
                    .map_err(|e| format!("enter BLE DFU failed: {e}"))?;
                drop(client);
                println!("Tag rebooting into BLE DFU bootloader...");
                tokio::time::sleep(Duration::from_secs(2)).await;
            }

            let (tx, rx) = mpsc::channel::<OtaProgress>(32);
            let printer = tokio::spawn(print_ota_progress(rx));
            let res = run_ble_dfu(&pkg, None, Duration::from_secs(15), Some(tx))
                .await
                .map_err(|e| e.to_string());
            let _ = printer.await;
            res
        }
    }
}

async fn print_ota_progress(mut rx: mpsc::Receiver<OtaProgress>) {
    while let Some(p) = rx.recv().await {
        println!(
            "[{:>3}%] {:?}: {} ({}/{})",
            p.percent, p.stage, p.message, p.bytes_sent, p.total_bytes
        );
    }
}

fn cmd_inspect() {
    println!(
        "ezCORE Wire Protocol Reference (v{})",
        env!("CARGO_PKG_VERSION")
    );
    println!("----------------------------------------------------");
    println!("BLE GATT UUIDs:");
    println!("  NUS Service        : {NUS_SERVICE_UUID}");
    println!("  NUS RX (Host->Tag) : {NUS_RX_CHAR_UUID}");
    println!("  NUS TX (Tag->Host) : {NUS_TX_CHAR_UUID}");
    println!("  Battery Service    : {BATTERY_SERVICE_UUID}");
    println!("  Secure DFU (0xFE59): {NORDIC_DFU_SERVICE_UUID}");
    println!("  Legacy DFU (0x1530): {LEGACY_DFU_SERVICE_UUID}");
    println!();
    println!("Reference USB CDC Frames ('<' 0x3C Host->Tag, '>' 0x3E Tag->Host):");

    let samples: [(&str, Vec<u8>); 6] = [
        (
            "CMD_APP_START(\"ezCORE\")",
            MeshCoreCommand::AppStart {
                app_name: "ezCORE".into(),
            }
            .to_bytes(),
        ),
        ("EZ_GET_CAPS (0xE0)", EzCommand::GetCaps.to_bytes()),
        ("EZ_GET_STATUS (0xE1)", EzCommand::GetStatus.to_bytes()),
        (
            "EZ_SET_POWER_PROFILE(Watch)",
            EzCommand::SetPowerProfile(PowerProfile::BalancedWatch).to_bytes(),
        ),
        (
            "EZ_ENTER_DFU(BLE, safe)",
            EzCommand::EnterDfu {
                mode: DfuMode::BleOtaDfu,
                force_low_batt: false,
            }
            .to_bytes(),
        ),
        ("EZ_POWER_OFF (0xE7)", EzCommand::PowerOff.to_bytes()),
    ];

    for (label, payload) in samples {
        if let Ok(frame) = encode_usb_frame(FrameDirection::HostToTag, &payload) {
            println!(
                "  {label:<28} BLE={}  USB={}",
                hex::encode(&payload),
                hex::encode(&frame)
            );
        }
    }
    println!();
    println!("OTA Battery Guard : >= {MIN_OTA_BATTERY_PCT}% (or VBUS/charging)");
    println!("Wire Vectors      : protocol/test_vectors.json");
    println!("Specifications    : docs/specs/00-architecture.md .. 04-ota-and-firmware.md");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_all_cli_subcommands() {
        let scan = Cli::try_parse_from(["ezcore", "scan", "--ble-secs", "2", "--json"])
            .expect("parse scan");
        assert!(matches!(
            scan.command,
            Commands::Scan {
                ble_secs: 2,
                json: true
            }
        ));

        let status = Cli::try_parse_from(["ezcore", "status", "--usb", "/dev/ttyACM0", "--json"])
            .expect("parse status");
        assert!(matches!(
            status.command,
            Commands::Status { json: true, .. }
        ));

        let advert = Cli::try_parse_from(["ezcore", "advert", "--flood"]).expect("parse advert");
        assert!(matches!(
            advert.command,
            Commands::Advert { flood: true, .. }
        ));

        let chat = Cli::try_parse_from([
            "ezcore",
            "chat",
            "--sync",
            "--to",
            "aabbccddeeff",
            "hello",
            "--channel",
            "0",
            "ping",
        ])
        .expect("parse chat");
        assert!(matches!(
            chat.command,
            Commands::Chat {
                sync: true,
                to: Some(_),
                channel: Some(_),
                ..
            }
        ));

        let cfg = Cli::try_parse_from([
            "ezcore",
            "config",
            "--power",
            "eco",
            "--led-enabled",
            "true",
            "--led-brightness",
            "75",
            "--ble-action",
            "pairing",
        ])
        .expect("parse config");
        assert!(matches!(
            cfg.command,
            Commands::Config {
                power: Some(PowerArg::Eco),
                led_enabled: Some(true),
                led_brightness: Some(75),
                ble_action: Some(BleActionArg::Pairing),
                ..
            }
        ));

        let dfu = Cli::try_parse_from(["ezcore", "dfu", "ble", "--force"]).expect("parse dfu");
        assert!(matches!(
            dfu.command,
            Commands::Dfu {
                mode: DfuModeArg::Ble,
                force: true,
                ..
            }
        ));

        let ota = Cli::try_parse_from(["ezcore", "ota", "fw_dfu.zip", "--mode", "usb"])
            .expect("parse ota");
        assert!(matches!(
            ota.command,
            Commands::Ota {
                mode: Some(OtaModeArg::Usb),
                ..
            }
        ));

        let inspect = Cli::try_parse_from(["ezcore", "inspect"]).expect("parse inspect");
        assert!(matches!(inspect.command, Commands::Inspect));
    }

    #[test]
    fn parses_hex_pub_key_prefix() {
        let p = parse_pub_key_prefix("aabbccddeeff").expect("valid prefix");
        assert_eq!(p, [0xAA, 0xBB, 0xCC, 0xDD, 0xEE, 0xFF]);
        assert!(parse_pub_key_prefix("aabb").is_err());
        assert!(parse_pub_key_prefix("zzzzzzzzzzzz").is_err());
    }
}
