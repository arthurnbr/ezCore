//! Real USB CDC Serial transport (`serialport`) for MeshCore & ezCORE.
//!
//! Uses standard MeshCore `<` / `>` framing via `ezcore-proto` and asserts DTR
//! on open so the ezCORE nRF52840 firmware detects `USB_CDC_READY = 1` and
//! prioritizes USB over BLE.

use std::io::{self, Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;

use async_trait::async_trait;
use ezcore_proto::{FrameDecoder, FrameDirection, encode_usb_frame};
use serde::{Deserialize, Serialize};
use serialport::{SerialPort, SerialPortType};
use tokio::sync::{Mutex, mpsc};
use tracing::{debug, trace, warn};

use crate::transport::{Transport, TransportError, TransportKind};

/// Default serial baud rate for MeshCore / ezCORE USB CDC.
pub const DEFAULT_BAUD_RATE: u32 = 115_200;

/// Known USB Vendor IDs for ezCORE / XIAO nRF52840 / Adafruit / Nordic boards.
pub const KNOWN_EZCORE_VIDS: &[u16] = &[
    0x2886, // Seeed Studio (XIAO nRF52840)
    0x239A, // Adafruit (nRF52 bootloader / Feather)
    0x1915, // Nordic Semiconductor
];

/// Metadata for a discovered USB serial port.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UsbPortInfo {
    pub port_name: String,
    pub vid: Option<u16>,
    pub pid: Option<u16>,
    pub manufacturer: Option<String>,
    pub product: Option<String>,
    pub serial_number: Option<String>,
    pub is_ezcore_candidate: bool,
}

/// Returns `true` if the given USB VID belongs to a known ezCORE / nRF52 vendor.
pub fn is_known_ezcore_vid(vid: u16) -> bool {
    KNOWN_EZCORE_VIDS.contains(&vid)
}

/// Enumerate available USB serial ports and flag likely ezCORE devices.
pub fn scan_usb_devices() -> Vec<UsbPortInfo> {
    let ports = match serialport::available_ports() {
        Ok(p) => p,
        Err(err) => {
            warn!("failed to enumerate USB serial ports: {err}");
            return Vec::new();
        }
    };

    let mut result: Vec<UsbPortInfo> = ports
        .into_iter()
        .filter_map(|p| match p.port_type {
            SerialPortType::UsbPort(info) => {
                let candidate = is_known_ezcore_vid(info.vid)
                    || info
                        .product
                        .as_deref()
                        .is_some_and(|prod| prod.to_ascii_lowercase().contains("ezcore"))
                    || info
                        .product
                        .as_deref()
                        .is_some_and(|prod| prod.to_ascii_lowercase().contains("xiao"));
                Some(UsbPortInfo {
                    port_name: p.port_name,
                    vid: Some(info.vid),
                    pid: Some(info.pid),
                    manufacturer: info.manufacturer,
                    product: info.product,
                    serial_number: info.serial_number,
                    is_ezcore_candidate: candidate,
                })
            }
            // Skip Linux legacy /dev/ttyS* phantom serial ports; keep non-ttyS custom ports.
            _ if p.port_name.starts_with("/dev/ttyS") => None,
            _ => Some(UsbPortInfo {
                port_name: p.port_name,
                vid: None,
                pid: None,
                manufacturer: None,
                product: None,
                serial_number: None,
                is_ezcore_candidate: false,
            }),
        })
        .collect();

    // Place ezCORE candidates first, then sort alphabetically by port name.
    result.sort_by(|a, b| {
        b.is_ezcore_candidate
            .cmp(&a.is_ezcore_candidate)
            .then_with(|| a.port_name.cmp(&b.port_name))
    });
    result
}

/// Trigger the Adafruit nRF52 bootloader reset (Serial/UF2 DFU) via 1200-baud touch.
pub fn touch_1200_baud(port_name: &str) -> Result<(), TransportError> {
    debug!(port = port_name, "performing 1200-baud bootloader touch");
    let mut port = serialport::new(port_name, 1200)
        .timeout(Duration::from_millis(200))
        .open()
        .map_err(|e| TransportError::Io(format!("1200-baud touch open {port_name}: {e}")))?;

    let _ = port.write_data_terminal_ready(true);
    std::thread::sleep(Duration::from_millis(60));
    let _ = port.write_data_terminal_ready(false);
    drop(port);
    std::thread::sleep(Duration::from_millis(120));
    Ok(())
}

/// Real USB CDC Serial transport implementing [`Transport`].
pub struct UsbSerialTransport {
    port_name: String,
    writer: Arc<StdMutex<Box<dyn SerialPort>>>,
    rx: Mutex<mpsc::Receiver<Vec<u8>>>,
    connected: Arc<AtomicBool>,
    shutdown: Arc<AtomicBool>,
}

impl UsbSerialTransport {
    /// Open a USB serial port at the default 115200 baud with DTR asserted.
    pub fn open(port_name: &str) -> Result<Self, TransportError> {
        Self::open_with_baud(port_name, DEFAULT_BAUD_RATE)
    }

    /// Open a USB serial port at a custom baud rate with DTR asserted.
    pub fn open_with_baud(port_name: &str, baud_rate: u32) -> Result<Self, TransportError> {
        let mut port = serialport::new(port_name, baud_rate)
            .timeout(Duration::from_millis(50))
            .open()
            .map_err(|e| TransportError::Io(format!("open serial port {port_name}: {e}")))?;

        // Assert DTR so the nRF52840 firmware observes USB_CDC_READY = 1.
        if let Err(err) = port.write_data_terminal_ready(true) {
            warn!(port = port_name, "failed to assert DTR: {err}");
        }
        let _ = port.write_request_to_send(true);

        let reader_port = port
            .try_clone()
            .map_err(|e| TransportError::Io(format!("clone serial port {port_name}: {e}")))?;

        let (tx, rx) = mpsc::channel::<Vec<u8>>(256);
        let connected = Arc::new(AtomicBool::new(true));
        let shutdown = Arc::new(AtomicBool::new(false));

        let rx_connected = Arc::clone(&connected);
        let rx_shutdown = Arc::clone(&shutdown);
        let thread_port_name = port_name.to_string();

        std::thread::Builder::new()
            .name(format!("ezcore-usb-rx-{port_name}"))
            .spawn(move || {
                usb_reader_loop(
                    reader_port,
                    &thread_port_name,
                    tx,
                    rx_connected,
                    rx_shutdown,
                );
            })
            .map_err(|e| TransportError::Io(format!("spawn USB reader thread: {e}")))?;

        debug!(port = port_name, baud = baud_rate, "USB transport opened");

        Ok(Self {
            port_name: port_name.to_string(),
            writer: Arc::new(StdMutex::new(port)),
            rx: Mutex::new(rx),
            connected,
            shutdown,
        })
    }

    /// Gracefully stop the background reader thread and mark the link disconnected.
    pub fn disconnect(&self) {
        self.shutdown.store(true, Ordering::SeqCst);
        self.connected.store(false, Ordering::SeqCst);
        if let Ok(mut guard) = self.writer.lock() {
            let _ = guard.write_data_terminal_ready(false);
        }
    }
}

impl Drop for UsbSerialTransport {
    fn drop(&mut self) {
        self.shutdown.store(true, Ordering::SeqCst);
        self.connected.store(false, Ordering::SeqCst);
    }
}

fn usb_reader_loop(
    mut port: Box<dyn SerialPort>,
    port_name: &str,
    tx: mpsc::Sender<Vec<u8>>,
    connected: Arc<AtomicBool>,
    shutdown: Arc<AtomicBool>,
) {
    let mut decoder = FrameDecoder::new();
    let mut buf = [0u8; 512];

    while !shutdown.load(Ordering::Relaxed) {
        match port.read(&mut buf) {
            Ok(0) => {
                debug!(
                    port = port_name,
                    "USB serial EOF detected (device unplugged)"
                );
                break;
            }
            Ok(n) => {
                trace!(port = port_name, bytes = n, "USB RX chunk");
                decoder.push(&buf[..n]);
                while let Some((dir, payload)) = decoder.next_frame() {
                    if dir != FrameDirection::TagToHost {
                        trace!(
                            port = port_name,
                            ?dir,
                            "ignoring non-TagToHost USB frame on RX"
                        );
                        continue;
                    }
                    if tx.blocking_send(payload).is_err() {
                        debug!(port = port_name, "USB RX receiver dropped; exiting reader");
                        connected.store(false, Ordering::SeqCst);
                        return;
                    }
                }
            }
            Err(err) if err.kind() == io::ErrorKind::TimedOut => continue,
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            Err(err) => {
                debug!(port = port_name, error = %err, "USB serial read error; marking disconnected");
                break;
            }
        }
    }

    connected.store(false, Ordering::SeqCst);
}

#[async_trait]
impl Transport for UsbSerialTransport {
    fn kind(&self) -> TransportKind {
        TransportKind::Usb
    }

    fn device_id(&self) -> &str {
        &self.port_name
    }

    fn is_connected(&self) -> bool {
        self.connected.load(Ordering::Acquire)
    }

    async fn send_payload(&self, payload: &[u8]) -> Result<(), TransportError> {
        if !self.is_connected() {
            return Err(TransportError::Disconnected);
        }

        let frame = encode_usb_frame(FrameDirection::HostToTag, payload)
            .map_err(|e| TransportError::Io(format!("encode USB frame: {e:?}")))?;

        let writer = Arc::clone(&self.writer);
        let connected = Arc::clone(&self.connected);
        let port_name = self.port_name.clone();

        tokio::task::spawn_blocking(move || {
            let mut guard = writer.lock().map_err(|_| {
                TransportError::Io(format!("USB writer lock poisoned: {port_name}"))
            })?;
            if let Err(err) = guard.write_all(&frame).and_then(|()| guard.flush()) {
                connected.store(false, Ordering::SeqCst);
                return Err(TransportError::Io(format!(
                    "USB write failed on {port_name}: {err}"
                )));
            }
            Ok(())
        })
        .await
        .map_err(|e| TransportError::Io(format!("USB write task join error: {e}")))?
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
    fn recognizes_known_ezcore_vids() {
        assert!(is_known_ezcore_vid(0x2886)); // Seeed XIAO
        assert!(is_known_ezcore_vid(0x239A)); // Adafruit
        assert!(is_known_ezcore_vid(0x1915)); // Nordic
        assert!(!is_known_ezcore_vid(0x1234));
    }
}
