//! OTA DFU pre-flight checks and transfer planning (USB Serial DFU / UF2 & BLE DFU).
//!
//! See `docs/specs/04-ota-and-firmware.md`.

use ezcore_proto::{DfuMode, EzStatus};
use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Minimum battery percentage required before starting a BLE OTA update (unless charging).
pub const MIN_OTA_BATTERY_PCT: u8 = 25;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum OtaError {
    #[error("battery too low for OTA ({current_pct}% < {MIN_OTA_BATTERY_PCT}%)")]
    BatteryTooLow { current_pct: u8 },
    #[error("firmware image is empty")]
    EmptyImage,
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
    pub bytes_sent: usize,
    pub total_bytes: usize,
    pub stage: String,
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

#[cfg(test)]
mod tests {
    use super::*;
    use ezcore_proto::{ActiveTransport, PowerFlags};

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

    #[test]
    fn blocks_ble_ota_when_battery_low_and_not_charging() {
        let st = sample_status(18, false);
        assert_eq!(
            check_ota_preconditions(&st, DfuMode::BleOtaDfu, false),
            Err(OtaError::BatteryTooLow { current_pct: 18 })
        );
        // Allowed when on VBUS power or forced
        assert!(check_ota_preconditions(&sample_status(18, true), DfuMode::BleOtaDfu, false).is_ok());
        assert!(check_ota_preconditions(&st, DfuMode::BleOtaDfu, true).is_ok());
    }
}
