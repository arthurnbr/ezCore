//! Standard MeshCore Companion binary codec (byte-for-byte compatible with upstream `MyMesh.cpp`).

use alloc::string::String;
use alloc::vec;
use alloc::vec::Vec;

use crate::opcodes::{EzOpcode, MeshCoreCmd, MeshCoreErrCode, MeshCoreResp};
use crate::types::{EzCapabilities, EzEvent, EzStatus, ProtoError};

pub const PUB_KEY_SIZE: usize = 32;
pub const PUB_KEY_PREFIX_SIZE: usize = 6;
pub const MAX_PATH_SIZE: usize = 64;
pub const CHANNEL_NAME_SIZE: usize = 32;
pub const CHANNEL_SECRET_SIZE: usize = 16;

/// MeshCore text message types.
pub const TXT_TYPE_PLAIN: u8 = 0;

/// Node identity & radio state returned by `RESP_SELF_INFO` (`0x05`).
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct SelfInfo {
    pub adv_type: u8,
    pub tx_power_dbm: i8,
    pub max_tx_power_dbm: i8,
    pub pub_key: [u8; PUB_KEY_SIZE],
    pub lat_e6: i32,
    pub lon_e6: i32,
    pub multi_acks: u8,
    pub advert_loc_policy: u8,
    pub telemetry_modes: u8,
    pub manual_add_contacts: u8,
    pub freq_khz: u32,
    pub bw_hz: u32,
    pub sf: u8,
    pub cr: u8,
    pub node_name: String,
}

/// Device metadata returned by `RESP_DEVICE_INFO` (`0x0D`).
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct DeviceInfo {
    pub firmware_ver_code: u8,
    pub max_contacts: u16,
    pub max_channels: u8,
    pub ble_pin: u32,
    pub build_date: String,
    pub manufacturer: String,
    pub firmware_version: String,
}

/// Contact entry returned by `RESP_CONTACT` (`0x03`).
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Contact {
    pub pub_key: [u8; PUB_KEY_SIZE],
    pub contact_type: u8,
    pub flags: u8,
    pub out_path_len: u8,
    pub out_path: Vec<u8>,
    pub name: String,
    pub last_advert_timestamp: u32,
    pub lat_e6: i32,
    pub lon_e6: i32,
    pub lastmod: u32,
}

impl Contact {
    pub fn pub_key_prefix(&self) -> [u8; PUB_KEY_PREFIX_SIZE] {
        let mut prefix = [0u8; PUB_KEY_PREFIX_SIZE];
        prefix.copy_from_slice(&self.pub_key[..PUB_KEY_PREFIX_SIZE]);
        prefix
    }
}

/// Channel info returned by `RESP_CHANNEL_INFO` (`0x12`).
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct ChannelInfo {
    pub index: u8,
    pub name: String,
    pub secret: [u8; CHANNEL_SECRET_SIZE],
}

/// Reply to `CMD_SEND_TXT_MSG` (`0x06`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct SentAck {
    pub is_flood: bool,
    pub expected_ack: u32,
    pub est_timeout_ms: u32,
}

/// Direct text message received (`0x07` or `0x10` v3).
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct ContactMessage {
    pub pub_key_prefix: [u8; PUB_KEY_PREFIX_SIZE],
    pub path_len: u8,
    pub txt_type: u8,
    pub sender_timestamp: u32,
    pub snr_x4: Option<i8>,
    pub text: String,
}

/// Channel text message received (`0x08` or `0x11` v3).
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct ChannelMessage {
    pub channel_idx: u8,
    pub path_len: u8,
    pub txt_type: u8,
    pub timestamp: u32,
    pub snr_x4: Option<i8>,
    pub text: String,
}

/// Battery & storage telemetry (`0x0C`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct BattAndStorage {
    pub batt_mv: u16,
    pub used_kb: u32,
    pub total_kb: u32,
}

/// Confirmation push (`0x82`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct SendConfirmed {
    pub ack_code: u32,
    pub round_trip_ms: u32,
}

/// Radio hardware stats returned by `CMD_GET_STATS(1 = STATS_TYPE_RADIO)` (`0x18, 0x01`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct RadioStats {
    pub noise_floor_dbm: i16,
    pub last_rssi_dbm: i8,
    pub last_snr_x4: i8,
    pub tx_air_secs: u32,
    pub rx_air_secs: u32,
}

/// Packet counters returned by `CMD_GET_STATS(2 = STATS_TYPE_PACKETS)` (`0x18, 0x02`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct PacketStats {
    pub recv_packets: u32,
    pub sent_packets: u32,
}

/// Standard MeshCore Host -> Tag commands.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MeshCoreCommand {
    DeviceQuery {
        app_target_ver: u8,
    },
    AppStart {
        app_name: String,
    },
    SendTxtMsg {
        txt_type: u8,
        attempt: u8,
        timestamp: u32,
        pub_key_prefix: [u8; PUB_KEY_PREFIX_SIZE],
        text: String,
    },
    SendChannelTxtMsg {
        txt_type: u8,
        channel_idx: u8,
        timestamp: u32,
        text: String,
    },
    GetContacts {
        since: Option<u32>,
    },
    GetDeviceTime,
    SetDeviceTime(u32),
    SendSelfAdvert {
        flood: bool,
    },
    SetAdvertName(String),
    SyncNextMessage,
    SetRadioParams {
        freq_khz: u32,
        bw_hz: u32,
        sf: u8,
        cr: u8,
    },
    GetBattAndStorage,
    GetChannel(u8),
    SetChannel {
        index: u8,
        name: String,
        secret: [u8; CHANNEL_SECRET_SIZE],
    },
    GetStats(u8),
}

impl MeshCoreCommand {
    pub fn to_bytes(&self) -> Vec<u8> {
        match self {
            Self::DeviceQuery { app_target_ver } => {
                vec![MeshCoreCmd::DeviceQuery as u8, *app_target_ver]
            }
            Self::AppStart { app_name } => {
                let mut out = Vec::with_capacity(8 + app_name.len());
                out.push(MeshCoreCmd::AppStart as u8);
                out.extend_from_slice(&[0u8; 7]);
                out.extend_from_slice(app_name.as_bytes());
                out
            }
            Self::SendTxtMsg {
                txt_type,
                attempt,
                timestamp,
                pub_key_prefix,
                text,
            } => {
                let mut out = Vec::with_capacity(13 + text.len());
                out.push(MeshCoreCmd::SendTxtMsg as u8);
                out.push(*txt_type);
                out.push(*attempt);
                out.extend_from_slice(&timestamp.to_le_bytes());
                out.extend_from_slice(pub_key_prefix);
                out.extend_from_slice(text.as_bytes());
                out
            }
            Self::SendChannelTxtMsg {
                txt_type,
                channel_idx,
                timestamp,
                text,
            } => {
                let mut out = Vec::with_capacity(7 + text.len());
                out.push(MeshCoreCmd::SendChannelTxtMsg as u8);
                out.push(*txt_type);
                out.push(*channel_idx);
                out.extend_from_slice(&timestamp.to_le_bytes());
                out.extend_from_slice(text.as_bytes());
                out
            }
            Self::GetContacts { since } => {
                let mut out = Vec::with_capacity(5);
                out.push(MeshCoreCmd::GetContacts as u8);
                if let Some(ts) = since {
                    out.extend_from_slice(&ts.to_le_bytes());
                }
                out
            }
            Self::GetDeviceTime => vec![MeshCoreCmd::GetDeviceTime as u8],
            Self::SetDeviceTime(ts) => {
                let mut out = Vec::with_capacity(5);
                out.push(MeshCoreCmd::SetDeviceTime as u8);
                out.extend_from_slice(&ts.to_le_bytes());
                out
            }
            Self::SendSelfAdvert { flood } => {
                vec![MeshCoreCmd::SendSelfAdvert as u8, u8::from(*flood)]
            }
            Self::SetAdvertName(name) => {
                let mut out = Vec::with_capacity(1 + name.len());
                out.push(MeshCoreCmd::SetAdvertName as u8);
                out.extend_from_slice(name.as_bytes());
                out
            }
            Self::SyncNextMessage => vec![MeshCoreCmd::SyncNextMessage as u8],
            Self::SetRadioParams {
                freq_khz,
                bw_hz,
                sf,
                cr,
            } => {
                let mut out = Vec::with_capacity(11);
                out.push(MeshCoreCmd::SetRadioParams as u8);
                out.extend_from_slice(&freq_khz.to_le_bytes());
                out.extend_from_slice(&bw_hz.to_le_bytes());
                out.push(*sf);
                out.push(*cr);
                out
            }
            Self::GetBattAndStorage => vec![MeshCoreCmd::GetBattAndStorage as u8],
            Self::GetChannel(idx) => vec![MeshCoreCmd::GetChannel as u8, *idx],
            Self::SetChannel {
                index,
                name,
                secret,
            } => {
                let mut out = Vec::with_capacity(2 + CHANNEL_NAME_SIZE + CHANNEL_SECRET_SIZE);
                out.push(MeshCoreCmd::SetChannel as u8);
                out.push(*index);
                let mut name_buf = [0u8; CHANNEL_NAME_SIZE];
                let copy_len = name.len().min(CHANNEL_NAME_SIZE - 1);
                name_buf[..copy_len].copy_from_slice(&name.as_bytes()[..copy_len]);
                out.extend_from_slice(&name_buf);
                out.extend_from_slice(secret);
                out
            }
            Self::GetStats(stats_type) => vec![MeshCoreCmd::GetStats as u8, *stats_type],
        }
    }
}

/// Decoded Tag -> Host payload (covering both standard MeshCore and ezCORE vendor frames).
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub enum IncomingFrame {
    Ok,
    Err(MeshCoreErrCode),
    ContactsStart { total_count: u32 },
    Contact(Contact),
    EndOfContacts { most_recent_lastmod: u32 },
    SelfInfo(SelfInfo),
    Sent(SentAck),
    ContactMsgRecv(ContactMessage),
    ChannelMsgRecv(ChannelMessage),
    CurrTime(u32),
    NoMoreMessages,
    BattAndStorage(BattAndStorage),
    DeviceInfo(DeviceInfo),
    ChannelInfo(ChannelInfo),
    RadioStats(RadioStats),
    PacketStats(PacketStats),
    PushAdvert([u8; PUB_KEY_SIZE]),
    PushPathUpdated([u8; PUB_KEY_SIZE]),
    PushSendConfirmed(SendConfirmed),
    PushMsgWaiting,
    EzCaps(EzCapabilities),
    EzStatus(EzStatus),
    EzEvent(EzEvent),
    Unknown { opcode: u8, data: Vec<u8> },
}

fn cstr_trim(bytes: &[u8]) -> String {
    let end = bytes.iter().position(|&b| b == 0).unwrap_or(bytes.len());
    String::from_utf8_lossy(&bytes[..end]).into_owned()
}

fn read_u16_le(b: &[u8], off: usize) -> Result<u16, ProtoError> {
    let slice = b.get(off..off + 2).ok_or(ProtoError::Truncated)?;
    Ok(u16::from_le_bytes([slice[0], slice[1]]))
}

fn read_u32_le(b: &[u8], off: usize) -> Result<u32, ProtoError> {
    let slice = b.get(off..off + 4).ok_or(ProtoError::Truncated)?;
    Ok(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn read_i32_le(b: &[u8], off: usize) -> Result<i32, ProtoError> {
    let slice = b.get(off..off + 4).ok_or(ProtoError::Truncated)?;
    Ok(i32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

impl IncomingFrame {
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, ProtoError> {
        let Some(&opcode) = bytes.first() else {
            return Err(ProtoError::Truncated);
        };

        if opcode == MeshCoreResp::Ok as u8 {
            return Ok(Self::Ok);
        }
        if opcode == MeshCoreResp::Err as u8 {
            let code = bytes.get(1).copied().unwrap_or(0);
            return Ok(Self::Err(MeshCoreErrCode::from(code)));
        }
        if opcode == MeshCoreResp::ContactsStart as u8 {
            return Ok(Self::ContactsStart {
                total_count: read_u32_le(bytes, 1)?,
            });
        }
        if opcode == MeshCoreResp::Contact as u8 {
            // 1 + 32 + 1 + 1 + 1 + 64 + 32 + 4 + 4 + 4 + 4 = 148 bytes
            if bytes.len() < 148 {
                return Err(ProtoError::Truncated);
            }
            let mut pub_key = [0u8; PUB_KEY_SIZE];
            pub_key.copy_from_slice(&bytes[1..33]);
            let contact_type = bytes[33];
            let flags = bytes[34];
            let out_path_len = bytes[35];
            let path_slice_len = if out_path_len == 0xFF {
                0
            } else {
                (out_path_len as usize).min(MAX_PATH_SIZE)
            };
            let out_path = bytes[36..36 + path_slice_len].to_vec();
            let name = cstr_trim(&bytes[100..132]);
            let last_advert_timestamp = read_u32_le(bytes, 132)?;
            let lat_e6 = read_i32_le(bytes, 136)?;
            let lon_e6 = read_i32_le(bytes, 140)?;
            let lastmod = read_u32_le(bytes, 144)?;
            return Ok(Self::Contact(Contact {
                pub_key,
                contact_type,
                flags,
                out_path_len,
                out_path,
                name,
                last_advert_timestamp,
                lat_e6,
                lon_e6,
                lastmod,
            }));
        }
        if opcode == MeshCoreResp::EndOfContacts as u8 {
            return Ok(Self::EndOfContacts {
                most_recent_lastmod: read_u32_le(bytes, 1)?,
            });
        }
        if opcode == MeshCoreResp::SelfInfo as u8 {
            // Minimum layout matching MyMesh.cpp: 1 + 3 + 32 + 8 + 4 + 8 + 2 = 58 bytes + name
            if bytes.len() < 58 {
                return Err(ProtoError::Truncated);
            }
            let mut pub_key = [0u8; PUB_KEY_SIZE];
            pub_key.copy_from_slice(&bytes[4..36]);
            return Ok(Self::SelfInfo(SelfInfo {
                adv_type: bytes[1],
                tx_power_dbm: bytes[2] as i8,
                max_tx_power_dbm: bytes[3] as i8,
                pub_key,
                lat_e6: read_i32_le(bytes, 36)?,
                lon_e6: read_i32_le(bytes, 40)?,
                multi_acks: bytes[44],
                advert_loc_policy: bytes[45],
                telemetry_modes: bytes[46],
                manual_add_contacts: bytes[47],
                freq_khz: read_u32_le(bytes, 48)?,
                bw_hz: read_u32_le(bytes, 52)?,
                sf: bytes[56],
                cr: bytes[57],
                node_name: cstr_trim(&bytes[58..]),
            }));
        }
        if opcode == MeshCoreResp::Sent as u8 {
            if bytes.len() < 10 {
                return Err(ProtoError::Truncated);
            }
            return Ok(Self::Sent(SentAck {
                is_flood: bytes[1] != 0,
                expected_ack: read_u32_le(bytes, 2)?,
                est_timeout_ms: read_u32_le(bytes, 6)?,
            }));
        }
        if opcode == MeshCoreResp::ContactMsgRecv as u8 {
            if bytes.len() < 13 {
                return Err(ProtoError::Truncated);
            }
            let mut pub_key_prefix = [0u8; PUB_KEY_PREFIX_SIZE];
            pub_key_prefix.copy_from_slice(&bytes[1..7]);
            return Ok(Self::ContactMsgRecv(ContactMessage {
                pub_key_prefix,
                path_len: bytes[7],
                txt_type: bytes[8],
                sender_timestamp: read_u32_le(bytes, 9)?,
                snr_x4: None,
                text: String::from_utf8_lossy(&bytes[13..]).into_owned(),
            }));
        }
        if opcode == MeshCoreResp::ContactMsgRecvV3 as u8 {
            if bytes.len() < 16 {
                return Err(ProtoError::Truncated);
            }
            let mut pub_key_prefix = [0u8; PUB_KEY_PREFIX_SIZE];
            pub_key_prefix.copy_from_slice(&bytes[4..10]);
            return Ok(Self::ContactMsgRecv(ContactMessage {
                pub_key_prefix,
                path_len: bytes[10],
                txt_type: bytes[11],
                sender_timestamp: read_u32_le(bytes, 12)?,
                snr_x4: Some(bytes[1] as i8),
                text: String::from_utf8_lossy(&bytes[16..]).into_owned(),
            }));
        }
        if opcode == MeshCoreResp::ChannelMsgRecv as u8 {
            if bytes.len() < 8 {
                return Err(ProtoError::Truncated);
            }
            return Ok(Self::ChannelMsgRecv(ChannelMessage {
                channel_idx: bytes[1],
                path_len: bytes[2],
                txt_type: bytes[3],
                timestamp: read_u32_le(bytes, 4)?,
                snr_x4: None,
                text: String::from_utf8_lossy(&bytes[8..]).into_owned(),
            }));
        }
        if opcode == MeshCoreResp::ChannelMsgRecvV3 as u8 {
            if bytes.len() < 11 {
                return Err(ProtoError::Truncated);
            }
            return Ok(Self::ChannelMsgRecv(ChannelMessage {
                channel_idx: bytes[4],
                path_len: bytes[5],
                txt_type: bytes[6],
                timestamp: read_u32_le(bytes, 7)?,
                snr_x4: Some(bytes[1] as i8),
                text: String::from_utf8_lossy(&bytes[11..]).into_owned(),
            }));
        }
        if opcode == MeshCoreResp::CurrTime as u8 {
            return Ok(Self::CurrTime(read_u32_le(bytes, 1)?));
        }
        if opcode == MeshCoreResp::NoMoreMessages as u8 {
            return Ok(Self::NoMoreMessages);
        }
        if opcode == MeshCoreResp::BattAndStorage as u8 {
            if bytes.len() < 11 {
                return Err(ProtoError::Truncated);
            }
            return Ok(Self::BattAndStorage(BattAndStorage {
                batt_mv: read_u16_le(bytes, 1)?,
                used_kb: read_u32_le(bytes, 3)?,
                total_kb: read_u32_le(bytes, 7)?,
            }));
        }
        if opcode == MeshCoreResp::DeviceInfo as u8 {
            if bytes.len() < 80 {
                return Err(ProtoError::Truncated);
            }
            return Ok(Self::DeviceInfo(DeviceInfo {
                firmware_ver_code: bytes[1],
                max_contacts: u16::from(bytes[2]) * 2,
                max_channels: bytes[3],
                ble_pin: read_u32_le(bytes, 4)?,
                build_date: cstr_trim(&bytes[8..20]),
                manufacturer: cstr_trim(&bytes[20..60]),
                firmware_version: cstr_trim(&bytes[60..80]),
            }));
        }
        if opcode == MeshCoreResp::ChannelInfo as u8 {
            if bytes.len() < 2 + CHANNEL_NAME_SIZE + CHANNEL_SECRET_SIZE {
                return Err(ProtoError::Truncated);
            }
            let mut secret = [0u8; CHANNEL_SECRET_SIZE];
            secret.copy_from_slice(&bytes[34..50]);
            return Ok(Self::ChannelInfo(ChannelInfo {
                index: bytes[1],
                name: cstr_trim(&bytes[2..34]),
                secret,
            }));
        }
        if opcode == MeshCoreResp::Stats as u8 {
            if bytes.len() < 2 {
                return Err(ProtoError::Truncated);
            }
            match bytes[1] {
                1 => {
                    if bytes.len() < 14 {
                        return Err(ProtoError::Truncated);
                    }
                    let noise_floor_dbm = i16::from_le_bytes([bytes[2], bytes[3]]);
                    return Ok(Self::RadioStats(RadioStats {
                        noise_floor_dbm,
                        last_rssi_dbm: bytes[4] as i8,
                        last_snr_x4: bytes[5] as i8,
                        tx_air_secs: read_u32_le(bytes, 6)?,
                        rx_air_secs: read_u32_le(bytes, 10)?,
                    }));
                }
                2 => {
                    if bytes.len() < 10 {
                        return Err(ProtoError::Truncated);
                    }
                    return Ok(Self::PacketStats(PacketStats {
                        recv_packets: read_u32_le(bytes, 2)?,
                        sent_packets: read_u32_le(bytes, 6)?,
                    }));
                }
                _ => {
                    return Ok(Self::Unknown {
                        opcode,
                        data: bytes[1..].to_vec(),
                    });
                }
            }
        }
        if opcode == MeshCoreResp::PushAdvert as u8 {
            if bytes.len() < 1 + PUB_KEY_SIZE {
                return Err(ProtoError::Truncated);
            }
            let mut pub_key = [0u8; PUB_KEY_SIZE];
            pub_key.copy_from_slice(&bytes[1..33]);
            return Ok(Self::PushAdvert(pub_key));
        }
        if opcode == MeshCoreResp::PushPathUpdated as u8 {
            if bytes.len() < 1 + PUB_KEY_SIZE {
                return Err(ProtoError::Truncated);
            }
            let mut pub_key = [0u8; PUB_KEY_SIZE];
            pub_key.copy_from_slice(&bytes[1..33]);
            return Ok(Self::PushPathUpdated(pub_key));
        }
        if opcode == MeshCoreResp::PushSendConfirmed as u8 {
            if bytes.len() < 9 {
                return Err(ProtoError::Truncated);
            }
            return Ok(Self::PushSendConfirmed(SendConfirmed {
                ack_code: read_u32_le(bytes, 1)?,
                round_trip_ms: read_u32_le(bytes, 5)?,
            }));
        }
        if opcode == MeshCoreResp::PushMsgWaiting as u8 {
            return Ok(Self::PushMsgWaiting);
        }
        if opcode == EzOpcode::GetCaps as u8 {
            if bytes.len() < 2 {
                return Err(ProtoError::Truncated);
            }
            match bytes[1] {
                x if x == EzOpcode::GetCaps as u8 => {
                    return Ok(Self::EzCaps(EzCapabilities::from_bytes(&bytes[2..])?));
                }
                x if x == EzOpcode::GetStatus as u8 => {
                    return Ok(Self::EzStatus(EzStatus::from_bytes(&bytes[2..])?));
                }
                other => return Err(ProtoError::UnknownOpcode(other)),
            }
        }
        if opcode == EzOpcode::PushEvent as u8 {
            return Ok(Self::EzEvent(EzEvent::from_bytes(&bytes[1..])?));
        }

        Ok(Self::Unknown {
            opcode,
            data: bytes[1..].to_vec(),
        })
    }
}
