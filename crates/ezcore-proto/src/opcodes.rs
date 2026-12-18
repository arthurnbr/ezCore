//! MeshCore standard opcodes and ezCORE vendor extension opcodes (`0xE0..0xEF`).

/// Standard MeshCore Companion command opcodes (Host -> Tag).
#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MeshCoreCmd {
    AppStart = 0x01,
    SendTxtMsg = 0x02,
    SendChannelTxtMsg = 0x03,
    GetContacts = 0x04,
    GetDeviceTime = 0x05,
    SetDeviceTime = 0x06,
    SendSelfAdvert = 0x07,
    SyncNextMessage = 0x0A,
    GetBattAndStorage = 0x14,
}

/// Standard MeshCore Companion response / push opcodes (Tag -> Host).
#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MeshCoreResp {
    Ok = 0x00,
    Err = 0x01,
    SelfInfo = 0x05,
    PushMsgWaiting = 0x83,
}

/// ezCORE vendor extension opcodes (`0xE0..0xEF`), ignored by classic MeshCore apps.
#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EzOpcode {
    /// Request capabilities (Host -> Tag) or ezCORE response envelope (Tag -> Host).
    GetCaps = 0xE0,
    GetStatus = 0xE1,
    SetPowerProfile = 0xE2,
    SetLedConfig = 0xE3,
    SetButtonConfig = 0xE4,
    BleControl = 0xE5,
    EnterDfu = 0xE6,
    PowerOff = 0xE7,
    /// Asynchronous event pushed by the tag (Tag -> Host).
    PushEvent = 0xEF,
}

impl TryFrom<u8> for EzOpcode {
    type Error = u8;

    fn try_from(value: u8) -> Result<Self, Self::Error> {
        match value {
            0xE0 => Ok(Self::GetCaps),
            0xE1 => Ok(Self::GetStatus),
            0xE2 => Ok(Self::SetPowerProfile),
            0xE3 => Ok(Self::SetLedConfig),
            0xE4 => Ok(Self::SetButtonConfig),
            0xE5 => Ok(Self::BleControl),
            0xE6 => Ok(Self::EnterDfu),
            0xE7 => Ok(Self::PowerOff),
            0xEF => Ok(Self::PushEvent),
            other => Err(other),
        }
    }
}
