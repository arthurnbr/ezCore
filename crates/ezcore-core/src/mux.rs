//! Transport multiplexer enforcing **USB > BLE** priority with seamless handoff.
//!
//! See `docs/specs/02-power-and-connectivity.md`.

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tokio::sync::{RwLock, broadcast};

use crate::transport::{Transport, TransportError, TransportKind};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ActiveLink {
    Disconnected,
    Ble,
    Usb,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum MuxEvent {
    ActiveLinkChanged(ActiveLink),
}

struct MuxState {
    usb: Option<Arc<dyn Transport>>,
    ble: Option<Arc<dyn Transport>>,
    active: ActiveLink,
}

/// Arbitrates between a wired USB link and a wireless BLE link for the same ezCORE tag.
pub struct TransportMux {
    state: RwLock<MuxState>,
    events_tx: broadcast::Sender<MuxEvent>,
}

impl Default for TransportMux {
    fn default() -> Self {
        Self::new()
    }
}

impl TransportMux {
    pub fn new() -> Self {
        let (events_tx, _) = broadcast::channel(16);
        Self {
            state: RwLock::new(MuxState {
                usb: None,
                ble: None,
                active: ActiveLink::Disconnected,
            }),
            events_tx,
        }
    }

    pub fn subscribe(&self) -> broadcast::Receiver<MuxEvent> {
        self.events_tx.subscribe()
    }

    pub async fn active_link(&self) -> ActiveLink {
        self.state.read().await.active
    }

    /// Attach a USB or BLE transport. USB always takes immediate priority over BLE.
    pub async fn attach(&self, transport: Arc<dyn Transport>) {
        let mut st = self.state.write().await;
        match transport.kind() {
            TransportKind::Usb => st.usb = Some(transport),
            TransportKind::Ble => st.ble = Some(transport),
        }
        self.recompute_active(&mut st);
    }

    /// Detach a transport (e.g. tag lifted off dock). Falls back to BLE if available.
    pub async fn detach(&self, kind: TransportKind) {
        let mut st = self.state.write().await;
        match kind {
            TransportKind::Usb => st.usb = None,
            TransportKind::Ble => st.ble = None,
        }
        self.recompute_active(&mut st);
    }

    /// Send a payload over the currently prioritized transport (`USB > BLE`).
    pub async fn send_payload(&self, payload: &[u8]) -> Result<TransportKind, TransportError> {
        let chosen = {
            let st = self.state.read().await;
            if let Some(usb) = st.usb.as_ref().filter(|t| t.is_connected()) {
                Some(Arc::clone(usb))
            } else {
                st.ble.as_ref().filter(|t| t.is_connected()).cloned()
            }
        };

        let Some(transport) = chosen else {
            return Err(TransportError::Disconnected);
        };
        transport.send_payload(payload).await?;
        Ok(transport.kind())
    }

    fn recompute_active(&self, st: &mut MuxState) {
        let next = if st.usb.as_ref().is_some_and(|t| t.is_connected()) {
            ActiveLink::Usb
        } else if st.ble.as_ref().is_some_and(|t| t.is_connected()) {
            ActiveLink::Ble
        } else {
            ActiveLink::Disconnected
        };
        if next != st.active {
            st.active = next;
            let _ = self.events_tx.send(MuxEvent::ActiveLinkChanged(next));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use async_trait::async_trait;
    use tokio::sync::Mutex;

    struct MockTransport {
        kind: TransportKind,
        sent: Mutex<Vec<Vec<u8>>>,
    }

    impl MockTransport {
        fn new(kind: TransportKind) -> Arc<Self> {
            Arc::new(Self {
                kind,
                sent: Mutex::new(Vec::new()),
            })
        }
    }

    #[async_trait]
    impl Transport for MockTransport {
        fn kind(&self) -> TransportKind {
            self.kind
        }
        fn device_id(&self) -> &str {
            "mock-ezcore"
        }
        fn is_connected(&self) -> bool {
            true
        }
        async fn send_payload(&self, payload: &[u8]) -> Result<(), TransportError> {
            self.sent.lock().await.push(payload.to_vec());
            Ok(())
        }
        async fn recv_payload(&self) -> Result<Vec<u8>, TransportError> {
            Err(TransportError::Timeout)
        }
    }

    #[tokio::test]
    async fn usb_preempts_ble_and_falls_back_on_detach() {
        let mux = TransportMux::new();
        let mut rx = mux.subscribe();

        let ble = MockTransport::new(TransportKind::Ble);
        let usb = MockTransport::new(TransportKind::Usb);

        // 1. Connect BLE
        mux.attach(ble.clone()).await;
        assert_eq!(mux.active_link().await, ActiveLink::Ble);
        assert_eq!(rx.recv().await.unwrap(), MuxEvent::ActiveLinkChanged(ActiveLink::Ble));
        assert_eq!(mux.send_payload(&[0xE0]).await.unwrap(), TransportKind::Ble);

        // 2. Place tag on USB dock -> USB takes priority
        mux.attach(usb.clone()).await;
        assert_eq!(mux.active_link().await, ActiveLink::Usb);
        assert_eq!(rx.recv().await.unwrap(), MuxEvent::ActiveLinkChanged(ActiveLink::Usb));
        assert_eq!(mux.send_payload(&[0xE1]).await.unwrap(), TransportKind::Usb);

        // 3. Lift tag off dock -> seamless fallback to BLE
        mux.detach(TransportKind::Usb).await;
        assert_eq!(mux.active_link().await, ActiveLink::Ble);
        assert_eq!(rx.recv().await.unwrap(), MuxEvent::ActiveLinkChanged(ActiveLink::Ble));
        assert_eq!(mux.send_payload(&[0x07]).await.unwrap(), TransportKind::Ble);

        assert_eq!(ble.sent.lock().await.len(), 2);
        assert_eq!(usb.sent.lock().await.len(), 1);
    }
}
