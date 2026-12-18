//! Shared ezCORE client engine.
//!
//! Platform adapters (Desktop `btleplug`/`serialport`, Mobile Swift/Kotlin, Web WASM)
//! implement [`transport::Transport`], while [`mux::TransportMux`] enforces automatic
//! **USB > BLE** priority and seamless handoff.

#[cfg(feature = "ble")]
pub mod ble;
pub mod client;
pub mod mux;
pub mod ota;
pub mod transport;
#[cfg(feature = "usb")]
pub mod usb;

#[cfg(feature = "ble")]
pub use ble::{BleDeviceInfo, BleNusTransport, DEFAULT_BLE_MAX_CHUNK, scan_ble_devices};
pub use client::{
    ClientError, ClientEvent, DEFAULT_CMD_TIMEOUT, DeviceMode, EZCORE_PROBE_TIMEOUT, EzCoreClient,
    HandshakeResult, NodeSnapshot, SyncedMessage,
};
pub use mux::{ActiveLink, MuxEvent, TransportMux};
#[cfg(feature = "ble")]
pub use ota::run_ble_dfu;
#[cfg(feature = "usb")]
pub use ota::run_usb_serial_dfu;
pub use ota::{
    DFU_DEFAULT_PAGE_SIZE, DfuPackage, MIN_OTA_BATTERY_PCT, OtaError, OtaPlan, OtaProgress,
    OtaStage, ReleaseManifest, SLIP_END, SLIP_ESC, SLIP_ESC_END, SLIP_ESC_ESC, SlipDecoder,
    UF2_VOLUME_NAMES, check_ota_preconditions, copy_uf2_to_volume, find_uf2_mountpoints,
    plan_ota_transfer, slip_decode, slip_encode,
};
pub use transport::{Transport, TransportError, TransportKind};
#[cfg(feature = "usb")]
pub use usb::{
    DEFAULT_BAUD_RATE, KNOWN_EZCORE_VIDS, UsbPortInfo, UsbSerialTransport, is_known_ezcore_vid,
    scan_usb_devices, touch_1200_baud,
};
