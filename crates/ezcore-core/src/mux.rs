//! Transport multiplexer enforcing **USB > BLE** priority with seamless handoff.
//!
//! See `docs/specs/02-power-and-connectivity.md`.

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tokio::sync::{Notify, RwLock, broadcast};
use tracing::{debug, info, warn};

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
    TransportDetached(TransportKind),
}

struct MuxState {
    usb: Option<Arc<dyn Transport>>,
    ble: Option<Arc<dyn Transport>>,
    active: ActiveLink,
    pub_key: Option<[u8; 32]>,
}

/// Arbitrates between a wired USB link and a wireless BLE link for the same ezCORE tag.
pub struct TransportMux {
    state: RwLock<MuxState>,
    events_tx: broadcast::Sender<MuxEvent>,
    topology_changed: Notify,
}

impl Default for TransportMux {
    fn default() -> Self {
        Self::new()
    }
}

impl TransportMux {
    pub fn new() -> Self {
        let (events_tx, _) = broadcast::channel(64);
        Self {
            state: RwLock::new(MuxState {
                usb: None,
                ble: None,
                active: ActiveLink::Disconnected,
                pub_key: None,
            }),
            events_tx,
            topology_changed: Notify::new(),
        }
    }

    pub fn subscribe(&self) -> broadcast::Receiver<MuxEvent> {
        self.events_tx.subscribe()
    }

    pub async fn active_link(&self) -> ActiveLink {
        self.state.read().await.active
    }

    /// Associate the node's 32-byte MeshCore public key with this mux so USB and BLE links
    /// can be verified as belonging to the same physical ezCORE tag.
    pub async fn set_device_identity(&self, pub_key: [u8; 32]) {
        self.state.write().await.pub_key = Some(pub_key);
    }

    /// Retrieve the node's 32-byte public key if learned via handshake.
    pub async fn device_identity(&self) -> Option<[u8; 32]> {
        self.state.read().await.pub_key
    }

    /// Returns `true` if no identity is locked yet or if `pub_key` matches the locked identity.
    pub async fn matches_identity(&self, pub_key: &[u8; 32]) -> bool {
        self.state
            .read()
            .await
            .pub_key
            .is_none_or(|existing| &existing == pub_key)
    }

    /// Returns `true` if a connected transport of `kind` is currently attached.
    pub async fn has_transport(&self, kind: TransportKind) -> bool {
        let st = self.state.read().await;
        match kind {
            TransportKind::Usb => st.usb.as_ref().is_some_and(|t| t.is_connected()),
            TransportKind::Ble => st.ble.as_ref().is_some_and(|t| t.is_connected()),
        }
    }

    /// Returns the `device_id()` of the attached transport of `kind`, if any.
    pub async fn attached_device_id(&self, kind: TransportKind) -> Option<String> {
        let st = self.state.read().await;
        match kind {
            TransportKind::Usb => st.usb.as_ref().map(|t| t.device_id().to_string()),
            TransportKind::Ble => st.ble.as_ref().map(|t| t.device_id().to_string()),
        }
    }

    /// Attach a USB or BLE transport. USB always takes immediate priority over BLE.
    pub async fn attach(&self, transport: Arc<dyn Transport>) {
        let kind = transport.kind();
        let dev_id = transport.device_id().to_string();
        let mut st = self.state.write().await;
        match kind {
            TransportKind::Usb => st.usb = Some(transport),
            TransportKind::Ble => st.ble = Some(transport),
        }
        info!(?kind, device_id = %dev_id, "transport attached to mux");
        self.recompute_active(&mut st);
        drop(st);
        self.topology_changed.notify_waiters();
    }

    /// Detach a transport (e.g. tag lifted off dock). Falls back to BLE if available.
    pub async fn detach(&self, kind: TransportKind) {
        self.detach_if_same(kind, None).await;
    }

    async fn detach_if_same(&self, kind: TransportKind, expected: Option<&Arc<dyn Transport>>) {
        let mut st = self.state.write().await;
        let slot = match kind {
            TransportKind::Usb => &mut st.usb,
            TransportKind::Ble => &mut st.ble,
        };
        let should_remove = match (&*slot, expected) {
            (Some(curr), Some(exp)) => Arc::ptr_eq(curr, exp),
            (Some(_), None) => true,
            (None, _) => false,
        };
        if !should_remove {
            return;
        }
        *slot = None;
        info!(?kind, "transport detached from mux");
        let _ = self.events_tx.send(MuxEvent::TransportDetached(kind));
        self.recompute_active(&mut st);
        drop(st);
        self.topology_changed.notify_waiters();
    }

    /// Send a payload over the currently prioritized transport (`USB > BLE`).
    ///
    /// If USB is attached but fails due to disconnect/IO error, USB is automatically
    /// detached and the send seamlessly retries over BLE if available.
    pub async fn send_payload(&self, payload: &[u8]) -> Result<TransportKind, TransportError> {
        loop {
            let chosen = {
                let st = self.state.read().await;
                if let Some(usb) = st.usb.as_ref().filter(|t| t.is_connected()) {
                    Some(Arc::clone(usb))
                } else {
                    st.ble.as_ref().filter(|t| t.is_connected()).cloned()
                }
            };

            let Some(transport) = chosen else {
                // Clean up any stale disconnected transports before reporting Disconnected.
                self.prune_disconnected().await;
                return Err(TransportError::Disconnected);
            };

            let kind = transport.kind();
            match transport.send_payload(payload).await {
                Ok(()) => return Ok(kind),
                Err(TransportError::Disconnected | TransportError::Io(_)) => {
                    warn!(
                        ?kind,
                        "send failed on transport; detaching and checking fallback"
                    );
                    self.detach_if_same(kind, Some(&transport)).await;
                    // If USB died and BLE is still connected, loop immediately retries over BLE.
                    if kind == TransportKind::Usb && self.has_transport(TransportKind::Ble).await {
                        debug!("falling back to BLE seamlessly for outgoing payload");
                        continue;
                    }
                    return Err(TransportError::Disconnected);
                }
                Err(other) => return Err(other),
            }
        }
    }

    /// Multiplex incoming frames from BOTH attached USB and BLE transports concurrently.
    ///
    /// Automatically detects dead transports, detaches them (emitting
    /// [`MuxEvent::TransportDetached`] and [`MuxEvent::ActiveLinkChanged`]), and keeps
    /// listening seamlessly on any remaining live transport.
    pub async fn recv_payload(&self) -> Result<(TransportKind, Vec<u8>), TransportError> {
        loop {
            let notified = self.topology_changed.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();

            let (usb, ble) = {
                let st = self.state.read().await;
                (
                    st.usb.as_ref().filter(|t| t.is_connected()).cloned(),
                    st.ble.as_ref().filter(|t| t.is_connected()).cloned(),
                )
            };

            match (usb, ble) {
                (Some(u), Some(b)) => {
                    tokio::select! {
                        biased;
                        res = u.recv_payload() => {
                            match res {
                                Ok(payload) => return Ok((TransportKind::Usb, payload)),
                                Err(TransportError::Timeout) => continue,
                                Err(err) => {
                                    warn!(error = %err, "USB recv failed; detaching and falling back to BLE");
                                    self.detach_if_same(TransportKind::Usb, Some(&u)).await;
                                }
                            }
                        }
                        res = b.recv_payload() => {
                            match res {
                                Ok(payload) => return Ok((TransportKind::Ble, payload)),
                                Err(TransportError::Timeout) => continue,
                                Err(err) => {
                                    warn!(error = %err, "BLE recv failed; detaching BLE");
                                    self.detach_if_same(TransportKind::Ble, Some(&b)).await;
                                }
                            }
                        }
                        () = &mut notified => {
                            // Topology updated; re-evaluate active transports immediately.
                            continue;
                        }
                    }
                }
                (Some(u), None) => {
                    tokio::select! {
                        res = u.recv_payload() => {
                            match res {
                                Ok(payload) => return Ok((TransportKind::Usb, payload)),
                                Err(TransportError::Timeout) => continue,
                                Err(err) => {
                                    warn!(error = %err, "USB recv failed; detaching USB");
                                    self.detach_if_same(TransportKind::Usb, Some(&u)).await;
                                    if !self.has_transport(TransportKind::Ble).await {
                                        return Err(TransportError::Disconnected);
                                    }
                                }
                            }
                        }
                        () = &mut notified => continue,
                    }
                }
                (None, Some(b)) => {
                    tokio::select! {
                        res = b.recv_payload() => {
                            match res {
                                Ok(payload) => return Ok((TransportKind::Ble, payload)),
                                Err(TransportError::Timeout) => continue,
                                Err(err) => {
                                    warn!(error = %err, "BLE recv failed; detaching BLE");
                                    self.detach_if_same(TransportKind::Ble, Some(&b)).await;
                                    if !self.has_transport(TransportKind::Usb).await {
                                        return Err(TransportError::Disconnected);
                                    }
                                }
                            }
                        }
                        () = &mut notified => continue,
                    }
                }
                (None, None) => {
                    self.prune_disconnected().await;
                    return Err(TransportError::Disconnected);
                }
            }
        }
    }

    async fn prune_disconnected(&self) {
        let mut st = self.state.write().await;
        let mut changed = false;
        if st.usb.as_ref().is_some_and(|t| !t.is_connected()) {
            st.usb = None;
            let _ = self
                .events_tx
                .send(MuxEvent::TransportDetached(TransportKind::Usb));
            changed = true;
        }
        if st.ble.as_ref().is_some_and(|t| !t.is_connected()) {
            st.ble = None;
            let _ = self
                .events_tx
                .send(MuxEvent::TransportDetached(TransportKind::Ble));
            changed = true;
        }
        if changed {
            self.recompute_active(&mut st);
        }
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
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::Duration;
    use tokio::sync::{Mutex, mpsc};

    struct ChannelMockTransport {
        kind: TransportKind,
        id: String,
        connected: AtomicBool,
        fail_send: AtomicBool,
        sent: Mutex<Vec<Vec<u8>>>,
        rx: Mutex<mpsc::Receiver<Result<Vec<u8>, TransportError>>>,
        tx: mpsc::Sender<Result<Vec<u8>, TransportError>>,
    }

    impl ChannelMockTransport {
        fn new(kind: TransportKind, id: &str) -> Arc<Self> {
            let (tx, rx) = mpsc::channel(32);
            Arc::new(Self {
                kind,
                id: id.to_string(),
                connected: AtomicBool::new(true),
                fail_send: AtomicBool::new(false),
                sent: Mutex::new(Vec::new()),
                rx: Mutex::new(rx),
                tx,
            })
        }

        async fn push_rx(&self, payload: Vec<u8>) {
            self.tx.send(Ok(payload)).await.expect("push mock rx");
        }

        async fn simulate_disconnect(&self) {
            self.connected.store(false, Ordering::SeqCst);
            let _ = self.tx.send(Err(TransportError::Disconnected)).await;
        }
    }

    #[async_trait]
    impl Transport for ChannelMockTransport {
        fn kind(&self) -> TransportKind {
            self.kind
        }
        fn device_id(&self) -> &str {
            &self.id
        }
        fn is_connected(&self) -> bool {
            self.connected.load(Ordering::Acquire)
        }
        async fn send_payload(&self, payload: &[u8]) -> Result<(), TransportError> {
            if !self.is_connected() || self.fail_send.load(Ordering::Acquire) {
                self.connected.store(false, Ordering::SeqCst);
                return Err(TransportError::Io("simulated unplug".into()));
            }
            self.sent.lock().await.push(payload.to_vec());
            Ok(())
        }
        async fn recv_payload(&self) -> Result<Vec<u8>, TransportError> {
            let mut rx = self.rx.lock().await;
            match rx.recv().await {
                Some(res) => res,
                None => Err(TransportError::Disconnected),
            }
        }
    }

    #[tokio::test]
    async fn usb_preempts_ble_and_falls_back_on_detach() {
        let mux = TransportMux::new();
        let mut rx = mux.subscribe();

        let ble = ChannelMockTransport::new(TransportKind::Ble, "ble-mock");
        let usb = ChannelMockTransport::new(TransportKind::Usb, "/dev/ttyACM0");

        // Identity tracking
        let key = [0xAB; 32];
        assert!(mux.matches_identity(&key).await);
        mux.set_device_identity(key).await;
        assert_eq!(mux.device_identity().await, Some(key));
        assert!(mux.matches_identity(&key).await);
        assert!(!mux.matches_identity(&[0xCD; 32]).await);

        // 1. Connect BLE
        mux.attach(ble.clone()).await;
        assert_eq!(mux.active_link().await, ActiveLink::Ble);
        assert_eq!(
            rx.recv().await.expect("ble event"),
            MuxEvent::ActiveLinkChanged(ActiveLink::Ble)
        );
        assert_eq!(
            mux.send_payload(&[0xE0]).await.expect("send ble"),
            TransportKind::Ble
        );

        // 2. Place tag on USB dock -> USB takes priority
        mux.attach(usb.clone()).await;
        assert_eq!(mux.active_link().await, ActiveLink::Usb);
        assert_eq!(
            rx.recv().await.expect("usb event"),
            MuxEvent::ActiveLinkChanged(ActiveLink::Usb)
        );
        assert_eq!(
            mux.send_payload(&[0xE1]).await.expect("send usb"),
            TransportKind::Usb
        );

        // 3. Lift tag off dock -> seamless fallback to BLE
        mux.detach(TransportKind::Usb).await;
        assert_eq!(mux.active_link().await, ActiveLink::Ble);
        assert_eq!(
            rx.recv().await.expect("detach event"),
            MuxEvent::TransportDetached(TransportKind::Usb)
        );
        assert_eq!(
            rx.recv().await.expect("fallback event"),
            MuxEvent::ActiveLinkChanged(ActiveLink::Ble)
        );
        assert_eq!(
            mux.send_payload(&[0x07]).await.expect("send ble again"),
            TransportKind::Ble
        );

        assert_eq!(ble.sent.lock().await.len(), 2);
        assert_eq!(usb.sent.lock().await.len(), 1);
    }

    #[tokio::test]
    async fn send_automatically_falls_back_to_ble_on_usb_io_error() {
        let mux = TransportMux::new();
        let mut events = mux.subscribe();

        let ble = ChannelMockTransport::new(TransportKind::Ble, "ble-mock");
        let usb = ChannelMockTransport::new(TransportKind::Usb, "/dev/ttyACM0");

        mux.attach(ble.clone()).await;
        mux.attach(usb.clone()).await;
        assert_eq!(mux.active_link().await, ActiveLink::Usb);

        // Simulate sudden USB cable yank right before send.
        usb.fail_send.store(true, Ordering::SeqCst);

        let used = mux.send_payload(&[0xE1]).await.expect("fallback send");
        assert_eq!(used, TransportKind::Ble);
        assert_eq!(mux.active_link().await, ActiveLink::Ble);
        assert_eq!(ble.sent.lock().await.len(), 1);

        // Drain events and confirm TransportDetached(Usb) and fallback ActiveLinkChanged(Ble).
        let mut seen_detach = false;
        let mut last_link = None;
        while let Ok(ev) = events.try_recv() {
            match ev {
                MuxEvent::TransportDetached(TransportKind::Usb) => seen_detach = true,
                MuxEvent::ActiveLinkChanged(l) => last_link = Some(l),
                _ => {}
            }
        }
        assert!(seen_detach);
        assert_eq!(last_link, Some(ActiveLink::Ble));
    }

    #[tokio::test]
    async fn recv_multiplexes_usb_and_ble_and_survives_usb_unplug() {
        let mux = Arc::new(TransportMux::new());
        let ble = ChannelMockTransport::new(TransportKind::Ble, "ble-mock");
        let usb = ChannelMockTransport::new(TransportKind::Usb, "/dev/ttyACM0");

        mux.attach(ble.clone()).await;
        mux.attach(usb.clone()).await;

        // Frame from USB
        usb.push_rx(vec![0x00]).await;
        let (kind1, data1) = mux.recv_payload().await.expect("usb rx");
        assert_eq!(kind1, TransportKind::Usb);
        assert_eq!(data1, vec![0x00]);

        // Frame from BLE while USB is still attached
        ble.push_rx(vec![0x83]).await;
        let (kind2, data2) = mux.recv_payload().await.expect("ble rx");
        assert_eq!(kind2, TransportKind::Ble);
        assert_eq!(data2, vec![0x83]);

        // Spawn a recv waiter, then kill USB and send a BLE frame — recv must NOT fail!
        let mux_clone = Arc::clone(&mux);
        let recv_task = tokio::spawn(async move { mux_clone.recv_payload().await });

        tokio::time::sleep(Duration::from_millis(20)).await;
        usb.simulate_disconnect().await;
        tokio::time::sleep(Duration::from_millis(20)).await;
        ble.push_rx(vec![0xEF, 0x02, 0x00]).await;

        let (kind3, data3) = tokio::time::timeout(Duration::from_secs(1), recv_task)
            .await
            .expect("no timeout")
            .expect("join")
            .expect("survived usb unplug");
        assert_eq!(kind3, TransportKind::Ble);
        assert_eq!(data3, vec![0xEF, 0x02, 0x00]);
        assert_eq!(mux.active_link().await, ActiveLink::Ble);
    }
}
