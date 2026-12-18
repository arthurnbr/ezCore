//! Strongly-typed payloads for ezCORE vendor extension commands, responses, and push events.

use alloc::vec;
use alloc::vec::Vec;

use crate::opcodes::EzOpcode;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ProtoError {
    Truncated,
    InvalidStartByte(u8),
    InvalidLength(usize),
    UnknownOpcode(u8),
    InvalidEnumValue(u8),
    InvalidUtf8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[repr(u8)]
pub enum HardwareRev {
    DevKit = 0,
    EzCoreV5 = 1,
}

impl TryFrom<u8> for HardwareRev {
    type Error = ProtoError;
    fn try_from(v: u8) -> Result<Self, Self::Error> {
        match v {
            0 => Ok(Self::DevKit),
            1 => Ok(Self::EzCoreV5),
            _ => Err(ProtoError::InvalidEnumValue(v)),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[repr(u8)]
pub enum PowerProfile {
    Performance = 0,
    BalancedWatch = 1,
    Eco = 2,
    DeepEco = 3,
}

impl TryFrom<u8> for PowerProfile {
    type Error = ProtoError;
    fn try_from(v: u8) -> Result<Self, Self::Error> {
        match v {
            0 => Ok(Self::Performance),
            1 => Ok(Self::BalancedWatch),
            2 => Ok(Self::Eco),
            3 => Ok(Self::DeepEco),
            _ => Err(ProtoError::InvalidEnumValue(v)),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[repr(u8)]
pub enum ActiveTransport {
    None = 0,
    Ble = 1,
    Usb = 2,
}

impl TryFrom<u8> for ActiveTransport {
    type Error = ProtoError;
    fn try_from(v: u8) -> Result<Self, Self::Error> {
        match v {
            0 => Ok(Self::None),
            1 => Ok(Self::Ble),
            2 => Ok(Self::Usb),
            _ => Err(ProtoError::InvalidEnumValue(v)),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct PowerFlags(pub u8);

impl PowerFlags {
    pub const VBUS_PRESENT: u8 = 1 << 0;
    pub const USB_CDC_READY: u8 = 1 << 1;
    pub const CHARGING: u8 = 1 << 2;
    pub const DOCK_CHARGE_ONLY: u8 = 1 << 3;

    pub fn vbus_present(self) -> bool {
        (self.0 & Self::VBUS_PRESENT) != 0
    }
    pub fn usb_cdc_ready(self) -> bool {
        (self.0 & Self::USB_CDC_READY) != 0
    }
    pub fn charging(self) -> bool {
        (self.0 & Self::CHARGING) != 0
    }
    pub fn dock_charge_only(self) -> bool {
        (self.0 & Self::DOCK_CHARGE_ONLY) != 0
    }
}

/// Bitmask constants for [`EzCapabilities::features_mask`].
pub struct EzFeatures;

impl EzFeatures {
    pub const BLE_WATCH_LOW_POWER: u32 = 1 << 0;
    pub const USB_ARBITER: u32 = 1 << 1;
    pub const BLE_OTA_DFU: u32 = 1 << 2;
    pub const USB_SERIAL_DFU: u32 = 1 << 3;
    pub const PWM_LEDS: u32 = 1 << 4;
    pub const PERSISTENT_QUEUE: u32 = 1 << 5;
    pub const HW_WATCHDOG: u32 = 1 << 6;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[repr(u8)]
pub enum BleControlAction {
    Disconnect = 0,
    EnterPairing60s = 1,
    ClearBonds = 2,
}

impl TryFrom<u8> for BleControlAction {
    type Error = ProtoError;
    fn try_from(v: u8) -> Result<Self, Self::Error> {
        match v {
            0 => Ok(Self::Disconnect),
            1 => Ok(Self::EnterPairing60s),
            2 => Ok(Self::ClearBonds),
            _ => Err(ProtoError::InvalidEnumValue(v)),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[repr(u8)]
pub enum DfuMode {
    UsbUf2 = 0,
    UsbSerialDfu = 1,
    BleOtaDfu = 2,
}

impl TryFrom<u8> for DfuMode {
    type Error = ProtoError;
    fn try_from(v: u8) -> Result<Self, Self::Error> {
        match v {
            0 => Ok(Self::UsbUf2),
            1 => Ok(Self::UsbSerialDfu),
            2 => Ok(Self::BleOtaDfu),
            _ => Err(ProtoError::InvalidEnumValue(v)),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct LedConfig {
    pub enabled: bool,
    pub brightness: u8,
    pub unread_blink: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct ButtonConfig {
    pub double_click_action: u8,
    pub triple_click_action: u8,
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct EzCapabilities {
    pub proto_ver: u8,
    pub hw_rev: HardwareRev,
    pub fw_major: u8,
    pub fw_minor: u8,
    pub fw_patch: u8,
    pub features_mask: u32,
}

impl EzCapabilities {
    /// Decode payload following `[0xE0, 0xE0]`.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, ProtoError> {
        if bytes.len() < 9 {
            return Err(ProtoError::Truncated);
        }
        Ok(Self {
            proto_ver: bytes[0],
            hw_rev: HardwareRev::try_from(bytes[1])?,
            fw_major: bytes[2],
            fw_minor: bytes[3],
            fw_patch: bytes[4],
            features_mask: u32::from_le_bytes([bytes[5], bytes[6], bytes[7], bytes[8]]),
        })
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(9);
        out.push(self.proto_ver);
        out.push(self.hw_rev as u8);
        out.push(self.fw_major);
        out.push(self.fw_minor);
        out.push(self.fw_patch);
        out.extend_from_slice(&self.features_mask.to_le_bytes());
        out
    }

    /// Encode full Tag -> Host response frame payload (`[0xE0, 0xE0, ...]`).
    pub fn to_response_payload(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(11);
        out.push(EzOpcode::GetCaps as u8);
        out.push(EzOpcode::GetCaps as u8);
        out.extend_from_slice(&self.to_bytes());
        out
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct EzStatus {
    pub batt_mv: u16,
    pub batt_pct: u8,
    pub power_flags: PowerFlags,
    pub ble_state: u8,
    pub unread_count: u16,
    pub active_transport: ActiveTransport,
}

impl EzStatus {
    /// Decode payload following `[0xE0, 0xE1]`.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, ProtoError> {
        if bytes.len() < 8 {
            return Err(ProtoError::Truncated);
        }
        Ok(Self {
            batt_mv: u16::from_le_bytes([bytes[0], bytes[1]]),
            batt_pct: bytes[2],
            power_flags: PowerFlags(bytes[3]),
            ble_state: bytes[4],
            unread_count: u16::from_le_bytes([bytes[5], bytes[6]]),
            active_transport: ActiveTransport::try_from(bytes[7])?,
        })
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(8);
        out.extend_from_slice(&self.batt_mv.to_le_bytes());
        out.push(self.batt_pct);
        out.push(self.power_flags.0);
        out.push(self.ble_state);
        out.extend_from_slice(&self.unread_count.to_le_bytes());
        out.push(self.active_transport as u8);
        out
    }

    /// Encode full Tag -> Host response frame payload (`[0xE0, 0xE1, ...]`).
    pub fn to_response_payload(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(10);
        out.push(EzOpcode::GetCaps as u8);
        out.push(EzOpcode::GetStatus as u8);
        out.extend_from_slice(&self.to_bytes());
        out
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub enum EzEvent {
    UsbAttached,
    UsbDetached,
    ButtonPressed(u8),
    ChargeChanged(bool),
    LowBattery(u8),
}

impl EzEvent {
    /// Decode event bytes following `[0xEF]`.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, ProtoError> {
        if bytes.len() < 2 {
            return Err(ProtoError::Truncated);
        }
        match bytes[0] {
            1 => Ok(Self::UsbAttached),
            2 => Ok(Self::UsbDetached),
            3 => Ok(Self::ButtonPressed(bytes[1])),
            4 => Ok(Self::ChargeChanged(bytes[1] != 0)),
            5 => Ok(Self::LowBattery(bytes[1])),
            other => Err(ProtoError::InvalidEnumValue(other)),
        }
    }

    /// Encode full Tag -> Host push payload (`[0xEF, event_id, arg]`).
    pub fn to_push_payload(self) -> [u8; 3] {
        match self {
            Self::UsbAttached => [EzOpcode::PushEvent as u8, 1, 0],
            Self::UsbDetached => [EzOpcode::PushEvent as u8, 2, 0],
            Self::ButtonPressed(clicks) => [EzOpcode::PushEvent as u8, 3, clicks],
            Self::ChargeChanged(charging) => [EzOpcode::PushEvent as u8, 4, u8::from(charging)],
            Self::LowBattery(pct) => [EzOpcode::PushEvent as u8, 5, pct],
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub enum EzCommand {
    GetCaps,
    GetStatus,
    SetPowerProfile(PowerProfile),
    SetLedConfig(LedConfig),
    SetButtonConfig(ButtonConfig),
    BleControl(BleControlAction),
    EnterDfu { mode: DfuMode, force_low_batt: bool },
    PowerOff,
}

impl EzCommand {
    pub fn to_bytes(&self) -> Vec<u8> {
        match *self {
            Self::GetCaps => vec![EzOpcode::GetCaps as u8],
            Self::GetStatus => vec![EzOpcode::GetStatus as u8],
            Self::SetPowerProfile(p) => vec![EzOpcode::SetPowerProfile as u8, p as u8],
            Self::SetLedConfig(c) => vec![
                EzOpcode::SetLedConfig as u8,
                u8::from(c.enabled),
                c.brightness.min(100),
                u8::from(c.unread_blink),
            ],
            Self::SetButtonConfig(c) => vec![
                EzOpcode::SetButtonConfig as u8,
                c.double_click_action,
                c.triple_click_action,
            ],
            Self::BleControl(a) => vec![EzOpcode::BleControl as u8, a as u8],
            Self::EnterDfu {
                mode,
                force_low_batt,
            } => vec![
                EzOpcode::EnterDfu as u8,
                mode as u8,
                u8::from(force_low_batt),
            ],
            Self::PowerOff => vec![EzOpcode::PowerOff as u8],
        }
    }

    pub fn from_bytes(bytes: &[u8]) -> Result<Self, ProtoError> {
        let Some(&op) = bytes.first() else {
            return Err(ProtoError::Truncated);
        };
        match EzOpcode::try_from(op).map_err(ProtoError::UnknownOpcode)? {
            EzOpcode::GetCaps => Ok(Self::GetCaps),
            EzOpcode::GetStatus => Ok(Self::GetStatus),
            EzOpcode::SetPowerProfile => {
                if bytes.len() < 2 {
                    return Err(ProtoError::Truncated);
                }
                Ok(Self::SetPowerProfile(PowerProfile::try_from(bytes[1])?))
            }
            EzOpcode::SetLedConfig => {
                if bytes.len() < 4 {
                    return Err(ProtoError::Truncated);
                }
                Ok(Self::SetLedConfig(LedConfig {
                    enabled: bytes[1] != 0,
                    brightness: bytes[2].min(100),
                    unread_blink: bytes[3] != 0,
                }))
            }
            EzOpcode::SetButtonConfig => {
                if bytes.len() < 3 {
                    return Err(ProtoError::Truncated);
                }
                Ok(Self::SetButtonConfig(ButtonConfig {
                    double_click_action: bytes[1],
                    triple_click_action: bytes[2],
                }))
            }
            EzOpcode::BleControl => {
                if bytes.len() < 2 {
                    return Err(ProtoError::Truncated);
                }
                Ok(Self::BleControl(BleControlAction::try_from(bytes[1])?))
            }
            EzOpcode::EnterDfu => {
                if bytes.len() < 3 {
                    return Err(ProtoError::Truncated);
                }
                Ok(Self::EnterDfu {
                    mode: DfuMode::try_from(bytes[1])?,
                    force_low_batt: bytes[2] != 0,
                })
            }
            EzOpcode::PowerOff => Ok(Self::PowerOff),
            EzOpcode::PushEvent => Err(ProtoError::UnknownOpcode(op)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn capabilities_roundtrip() {
        let caps = EzCapabilities {
            proto_ver: 1,
            hw_rev: HardwareRev::EzCoreV5,
            fw_major: 0,
            fw_minor: 1,
            fw_patch: 0,
            features_mask: 0x0000_007F,
        };
        let bytes = caps.to_bytes();
        assert_eq!(
            EzCapabilities::from_bytes(&bytes).expect("valid caps"),
            caps
        );
    }

    #[test]
    fn status_roundtrip() {
        let st = EzStatus {
            batt_mv: 4120,
            batt_pct: 92,
            power_flags: PowerFlags(PowerFlags::VBUS_PRESENT | PowerFlags::USB_CDC_READY),
            ble_state: 1,
            unread_count: 3,
            active_transport: ActiveTransport::Usb,
        };
        let bytes = st.to_bytes();
        let parsed = EzStatus::from_bytes(&bytes).expect("valid status");
        assert_eq!(parsed, st);
        assert!(parsed.power_flags.vbus_present());
        assert!(parsed.power_flags.usb_cdc_ready());
        assert!(!parsed.power_flags.charging());
    }

    #[test]
    fn command_roundtrip() {
        let cmds = [
            EzCommand::GetCaps,
            EzCommand::GetStatus,
            EzCommand::SetPowerProfile(PowerProfile::BalancedWatch),
            EzCommand::SetLedConfig(LedConfig {
                enabled: true,
                brightness: 80,
                unread_blink: true,
            }),
            EzCommand::SetButtonConfig(ButtonConfig {
                double_click_action: 1,
                triple_click_action: 2,
            }),
            EzCommand::BleControl(BleControlAction::EnterPairing60s),
            EzCommand::EnterDfu {
                mode: DfuMode::BleOtaDfu,
                force_low_batt: false,
            },
            EzCommand::PowerOff,
        ];
        for cmd in cmds {
            let wire = cmd.to_bytes();
            assert_eq!(EzCommand::from_bytes(&wire).expect("decode cmd"), cmd);
        }
    }
}
