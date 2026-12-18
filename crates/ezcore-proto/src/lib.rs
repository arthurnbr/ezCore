//! Binary wire protocol for MeshCore Companion + ezCORE vendor extensions (`0xE0..0xEF`).
//!
//! See `docs/specs/01-protocol.md` for the full specification.

#![cfg_attr(not(feature = "std"), no_std)]

extern crate alloc;

use alloc::vec::Vec;

pub mod uuids;
pub mod framing;
pub mod opcodes;
pub mod types;

pub use framing::{FrameDecoder, FrameDirection, decode_usb_frame, encode_usb_frame};
pub use opcodes::{EzOpcode, MeshCoreCmd, MeshCoreResp};
pub use types::{
    ActiveTransport, BleControlAction, ButtonConfig, DfuMode, EzCapabilities, EzCommand, EzEvent,
    EzStatus, HardwareRev, LedConfig, PowerFlags, PowerProfile, ProtoError,
};

/// Maximum payload length in a single MeshCore / ezCORE frame.
pub const MAX_FRAME_PAYLOAD: usize = 255;

/// Convenience helper: encode an ezCORE vendor command into a raw payload (usable over BLE NUS
/// directly, or wrapped with [`encode_usb_frame`] for USB CDC).
pub fn encode_ez_command(cmd: &EzCommand) -> Vec<u8> {
    cmd.to_bytes()
}
