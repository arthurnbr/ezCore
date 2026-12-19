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

/// Magic signature written in MeshCore `ADVERT` `_extra1` (`ADV_FEAT1_MASK`) identifying an ezCORE node (`"EZ"`).
pub const EZ_ADVERT_MAGIC: u16 = 0x455A;

/// Peer capability flag: supports quoted replies (`REPLY_LINK`).
pub const EZ_CAP_RICH_REPLY: u16 = 0x0001;
/// Peer capability flag: supports emoji reactions (`REACTION_ADD` / `REACTION_REMOVE`).
pub const EZ_CAP_REACTIONS: u16 = 0x0002;
/// Peer capability flag: supports future rich metadata extensions.
pub const EZ_CAP_RICH_META: u16 = 0x0004;

/// Magic header for compact `EZR1` rich messaging payloads (`"EZ"`).
pub const EZ_RICH_MAGIC: [u8; 2] = [0x45, 0x5A];
/// Rich messaging sub-protocol version (`1`).
pub const EZ_RICH_PROTO_VER: u8 = 1;
/// Maximum byte length of `EzRichPayload::data`.
pub const EZ_RICH_MAX_DATA_LEN: usize = 32;

/// Decoded 16-bit ezCORE peer capability bitmask from MeshCore `ADVERT` `_extra2` (`ADV_FEAT2_MASK`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct EzPeerCaps {
    pub raw: u16,
}

impl EzPeerCaps {
    /// ezCORE Traveler V1 default capability bitmask (`hw_family=1`, `rich_proto_ver=1`, `RICH_REPLY | REACTIONS`).
    pub const TRAVELER_V1: Self = Self { raw: 0x1103 };

    pub const fn from_raw(raw: u16) -> Self {
        Self { raw }
    }

    pub const fn new(
        rich_reply: bool,
        reactions: bool,
        rich_meta: bool,
        rich_proto_ver: u8,
        hw_family: u8,
    ) -> Self {
        let mut raw: u16 = 0;
        if rich_reply {
            raw |= EZ_CAP_RICH_REPLY;
        }
        if reactions {
            raw |= EZ_CAP_REACTIONS;
        }
        if rich_meta {
            raw |= EZ_CAP_RICH_META;
        }
        raw |= ((rich_proto_ver as u16) & 0x0F) << 8;
        raw |= ((hw_family as u16) & 0x0F) << 12;
        Self { raw }
    }

    pub const fn supports_rich_reply(self) -> bool {
        (self.raw & EZ_CAP_RICH_REPLY) != 0
    }

    pub const fn supports_reactions(self) -> bool {
        (self.raw & EZ_CAP_REACTIONS) != 0
    }

    pub const fn supports_rich_meta(self) -> bool {
        (self.raw & EZ_CAP_RICH_META) != 0
    }

    pub const fn rich_proto_ver(self) -> u8 {
        ((self.raw >> 8) & 0x0F) as u8
    }

    pub const fn hw_family(self) -> u8 {
        ((self.raw >> 12) & 0x0F) as u8
    }
}

/// Compute a deterministic 32-bit message identifier (`msg_id_32`) using standard IEEE 802.3 CRC32
/// (poly `0xEDB88320`, init `0xFFFFFFFF`, final XOR `0xFFFFFFFF`) over
/// `sender_prefix[0..6] || timestamp.to_le_bytes() || text.as_bytes()`.
pub fn compute_msg_id_32(sender_prefix: &[u8; 6], timestamp: u32, text: &str) -> u32 {
    const POLY: u32 = 0xEDB8_8320;

    fn update(mut crc: u32, bytes: &[u8]) -> u32 {
        for &b in bytes {
            crc ^= u32::from(b);
            for _ in 0..8 {
                if (crc & 1) != 0 {
                    crc = (crc >> 1) ^ POLY;
                } else {
                    crc >>= 1;
                }
            }
        }
        crc
    }

    let mut crc = 0xFFFF_FFFFu32;
    crc = update(crc, sender_prefix);
    crc = update(crc, &timestamp.to_le_bytes());
    crc = update(crc, text.as_bytes());
    !crc
}

/// Rich messaging payload kind (`EZR1` v1).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[repr(u8)]
pub enum EzRichKind {
    ReactionAdd = 1,
    ReactionRemove = 2,
    ReplyLink = 3,
}

impl TryFrom<u8> for EzRichKind {
    type Error = ProtoError;

    fn try_from(v: u8) -> Result<Self, Self::Error> {
        match v {
            1 => Ok(Self::ReactionAdd),
            2 => Ok(Self::ReactionRemove),
            3 => Ok(Self::ReplyLink),
            _ => Err(ProtoError::InvalidEnumValue(v)),
        }
    }
}

/// Compact binary rich messaging payload (`EZR1`).
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct EzRichPayload {
    pub version: u8,
    pub kind: EzRichKind,
    pub target_msg_id: u32,
    pub data: Vec<u8>,
}

impl EzRichPayload {
    pub fn reaction_add(target_msg_id: u32, emoji: &str) -> Self {
        Self {
            version: EZ_RICH_PROTO_VER,
            kind: EzRichKind::ReactionAdd,
            target_msg_id,
            data: emoji.as_bytes().to_vec(),
        }
    }

    pub fn reaction_remove(target_msg_id: u32, emoji: &str) -> Self {
        Self {
            version: EZ_RICH_PROTO_VER,
            kind: EzRichKind::ReactionRemove,
            target_msg_id,
            data: emoji.as_bytes().to_vec(),
        }
    }

    pub fn reply_link(target_msg_id: u32, reply_msg_id: u32) -> Self {
        Self {
            version: EZ_RICH_PROTO_VER,
            kind: EzRichKind::ReplyLink,
            target_msg_id,
            data: reply_msg_id.to_le_bytes().to_vec(),
        }
    }

    pub fn emoji_str(&self) -> Option<&str> {
        match self.kind {
            EzRichKind::ReactionAdd | EzRichKind::ReactionRemove => {
                core::str::from_utf8(&self.data).ok()
            }
            EzRichKind::ReplyLink => None,
        }
    }

    pub fn reply_msg_id(&self) -> Option<u32> {
        if self.kind == EzRichKind::ReplyLink && self.data.len() == 4 {
            Some(u32::from_le_bytes([
                self.data[0],
                self.data[1],
                self.data[2],
                self.data[3],
            ]))
        } else {
            None
        }
    }

    /// Encode to wire format: `[0x45, 0x5A, (version << 4) | kind, target_id_le[4], data_len, data...]`.
    pub fn encode(&self) -> Vec<u8> {
        let len = self.data.len().min(EZ_RICH_MAX_DATA_LEN);
        let mut out = Vec::with_capacity(8 + len);
        out.extend_from_slice(&EZ_RICH_MAGIC);
        out.push(((self.version & 0x0F) << 4) | ((self.kind as u8) & 0x0F));
        out.extend_from_slice(&self.target_msg_id.to_le_bytes());
        out.push(len as u8);
        out.extend_from_slice(&self.data[..len]);
        out
    }

    /// Decode from wire format, validating magic, `data.len() <= 32`, and exact buffer length.
    pub fn decode(buf: &[u8]) -> Result<Self, ProtoError> {
        if buf.len() < 8 {
            return Err(ProtoError::Truncated);
        }
        if buf[0] != EZ_RICH_MAGIC[0] {
            return Err(ProtoError::InvalidStartByte(buf[0]));
        }
        if buf[1] != EZ_RICH_MAGIC[1] {
            return Err(ProtoError::InvalidStartByte(buf[1]));
        }
        let ver_kind = buf[2];
        let version = (ver_kind >> 4) & 0x0F;
        let kind = EzRichKind::try_from(ver_kind & 0x0F)?;
        let target_msg_id = u32::from_le_bytes([buf[3], buf[4], buf[5], buf[6]]);
        let data_len = usize::from(buf[7]);
        if data_len > EZ_RICH_MAX_DATA_LEN {
            return Err(ProtoError::InvalidLength(data_len));
        }
        let expected_len = 8 + data_len;
        if buf.len() < expected_len {
            return Err(ProtoError::Truncated);
        }
        if buf.len() != expected_len {
            return Err(ProtoError::InvalidLength(buf.len()));
        }
        Ok(Self {
            version,
            kind,
            target_msg_id,
            data: buf[8..expected_len].to_vec(),
        })
    }
}

/// Destination or scope of a rich messaging payload.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub enum EzRichTarget {
    Channel(u8),
    Direct([u8; 6]),
}

/// One peer entry returned by `EZ_GET_PEER_CAPS` (`0xE8`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct EzPeerCapsEntry {
    pub pub_key_prefix: [u8; 6],
    pub caps: EzPeerCaps,
}

/// Asynchronous rich messaging push (`0xEA`, Tag -> Host).
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct EzRichPush {
    pub target: EzRichTarget,
    pub sender_prefix: [u8; 6],
    pub payload: EzRichPayload,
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
    GetPeerCaps,
    SendRich {
        target: EzRichTarget,
        payload: EzRichPayload,
    },
}

impl EzCommand {
    pub fn to_bytes(&self) -> Vec<u8> {
        match self {
            Self::GetCaps => vec![EzOpcode::GetCaps as u8],
            Self::GetStatus => vec![EzOpcode::GetStatus as u8],
            Self::SetPowerProfile(p) => vec![EzOpcode::SetPowerProfile as u8, *p as u8],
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
            Self::BleControl(a) => vec![EzOpcode::BleControl as u8, *a as u8],
            Self::EnterDfu {
                mode,
                force_low_batt,
            } => vec![
                EzOpcode::EnterDfu as u8,
                *mode as u8,
                u8::from(*force_low_batt),
            ],
            Self::PowerOff => vec![EzOpcode::PowerOff as u8],
            Self::GetPeerCaps => vec![EzOpcode::GetPeerCaps as u8],
            Self::SendRich { target, payload } => {
                let encoded = payload.encode();
                let mut out = Vec::with_capacity(2 + 6 + encoded.len());
                out.push(EzOpcode::SendRich as u8);
                match target {
                    EzRichTarget::Channel(ch_idx) => {
                        out.push(0);
                        out.push(*ch_idx);
                    }
                    EzRichTarget::Direct(prefix) => {
                        out.push(1);
                        out.extend_from_slice(prefix);
                    }
                }
                out.extend_from_slice(&encoded);
                out
            }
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
            EzOpcode::GetPeerCaps => Ok(Self::GetPeerCaps),
            EzOpcode::SendRich => {
                if bytes.len() < 2 {
                    return Err(ProtoError::Truncated);
                }
                match bytes[1] {
                    0 => {
                        if bytes.len() < 3 {
                            return Err(ProtoError::Truncated);
                        }
                        let payload = EzRichPayload::decode(&bytes[3..])?;
                        Ok(Self::SendRich {
                            target: EzRichTarget::Channel(bytes[2]),
                            payload,
                        })
                    }
                    1 => {
                        if bytes.len() < 8 {
                            return Err(ProtoError::Truncated);
                        }
                        let mut prefix = [0u8; 6];
                        prefix.copy_from_slice(&bytes[2..8]);
                        let payload = EzRichPayload::decode(&bytes[8..])?;
                        Ok(Self::SendRich {
                            target: EzRichTarget::Direct(prefix),
                            payload,
                        })
                    }
                    other => Err(ProtoError::InvalidEnumValue(other)),
                }
            }
            EzOpcode::PushRich | EzOpcode::PushEvent => Err(ProtoError::UnknownOpcode(op)),
        }
    }
}

/// Tag -> Host responses and pushes for ezCORE rich messaging & peer capability opcodes.
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub enum EzResponse {
    /// Response to `EZ_GET_PEER_CAPS` (`0xE8`).
    PeerCaps(Vec<EzPeerCapsEntry>),
    /// Asynchronous push of a decoded `EZR1` rich payload (`0xEA`).
    PushRich(EzRichPush),
}

impl EzResponse {
    pub fn to_bytes(&self) -> Vec<u8> {
        match self {
            Self::PeerCaps(entries) => {
                let count = entries.len().min(u8::MAX as usize);
                let mut out = Vec::with_capacity(2 + count * 8);
                out.push(EzOpcode::GetPeerCaps as u8);
                out.push(count as u8);
                for entry in &entries[..count] {
                    out.extend_from_slice(&entry.pub_key_prefix);
                    out.extend_from_slice(&entry.caps.raw.to_le_bytes());
                }
                out
            }
            Self::PushRich(push) => {
                let encoded = push.payload.encode();
                let mut out = Vec::with_capacity(2 + 6 + 6 + encoded.len());
                out.push(EzOpcode::PushRich as u8);
                match push.target {
                    EzRichTarget::Channel(ch_idx) => {
                        out.push(0);
                        out.push(ch_idx);
                    }
                    EzRichTarget::Direct(prefix) => {
                        out.push(1);
                        out.extend_from_slice(&prefix);
                    }
                }
                out.extend_from_slice(&push.sender_prefix);
                out.extend_from_slice(&encoded);
                out
            }
        }
    }

    pub fn from_bytes(bytes: &[u8]) -> Result<Self, ProtoError> {
        let Some(&op) = bytes.first() else {
            return Err(ProtoError::Truncated);
        };
        match EzOpcode::try_from(op).map_err(ProtoError::UnknownOpcode)? {
            EzOpcode::GetPeerCaps => {
                if bytes.len() < 2 {
                    return Err(ProtoError::Truncated);
                }
                let count = usize::from(bytes[1]);
                let expected_len = 2 + count * 8;
                if bytes.len() < expected_len {
                    return Err(ProtoError::Truncated);
                }
                if bytes.len() != expected_len {
                    return Err(ProtoError::InvalidLength(bytes.len()));
                }
                let mut entries = Vec::with_capacity(count);
                for i in 0..count {
                    let off = 2 + i * 8;
                    let mut pub_key_prefix = [0u8; 6];
                    pub_key_prefix.copy_from_slice(&bytes[off..off + 6]);
                    let caps = EzPeerCaps::from_raw(u16::from_le_bytes([
                        bytes[off + 6],
                        bytes[off + 7],
                    ]));
                    entries.push(EzPeerCapsEntry {
                        pub_key_prefix,
                        caps,
                    });
                }
                Ok(Self::PeerCaps(entries))
            }
            EzOpcode::PushRich => {
                if bytes.len() < 2 {
                    return Err(ProtoError::Truncated);
                }
                let (target, sender_off) = match bytes[1] {
                    0 => {
                        if bytes.len() < 9 {
                            return Err(ProtoError::Truncated);
                        }
                        (EzRichTarget::Channel(bytes[2]), 3)
                    }
                    1 => {
                        if bytes.len() < 14 {
                            return Err(ProtoError::Truncated);
                        }
                        let mut prefix = [0u8; 6];
                        prefix.copy_from_slice(&bytes[2..8]);
                        (EzRichTarget::Direct(prefix), 8)
                    }
                    other => return Err(ProtoError::InvalidEnumValue(other)),
                };
                let mut sender_prefix = [0u8; 6];
                sender_prefix.copy_from_slice(&bytes[sender_off..sender_off + 6]);
                let payload = EzRichPayload::decode(&bytes[sender_off + 6..])?;
                Ok(Self::PushRich(EzRichPush {
                    target,
                    sender_prefix,
                    payload,
                }))
            }
            _ => Err(ProtoError::UnknownOpcode(op)),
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
            EzCommand::GetPeerCaps,
            EzCommand::SendRich {
                target: EzRichTarget::Channel(0),
                payload: EzRichPayload::reaction_add(0xAABB_CCDD, "👍"),
            },
            EzCommand::SendRich {
                target: EzRichTarget::Direct([0x11, 0x22, 0x33, 0x44, 0x55, 0x66]),
                payload: EzRichPayload::reply_link(0x1122_3344, 0x5566_7788),
            },
        ];
        for cmd in cmds {
            let wire = cmd.to_bytes();
            assert_eq!(EzCommand::from_bytes(&wire).expect("decode cmd"), cmd);
        }
    }

    #[test]
    fn peer_caps_bitmask() {
        let caps = EzPeerCaps::TRAVELER_V1;
        assert_eq!(caps.raw, 0x1103);
        assert!(caps.supports_rich_reply());
        assert!(caps.supports_reactions());
        assert!(!caps.supports_rich_meta());
        assert_eq!(caps.rich_proto_ver(), 1);
        assert_eq!(caps.hw_family(), 1);
        assert_eq!(EzPeerCaps::new(true, true, false, 1, 1), caps);

        let full = EzPeerCaps::new(true, true, true, 2, 0xF);
        assert_eq!(full.raw, 0xF207);
        assert!(full.supports_rich_meta());
        assert_eq!(full.rich_proto_ver(), 2);
        assert_eq!(full.hw_family(), 0xF);
    }

    #[test]
    fn msg_id_32_deterministic() {
        let prefix = [0xA1, 0xB2, 0xC3, 0xD4, 0xE5, 0xF6];
        let id1 = compute_msg_id_32(&prefix, 1_700_000_000, "Hello ezCORE!");
        let id2 = compute_msg_id_32(&prefix, 1_700_000_000, "Hello ezCORE!");
        let id3 = compute_msg_id_32(&prefix, 1_700_000_001, "Hello ezCORE!");
        assert_eq!(id1, id2);
        assert_ne!(id1, id3);
    }

    #[test]
    fn rich_payload_roundtrip_and_validation() {
        let react = EzRichPayload::reaction_add(0xDEAD_BEEF, "🔥");
        assert_eq!(react.emoji_str(), Some("🔥"));
        assert_eq!(react.reply_msg_id(), None);
        let wire = react.encode();
        assert_eq!(wire.len(), 12);
        assert_eq!(EzRichPayload::decode(&wire).expect("decode react"), react);

        let rem = EzRichPayload::reaction_remove(0xDEAD_BEEF, "👍");
        assert_eq!(rem.emoji_str(), Some("👍"));
        assert_eq!(
            EzRichPayload::decode(&rem.encode()).expect("decode rem"),
            rem
        );

        let reply = EzRichPayload::reply_link(0x1234_5678, 0x9ABC_DEF0);
        assert_eq!(reply.emoji_str(), None);
        assert_eq!(reply.reply_msg_id(), Some(0x9ABC_DEF0));
        let rwire = reply.encode();
        assert_eq!(rwire.len(), 12);
        assert_eq!(EzRichPayload::decode(&rwire).expect("decode reply"), reply);

        // Bad magic
        let mut bad_magic = wire.clone();
        bad_magic[0] = 0x00;
        assert_eq!(
            EzRichPayload::decode(&bad_magic),
            Err(ProtoError::InvalidStartByte(0x00))
        );

        // Length > 32
        let mut too_long = vec![0x45, 0x5A, 0x11, 0, 0, 0, 0, 33];
        too_long.extend_from_slice(&[0u8; 33]);
        assert_eq!(
            EzRichPayload::decode(&too_long),
            Err(ProtoError::InvalidLength(33))
        );

        // Trailing bytes (not exact length)
        let mut trailing = wire.clone();
        trailing.push(0x00);
        assert_eq!(
            EzRichPayload::decode(&trailing),
            Err(ProtoError::InvalidLength(13))
        );

        // Truncated
        assert_eq!(EzRichPayload::decode(&wire[..7]), Err(ProtoError::Truncated));
        assert_eq!(
            EzRichPayload::decode(&wire[..10]),
            Err(ProtoError::Truncated)
        );
    }

    #[test]
    fn ez_response_roundtrip() {
        let caps_resp = EzResponse::PeerCaps(vec![
            EzPeerCapsEntry {
                pub_key_prefix: [0x01, 0x02, 0x03, 0x04, 0x05, 0x06],
                caps: EzPeerCaps::TRAVELER_V1,
            },
            EzPeerCapsEntry {
                pub_key_prefix: [0xAA, 0xBB, 0xCC, 0xDD, 0xEE, 0xFF],
                caps: EzPeerCaps::new(true, true, true, 1, 2),
            },
        ]);
        let wire = caps_resp.to_bytes();
        assert_eq!(EzResponse::from_bytes(&wire).expect("decode caps"), caps_resp);

        let push_ch = EzResponse::PushRich(EzRichPush {
            target: EzRichTarget::Channel(2),
            sender_prefix: [0x10, 0x20, 0x30, 0x40, 0x50, 0x60],
            payload: EzRichPayload::reaction_add(0x0102_0304, "👍"),
        });
        let pwire = push_ch.to_bytes();
        assert_eq!(EzResponse::from_bytes(&pwire).expect("decode push ch"), push_ch);

        let push_dm = EzResponse::PushRich(EzRichPush {
            target: EzRichTarget::Direct([0xAA, 0xBB, 0xCC, 0xDD, 0xEE, 0xFF]),
            sender_prefix: [0x10, 0x20, 0x30, 0x40, 0x50, 0x60],
            payload: EzRichPayload::reply_link(0x1111_2222, 0x3333_4444),
        });
        let dmwire = push_dm.to_bytes();
        assert_eq!(EzResponse::from_bytes(&dmwire).expect("decode push dm"), push_dm);
    }
}
