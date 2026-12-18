//! Standard BLE GATT UUIDs used by MeshCore & ezCORE.

/// Nordic UART Service (NUS) — 100% backward compatible with classic MeshCore apps.
pub const NUS_SERVICE_UUID: &str = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
/// NUS RX characteristic (Host -> Tag, Write / Write Without Response).
pub const NUS_RX_CHAR_UUID: &str = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
/// NUS TX characteristic (Tag -> Host, Notify).
pub const NUS_TX_CHAR_UUID: &str = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

/// Standard Bluetooth SIG Battery Service (BAS).
pub const BATTERY_SERVICE_UUID: &str = "0000180f-0000-1000-8000-00805f9b34fb";
pub const BATTERY_LEVEL_CHAR_UUID: &str = "00002a19-0000-1000-8000-00805f9b34fb";

/// Nordic BLE DFU Service (exposed by Adafruit nRF52 bootloader in OTA DFU mode).
pub const NORDIC_DFU_SERVICE_UUID: &str = "0000fe59-0000-1000-8000-00805f9b34fb";
