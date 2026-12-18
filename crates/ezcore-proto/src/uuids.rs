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

/// Nordic Secure BLE DFU Service (`0xFE59`).
pub const NORDIC_DFU_SERVICE_UUID: &str = "0000fe59-0000-1000-8000-00805f9b34fb";
pub const NORDIC_DFU_CONTROL_POINT_UUID: &str = "8ec90001-f315-4f60-9fb8-838830daea50";
pub const NORDIC_DFU_PACKET_UUID: &str = "8ec90002-f315-4f60-9fb8-838830daea50";
pub const NORDIC_DFU_BUTTONLESS_UUID: &str = "8ec90003-f315-4f60-9fb8-838830daea50";

/// Adafruit / Nordic Legacy BLE DFU Service (`0x1530`, shipped on Seeed XIAO nRF52840 bootloader).
pub const LEGACY_DFU_SERVICE_UUID: &str = "00001530-1212-efde-1523-785feabcd123";
pub const LEGACY_DFU_CONTROL_POINT_UUID: &str = "00001531-1212-efde-1523-785feabcd123";
pub const LEGACY_DFU_PACKET_UUID: &str = "00001532-1212-efde-1523-785feabcd123";
