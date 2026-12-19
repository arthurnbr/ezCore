//! Binary wire protocol for MeshCore Companion + ezCORE vendor extensions (`0xE0..0xEF`).
//!
//! See `docs/specs/01-protocol.md` for the full specification.

#![cfg_attr(not(feature = "std"), no_std)]

extern crate alloc;

use alloc::vec::Vec;

pub mod framing;
pub mod meshcore;
pub mod opcodes;
pub mod types;
pub mod uuids;

pub use framing::{FrameDecoder, FrameDirection, decode_usb_frame, encode_usb_frame};
pub use meshcore::{
    BattAndStorage, CHANNEL_NAME_SIZE, CHANNEL_SECRET_SIZE, ChannelInfo, ChannelMessage, Contact,
    ContactMessage, DeviceInfo, IncomingFrame, MAX_PATH_SIZE, MeshCoreCommand, PUB_KEY_PREFIX_SIZE,
    PUB_KEY_SIZE, PacketStats, RadioStats, SelfInfo, SendConfirmed, SentAck, TXT_TYPE_PLAIN,
};
pub use opcodes::{EzOpcode, MeshCoreCmd, MeshCoreErrCode, MeshCoreResp};
pub use types::{
    ActiveTransport, BleControlAction, ButtonConfig, DfuMode, EZ_ADVERT_MAGIC, EZ_CAP_REACTIONS,
    EZ_CAP_RICH_META, EZ_CAP_RICH_REPLY, EZ_RICH_MAGIC, EZ_RICH_MAX_DATA_LEN, EZ_RICH_PROTO_VER,
    EzCapabilities, EzCommand, EzEvent, EzFeatures, EzPeerCaps, EzPeerCapsEntry, EzResponse,
    EzRichKind, EzRichPayload, EzRichPush, EzRichTarget, EzStatus, HardwareRev, LedConfig,
    PowerFlags, PowerProfile, ProtoError, compute_msg_id_32,
};

/// Maximum payload length in a single MeshCore / ezCORE frame.
pub const MAX_FRAME_PAYLOAD: usize = 255;

/// Convenience helper: encode an ezCORE vendor command into a raw payload (usable over BLE NUS
/// directly, or wrapped with [`encode_usb_frame`] for USB CDC).
pub fn encode_ez_command(cmd: &EzCommand) -> Vec<u8> {
    cmd.to_bytes()
}
