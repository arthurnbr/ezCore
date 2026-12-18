//! Platform-agnostic async transport trait for BLE NUS and USB CDC.

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum TransportKind {
    Ble,
    Usb,
}

#[derive(Debug, Error)]
pub enum TransportError {
    #[error("transport is disconnected")]
    Disconnected,
    #[error("i/o error: {0}")]
    Io(String),
    #[error("timeout waiting for device response")]
    Timeout,
}

#[async_trait]
pub trait Transport: Send + Sync {
    fn kind(&self) -> TransportKind;
    fn device_id(&self) -> &str;
    fn is_connected(&self) -> bool;

    /// Send a raw MeshCore / ezCORE payload (framing is handled by the USB adapter if needed).
    async fn send_payload(&self, payload: &[u8]) -> Result<(), TransportError>;

    /// Receive the next complete payload from the device.
    async fn recv_payload(&self) -> Result<Vec<u8>, TransportError>;
}
