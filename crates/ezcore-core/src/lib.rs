//! Shared ezCORE client engine.
//!
//! Platform adapters (Desktop `btleplug`/`serialport`, Mobile Swift/Kotlin, Web WASM)
//! implement [`transport::Transport`], while [`mux::TransportMux`] enforces automatic
//! **USB > BLE** priority and seamless handoff.

pub mod mux;
pub mod ota;
pub mod transport;

pub use mux::{ActiveLink, MuxEvent, TransportMux};
pub use ota::{MIN_OTA_BATTERY_PCT, OtaError, OtaPlan, OtaProgress, check_ota_preconditions};
pub use transport::{Transport, TransportError, TransportKind};
