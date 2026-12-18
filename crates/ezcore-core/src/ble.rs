//! Real BLE Nordic UART Service (NUS) transport (`btleplug`) for MeshCore & ezCORE.
//!
//! Per `docs/specs/01-protocol.md`, BLE NUS carries raw command/response payloads
//! directly without the 3-byte `<`/`>` USB CDC framing header.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use async_trait::async_trait;
use btleplug::api::{
    Central, CharPropFlags, Characteristic, Manager as _, Peripheral as _, ScanFilter, WriteType,
};
use btleplug::platform::{Adapter, Manager, Peripheral};
use ezcore_proto::uuids::{
    LEGACY_DFU_SERVICE_UUID, NORDIC_DFU_SERVICE_UUID, NUS_RX_CHAR_UUID, NUS_SERVICE_UUID,
    NUS_TX_CHAR_UUID,
};
use futures::StreamExt;
use serde::{Deserialize, Serialize};
use tokio::sync::{Mutex, mpsc};
use tokio::task::JoinHandle;
use tracing::{debug, trace, warn};
use uuid::Uuid;

use crate::transport::{Transport, TransportError, TransportKind};

/// Maximum single GATT write size before safely chunking (matches ATT MTU 247 -> 244B payload).
pub const DEFAULT_BLE_MAX_CHUNK: usize = 244;

/// Metadata for a discovered BLE peripheral.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BleDeviceInfo {
    pub id: String,
    pub address: String,
    pub name: Option<String>,
    pub rssi: Option<i16>,
    pub has_nus: bool,
    pub has_dfu: bool,
    pub is_ezcore_candidate: bool,
}

pub(crate) fn parse_uuid(raw: &str) -> Result<Uuid, TransportError> {
    Uuid::parse_str(raw).map_err(|e| TransportError::Io(format!("invalid UUID {raw}: {e}")))
}

pub(crate) async fn default_ble_adapter() -> Result<Adapter, TransportError> {
    let manager = Manager::new()
        .await
        .map_err(|e| TransportError::Io(format!("init BLE manager: {e}")))?;
    let adapters = manager
        .adapters()
        .await
        .map_err(|e| TransportError::Io(format!("list BLE adapters: {e}")))?;
    adapters
        .into_iter()
        .next()
        .ok_or_else(|| TransportError::Io("no Bluetooth adapter found".into()))
}

fn is_candidate_name(name: Option<&str>) -> bool {
    let Some(n) = name else {
        return false;
    };
    let lower = n.to_ascii_lowercase();
    lower.starts_with("ezcore")
        || lower.starts_with("meshcore")
        || lower.starts_with("adadfu")
        || lower.contains("ezcore-dfu")
}

/// Scan nearby BLE peripherals for `duration` and return ezCORE / MeshCore / DFU candidates.
pub async fn scan_ble_devices(duration: Duration) -> Result<Vec<BleDeviceInfo>, TransportError> {
    let adapter = default_ble_adapter().await?;
    let nus_uuid = parse_uuid(NUS_SERVICE_UUID)?;
    let secure_dfu_uuid = parse_uuid(NORDIC_DFU_SERVICE_UUID)?;
    let legacy_dfu_uuid = parse_uuid(LEGACY_DFU_SERVICE_UUID)?;

    adapter
        .start_scan(ScanFilter::default())
        .await
        .map_err(|e| TransportError::Io(format!("start BLE scan: {e}")))?;

    tokio::time::sleep(duration).await;
    let _ = adapter.stop_scan().await;

    let peripherals = adapter
        .peripherals()
        .await
        .map_err(|e| TransportError::Io(format!("read BLE peripherals: {e}")))?;

    let mut found = Vec::new();
    for peripheral in peripherals {
        let Ok(Some(props)) = peripheral.properties().await else {
            continue;
        };

        let has_nus = props.services.contains(&nus_uuid);
        let has_dfu =
            props.services.contains(&secure_dfu_uuid) || props.services.contains(&legacy_dfu_uuid);
        let name_matches = is_candidate_name(props.local_name.as_deref());
        let is_candidate = has_nus || has_dfu || name_matches;

        if is_candidate {
            found.push(BleDeviceInfo {
                id: peripheral.id().to_string(),
                address: props.address.to_string(),
                name: props.local_name,
                rssi: props.rssi,
                has_nus,
                has_dfu,
                is_ezcore_candidate: is_candidate,
            });
        }
    }

    // Strongest RSSI first.
    found.sort_by_key(|a| std::cmp::Reverse(a.rssi));
    Ok(found)
}

/// Real BLE Nordic UART Service transport implementing [`Transport`].
pub struct BleNusTransport {
    device_id: String,
    peripheral: Peripheral,
    rx_char: Characteristic,
    tx_char: Characteristic,
    write_type: WriteType,
    max_chunk_size: usize,
    rx: Mutex<mpsc::Receiver<Vec<u8>>>,
    connected: Arc<AtomicBool>,
    notif_task: Mutex<Option<JoinHandle<()>>>,
}

impl BleNusTransport {
    /// Scan for a peripheral matching `target` (by peripheral ID, MAC address, or name),
    /// connect, discover the Nordic UART Service, and subscribe to TX notifications.
    pub async fn connect(target: &str, scan_timeout: Duration) -> Result<Self, TransportError> {
        let adapter = default_ble_adapter().await?;
        let target_lower = target.to_ascii_lowercase();

        adapter
            .start_scan(ScanFilter::default())
            .await
            .map_err(|e| TransportError::Io(format!("start BLE scan: {e}")))?;

        let deadline = tokio::time::Instant::now() + scan_timeout;
        let mut matched: Option<Peripheral> = None;

        while tokio::time::Instant::now() < deadline {
            let peripherals = adapter
                .peripherals()
                .await
                .map_err(|e| TransportError::Io(format!("read BLE peripherals: {e}")))?;

            for p in peripherals {
                let id_match = p.id().to_string().to_ascii_lowercase() == target_lower;
                let props = p.properties().await.ok().flatten();
                let addr_match = props
                    .as_ref()
                    .is_some_and(|pr| pr.address.to_string().to_ascii_lowercase() == target_lower);
                let name_match = props
                    .as_ref()
                    .and_then(|pr| pr.local_name.as_deref())
                    .is_some_and(|n| {
                        let nl = n.to_ascii_lowercase();
                        nl == target_lower || nl.contains(&target_lower)
                    });
                if id_match || addr_match || name_match {
                    matched = Some(p);
                    break;
                }
            }

            if matched.is_some() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(200)).await;
        }

        let _ = adapter.stop_scan().await;

        let peripheral = matched.ok_or_else(|| {
            TransportError::Io(format!(
                "BLE device '{target}' not found within {}s",
                scan_timeout.as_secs()
            ))
        })?;

        Self::from_peripheral(peripheral).await
    }

    /// Connect to an already-discovered `btleplug` [`Peripheral`].
    pub async fn from_peripheral(peripheral: Peripheral) -> Result<Self, TransportError> {
        let rx_uuid = parse_uuid(NUS_RX_CHAR_UUID)?;
        let tx_uuid = parse_uuid(NUS_TX_CHAR_UUID)?;

        if !peripheral
            .is_connected()
            .await
            .map_err(|e| TransportError::Io(format!("check BLE connection: {e}")))?
        {
            peripheral
                .connect()
                .await
                .map_err(|e| TransportError::Io(format!("BLE connect failed: {e}")))?;
        }

        peripheral
            .discover_services()
            .await
            .map_err(|e| TransportError::Io(format!("BLE service discovery failed: {e}")))?;

        let chars = peripheral.characteristics();
        let rx_char = chars
            .iter()
            .find(|c| c.uuid == rx_uuid)
            .cloned()
            .ok_or_else(|| {
                TransportError::Io(format!(
                    "NUS RX characteristic ({NUS_RX_CHAR_UUID}) not found"
                ))
            })?;
        let tx_char = chars
            .iter()
            .find(|c| c.uuid == tx_uuid)
            .cloned()
            .ok_or_else(|| {
                TransportError::Io(format!(
                    "NUS TX characteristic ({NUS_TX_CHAR_UUID}) not found"
                ))
            })?;

        let write_type = if rx_char
            .properties
            .contains(CharPropFlags::WRITE_WITHOUT_RESPONSE)
        {
            WriteType::WithoutResponse
        } else {
            WriteType::WithResponse
        };

        peripheral
            .subscribe(&tx_char)
            .await
            .map_err(|e| TransportError::Io(format!("subscribe NUS TX: {e}")))?;

        let mut notif_stream = peripheral
            .notifications()
            .await
            .map_err(|e| TransportError::Io(format!("open BLE notification stream: {e}")))?;

        let (tx, rx) = mpsc::channel::<Vec<u8>>(256);
        let connected = Arc::new(AtomicBool::new(true));
        let task_connected = Arc::clone(&connected);
        let device_id = peripheral.id().to_string();
        let task_id = device_id.clone();

        let notif_task = tokio::spawn(async move {
            while let Some(notif) = notif_stream.next().await {
                if notif.uuid != tx_uuid {
                    continue;
                }
                trace!(device = %task_id, bytes = notif.value.len(), "BLE NUS TX notification");
                if tx.send(notif.value).await.is_err() {
                    break;
                }
            }
            debug!(device = %task_id, "BLE notification stream ended");
            task_connected.store(false, Ordering::SeqCst);
        });

        debug!(device = %device_id, ?write_type, "BLE NUS transport connected");

        Ok(Self {
            device_id,
            peripheral,
            rx_char,
            tx_char,
            write_type,
            max_chunk_size: DEFAULT_BLE_MAX_CHUNK,
            rx: Mutex::new(rx),
            connected,
            notif_task: Mutex::new(Some(notif_task)),
        })
    }

    /// Override the maximum GATT write chunk size (minimum 20 bytes).
    pub fn set_max_chunk_size(&mut self, size: usize) {
        self.max_chunk_size = size.max(20);
    }

    /// Cleanly unsubscribe, stop the notification listener, and disconnect BLE.
    pub async fn disconnect(&self) -> Result<(), TransportError> {
        self.connected.store(false, Ordering::SeqCst);
        if let Some(handle) = self.notif_task.lock().await.take() {
            handle.abort();
        }
        let _ = self.peripheral.unsubscribe(&self.tx_char).await;
        if let Err(err) = self.peripheral.disconnect().await {
            warn!(device = %self.device_id, "BLE disconnect warning: {err}");
        }
        Ok(())
    }
}

impl Drop for BleNusTransport {
    fn drop(&mut self) {
        self.connected.store(false, Ordering::SeqCst);
        if let Ok(mut guard) = self.notif_task.try_lock()
            && let Some(handle) = guard.take()
        {
            handle.abort();
        }
    }
}

#[async_trait]
impl Transport for BleNusTransport {
    fn kind(&self) -> TransportKind {
        TransportKind::Ble
    }

    fn device_id(&self) -> &str {
        &self.device_id
    }

    fn is_connected(&self) -> bool {
        self.connected.load(Ordering::Acquire)
    }

    async fn send_payload(&self, payload: &[u8]) -> Result<(), TransportError> {
        if !self.is_connected() {
            return Err(TransportError::Disconnected);
        }
        if payload.is_empty() {
            return Ok(());
        }

        // Send raw payload directly on NUS RX (no '<'/'>' framing per spec 01).
        for chunk in payload.chunks(self.max_chunk_size) {
            if let Err(err) = self
                .peripheral
                .write(&self.rx_char, chunk, self.write_type)
                .await
            {
                self.connected.store(false, Ordering::SeqCst);
                return Err(TransportError::Io(format!(
                    "BLE write failed on {}: {err}",
                    self.device_id
                )));
            }
        }
        Ok(())
    }

    async fn recv_payload(&self) -> Result<Vec<u8>, TransportError> {
        let mut rx = self.rx.lock().await;
        match rx.recv().await {
            Some(payload) => Ok(payload),
            None => {
                self.connected.store(false, Ordering::SeqCst);
                Err(TransportError::Disconnected)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn candidate_name_matching() {
        assert!(is_candidate_name(Some("ezCORE-V5-1A2B")));
        assert!(is_candidate_name(Some("MeshCore-Tag")));
        assert!(is_candidate_name(Some("AdaDFU")));
        assert!(!is_candidate_name(Some("LivingRoomTV")));
        assert!(!is_candidate_name(None));
    }

    #[test]
    fn parses_protocol_uuids() {
        assert!(parse_uuid(NUS_SERVICE_UUID).is_ok());
        assert!(parse_uuid(NUS_RX_CHAR_UUID).is_ok());
        assert!(parse_uuid(NUS_TX_CHAR_UUID).is_ok());
        assert!(parse_uuid(NORDIC_DFU_SERVICE_UUID).is_ok());
        assert!(parse_uuid(LEGACY_DFU_SERVICE_UUID).is_ok());
    }
}
