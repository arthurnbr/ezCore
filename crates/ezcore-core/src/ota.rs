//! Production OTA DFU engine for ezCORE (USB Serial DFU, BLE Secure & Legacy DFU, UF2).
//!
//! See `docs/specs/04-ota-and-firmware.md`.

use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};

use ezcore_proto::{DfuMode, EzStatus};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use zip::ZipArchive;

#[cfg(feature = "usb")]
use std::io::Write as _;
#[cfg(any(feature = "usb", feature = "ble"))]
use std::time::Duration;
#[cfg(any(feature = "usb", feature = "ble"))]
use tokio::sync::mpsc;
#[cfg(any(feature = "usb", feature = "ble"))]
use tracing::{debug, info};

/// Minimum battery percentage required before starting a BLE OTA update (unless charging).
pub const MIN_OTA_BATTERY_PCT: u8 = 25;

/// Default page size for Nordic Serial / Secure DFU firmware objects (4 KiB flash page).
pub const DFU_DEFAULT_PAGE_SIZE: usize = 4096;

/// Known UF2 USB Mass Storage volume labels for Seeed XIAO & ezCORE bootloaders.
pub const UF2_VOLUME_NAMES: &[&str] = &["EZCORE-BOOT", "XIAO-SENSE", "XIAO-BOOT", "NRF52BOOT"];

/// SLIP framing bytes (RFC 1055 / Nordic Serial DFU).
pub const SLIP_END: u8 = 0xC0;
pub const SLIP_ESC: u8 = 0xDB;
pub const SLIP_ESC_END: u8 = 0xDC;
pub const SLIP_ESC_ESC: u8 = 0xDD;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum OtaError {
    #[error("battery too low for OTA ({current_pct}% < {MIN_OTA_BATTERY_PCT}%)")]
    BatteryTooLow { current_pct: u8 },
    #[error("firmware image is empty")]
    EmptyImage,
    #[error("invalid DFU package: {0}")]
    InvalidPackage(String),
    #[error("invalid SLIP frame: {0}")]
    SlipError(String),
    #[error("DFU protocol error (opcode 0x{opcode:02X}, status 0x{status:02X}): {message}")]
    ProtocolError {
        opcode: u8,
        status: u8,
        message: String,
    },
    #[error("CRC32 mismatch (expected 0x{expected:08X}, got 0x{actual:08X})")]
    CrcMismatch { expected: u32, actual: u32 },
    #[error("offset mismatch (expected {expected}, got {actual})")]
    OffsetMismatch { expected: u32, actual: u32 },
    #[error("bootloader not found: {0}")]
    BootloaderNotFound(String),
    #[error("UF2 volume not found (expected one of EZCORE-BOOT / XIAO-SENSE / XIAO-BOOT)")]
    Uf2VolumeNotFound,
    #[error("OTA timeout: {0}")]
    Timeout(String),
    #[error("OTA i/o error: {0}")]
    Io(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum OtaStage {
    Preflight,
    EnteringDfu,
    ScanningBootloader,
    TransferringInit,
    TransferringFirmware,
    Validating,
    Completed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OtaPlan {
    pub mode: DfuMode,
    pub total_bytes: usize,
    pub chunk_size: usize,
    pub total_chunks: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OtaProgress {
    pub stage: OtaStage,
    pub bytes_sent: usize,
    pub total_bytes: usize,
    pub percent: u8,
    pub message: String,
}

impl OtaProgress {
    pub fn new(
        stage: OtaStage,
        bytes_sent: usize,
        total_bytes: usize,
        message: impl Into<String>,
    ) -> Self {
        let percent = bytes_sent
            .min(total_bytes)
            .saturating_mul(100)
            .checked_div(total_bytes)
            .map_or(if stage == OtaStage::Completed { 100 } else { 0 }, |p| {
                p as u8
            });
        Self {
            stage,
            bytes_sent,
            total_bytes,
            percent,
            message: message.into(),
        }
    }
}

/// Parsed Nordic DFU `.zip` package (`manifest.json` + `.dat` init packet + `.bin` image).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DfuPackage {
    pub init_packet: Vec<u8>,
    pub firmware_image: Vec<u8>,
    pub init_crc32: u32,
    pub firmware_crc32: u32,
    pub dat_file: String,
    pub bin_file: String,
}

#[derive(Debug, Deserialize)]
struct NordicManifestRoot {
    manifest: NordicManifestBody,
}

#[derive(Debug, Deserialize)]
struct NordicManifestBody {
    application: Option<NordicManifestEntry>,
    bootloader: Option<NordicManifestEntry>,
    softdevice_bootloader: Option<NordicManifestEntry>,
}

#[derive(Debug, Deserialize)]
struct NordicManifestEntry {
    bin_file: String,
    dat_file: String,
}

impl DfuPackage {
    /// Load and validate a Nordic DFU `.zip` archive from disk.
    pub fn from_zip_file(path: &Path) -> Result<Self, OtaError> {
        let bytes = std::fs::read(path)
            .map_err(|e| OtaError::Io(format!("read DFU zip {}: {e}", path.display())))?;
        Self::from_zip_bytes(&bytes)
    }

    /// Load and validate a Nordic DFU `.zip` archive from an in-memory buffer.
    pub fn from_zip_bytes(bytes: &[u8]) -> Result<Self, OtaError> {
        let mut archive = ZipArchive::new(Cursor::new(bytes))
            .map_err(|e| OtaError::InvalidPackage(format!("invalid zip archive: {e}")))?;

        let manifest_str = read_zip_text(&mut archive, "manifest.json")?;
        let parsed: NordicManifestRoot = serde_json::from_str(&manifest_str)
            .map_err(|e| OtaError::InvalidPackage(format!("invalid manifest.json: {e}")))?;

        let entry = parsed
            .manifest
            .application
            .or(parsed.manifest.softdevice_bootloader)
            .or(parsed.manifest.bootloader)
            .ok_or_else(|| {
                OtaError::InvalidPackage(
                    "manifest.json contains no application/bootloader entry".into(),
                )
            })?;

        let init_packet = read_zip_bytes(&mut archive, &entry.dat_file)?;
        let firmware_image = read_zip_bytes(&mut archive, &entry.bin_file)?;

        if init_packet.is_empty() {
            return Err(OtaError::InvalidPackage(format!(
                "init packet '{}' is empty",
                entry.dat_file
            )));
        }
        if firmware_image.is_empty() {
            return Err(OtaError::EmptyImage);
        }

        let init_crc32 = crc32fast::hash(&init_packet);
        let firmware_crc32 = crc32fast::hash(&firmware_image);

        Ok(Self {
            init_packet,
            firmware_image,
            init_crc32,
            firmware_crc32,
            dat_file: entry.dat_file,
            bin_file: entry.bin_file,
        })
    }
}

fn read_zip_bytes(
    archive: &mut ZipArchive<Cursor<&[u8]>>,
    name: &str,
) -> Result<Vec<u8>, OtaError> {
    let mut entry = archive
        .by_name(name)
        .map_err(|e| OtaError::InvalidPackage(format!("missing '{name}' in zip: {e}")))?;
    let mut buf = Vec::with_capacity(entry.size() as usize);
    entry
        .read_to_end(&mut buf)
        .map_err(|e| OtaError::InvalidPackage(format!("read '{name}' from zip: {e}")))?;
    Ok(buf)
}

fn read_zip_text(archive: &mut ZipArchive<Cursor<&[u8]>>, name: &str) -> Result<String, OtaError> {
    let bytes = read_zip_bytes(archive, name)?;
    String::from_utf8(bytes)
        .map_err(|e| OtaError::InvalidPackage(format!("'{name}' is not valid UTF-8: {e}")))
}

/// Release manifest emitted by `firmware/scripts/post_build_ota.py` (`firmware/dist/manifest.json`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReleaseManifest {
    pub version: String,
    #[serde(default)]
    pub board: Option<String>,
    #[serde(default)]
    pub hw_rev: Option<String>,
    #[serde(default)]
    pub uf2_file: Option<String>,
    #[serde(default)]
    pub dfu_zip: Option<String>,
    #[serde(default)]
    pub hex_file: Option<String>,
    #[serde(default)]
    pub sha256: Option<String>,
    #[serde(default)]
    pub size_bytes: Option<u64>,
    #[serde(default)]
    pub notes: Option<String>,
}

impl ReleaseManifest {
    pub fn from_json_str(json: &str) -> Result<Self, OtaError> {
        serde_json::from_str(json)
            .map_err(|e| OtaError::InvalidPackage(format!("invalid release manifest: {e}")))
    }

    pub fn from_file(path: &Path) -> Result<Self, OtaError> {
        let raw = std::fs::read_to_string(path)
            .map_err(|e| OtaError::Io(format!("read release manifest {}: {e}", path.display())))?;
        Self::from_json_str(&raw)
    }
}

/// Validate battery safety preconditions before entering DFU mode.
pub fn check_ota_preconditions(
    status: &EzStatus,
    mode: DfuMode,
    force_low_batt: bool,
) -> Result<(), OtaError> {
    let on_usb_power = status.power_flags.vbus_present() || status.power_flags.charging();
    if mode == DfuMode::BleOtaDfu
        && !force_low_batt
        && !on_usb_power
        && status.batt_pct < MIN_OTA_BATTERY_PCT
    {
        return Err(OtaError::BatteryTooLow {
            current_pct: status.batt_pct,
        });
    }
    Ok(())
}

/// Build a chunked transfer plan for a firmware binary.
pub fn plan_ota_transfer(mode: DfuMode, image_len: usize) -> Result<OtaPlan, OtaError> {
    if image_len == 0 {
        return Err(OtaError::EmptyImage);
    }
    let chunk_size = match mode {
        DfuMode::BleOtaDfu => 20, // Safe default before MTU negotiation; scales up to 244B with MTU 247
        DfuMode::UsbSerialDfu | DfuMode::UsbUf2 => 512,
    };
    let total_chunks = image_len.div_ceil(chunk_size);
    Ok(OtaPlan {
        mode,
        total_bytes: image_len,
        chunk_size,
        total_chunks,
    })
}

// ---------------------------------------------------------------------------
// SLIP Framing (Nordic Serial DFU)
// ---------------------------------------------------------------------------

/// Encode a payload as a SLIP packet terminated with `0xC0`.
pub fn slip_encode(payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(payload.len() + 8);
    for &b in payload {
        match b {
            SLIP_END => {
                out.push(SLIP_ESC);
                out.push(SLIP_ESC_END);
            }
            SLIP_ESC => {
                out.push(SLIP_ESC);
                out.push(SLIP_ESC_ESC);
            }
            other => out.push(other),
        }
    }
    out.push(SLIP_END);
    out
}

/// Decode a single SLIP-encoded frame (with or without trailing `0xC0`).
pub fn slip_decode(frame: &[u8]) -> Result<Vec<u8>, OtaError> {
    let mut out = Vec::with_capacity(frame.len());
    let mut escaped = false;
    for &b in frame {
        if escaped {
            match b {
                SLIP_ESC_END => out.push(SLIP_END),
                SLIP_ESC_ESC => out.push(SLIP_ESC),
                other => {
                    return Err(OtaError::SlipError(format!(
                        "invalid SLIP escape byte 0x{other:02X}"
                    )));
                }
            }
            escaped = false;
        } else if b == SLIP_ESC {
            escaped = true;
        } else if b == SLIP_END {
            if !out.is_empty() {
                break;
            }
        } else {
            out.push(b);
        }
    }
    if escaped {
        return Err(OtaError::SlipError("dangling SLIP escape byte".into()));
    }
    Ok(out)
}

/// Streaming SLIP packet decoder for serial byte streams.
#[derive(Debug, Default)]
pub struct SlipDecoder {
    buf: Vec<u8>,
}

impl SlipDecoder {
    pub fn new() -> Self {
        Self { buf: Vec::new() }
    }

    pub fn push(&mut self, data: &[u8]) {
        self.buf.extend_from_slice(data);
    }

    pub fn next_packet(&mut self) -> Result<Option<Vec<u8>>, OtaError> {
        loop {
            let Some(end_pos) = self.buf.iter().position(|&b| b == SLIP_END) else {
                return Ok(None);
            };
            let raw: Vec<u8> = self.buf.drain(..=end_pos).collect();
            let body = &raw[..raw.len() - 1];
            if body.is_empty() {
                // Leading/empty END delimiter; skip and continue.
                continue;
            }
            return Ok(Some(slip_decode(body)?));
        }
    }
}

// ---------------------------------------------------------------------------
// Nordic Secure & Serial DFU Protocol Framing
// ---------------------------------------------------------------------------

pub mod dfu_secure {
    use super::OtaError;

    pub const OP_CREATE: u8 = 0x01;
    pub const OP_SET_PRN: u8 = 0x02;
    pub const OP_CALC_CHECKSUM: u8 = 0x03;
    pub const OP_EXECUTE: u8 = 0x04;
    pub const OP_SELECT: u8 = 0x06;
    pub const OP_MTU_GET: u8 = 0x07;
    pub const OP_WRITE: u8 = 0x08;
    pub const OP_PING: u8 = 0x09;
    pub const OP_RESPONSE: u8 = 0x60;

    pub const OBJ_COMMAND: u8 = 0x01;
    pub const OBJ_DATA: u8 = 0x02;

    pub const RESP_SUCCESS: u8 = 0x01;

    pub fn pkt_ping(id: u8) -> Vec<u8> {
        vec![OP_PING, id]
    }

    pub fn pkt_set_prn(prn: u16) -> Vec<u8> {
        let b = prn.to_le_bytes();
        vec![OP_SET_PRN, b[0], b[1]]
    }

    pub fn pkt_select(obj_type: u8) -> Vec<u8> {
        vec![OP_SELECT, obj_type]
    }

    pub fn pkt_create(obj_type: u8, size: u32) -> Vec<u8> {
        let mut out = Vec::with_capacity(6);
        out.push(OP_CREATE);
        out.push(obj_type);
        out.extend_from_slice(&size.to_le_bytes());
        out
    }

    pub fn pkt_write_serial(chunk: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(1 + chunk.len());
        out.push(OP_WRITE);
        out.extend_from_slice(chunk);
        out
    }

    pub fn pkt_calc_checksum() -> Vec<u8> {
        vec![OP_CALC_CHECKSUM]
    }

    pub fn pkt_execute() -> Vec<u8> {
        vec![OP_EXECUTE]
    }

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub struct SelectResponse {
        pub max_size: u32,
        pub offset: u32,
        pub crc32: u32,
    }

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub struct ChecksumResponse {
        pub offset: u32,
        pub crc32: u32,
    }

    /// Validate a Nordic Secure/Serial DFU response envelope `[0x60, req_op, status, ...]`
    /// and return the trailing response payload bytes.
    pub fn parse_response(resp: &[u8], expected_op: u8) -> Result<&[u8], OtaError> {
        if resp.len() < 3 || resp[0] != OP_RESPONSE {
            return Err(OtaError::ProtocolError {
                opcode: expected_op,
                status: 0,
                message: format!("malformed DFU response: {resp:02X?}"),
            });
        }
        if resp[1] != expected_op {
            return Err(OtaError::ProtocolError {
                opcode: resp[1],
                status: resp[2],
                message: format!(
                    "unexpected response opcode 0x{:02X} (expected 0x{expected_op:02X})",
                    resp[1]
                ),
            });
        }
        if resp[2] != RESP_SUCCESS {
            return Err(OtaError::ProtocolError {
                opcode: expected_op,
                status: resp[2],
                message: format!(
                    "DFU command 0x{expected_op:02X} failed with 0x{:02X}",
                    resp[2]
                ),
            });
        }
        Ok(&resp[3..])
    }

    pub fn parse_select_response(resp: &[u8]) -> Result<SelectResponse, OtaError> {
        let body = parse_response(resp, OP_SELECT)?;
        if body.len() < 12 {
            return Err(OtaError::ProtocolError {
                opcode: OP_SELECT,
                status: 0,
                message: "truncated SelectObject response".into(),
            });
        }
        Ok(SelectResponse {
            max_size: u32::from_le_bytes([body[0], body[1], body[2], body[3]]),
            offset: u32::from_le_bytes([body[4], body[5], body[6], body[7]]),
            crc32: u32::from_le_bytes([body[8], body[9], body[10], body[11]]),
        })
    }

    pub fn parse_checksum_response(resp: &[u8]) -> Result<ChecksumResponse, OtaError> {
        let body = parse_response(resp, OP_CALC_CHECKSUM)?;
        if body.len() < 8 {
            return Err(OtaError::ProtocolError {
                opcode: OP_CALC_CHECKSUM,
                status: 0,
                message: "truncated CalcChecksum response".into(),
            });
        }
        Ok(ChecksumResponse {
            offset: u32::from_le_bytes([body[0], body[1], body[2], body[3]]),
            crc32: u32::from_le_bytes([body[4], body[5], body[6], body[7]]),
        })
    }
}

// ---------------------------------------------------------------------------
// Adafruit / Nordic Legacy BLE DFU Protocol Framing (`0x1530`)
// ---------------------------------------------------------------------------

pub mod dfu_legacy {
    use super::OtaError;

    pub const OP_START_DFU: u8 = 0x01;
    pub const OP_INIT_PARAMS: u8 = 0x02;
    pub const OP_RECV_FIRMWARE: u8 = 0x03;
    pub const OP_VALIDATE: u8 = 0x04;
    pub const OP_ACTIVATE_RESET: u8 = 0x05;
    pub const OP_SYSTEM_RESET: u8 = 0x06;
    pub const OP_PRN_REQ: u8 = 0x08;
    pub const OP_RESPONSE: u8 = 0x10;
    pub const OP_PRN_NOTIF: u8 = 0x11;

    pub const IMAGE_APPLICATION: u8 = 0x04;
    pub const RESP_SUCCESS: u8 = 0x01;

    pub fn pkt_start_application() -> Vec<u8> {
        vec![OP_START_DFU, IMAGE_APPLICATION]
    }

    /// 12-byte image size packet sent on Legacy DFU Packet char: `[sd_len, bl_len, app_len]`.
    pub fn pkt_image_sizes(sd_len: u32, bl_len: u32, app_len: u32) -> [u8; 12] {
        let mut out = [0u8; 12];
        out[0..4].copy_from_slice(&sd_len.to_le_bytes());
        out[4..8].copy_from_slice(&bl_len.to_le_bytes());
        out[8..12].copy_from_slice(&app_len.to_le_bytes());
        out
    }

    pub fn pkt_init_start() -> Vec<u8> {
        vec![OP_INIT_PARAMS, 0x00]
    }

    pub fn pkt_init_complete() -> Vec<u8> {
        vec![OP_INIT_PARAMS, 0x01]
    }

    pub fn pkt_set_prn(prn: u16) -> Vec<u8> {
        let b = prn.to_le_bytes();
        vec![OP_PRN_REQ, b[0], b[1]]
    }

    pub fn pkt_recv_firmware() -> Vec<u8> {
        vec![OP_RECV_FIRMWARE]
    }

    pub fn pkt_validate() -> Vec<u8> {
        vec![OP_VALIDATE]
    }

    pub fn pkt_activate_and_reset() -> Vec<u8> {
        vec![OP_ACTIVATE_RESET]
    }

    pub fn pkt_system_reset() -> Vec<u8> {
        vec![OP_SYSTEM_RESET]
    }

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum LegacyNotification {
        Response { req_op: u8, status: u8 },
        PacketReceipt { bytes_received: u32 },
    }

    pub fn parse_notification(data: &[u8]) -> Result<LegacyNotification, OtaError> {
        if data.len() >= 3 && data[0] == OP_RESPONSE {
            return Ok(LegacyNotification::Response {
                req_op: data[1],
                status: data[2],
            });
        }
        if data.len() >= 5 && data[0] == OP_PRN_NOTIF {
            let bytes = u32::from_le_bytes([data[1], data[2], data[3], data[4]]);
            return Ok(LegacyNotification::PacketReceipt {
                bytes_received: bytes,
            });
        }
        Err(OtaError::ProtocolError {
            opcode: data.first().copied().unwrap_or(0),
            status: 0,
            message: format!("unrecognized Legacy DFU notification: {data:02X?}"),
        })
    }
}

// ---------------------------------------------------------------------------
// USB Serial DFU Runner (`feature = "usb"`)
// ---------------------------------------------------------------------------

#[cfg(feature = "usb")]
fn emit_progress_blocking(tx: &Option<mpsc::Sender<OtaProgress>>, progress: OtaProgress) {
    if let Some(sender) = tx {
        let _ = sender.blocking_send(progress);
    }
}

#[cfg(feature = "usb")]
fn serial_dfu_exchange(
    port: &mut Box<dyn serialport::SerialPort>,
    decoder: &mut SlipDecoder,
    packet: &[u8],
    timeout: Duration,
) -> Result<Vec<u8>, OtaError> {
    let encoded = slip_encode(packet);
    port.write_all(&encoded)
        .and_then(|()| port.flush())
        .map_err(|e| OtaError::Io(format!("serial DFU write: {e}")))?;

    let deadline = std::time::Instant::now() + timeout;
    let mut buf = [0u8; 256];

    while std::time::Instant::now() < deadline {
        if let Some(pkt) = decoder.next_packet()? {
            return Ok(pkt);
        }
        match port.read(&mut buf) {
            Ok(0) => continue,
            Ok(n) => {
                decoder.push(&buf[..n]);
                if let Some(pkt) = decoder.next_packet()? {
                    return Ok(pkt);
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::TimedOut => continue,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(OtaError::Io(format!("serial DFU read: {e}"))),
        }
    }

    Err(OtaError::Timeout("waiting for Serial DFU response".into()))
}

/// Flash a [`DfuPackage`] over USB Serial DFU using Nordic SLIP framing.
#[cfg(feature = "usb")]
pub async fn run_usb_serial_dfu(
    port_name: &str,
    package: &DfuPackage,
    progress_tx: Option<mpsc::Sender<OtaProgress>>,
) -> Result<(), OtaError> {
    let port_name = port_name.to_string();
    let pkg = package.clone();

    tokio::task::spawn_blocking(move || run_usb_serial_dfu_blocking(&port_name, &pkg, progress_tx))
        .await
        .map_err(|e| OtaError::Io(format!("USB Serial DFU task join error: {e}")))?
}

#[cfg(feature = "usb")]
fn run_usb_serial_dfu_blocking(
    port_name: &str,
    pkg: &DfuPackage,
    progress_tx: Option<mpsc::Sender<OtaProgress>>,
) -> Result<(), OtaError> {
    let total_bytes = pkg.firmware_image.len();
    emit_progress_blocking(
        &progress_tx,
        OtaProgress::new(
            OtaStage::Preflight,
            0,
            total_bytes,
            format!("Opening Serial DFU port {port_name}"),
        ),
    );

    let mut port = serialport::new(port_name, 115_200)
        .timeout(Duration::from_millis(100))
        .open()
        .map_err(|e| OtaError::Io(format!("open Serial DFU port {port_name}: {e}")))?;
    let _ = port.write_data_terminal_ready(true);

    let mut decoder = SlipDecoder::new();

    // 1. Ping bootloader (up to 3 attempts)
    let mut ping_ok = false;
    for attempt in 1u8..=3 {
        if let Ok(resp) = serial_dfu_exchange(
            &mut port,
            &mut decoder,
            &dfu_secure::pkt_ping(attempt),
            Duration::from_secs(2),
        ) && let Ok(body) = dfu_secure::parse_response(&resp, dfu_secure::OP_PING)
            && body.first().copied() == Some(attempt)
        {
            ping_ok = true;
            break;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    if !ping_ok {
        return Err(OtaError::BootloaderNotFound(format!(
            "no Nordic Serial DFU ping reply on {port_name}"
        )));
    }
    debug!(port = port_name, "Serial DFU ping acknowledged");

    // 2. Set PRN = 0 (we verify CRC explicitly at each object boundary)
    let prn_resp = serial_dfu_exchange(
        &mut port,
        &mut decoder,
        &dfu_secure::pkt_set_prn(0),
        Duration::from_secs(2),
    )?;
    dfu_secure::parse_response(&prn_resp, dfu_secure::OP_SET_PRN)?;

    // 3. Transfer Init Packet (.dat)
    emit_progress_blocking(
        &progress_tx,
        OtaProgress::new(
            OtaStage::TransferringInit,
            0,
            total_bytes,
            format!("Sending init packet ({} bytes)", pkg.init_packet.len()),
        ),
    );

    let sel_init = serial_dfu_exchange(
        &mut port,
        &mut decoder,
        &dfu_secure::pkt_select(dfu_secure::OBJ_COMMAND),
        Duration::from_secs(2),
    )?;
    let _init_info = dfu_secure::parse_select_response(&sel_init)?;

    let create_init = serial_dfu_exchange(
        &mut port,
        &mut decoder,
        &dfu_secure::pkt_create(dfu_secure::OBJ_COMMAND, pkg.init_packet.len() as u32),
        Duration::from_secs(3),
    )?;
    dfu_secure::parse_response(&create_init, dfu_secure::OP_CREATE)?;

    for chunk in pkg.init_packet.chunks(64) {
        let encoded = slip_encode(&dfu_secure::pkt_write_serial(chunk));
        port.write_all(&encoded)
            .map_err(|e| OtaError::Io(format!("write init chunk: {e}")))?;
    }
    port.flush()
        .map_err(|e| OtaError::Io(format!("flush init packet: {e}")))?;

    let crc_init_resp = serial_dfu_exchange(
        &mut port,
        &mut decoder,
        &dfu_secure::pkt_calc_checksum(),
        Duration::from_secs(3),
    )?;
    let crc_init = dfu_secure::parse_checksum_response(&crc_init_resp)?;
    if crc_init.offset != pkg.init_packet.len() as u32 {
        return Err(OtaError::OffsetMismatch {
            expected: pkg.init_packet.len() as u32,
            actual: crc_init.offset,
        });
    }
    if crc_init.crc32 != pkg.init_crc32 {
        return Err(OtaError::CrcMismatch {
            expected: pkg.init_crc32,
            actual: crc_init.crc32,
        });
    }

    let exec_init = serial_dfu_exchange(
        &mut port,
        &mut decoder,
        &dfu_secure::pkt_execute(),
        Duration::from_secs(4),
    )?;
    dfu_secure::parse_response(&exec_init, dfu_secure::OP_EXECUTE)?;

    // 4. Transfer Firmware Object (.bin) in 4096-byte pages
    let sel_data = serial_dfu_exchange(
        &mut port,
        &mut decoder,
        &dfu_secure::pkt_select(dfu_secure::OBJ_DATA),
        Duration::from_secs(2),
    )?;
    let data_info = dfu_secure::parse_select_response(&sel_data)?;
    let page_size = (data_info.max_size as usize).clamp(256, DFU_DEFAULT_PAGE_SIZE);

    let mut hasher = crc32fast::Hasher::new();
    let mut bytes_sent = 0usize;

    for page in pkg.firmware_image.chunks(page_size) {
        let create_resp = serial_dfu_exchange(
            &mut port,
            &mut decoder,
            &dfu_secure::pkt_create(dfu_secure::OBJ_DATA, page.len() as u32),
            Duration::from_secs(5),
        )?;
        dfu_secure::parse_response(&create_resp, dfu_secure::OP_CREATE)?;

        for chunk in page.chunks(64) {
            let encoded = slip_encode(&dfu_secure::pkt_write_serial(chunk));
            port.write_all(&encoded)
                .map_err(|e| OtaError::Io(format!("write firmware chunk: {e}")))?;
        }
        port.flush()
            .map_err(|e| OtaError::Io(format!("flush firmware page: {e}")))?;

        hasher.update(page);
        bytes_sent += page.len();
        let expected_crc = hasher.clone().finalize();

        let crc_resp = serial_dfu_exchange(
            &mut port,
            &mut decoder,
            &dfu_secure::pkt_calc_checksum(),
            Duration::from_secs(5),
        )?;
        let crc = dfu_secure::parse_checksum_response(&crc_resp)?;
        if crc.offset != bytes_sent as u32 {
            return Err(OtaError::OffsetMismatch {
                expected: bytes_sent as u32,
                actual: crc.offset,
            });
        }
        if crc.crc32 != expected_crc {
            return Err(OtaError::CrcMismatch {
                expected: expected_crc,
                actual: crc.crc32,
            });
        }

        let exec_resp = serial_dfu_exchange(
            &mut port,
            &mut decoder,
            &dfu_secure::pkt_execute(),
            Duration::from_secs(10),
        )?;
        dfu_secure::parse_response(&exec_resp, dfu_secure::OP_EXECUTE)?;

        emit_progress_blocking(
            &progress_tx,
            OtaProgress::new(
                OtaStage::TransferringFirmware,
                bytes_sent,
                total_bytes,
                format!("Flashed {bytes_sent} / {total_bytes} bytes"),
            ),
        );
    }

    emit_progress_blocking(
        &progress_tx,
        OtaProgress::new(
            OtaStage::Validating,
            total_bytes,
            total_bytes,
            "Firmware verified; bootloader activating image",
        ),
    );

    info!(
        port = port_name,
        bytes = total_bytes,
        "USB Serial DFU completed"
    );

    emit_progress_blocking(
        &progress_tx,
        OtaProgress::new(
            OtaStage::Completed,
            total_bytes,
            total_bytes,
            "USB Serial DFU update completed",
        ),
    );
    Ok(())
}

// ---------------------------------------------------------------------------
// BLE OTA DFU Runner (`feature = "ble"`) — Secure DFU (0xFE59) + Legacy DFU (0x1530)
// ---------------------------------------------------------------------------

#[cfg(feature = "ble")]
async fn emit_progress_async(tx: &Option<mpsc::Sender<OtaProgress>>, progress: OtaProgress) {
    if let Some(sender) = tx {
        let _ = sender.send(progress).await;
    }
}

/// Scan for an ezCORE / Adafruit DFU bootloader over BLE and flash a [`DfuPackage`].
///
/// Automatically supports both Nordic Secure DFU (`0xFE59`) and Adafruit Legacy DFU (`0x1530`).
#[cfg(feature = "ble")]
pub async fn run_ble_dfu(
    package: &DfuPackage,
    target_hint: Option<&str>,
    scan_timeout: Duration,
    progress_tx: Option<mpsc::Sender<OtaProgress>>,
) -> Result<(), OtaError> {
    use btleplug::api::{Central, Peripheral as _, ScanFilter};
    use ezcore_proto::uuids::{
        LEGACY_DFU_CONTROL_POINT_UUID, LEGACY_DFU_PACKET_UUID, LEGACY_DFU_SERVICE_UUID,
        NORDIC_DFU_CONTROL_POINT_UUID, NORDIC_DFU_PACKET_UUID, NORDIC_DFU_SERVICE_UUID,
    };

    let total_bytes = package.firmware_image.len();
    emit_progress_async(
        &progress_tx,
        OtaProgress::new(
            OtaStage::ScanningBootloader,
            0,
            total_bytes,
            "Scanning for BLE DFU bootloader (0xFE59 / 0x1530)",
        ),
    )
    .await;

    let adapter = crate::ble::default_ble_adapter()
        .await
        .map_err(|e| OtaError::Io(e.to_string()))?;

    let secure_svc =
        crate::ble::parse_uuid(NORDIC_DFU_SERVICE_UUID).map_err(|e| OtaError::Io(e.to_string()))?;
    let nus_svc = crate::ble::parse_uuid(ezcore_proto::uuids::NUS_SERVICE_UUID)
        .map_err(|e| OtaError::Io(e.to_string()))?;
    let legacy_svc =
        crate::ble::parse_uuid(LEGACY_DFU_SERVICE_UUID).map_err(|e| OtaError::Io(e.to_string()))?;

    adapter
        .start_scan(ScanFilter::default())
        .await
        .map_err(|e| OtaError::Io(format!("start BLE DFU scan: {e}")))?;

    let deadline = tokio::time::Instant::now() + scan_timeout;
    let hint_lower = target_hint.map(str::to_ascii_lowercase);
    let mut found = None;

    while tokio::time::Instant::now() < deadline {
        let peripherals = adapter
            .peripherals()
            .await
            .map_err(|e| OtaError::Io(format!("list BLE peripherals: {e}")))?;

        for p in peripherals {
            let Ok(Some(props)) = p.properties().await else {
                continue;
            };
            // Skip running companion-app peripherals advertising NUS (we want the bootloader!)
            if props.services.contains(&nus_svc) {
                continue;
            }
            let has_dfu_svc =
                props.services.contains(&secure_svc) || props.services.contains(&legacy_svc);
            let name_is_dfu = props.local_name.as_deref().is_some_and(|n| {
                let nl = n.to_ascii_lowercase();
                nl.contains("dfu")
                    || nl.contains("ezcore-dfu")
                    || nl.contains("adadfu")
                    || nl.contains("xiao-boot")
            });
            let matches_hint = hint_lower.as_ref().is_none_or(|h| {
                p.id().to_string().to_ascii_lowercase() == *h
                    || props.address.to_string().to_ascii_lowercase() == *h
                    || props
                        .local_name
                        .as_deref()
                        .is_some_and(|n| n.to_ascii_lowercase().contains(h))
            });

            if (has_dfu_svc || name_is_dfu) && matches_hint {
                found = Some(p);
                break;
            }
        }
        if found.is_some() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }

    let _ = adapter.stop_scan().await;

    let peripheral = found.ok_or_else(|| {
        OtaError::BootloaderNotFound(format!(
            "no BLE DFU bootloader discovered within {}s",
            scan_timeout.as_secs()
        ))
    })?;

    if let Ok(Some(props)) = peripheral.properties().await {
        info!(
            name = ?props.local_name,
            addr = %props.address,
            services = ?props.services,
            "connecting to BLE DFU bootloader"
        );
    }

    peripheral
        .connect()
        .await
        .map_err(|e| OtaError::Io(format!("connect BLE DFU bootloader: {e}")))?;
    peripheral
        .discover_services()
        .await
        .map_err(|e| OtaError::Io(format!("discover BLE DFU services: {e}")))?;

    let chars = peripheral.characteristics();
    let secure_cp_uuid = crate::ble::parse_uuid(NORDIC_DFU_CONTROL_POINT_UUID)
        .map_err(|e| OtaError::Io(e.to_string()))?;
    let secure_pkt_uuid =
        crate::ble::parse_uuid(NORDIC_DFU_PACKET_UUID).map_err(|e| OtaError::Io(e.to_string()))?;
    let legacy_cp_uuid = crate::ble::parse_uuid(LEGACY_DFU_CONTROL_POINT_UUID)
        .map_err(|e| OtaError::Io(e.to_string()))?;
    let legacy_pkt_uuid =
        crate::ble::parse_uuid(LEGACY_DFU_PACKET_UUID).map_err(|e| OtaError::Io(e.to_string()))?;

    let result = if let (Some(cp), Some(pkt)) = (
        chars.iter().find(|c| c.uuid == secure_cp_uuid).cloned(),
        chars.iter().find(|c| c.uuid == secure_pkt_uuid).cloned(),
    ) {
        info!("detected Nordic Secure BLE DFU (0xFE59)");
        run_ble_secure_dfu(&peripheral, &cp, &pkt, package, &progress_tx).await
    } else if let (Some(cp), Some(pkt)) = (
        chars.iter().find(|c| c.uuid == legacy_cp_uuid).cloned(),
        chars.iter().find(|c| c.uuid == legacy_pkt_uuid).cloned(),
    ) {
        info!("detected Adafruit Legacy BLE DFU (0x1530)");
        run_ble_legacy_dfu(&peripheral, &cp, &pkt, package, &progress_tx).await
    } else {
        Err(OtaError::BootloaderNotFound(
            "connected BLE device exposes neither Secure DFU (0xFE59) nor Legacy DFU (0x1530)"
                .into(),
        ))
    };

    let _ = peripheral.disconnect().await;
    result
}

#[cfg(feature = "ble")]
async fn wait_ble_notif(
    stream: &mut (impl futures::Stream<Item = btleplug::api::ValueNotification> + Unpin),
    expected_uuid: uuid::Uuid,
    timeout: Duration,
) -> Result<Vec<u8>, OtaError> {
    use futures::StreamExt;

    let fut = async {
        while let Some(notif) = stream.next().await {
            info!(uuid = %notif.uuid, data = ?notif.value, "BLE DFU notification received");
            if notif.uuid == expected_uuid {
                return Ok(notif.value);
            }
        }
        Err(OtaError::Io("BLE DFU notification stream closed".into()))
    };

    tokio::time::timeout(timeout, fut)
        .await
        .map_err(|_| OtaError::Timeout("waiting for BLE DFU control point notification".into()))?
}

#[cfg(feature = "ble")]
async fn run_ble_secure_dfu(
    peripheral: &btleplug::platform::Peripheral,
    cp_char: &btleplug::api::Characteristic,
    pkt_char: &btleplug::api::Characteristic,
    pkg: &DfuPackage,
    progress_tx: &Option<mpsc::Sender<OtaProgress>>,
) -> Result<(), OtaError> {
    use btleplug::api::{Peripheral as _, WriteType};

    const BLE_CHUNK: usize = 20;
    const PRN: u16 = 12;

    let total_bytes = pkg.firmware_image.len();
    peripheral
        .subscribe(cp_char)
        .await
        .map_err(|e| OtaError::Io(format!("subscribe Secure DFU CP: {e}")))?;
    let mut notifs = peripheral
        .notifications()
        .await
        .map_err(|e| OtaError::Io(format!("open Secure DFU notifs: {e}")))?;

    // Set PRN
    peripheral
        .write(
            cp_char,
            &dfu_secure::pkt_set_prn(PRN),
            WriteType::WithResponse,
        )
        .await
        .map_err(|e| OtaError::Io(format!("Secure DFU SetPRN: {e}")))?;
    let resp = wait_ble_notif(&mut notifs, cp_char.uuid, Duration::from_secs(5)).await?;
    dfu_secure::parse_response(&resp, dfu_secure::OP_SET_PRN)?;

    // Transfer Init Packet
    emit_progress_async(
        progress_tx,
        OtaProgress::new(
            OtaStage::TransferringInit,
            0,
            total_bytes,
            format!("Transferring init packet ({} bytes)", pkg.init_packet.len()),
        ),
    )
    .await;

    peripheral
        .write(
            cp_char,
            &dfu_secure::pkt_select(dfu_secure::OBJ_COMMAND),
            WriteType::WithResponse,
        )
        .await
        .map_err(|e| OtaError::Io(format!("Secure DFU Select Init: {e}")))?;
    let sel_resp = wait_ble_notif(&mut notifs, cp_char.uuid, Duration::from_secs(5)).await?;
    let _ = dfu_secure::parse_select_response(&sel_resp)?;

    peripheral
        .write(
            cp_char,
            &dfu_secure::pkt_create(dfu_secure::OBJ_COMMAND, pkg.init_packet.len() as u32),
            WriteType::WithResponse,
        )
        .await
        .map_err(|e| OtaError::Io(format!("Secure DFU Create Init: {e}")))?;
    let create_resp = wait_ble_notif(&mut notifs, cp_char.uuid, Duration::from_secs(5)).await?;
    dfu_secure::parse_response(&create_resp, dfu_secure::OP_CREATE)?;

    let mut pkt_count = 0u16;
    for chunk in pkg.init_packet.chunks(BLE_CHUNK) {
        peripheral
            .write(pkt_char, chunk, WriteType::WithoutResponse)
            .await
            .map_err(|e| OtaError::Io(format!("Secure DFU write init chunk: {e}")))?;
        pkt_count += 1;
        if PRN > 0 && pkt_count >= PRN {
            let prn_resp =
                wait_ble_notif(&mut notifs, cp_char.uuid, Duration::from_secs(5)).await?;
            let _ = dfu_secure::parse_checksum_response(&prn_resp)?;
            pkt_count = 0;
        }
    }

    peripheral
        .write(
            cp_char,
            &dfu_secure::pkt_calc_checksum(),
            WriteType::WithResponse,
        )
        .await
        .map_err(|e| OtaError::Io(format!("Secure DFU Init CRC: {e}")))?;
    let crc_resp = wait_ble_notif(&mut notifs, cp_char.uuid, Duration::from_secs(5)).await?;
    let crc = dfu_secure::parse_checksum_response(&crc_resp)?;
    if crc.offset != pkg.init_packet.len() as u32 {
        return Err(OtaError::OffsetMismatch {
            expected: pkg.init_packet.len() as u32,
            actual: crc.offset,
        });
    }
    if crc.crc32 != pkg.init_crc32 {
        return Err(OtaError::CrcMismatch {
            expected: pkg.init_crc32,
            actual: crc.crc32,
        });
    }

    peripheral
        .write(cp_char, &dfu_secure::pkt_execute(), WriteType::WithResponse)
        .await
        .map_err(|e| OtaError::Io(format!("Secure DFU Execute Init: {e}")))?;
    let exec_resp = wait_ble_notif(&mut notifs, cp_char.uuid, Duration::from_secs(8)).await?;
    dfu_secure::parse_response(&exec_resp, dfu_secure::OP_EXECUTE)?;

    // Transfer Firmware Image
    peripheral
        .write(
            cp_char,
            &dfu_secure::pkt_select(dfu_secure::OBJ_DATA),
            WriteType::WithResponse,
        )
        .await
        .map_err(|e| OtaError::Io(format!("Secure DFU Select Data: {e}")))?;
    let sel_data = wait_ble_notif(&mut notifs, cp_char.uuid, Duration::from_secs(5)).await?;
    let data_info = dfu_secure::parse_select_response(&sel_data)?;
    let page_size = (data_info.max_size as usize).clamp(256, DFU_DEFAULT_PAGE_SIZE);

    let mut hasher = crc32fast::Hasher::new();
    let mut bytes_sent = 0usize;

    for page in pkg.firmware_image.chunks(page_size) {
        peripheral
            .write(
                cp_char,
                &dfu_secure::pkt_create(dfu_secure::OBJ_DATA, page.len() as u32),
                WriteType::WithResponse,
            )
            .await
            .map_err(|e| OtaError::Io(format!("Secure DFU Create Data: {e}")))?;
        let cr = wait_ble_notif(&mut notifs, cp_char.uuid, Duration::from_secs(5)).await?;
        dfu_secure::parse_response(&cr, dfu_secure::OP_CREATE)?;

        let mut page_pkts = 0u16;
        for chunk in page.chunks(BLE_CHUNK) {
            peripheral
                .write(pkt_char, chunk, WriteType::WithoutResponse)
                .await
                .map_err(|e| OtaError::Io(format!("Secure DFU write fw chunk: {e}")))?;
            page_pkts += 1;
            if PRN > 0 && page_pkts >= PRN {
                let prn_resp =
                    wait_ble_notif(&mut notifs, cp_char.uuid, Duration::from_secs(5)).await?;
                let _ = dfu_secure::parse_checksum_response(&prn_resp)?;
                page_pkts = 0;
            }
        }

        hasher.update(page);
        bytes_sent += page.len();
        let expected_crc = hasher.clone().finalize();

        peripheral
            .write(
                cp_char,
                &dfu_secure::pkt_calc_checksum(),
                WriteType::WithResponse,
            )
            .await
            .map_err(|e| OtaError::Io(format!("Secure DFU Data CRC: {e}")))?;
        let crc_resp = wait_ble_notif(&mut notifs, cp_char.uuid, Duration::from_secs(5)).await?;
        let crc = dfu_secure::parse_checksum_response(&crc_resp)?;
        if crc.offset != bytes_sent as u32 {
            return Err(OtaError::OffsetMismatch {
                expected: bytes_sent as u32,
                actual: crc.offset,
            });
        }
        if crc.crc32 != expected_crc {
            return Err(OtaError::CrcMismatch {
                expected: expected_crc,
                actual: crc.crc32,
            });
        }

        peripheral
            .write(cp_char, &dfu_secure::pkt_execute(), WriteType::WithResponse)
            .await
            .map_err(|e| OtaError::Io(format!("Secure DFU Execute Data: {e}")))?;
        let exec_resp = wait_ble_notif(&mut notifs, cp_char.uuid, Duration::from_secs(10)).await?;
        dfu_secure::parse_response(&exec_resp, dfu_secure::OP_EXECUTE)?;

        emit_progress_async(
            progress_tx,
            OtaProgress::new(
                OtaStage::TransferringFirmware,
                bytes_sent,
                total_bytes,
                format!("BLE DFU {bytes_sent} / {total_bytes} bytes"),
            ),
        )
        .await;
    }

    emit_progress_async(
        progress_tx,
        OtaProgress::new(
            OtaStage::Validating,
            total_bytes,
            total_bytes,
            "Bootloader validating and rebooting",
        ),
    )
    .await;
    emit_progress_async(
        progress_tx,
        OtaProgress::new(
            OtaStage::Completed,
            total_bytes,
            total_bytes,
            "BLE Secure DFU completed",
        ),
    )
    .await;
    Ok(())
}

#[cfg(feature = "ble")]
async fn run_ble_legacy_dfu(
    peripheral: &btleplug::platform::Peripheral,
    cp_char: &btleplug::api::Characteristic,
    pkt_char: &btleplug::api::Characteristic,
    pkg: &DfuPackage,
    progress_tx: &Option<mpsc::Sender<OtaProgress>>,
) -> Result<(), OtaError> {
    use btleplug::api::{Peripheral as _, WriteType};

    const BLE_CHUNK: usize = 20;
    const PRN: u16 = 12;

    let total_bytes = pkg.firmware_image.len();
    let mut notifs = peripheral
        .notifications()
        .await
        .map_err(|e| OtaError::Io(format!("open Legacy DFU notifs: {e}")))?;
    peripheral
        .subscribe(cp_char)
        .await
        .map_err(|e| OtaError::Io(format!("subscribe Legacy DFU CP: {e}")))?;
    tokio::time::sleep(Duration::from_millis(100)).await;

    let expect_legacy_ok = |raw: &[u8], expected_op: u8| -> Result<(), OtaError> {
        match dfu_legacy::parse_notification(raw)? {
            dfu_legacy::LegacyNotification::Response { req_op, status }
                if req_op == expected_op && status == dfu_legacy::RESP_SUCCESS =>
            {
                Ok(())
            }
            dfu_legacy::LegacyNotification::Response { req_op, status } => {
                Err(OtaError::ProtocolError {
                    opcode: req_op,
                    status,
                    message: format!("Legacy DFU opcode 0x{req_op:02X} returned 0x{status:02X}"),
                })
            }
            other => Err(OtaError::ProtocolError {
                opcode: expected_op,
                status: 0,
                message: format!("unexpected Legacy DFU notification: {other:?}"),
            }),
        }
    };

    // 1. Start DFU (Application) + 12-byte sizes packet
    peripheral
        .write(
            cp_char,
            &dfu_legacy::pkt_start_application(),
            WriteType::WithResponse,
        )
        .await
        .map_err(|e| OtaError::Io(format!("Legacy DFU Start: {e}")))?;
    tokio::time::sleep(Duration::from_millis(50)).await;
    let sizes = dfu_legacy::pkt_image_sizes(0, 0, total_bytes as u32);
    peripheral
        .write(pkt_char, &sizes, WriteType::WithoutResponse)
        .await
        .map_err(|e| OtaError::Io(format!("Legacy DFU sizes: {e}")))?;
    // Bootloader erases application flash (can take 15-35 s for 320+ KB over BLE on nRF52840).
    let resp = wait_ble_notif(&mut notifs, cp_char.uuid, Duration::from_secs(45)).await?;
    match dfu_legacy::parse_notification(&resp)? {
        dfu_legacy::LegacyNotification::Response {
            req_op: dfu_legacy::OP_START_DFU,
            status: dfu_legacy::RESP_SUCCESS,
        } => {}
        dfu_legacy::LegacyNotification::Response {
            req_op: dfu_legacy::OP_START_DFU,
            status: 0x02,
        } => {
            // Bootloader was left in a non-idle state from a previous interrupted session.
            // Send OP_SYSTEM_RESET (0x06) so it reboots cleanly for the next retry.
            info!("Legacy DFU bootloader in INVALID_STATE; sending OP_SYSTEM_RESET (0x06)");
            let _ = peripheral
                .write(
                    cp_char,
                    &dfu_legacy::pkt_system_reset(),
                    WriteType::WithResponse,
                )
                .await;
            return Err(OtaError::ProtocolError {
                opcode: dfu_legacy::OP_START_DFU,
                status: 0x02,
                message: "bootloader was in stale state and has been reset; retry OTA".into(),
            });
        }
        _ => expect_legacy_ok(&resp, dfu_legacy::OP_START_DFU)?,
    }

    // 2. Init Packet
    emit_progress_async(
        progress_tx,
        OtaProgress::new(
            OtaStage::TransferringInit,
            0,
            total_bytes,
            format!("Sending Legacy DFU init ({} bytes)", pkg.init_packet.len()),
        ),
    )
    .await;

    peripheral
        .write(
            cp_char,
            &dfu_legacy::pkt_init_start(),
            WriteType::WithResponse,
        )
        .await
        .map_err(|e| OtaError::Io(format!("Legacy DFU init start: {e}")))?;
    for chunk in pkg.init_packet.chunks(BLE_CHUNK) {
        peripheral
            .write(pkt_char, chunk, WriteType::WithoutResponse)
            .await
            .map_err(|e| OtaError::Io(format!("Legacy DFU init data: {e}")))?;
    }
    peripheral
        .write(
            cp_char,
            &dfu_legacy::pkt_init_complete(),
            WriteType::WithResponse,
        )
        .await
        .map_err(|e| OtaError::Io(format!("Legacy DFU init end: {e}")))?;
    let init_resp = wait_ble_notif(&mut notifs, cp_char.uuid, Duration::from_secs(5)).await?;
    expect_legacy_ok(&init_resp, dfu_legacy::OP_INIT_PARAMS)?;

    // 3. Configure PRN
    peripheral
        .write(
            cp_char,
            &dfu_legacy::pkt_set_prn(PRN),
            WriteType::WithResponse,
        )
        .await
        .map_err(|e| OtaError::Io(format!("Legacy DFU SetPRN: {e}")))?;

    // 4. Receive Firmware Image
    peripheral
        .write(
            cp_char,
            &dfu_legacy::pkt_recv_firmware(),
            WriteType::WithResponse,
        )
        .await
        .map_err(|e| OtaError::Io(format!("Legacy DFU RecvFirmware: {e}")))?;

    let mut bytes_sent = 0usize;
    let mut pkt_count = 0u16;
    for chunk in pkg.firmware_image.chunks(BLE_CHUNK) {
        peripheral
            .write(pkt_char, chunk, WriteType::WithoutResponse)
            .await
            .map_err(|e| OtaError::Io(format!("Legacy DFU write fw chunk: {e}")))?;
        bytes_sent += chunk.len();
        pkt_count += 1;

        if pkt_count >= PRN && bytes_sent < total_bytes {
            let prn_raw = wait_ble_notif(&mut notifs, cp_char.uuid, Duration::from_secs(8)).await?;
            match dfu_legacy::parse_notification(&prn_raw)? {
                dfu_legacy::LegacyNotification::PacketReceipt { bytes_received } => {
                    if bytes_received != bytes_sent as u32 {
                        return Err(OtaError::OffsetMismatch {
                            expected: bytes_sent as u32,
                            actual: bytes_received,
                        });
                    }
                }
                other => {
                    return Err(OtaError::ProtocolError {
                        opcode: dfu_legacy::OP_PRN_NOTIF,
                        status: 0,
                        message: format!("expected PRN notification, got {other:?}"),
                    });
                }
            }
            pkt_count = 0;

            emit_progress_async(
                progress_tx,
                OtaProgress::new(
                    OtaStage::TransferringFirmware,
                    bytes_sent,
                    total_bytes,
                    format!("BLE Legacy DFU {bytes_sent} / {total_bytes} bytes"),
                ),
            )
            .await;
        }
    }

    // Drain any final PacketReceipt notification before the OP_RECV_FIRMWARE completion response.
    loop {
        let fw_done = wait_ble_notif(&mut notifs, cp_char.uuid, Duration::from_secs(15)).await?;
        match dfu_legacy::parse_notification(&fw_done)? {
            dfu_legacy::LegacyNotification::PacketReceipt { .. } => continue,
            _ => {
                expect_legacy_ok(&fw_done, dfu_legacy::OP_RECV_FIRMWARE)?;
                break;
            }
        }
    }

    // 5. Validate & Activate
    emit_progress_async(
        progress_tx,
        OtaProgress::new(
            OtaStage::Validating,
            total_bytes,
            total_bytes,
            "Validating firmware CRC on bootloader",
        ),
    )
    .await;

    peripheral
        .write(
            cp_char,
            &dfu_legacy::pkt_validate(),
            WriteType::WithResponse,
        )
        .await
        .map_err(|e| OtaError::Io(format!("Legacy DFU Validate: {e}")))?;
    let val_resp = wait_ble_notif(&mut notifs, cp_char.uuid, Duration::from_secs(10)).await?;
    expect_legacy_ok(&val_resp, dfu_legacy::OP_VALIDATE)?;

    let _ = peripheral
        .write(
            cp_char,
            &dfu_legacy::pkt_activate_and_reset(),
            WriteType::WithResponse,
        )
        .await;

    emit_progress_async(
        progress_tx,
        OtaProgress::new(
            OtaStage::Completed,
            total_bytes,
            total_bytes,
            "BLE Legacy DFU update completed",
        ),
    )
    .await;
    Ok(())
}

// ---------------------------------------------------------------------------
// UF2 Volume Discovery & Copy Helper
// ---------------------------------------------------------------------------

fn is_uf2_volume_dir(path: &Path) -> bool {
    if !path.is_dir() {
        return false;
    }
    if path.join("INFO_UF2.TXT").is_file() {
        return true;
    }
    path.file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|name| {
            let upper = name.to_ascii_uppercase();
            UF2_VOLUME_NAMES.iter().any(|&v| upper == v)
        })
}

/// Detect mounted UF2 bootloader volumes (`XIAO-SENSE`, `XIAO-BOOT`, `EZCORE-BOOT`, etc.).
pub fn find_uf2_mountpoints() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    let mut roots: Vec<PathBuf> = Vec::new();

    #[cfg(target_os = "linux")]
    {
        if let Ok(user) = std::env::var("USER") {
            roots.push(PathBuf::from(format!("/run/media/{user}")));
            roots.push(PathBuf::from(format!("/media/{user}")));
        }
        roots.push(PathBuf::from("/media"));
        roots.push(PathBuf::from("/mnt"));
    }

    #[cfg(target_os = "macos")]
    {
        roots.push(PathBuf::from("/Volumes"));
    }

    #[cfg(target_os = "windows")]
    {
        for letter in b'D'..=b'Z' {
            let drive = PathBuf::from(format!("{}:\\", letter as char));
            if is_uf2_volume_dir(&drive) {
                candidates.push(drive);
            }
        }
    }

    for root in roots {
        let Ok(entries) = std::fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if is_uf2_volume_dir(&path) && !candidates.contains(&path) {
                candidates.push(path);
            }
        }
    }

    candidates
}

/// Safely copy a `.uf2` firmware image onto a mounted UF2 bootloader volume.
pub fn copy_uf2_to_volume(
    uf2_path: &Path,
    volume_override: Option<&Path>,
) -> Result<PathBuf, OtaError> {
    let data = std::fs::read(uf2_path)
        .map_err(|e| OtaError::Io(format!("read UF2 file {}: {e}", uf2_path.display())))?;
    if data.is_empty() {
        return Err(OtaError::EmptyImage);
    }

    let volume = match volume_override {
        Some(v) => v.to_path_buf(),
        None => find_uf2_mountpoints()
            .into_iter()
            .next()
            .ok_or(OtaError::Uf2VolumeNotFound)?,
    };

    if !volume.is_dir() {
        return Err(OtaError::Uf2VolumeNotFound);
    }

    let file_name = uf2_path
        .file_name()
        .ok_or_else(|| OtaError::InvalidPackage("UF2 path has no file name".into()))?;
    let dest = volume.join(file_name);

    let mut file = std::fs::File::create(&dest)
        .map_err(|e| OtaError::Io(format!("create destination UF2 {}: {e}", dest.display())))?;
    std::io::Write::write_all(&mut file, &data)
        .map_err(|e| OtaError::Io(format!("write UF2 to {}: {e}", dest.display())))?;
    // UF2 bootloaders immediately reboot and drop USB mass storage on the final block,
    // which commonly surfaces as EIO (5) or ENODEV (19) during sync_all().
    if let Err(err) = file.sync_all() {
        let is_expected_reboot = matches!(err.raw_os_error(), Some(5) | Some(19) | Some(30));
        if !is_expected_reboot {
            return Err(OtaError::Io(format!(
                "sync UF2 to {}: {err}",
                dest.display()
            )));
        }
    }

    Ok(dest)
}

#[cfg(test)]
mod tests {
    use super::*;
    use ezcore_proto::{ActiveTransport, PowerFlags};
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    fn sample_status(batt_pct: u8, vbus: bool) -> EzStatus {
        EzStatus {
            batt_mv: 3700,
            batt_pct,
            power_flags: PowerFlags(if vbus { PowerFlags::VBUS_PRESENT } else { 0 }),
            ble_state: 1,
            unread_count: 0,
            active_transport: ActiveTransport::Ble,
        }
    }

    fn build_synthetic_dfu_zip(dat: &[u8], bin: &[u8]) -> Vec<u8> {
        let mut cursor = Cursor::new(Vec::new());
        {
            let mut zw = zip::ZipWriter::new(&mut cursor);
            let opts = SimpleFileOptions::default();
            let manifest = serde_json::json!({
                "manifest": {
                    "application": {
                        "bin_file": "ezcore_v5.bin",
                        "dat_file": "ezcore_v5.dat"
                    }
                }
            });
            zw.start_file("manifest.json", opts)
                .expect("start manifest");
            zw.write_all(manifest.to_string().as_bytes())
                .expect("write manifest");

            zw.start_file("ezcore_v5.dat", opts).expect("start dat");
            zw.write_all(dat).expect("write dat");

            zw.start_file("ezcore_v5.bin", opts).expect("start bin");
            zw.write_all(bin).expect("write bin");

            zw.finish().expect("finish zip");
        }
        cursor.into_inner()
    }

    #[test]
    fn blocks_ble_ota_when_battery_low_and_not_charging() {
        let st = sample_status(18, false);
        assert_eq!(
            check_ota_preconditions(&st, DfuMode::BleOtaDfu, false),
            Err(OtaError::BatteryTooLow { current_pct: 18 })
        );
        // Allowed when on VBUS power or forced
        assert!(
            check_ota_preconditions(&sample_status(18, true), DfuMode::BleOtaDfu, false).is_ok()
        );
        assert!(check_ota_preconditions(&st, DfuMode::BleOtaDfu, true).is_ok());
        // USB DFU modes are always allowed
        assert!(check_ota_preconditions(&st, DfuMode::UsbSerialDfu, false).is_ok());
    }

    #[test]
    fn parses_synthetic_dfu_zip_and_computes_crc32() {
        let dat = vec![0x12, 0x34, 0x56, 0x78, 0x9A];
        let bin: Vec<u8> = (0..5000).map(|i| (i % 251) as u8).collect();
        let zip_bytes = build_synthetic_dfu_zip(&dat, &bin);

        let pkg = DfuPackage::from_zip_bytes(&zip_bytes).expect("parse synthetic zip");
        assert_eq!(pkg.dat_file, "ezcore_v5.dat");
        assert_eq!(pkg.bin_file, "ezcore_v5.bin");
        assert_eq!(pkg.init_packet, dat);
        assert_eq!(pkg.firmware_image, bin);
        assert_eq!(pkg.init_crc32, crc32fast::hash(&dat));
        assert_eq!(pkg.firmware_crc32, crc32fast::hash(&bin));
    }

    #[test]
    fn rejects_empty_firmware_in_dfu_zip() {
        let zip_bytes = build_synthetic_dfu_zip(&[1, 2, 3], &[]);
        assert_eq!(
            DfuPackage::from_zip_bytes(&zip_bytes),
            Err(OtaError::EmptyImage)
        );
    }

    #[test]
    fn parses_release_manifest() {
        let json = r#"{
            "version": "0.2.0",
            "board": "ezcore_v5",
            "uf2_file": "ezcore_v5_v0.2.0.uf2",
            "dfu_zip": "ezcore_v5_v0.2.0_dfu.zip",
            "size_bytes": 196608
        }"#;
        let m = ReleaseManifest::from_json_str(json).expect("valid release manifest");
        assert_eq!(m.version, "0.2.0");
        assert_eq!(m.board.as_deref(), Some("ezcore_v5"));
        assert_eq!(m.size_bytes, Some(196_608));
    }

    #[test]
    fn slip_encode_decode_roundtrip_and_streaming() {
        let payload = vec![
            0x01,
            SLIP_END,
            0x02,
            SLIP_ESC,
            SLIP_ESC_END,
            SLIP_ESC_ESC,
            0xFF,
        ];
        let encoded = slip_encode(&payload);
        assert_eq!(*encoded.last().expect("non-empty"), SLIP_END);
        // Must not contain raw SLIP_END before the final terminator.
        assert!(!encoded[..encoded.len() - 1].contains(&SLIP_END));

        let decoded = slip_decode(&encoded).expect("decode slip");
        assert_eq!(decoded, payload);

        // Streaming decoder across split chunks and two back-to-back packets.
        let p2 = vec![0x60, 0x09, 0x01, 0x01];
        let mut combined = vec![SLIP_END]; // leading empty delimiter
        combined.extend_from_slice(&encoded);
        combined.extend_from_slice(&slip_encode(&p2));

        let mut dec = SlipDecoder::new();
        dec.push(&combined[..4]);
        assert_eq!(dec.next_packet().expect("ok"), None);
        dec.push(&combined[4..]);
        assert_eq!(dec.next_packet().expect("pkt1"), Some(payload));
        assert_eq!(dec.next_packet().expect("pkt2"), Some(p2));
        assert_eq!(dec.next_packet().expect("none"), None);
    }

    #[test]
    fn secure_and_legacy_dfu_packet_framing() {
        // Secure DFU Select & Checksum parsing
        let create = dfu_secure::pkt_create(dfu_secure::OBJ_DATA, 4096);
        assert_eq!(create, vec![0x01, 0x02, 0x00, 0x10, 0x00, 0x00]);

        let mut sel_resp = vec![0x60, 0x06, 0x01];
        sel_resp.extend_from_slice(&4096u32.to_le_bytes());
        sel_resp.extend_from_slice(&0u32.to_le_bytes());
        sel_resp.extend_from_slice(&0u32.to_le_bytes());
        let parsed_sel = dfu_secure::parse_select_response(&sel_resp).expect("select resp");
        assert_eq!(parsed_sel.max_size, 4096);

        let mut crc_resp = vec![0x60, 0x03, 0x01];
        crc_resp.extend_from_slice(&4096u32.to_le_bytes());
        crc_resp.extend_from_slice(&0xDEADBEEFu32.to_le_bytes());
        let parsed_crc = dfu_secure::parse_checksum_response(&crc_resp).expect("crc resp");
        assert_eq!(parsed_crc.offset, 4096);
        assert_eq!(parsed_crc.crc32, 0xDEADBEEF);

        // Legacy DFU packets & notifications
        assert_eq!(dfu_legacy::pkt_start_application(), vec![0x01, 0x04]);
        let sizes = dfu_legacy::pkt_image_sizes(0, 0, 12_345);
        assert_eq!(
            u32::from_le_bytes([sizes[8], sizes[9], sizes[10], sizes[11]]),
            12_345
        );
        assert_eq!(
            dfu_legacy::parse_notification(&[0x10, 0x04, 0x01]).expect("legacy ok"),
            dfu_legacy::LegacyNotification::Response {
                req_op: 0x04,
                status: 0x01,
            }
        );
        let mut prn = vec![0x11];
        prn.extend_from_slice(&240u32.to_le_bytes());
        assert_eq!(
            dfu_legacy::parse_notification(&prn).expect("legacy prn"),
            dfu_legacy::LegacyNotification::PacketReceipt {
                bytes_received: 240,
            }
        );
    }

    #[test]
    fn progress_percent_clamping() {
        let p = OtaProgress::new(OtaStage::TransferringFirmware, 500, 1000, "halfway");
        assert_eq!(p.percent, 50);
        let done = OtaProgress::new(OtaStage::Completed, 0, 0, "done");
        assert_eq!(done.percent, 100);
    }

    #[test]
    fn copies_uf2_file_to_mock_volume() {
        let base = std::env::temp_dir().join(format!("ezcore_uf2_test_{}", std::process::id()));
        let vol = base.join("XIAO-SENSE");
        std::fs::create_dir_all(&vol).expect("create mock volume");
        let src = base.join("ezcore_v5.uf2");
        let payload = b"UF2\nFAKE_PAYLOAD_DATA";
        std::fs::write(&src, payload).expect("write fake uf2");

        assert!(is_uf2_volume_dir(&vol));
        let dest = copy_uf2_to_volume(&src, Some(&vol)).expect("copy uf2");
        assert_eq!(dest, vol.join("ezcore_v5.uf2"));
        assert_eq!(std::fs::read(&dest).expect("read copied uf2"), payload);

        let _ = std::fs::remove_dir_all(&base);
    }
}
