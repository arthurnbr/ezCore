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
    SetAdvertName = 0x08,
    AddUpdateContact = 0x09,
    SyncNextMessage = 0x0A,
    SetRadioParams = 0x0B,
    SetRadioTxPower = 0x0C,
    ResetPath = 0x0D,
    RemoveContact = 0x0F,
    Reboot = 0x13,
    GetBattAndStorage = 0x14,
    DeviceQuery = 0x16,
    GetChannel = 0x1F,
    SetChannel = 0x20,
    GetStats = 0x38,
}

/// Standard MeshCore Companion response / push opcodes (Tag -> Host).
#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MeshCoreResp {
    Ok = 0x00,
    Err = 0x01,
    ContactsStart = 0x02,
    Contact = 0x03,
    EndOfContacts = 0x04,
    SelfInfo = 0x05,
    Sent = 0x06,
    ContactMsgRecv = 0x07,
    ChannelMsgRecv = 0x08,
    CurrTime = 0x09,
    NoMoreMessages = 0x0A,
    BattAndStorage = 0x0C,
    DeviceInfo = 0x0D,
    ContactMsgRecvV3 = 0x10,
    ChannelMsgRecvV3 = 0x11,
    ChannelInfo = 0x12,
    Stats = 0x18,
    PushAdvert = 0x80,
    PushPathUpdated = 0x81,
    PushSendConfirmed = 0x82,
    PushMsgWaiting = 0x83,
    PushNewAdvert = 0x8A,
}

/// Standard MeshCore error codes (+ ezCORE vendor error codes).
#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub enum MeshCoreErrCode {
    UnsupportedCmd = 1,
    NotFound = 2,
    TableFull = 3,
    BadState = 4,
    FileIoError = 5,
    IllegalArg = 6,
    /// ezCORE vendor error: battery below minimum threshold for DFU.
    EzLowBattery = 0x10,
    Unknown(u8),
}

impl From<u8> for MeshCoreErrCode {
    fn from(code: u8) -> Self {
        match code {
            1 => Self::UnsupportedCmd,
            2 => Self::NotFound,
            3 => Self::TableFull,
            4 => Self::BadState,
            5 => Self::FileIoError,
            6 => Self::IllegalArg,
            0x10 => Self::EzLowBattery,
            other => Self::Unknown(other),
        }
    }
}

impl MeshCoreErrCode {
    pub fn as_u8(self) -> u8 {
        match self {
            Self::UnsupportedCmd => 1,
            Self::NotFound => 2,
            Self::TableFull => 3,
            Self::BadState => 4,
            Self::FileIoError => 5,
            Self::IllegalArg => 6,
            Self::EzLowBattery => 0x10,
            Self::Unknown(v) => v,
        }
    }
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
    /// Query known ezCORE peer capability bitmasks (`0xE8`).
    GetPeerCaps = 0xE8,
    /// Send a compact `EZR1` rich messaging payload (`0xE9`).
    SendRich = 0xE9,
    /// Asynchronous rich messaging push from firmware to host (`0xEA`).
    PushRich = 0xEA,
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
            0xE8 => Ok(Self::GetPeerCaps),
            0xE9 => Ok(Self::SendRich),
            0xEA => Ok(Self::PushRich),
            0xEF => Ok(Self::PushEvent),
            other => Err(other),
        }
    }
}
