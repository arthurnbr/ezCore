//! Unified MeshCore Companion + ezCORE vendor async client.
//!
//! Wraps [`TransportMux`] with a background RX pump that separates synchronous
//! request-response frames from asynchronous tag push notifications (`PushMsgWaiting`,
//! `PushSendConfirmed`, `PushAdvert`, `EzEvent`).

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use ezcore_proto::{
    BattAndStorage, BleControlAction, ButtonConfig, ChannelInfo, ChannelMessage, Contact,
    ContactMessage, DeviceInfo, DfuMode, EzCapabilities, EzCommand, EzEvent, EzOpcode, EzPeerCaps,
    EzPeerCapsEntry, EzResponse, EzRichPayload, EzRichPush, EzRichTarget, EzStatus, IncomingFrame,
    LedConfig, MeshCoreCommand, MeshCoreErrCode, PUB_KEY_PREFIX_SIZE, PUB_KEY_SIZE, PacketStats,
    PowerProfile, RadioStats, SelfInfo, SendConfirmed, SentAck, TXT_TYPE_PLAIN,
};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio::sync::{Mutex, RwLock, broadcast, mpsc};
use tokio::task::JoinHandle;
use tracing::{debug, trace, warn};

use crate::mux::{ActiveLink, MuxEvent, TransportMux};
use crate::ota::{OtaError, OtaProgress, check_ota_preconditions};
use crate::transport::TransportError;

/// Default timeout for standard request-response commands.
pub const DEFAULT_CMD_TIMEOUT: Duration = Duration::from_secs(3);

/// Timeout used to probe `EZ_GET_CAPS` during handshake (per `docs/specs/01-protocol.md`).
pub const EZCORE_PROBE_TIMEOUT: Duration = Duration::from_millis(500);

/// Maximum number of offline messages drained in a single `sync_offline_messages` call.
const MAX_OFFLINE_SYNC_BATCH: usize = 512;

#[derive(Debug, Error)]
pub enum ClientError {
    #[error("transport error: {0}")]
    Transport(#[from] TransportError),
    #[error("protocol decode error: {0}")]
    Protocol(String),
    #[error("device returned error: {0:?}")]
    DeviceError(MeshCoreErrCode),
    #[error("timeout waiting for {0}")]
    Timeout(String),
    #[error("command requires an ezCORE firmware (connected node is standard MeshCore)")]
    UnsupportedInStandardMode,
    #[error("unexpected response from device: {0}")]
    UnexpectedResponse(String),
    #[error("OTA error: {0}")]
    Ota(#[from] OtaError),
    #[error("client background receiver closed")]
    Closed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum DeviceMode {
    EzCore(EzCapabilities),
    StandardMeshCore,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum SyncedMessage {
    Contact(ContactMessage),
    Channel(ChannelMessage),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HandshakeResult {
    pub self_info: SelfInfo,
    pub device_info: Option<DeviceInfo>,
    pub device_mode: DeviceMode,
    pub ez_status: Option<EzStatus>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NodeSnapshot {
    pub active_link: ActiveLink,
    pub device_mode: Option<DeviceMode>,
    pub self_info: Option<SelfInfo>,
    pub device_info: Option<DeviceInfo>,
    pub ez_status: Option<EzStatus>,
    pub contacts: Vec<Contact>,
    pub peer_caps: BTreeMap<[u8; PUB_KEY_PREFIX_SIZE], EzPeerCaps>,
    pub channels: Vec<ChannelInfo>,
    pub unread_count: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum ClientEvent {
    LinkChanged(ActiveLink),
    ModeDetected(DeviceMode),
    StatusUpdated(EzStatus),
    ContactMessage(ContactMessage),
    ChannelMessage(ChannelMessage),
    DeliveryConfirmed(SendConfirmed),
    ContactUpdated(Contact),
    EzEvent(EzEvent),
    RichReceived(EzRichPush),
    OtaProgress(OtaProgress),
    MessagesWaiting,
    AdvertReceived([u8; PUB_KEY_SIZE]),
}

struct ClientState {
    active_link: ActiveLink,
    device_mode: Option<DeviceMode>,
    self_info: Option<SelfInfo>,
    device_info: Option<DeviceInfo>,
    ez_status: Option<EzStatus>,
    contacts: Vec<Contact>,
    peer_caps: BTreeMap<[u8; PUB_KEY_PREFIX_SIZE], EzPeerCaps>,
    channels: Vec<ChannelInfo>,
    unread_count: u16,
}

type PendingTx = mpsc::UnboundedSender<IncomingFrame>;

struct ClientShared {
    mux: Arc<TransportMux>,
    state: RwLock<ClientState>,
    events_tx: broadcast::Sender<ClientEvent>,
    pending_resp: StdMutex<Option<PendingTx>>,
}

struct PendingGuard<'a> {
    slot: &'a StdMutex<Option<PendingTx>>,
}

impl Drop for PendingGuard<'_> {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.slot.lock() {
            *guard = None;
        }
    }
}

/// High-level async MeshCore & ezCORE client with automatic RX demultiplexing.
pub struct EzCoreClient {
    shared: Arc<ClientShared>,
    cmd_lock: Mutex<()>,
    rx_task: JoinHandle<()>,
}

impl Drop for EzCoreClient {
    fn drop(&mut self) {
        self.rx_task.abort();
    }
}

impl EzCoreClient {
    /// Create a new client wrapping `mux` and start its background RX demux pump.
    pub fn new(mux: Arc<TransportMux>) -> Self {
        let (events_tx, _) = broadcast::channel(128);
        let shared = Arc::new(ClientShared {
            mux: Arc::clone(&mux),
            state: RwLock::new(ClientState {
                active_link: ActiveLink::Disconnected,
                device_mode: None,
                self_info: None,
                device_info: None,
                ez_status: None,
                contacts: Vec::new(),
                peer_caps: BTreeMap::new(),
                channels: Vec::new(),
                unread_count: 0,
            }),
            events_tx,
            pending_resp: StdMutex::new(None),
        });

        let task_shared = Arc::clone(&shared);
        let rx_task = tokio::spawn(async move {
            rx_pump_loop(task_shared).await;
        });

        Self {
            shared,
            cmd_lock: Mutex::new(()),
            rx_task,
        }
    }

    /// Access the underlying [`TransportMux`].
    pub fn mux(&self) -> &Arc<TransportMux> {
        &self.shared.mux
    }

    /// Subscribe to real-time [`ClientEvent`] notifications.
    pub fn subscribe(&self) -> broadcast::Receiver<ClientEvent> {
        self.shared.events_tx.subscribe()
    }

    /// Publish an [`OtaProgress`] update onto the client's unified event stream.
    pub fn emit_ota_progress(&self, progress: OtaProgress) {
        let _ = self
            .shared
            .events_tx
            .send(ClientEvent::OtaProgress(progress));
    }

    /// Return a consistent snapshot of the connected node's state.
    pub async fn snapshot(&self) -> NodeSnapshot {
        let active_link = self.shared.mux.active_link().await;
        let st = self.shared.state.read().await;
        NodeSnapshot {
            active_link,
            device_mode: st.device_mode.clone(),
            self_info: st.self_info.clone(),
            device_info: st.device_info.clone(),
            ez_status: st.ez_status.clone(),
            contacts: st.contacts.clone(),
            peer_caps: st.peer_caps.clone(),
            channels: st.channels.clone(),
            unread_count: st.unread_count,
        }
    }

    /// Return the detected [`DeviceMode`] once [`handshake`](Self::handshake) has completed.
    pub async fn device_mode(&self) -> Option<DeviceMode> {
        self.shared.state.read().await.device_mode.clone()
    }

    /// Perform the full MeshCore + ezCORE discovery handshake:
    /// 1. `CMD_DEVICE_QUERY(3)` (timeout/error tolerant)
    /// 2. `CMD_APP_START("ezCORE")` -> locks node public key into [`TransportMux`]
    /// 3. Probe `EZ_GET_CAPS` (500 ms timeout) -> detects `EzCore` vs `StandardMeshCore`
    /// 4. If `EzCore`, fetches initial `EZ_GET_STATUS`
    /// 5. Syncs device RTC via `CMD_SET_DEVICE_TIME`
    pub async fn handshake(&self) -> Result<HandshakeResult, ClientError> {
        // 1. Optional CMD_DEVICE_QUERY(3)
        let device_info = match self
            .request_matching(
                &MeshCoreCommand::DeviceQuery { app_target_ver: 3 }.to_bytes(),
                Duration::from_millis(1500),
                "DeviceInfo",
                |f| matches!(f, IncomingFrame::DeviceInfo(_) | IncomingFrame::Err(_)),
            )
            .await
        {
            Ok(IncomingFrame::DeviceInfo(di)) => {
                self.shared.state.write().await.device_info = Some(di.clone());
                Some(di)
            }
            Ok(other) => {
                debug!(?other, "DeviceQuery returned non-DeviceInfo; continuing");
                None
            }
            Err(err) => {
                debug!(error = %err, "DeviceQuery skipped/unsupported");
                None
            }
        };

        // 2. Mandatory CMD_APP_START("ezCORE")
        let self_info = match self
            .request_matching(
                &MeshCoreCommand::AppStart {
                    app_name: "ezCORE".into(),
                }
                .to_bytes(),
                DEFAULT_CMD_TIMEOUT,
                "SelfInfo",
                |f| matches!(f, IncomingFrame::SelfInfo(_) | IncomingFrame::Err(_)),
            )
            .await?
        {
            IncomingFrame::SelfInfo(si) => si,
            IncomingFrame::Err(code) => return Err(ClientError::DeviceError(code)),
            other => {
                return Err(ClientError::UnexpectedResponse(format!(
                    "expected SelfInfo, got {other:?}"
                )));
            }
        };

        self.shared.mux.set_device_identity(self_info.pub_key).await;
        {
            let mut st = self.shared.state.write().await;
            st.self_info = Some(self_info.clone());
            st.active_link = self.shared.mux.active_link().await;
        }

        // 3. Probe EZ_GET_CAPS with 800 ms timeout (ignoring any stale/async frames)
        let device_mode = match self
            .request_matching(
                &EzCommand::GetCaps.to_bytes(),
                Duration::from_millis(800),
                "EzCaps",
                |f| matches!(f, IncomingFrame::EzCaps(_) | IncomingFrame::Err(_)),
            )
            .await
        {
            Ok(IncomingFrame::EzCaps(caps)) => DeviceMode::EzCore(caps),
            Ok(IncomingFrame::Err(code)) => {
                debug!(
                    ?code,
                    "EZ_GET_CAPS rejected; falling back to StandardMeshCore"
                );
                DeviceMode::StandardMeshCore
            }
            Ok(other) => {
                debug!(
                    ?other,
                    "unexpected EZ_GET_CAPS reply; falling back to StandardMeshCore"
                );
                DeviceMode::StandardMeshCore
            }
            Err(ClientError::Timeout(_)) | Err(ClientError::DeviceError(_)) => {
                debug!("EZ_GET_CAPS timed out; falling back to StandardMeshCore");
                DeviceMode::StandardMeshCore
            }
            Err(other) => return Err(other),
        };

        self.shared.state.write().await.device_mode = Some(device_mode.clone());
        let _ = self
            .shared
            .events_tx
            .send(ClientEvent::ModeDetected(device_mode.clone()));

        // Fetch initial EZ_GET_STATUS when in ezCORE mode
        let ez_status = if matches!(device_mode, DeviceMode::EzCore(_)) {
            match self.get_status().await {
                Ok(st) => Some(st),
                Err(err) => {
                    warn!(error = %err, "initial EZ_GET_STATUS failed during handshake");
                    None
                }
            }
        } else {
            None
        };

        // 4. Sync device clock
        let now = unix_now_secs();
        if let Err(err) = self
            .expect_ok(
                &MeshCoreCommand::SetDeviceTime(now).to_bytes(),
                Duration::from_secs(1),
                "SetDeviceTime",
            )
            .await
        {
            debug!(error = %err, "CMD_SET_DEVICE_TIME ignored during handshake");
        }

        Ok(HandshakeResult {
            self_info,
            device_info,
            device_mode,
            ez_status,
        })
    }

    // -----------------------------------------------------------------------
    // Standard MeshCore Operations
    // -----------------------------------------------------------------------

    /// Fetch the node's contact list (`CMD_GET_CONTACTS`).
    pub async fn sync_contacts(&self) -> Result<Vec<Contact>, ClientError> {
        let contacts = {
            let _lock = self.cmd_lock.lock().await;
            let (tx, mut rx) = mpsc::unbounded_channel();
            let _guard = self.install_pending(tx);

            self.shared
                .mux
                .send_payload(&MeshCoreCommand::GetContacts { since: None }.to_bytes())
                .await?;

            let mut contacts = Vec::new();
            loop {
                let frame = tokio::time::timeout(DEFAULT_CMD_TIMEOUT, rx.recv())
                    .await
                    .map_err(|_| ClientError::Timeout("EndOfContacts".into()))?
                    .ok_or(ClientError::Closed)?;

                match frame {
                    IncomingFrame::ContactsStart { .. } => continue,
                    IncomingFrame::Contact(contact) => {
                        let _ = self
                            .shared
                            .events_tx
                            .send(ClientEvent::ContactUpdated(contact.clone()));
                        contacts.push(contact);
                    }
                    IncomingFrame::EndOfContacts { .. } => break,
                    IncomingFrame::Err(code) => return Err(ClientError::DeviceError(code)),
                    other => {
                        return Err(ClientError::UnexpectedResponse(format!(
                            "unexpected frame during sync_contacts: {other:?}"
                        )));
                    }
                }
            }
            contacts
        };

        self.shared.state.write().await.contacts = contacts.clone();

        let is_ezcore = matches!(
            self.shared.state.read().await.device_mode,
            Some(DeviceMode::EzCore(_))
        );
        if is_ezcore {
            let _ = self.get_peer_caps().await;
        }

        Ok(contacts)
    }

    /// Query channels `0..max_channels` (`CMD_GET_CHANNEL`).
    pub async fn sync_channels(&self, max_channels: u8) -> Result<Vec<ChannelInfo>, ClientError> {
        let mut channels = Vec::new();
        for idx in 0..max_channels {
            match self
                .request_matching(
                    &MeshCoreCommand::GetChannel(idx).to_bytes(),
                    DEFAULT_CMD_TIMEOUT,
                    "ChannelInfo",
                    |f| matches!(f, IncomingFrame::ChannelInfo(_) | IncomingFrame::Err(_)),
                )
                .await
            {
                Ok(IncomingFrame::ChannelInfo(ch)) => {
                    if !ch.name.is_empty() || ch.secret != [0u8; 16] {
                        channels.push(ch);
                    }
                }
                Ok(IncomingFrame::Err(
                    MeshCoreErrCode::NotFound
                    | MeshCoreErrCode::IllegalArg
                    | MeshCoreErrCode::UnsupportedCmd,
                )) => break,
                Ok(IncomingFrame::Err(code)) => return Err(ClientError::DeviceError(code)),
                Ok(other) => {
                    return Err(ClientError::UnexpectedResponse(format!(
                        "expected ChannelInfo, got {other:?}"
                    )));
                }
                Err(ClientError::Timeout(_)) => break,
                Err(err) => return Err(err),
            }
        }
        self.shared.state.write().await.channels = channels.clone();
        Ok(channels)
    }

    /// Drain all queued offline messages (`CMD_SYNC_NEXT_MESSAGE` until `NoMoreMessages`).
    pub async fn sync_offline_messages(&self) -> Result<Vec<SyncedMessage>, ClientError> {
        let mut messages = Vec::new();

        for _ in 0..MAX_OFFLINE_SYNC_BATCH {
            let frame = self
                .request_one(
                    &MeshCoreCommand::SyncNextMessage.to_bytes(),
                    DEFAULT_CMD_TIMEOUT,
                    "SyncNextMessage",
                )
                .await?;

            match frame {
                IncomingFrame::NoMoreMessages => break,
                IncomingFrame::ContactMsgRecv(msg) => {
                    let _ = self
                        .shared
                        .events_tx
                        .send(ClientEvent::ContactMessage(msg.clone()));
                    messages.push(SyncedMessage::Contact(msg));
                }
                IncomingFrame::ChannelMsgRecv(msg) => {
                    let _ = self
                        .shared
                        .events_tx
                        .send(ClientEvent::ChannelMessage(msg.clone()));
                    messages.push(SyncedMessage::Channel(msg));
                }
                IncomingFrame::Err(code) => return Err(ClientError::DeviceError(code)),
                other => {
                    return Err(ClientError::UnexpectedResponse(format!(
                        "unexpected frame during sync_offline_messages: {other:?}"
                    )));
                }
            }
        }

        self.shared.state.write().await.unread_count = 0;
        Ok(messages)
    }

    /// Send a direct text message to a contact identified by its 6-byte public key prefix.
    pub async fn send_direct_message(
        &self,
        pub_key_prefix: [u8; PUB_KEY_PREFIX_SIZE],
        text: &str,
    ) -> Result<SentAck, ClientError> {
        let cmd = MeshCoreCommand::SendTxtMsg {
            txt_type: TXT_TYPE_PLAIN,
            attempt: 0,
            timestamp: unix_now_secs(),
            pub_key_prefix,
            text: text.to_string(),
        };
        match self
            .request_one(&cmd.to_bytes(), DEFAULT_CMD_TIMEOUT, "SentAck")
            .await?
        {
            IncomingFrame::Sent(ack) => Ok(ack),
            IncomingFrame::Err(code) => Err(ClientError::DeviceError(code)),
            other => Err(ClientError::UnexpectedResponse(format!(
                "expected SentAck, got {other:?}"
            ))),
        }
    }

    /// Broadcast a text message to a MeshCore channel.
    pub async fn send_channel_message(
        &self,
        channel_idx: u8,
        text: &str,
    ) -> Result<(), ClientError> {
        let cmd = MeshCoreCommand::SendChannelTxtMsg {
            txt_type: TXT_TYPE_PLAIN,
            channel_idx,
            timestamp: unix_now_secs(),
            text: text.to_string(),
        };
        match self
            .request_one(&cmd.to_bytes(), DEFAULT_CMD_TIMEOUT, "ChannelMsgAck")
            .await?
        {
            IncomingFrame::Ok | IncomingFrame::Sent(_) => Ok(()),
            IncomingFrame::Err(code) => Err(ClientError::DeviceError(code)),
            other => Err(ClientError::UnexpectedResponse(format!(
                "expected Ok/Sent for channel message, got {other:?}"
            ))),
        }
    }

    /// Trigger a LoRa self-advertisement (`flood = true` for mesh-wide flood).
    pub async fn send_self_advert(&self, flood: bool) -> Result<(), ClientError> {
        self.expect_ok(
            &MeshCoreCommand::SendSelfAdvert { flood }.to_bytes(),
            DEFAULT_CMD_TIMEOUT,
            "SendSelfAdvert",
        )
        .await
    }

    /// Update the node's advertised name (`CMD_SET_ADVERT_NAME`).
    pub async fn set_advert_name(&self, name: &str) -> Result<(), ClientError> {
        self.expect_ok(
            &MeshCoreCommand::SetAdvertName(name.to_string()).to_bytes(),
            DEFAULT_CMD_TIMEOUT,
            "SetAdvertName",
        )
        .await?;
        if let Some(si) = self.shared.state.write().await.self_info.as_mut() {
            si.node_name = name.to_string();
        }
        Ok(())
    }

    /// Update LoRa radio parameters (`CMD_SET_RADIO_PARAMS`, persisted in flash).
    pub async fn set_radio_params(
        &self,
        freq_khz: u32,
        bw_hz: u32,
        sf: u8,
        cr: u8,
    ) -> Result<(), ClientError> {
        self.expect_ok(
            &MeshCoreCommand::SetRadioParams {
                freq_khz,
                bw_hz,
                sf,
                cr,
            }
            .to_bytes(),
            DEFAULT_CMD_TIMEOUT,
            "SetRadioParams",
        )
        .await?;
        if let Some(si) = self.shared.state.write().await.self_info.as_mut() {
            si.freq_khz = freq_khz;
            si.bw_hz = bw_hz;
            si.sf = sf;
            si.cr = cr;
        }
        Ok(())
    }

    /// Query live SX1262 RF stats (`CMD_GET_STATS(1)` -> noise floor dBm, last RSSI/SNR, airtime).
    pub async fn get_radio_stats(&self) -> Result<RadioStats, ClientError> {
        match self
            .request_matching(
                &MeshCoreCommand::GetStats(1).to_bytes(),
                DEFAULT_CMD_TIMEOUT,
                "RadioStats",
                |f| matches!(f, IncomingFrame::RadioStats(_) | IncomingFrame::Err(_)),
            )
            .await?
        {
            IncomingFrame::RadioStats(rs) => Ok(rs),
            IncomingFrame::Err(code) => Err(ClientError::DeviceError(code)),
            other => Err(ClientError::UnexpectedResponse(format!(
                "expected RadioStats, got {other:?}"
            ))),
        }
    }

    /// Query live MeshCore packet counters (`CMD_GET_STATS(2)` -> RX/TX packet counts).
    pub async fn get_packet_stats(&self) -> Result<PacketStats, ClientError> {
        match self
            .request_matching(
                &MeshCoreCommand::GetStats(2).to_bytes(),
                DEFAULT_CMD_TIMEOUT,
                "PacketStats",
                |f| matches!(f, IncomingFrame::PacketStats(_) | IncomingFrame::Err(_)),
            )
            .await?
        {
            IncomingFrame::PacketStats(ps) => Ok(ps),
            IncomingFrame::Err(code) => Err(ClientError::DeviceError(code)),
            other => Err(ClientError::UnexpectedResponse(format!(
                "expected PacketStats, got {other:?}"
            ))),
        }
    }

    /// Fetch standard MeshCore battery millivolts and filesystem storage usage.
    pub async fn get_batt_and_storage(&self) -> Result<BattAndStorage, ClientError> {
        match self
            .request_one(
                &MeshCoreCommand::GetBattAndStorage.to_bytes(),
                DEFAULT_CMD_TIMEOUT,
                "BattAndStorage",
            )
            .await?
        {
            IncomingFrame::BattAndStorage(bs) => Ok(bs),
            IncomingFrame::Err(code) => Err(ClientError::DeviceError(code)),
            other => Err(ClientError::UnexpectedResponse(format!(
                "expected BattAndStorage, got {other:?}"
            ))),
        }
    }

    // -----------------------------------------------------------------------
    // ezCORE Vendor Operations (`0xE0..0xE7`)
    // -----------------------------------------------------------------------

    async fn ensure_ezcore_allowed(&self) -> Result<(), ClientError> {
        if matches!(
            self.shared.state.read().await.device_mode,
            Some(DeviceMode::StandardMeshCore)
        ) {
            return Err(ClientError::UnsupportedInStandardMode);
        }
        Ok(())
    }

    /// Fetch rich ezCORE status (`EZ_GET_STATUS`).
    pub async fn get_status(&self) -> Result<EzStatus, ClientError> {
        self.ensure_ezcore_allowed().await?;
        match self
            .request_one(
                &EzCommand::GetStatus.to_bytes(),
                DEFAULT_CMD_TIMEOUT,
                "EzStatus",
            )
            .await?
        {
            IncomingFrame::EzStatus(status) => {
                {
                    let mut st = self.shared.state.write().await;
                    st.unread_count = status.unread_count;
                    st.ez_status = Some(status.clone());
                }
                let _ = self
                    .shared
                    .events_tx
                    .send(ClientEvent::StatusUpdated(status.clone()));
                Ok(status)
            }
            IncomingFrame::Err(code) => Err(ClientError::DeviceError(code)),
            other => Err(ClientError::UnexpectedResponse(format!(
                "expected EzStatus, got {other:?}"
            ))),
        }
    }

    /// Configure the tag's BLE/LoRa power profile (`EZ_SET_POWER_PROFILE`).
    pub async fn set_power_profile(&self, profile: PowerProfile) -> Result<(), ClientError> {
        self.ensure_ezcore_allowed().await?;
        self.expect_ok(
            &EzCommand::SetPowerProfile(profile).to_bytes(),
            DEFAULT_CMD_TIMEOUT,
            "SetPowerProfile",
        )
        .await
    }

    /// Configure the V5/devkit LED driver (`EZ_SET_LED_CONFIG`).
    pub async fn set_led_config(&self, cfg: LedConfig) -> Result<(), ClientError> {
        self.ensure_ezcore_allowed().await?;
        self.expect_ok(
            &EzCommand::SetLedConfig(cfg).to_bytes(),
            DEFAULT_CMD_TIMEOUT,
            "SetLedConfig",
        )
        .await
    }

    /// Configure `SW1` multi-click actions (`EZ_SET_BUTTON_CONFIG`).
    pub async fn set_button_config(&self, cfg: ButtonConfig) -> Result<(), ClientError> {
        self.ensure_ezcore_allowed().await?;
        self.expect_ok(
            &EzCommand::SetButtonConfig(cfg).to_bytes(),
            DEFAULT_CMD_TIMEOUT,
            "SetButtonConfig",
        )
        .await
    }

    /// Control BLE radio/pairing/bonds (`EZ_BLE_CONTROL`).
    pub async fn ble_control(&self, action: BleControlAction) -> Result<(), ClientError> {
        self.ensure_ezcore_allowed().await?;
        self.expect_ok(
            &EzCommand::BleControl(action).to_bytes(),
            DEFAULT_CMD_TIMEOUT,
            "BleControl",
        )
        .await
    }

    /// Request the tag to reboot into the requested DFU bootloader mode (`EZ_ENTER_DFU`).
    ///
    /// Enforces [`check_ota_preconditions`] client-side when battery telemetry is cached,
    /// in addition to the firmware's own `EZ_LOW_BATT (0x10)` guard.
    pub async fn enter_dfu(&self, mode: DfuMode, force_low_batt: bool) -> Result<(), ClientError> {
        self.ensure_ezcore_allowed().await?;
        if let Some(status) = self.shared.state.read().await.ez_status.clone() {
            check_ota_preconditions(&status, mode, force_low_batt)?;
        }
        self.expect_ok(
            &EzCommand::EnterDfu {
                mode,
                force_low_batt,
            }
            .to_bytes(),
            DEFAULT_CMD_TIMEOUT,
            "EnterDfu",
        )
        .await
    }

    /// Power the tag down into nRF52 System OFF (`EZ_POWER_OFF`).
    pub async fn power_off(&self) -> Result<(), ClientError> {
        self.ensure_ezcore_allowed().await?;
        self.expect_ok(
            &EzCommand::PowerOff.to_bytes(),
            DEFAULT_CMD_TIMEOUT,
            "PowerOff",
        )
        .await
    }

    /// Fetch the list of detected ezCORE peer capabilities (`EZ_GET_PEER_CAPS`, `0xE8`).
    ///
    /// Gracefully returns `Ok(Vec::new())` on standard MeshCore nodes or older firmware
    /// that does not support `0xE8`.
    pub async fn get_peer_caps(&self) -> Result<Vec<EzPeerCapsEntry>, ClientError> {
        if matches!(
            self.shared.state.read().await.device_mode,
            Some(DeviceMode::StandardMeshCore)
        ) {
            return Ok(Vec::new());
        }

        let frame = match self
            .request_matching(
                &EzCommand::GetPeerCaps.to_bytes(),
                DEFAULT_CMD_TIMEOUT,
                "EzPeerCaps",
                |f| {
                    matches!(
                        f,
                        IncomingFrame::Unknown { opcode, .. }
                            if *opcode == EzOpcode::GetPeerCaps as u8
                    ) || matches!(f, IncomingFrame::Err(_))
                },
            )
            .await
        {
            Ok(frame) => frame,
            Err(ClientError::Timeout(_)) => {
                debug!("EZ_GET_PEER_CAPS timed out; treating as unsupported");
                return Ok(Vec::new());
            }
            Err(err) => return Err(err),
        };

        match frame {
            IncomingFrame::Unknown { opcode, data } if opcode == EzOpcode::GetPeerCaps as u8 => {
                let mut raw = Vec::with_capacity(1 + data.len());
                raw.push(opcode);
                raw.extend_from_slice(&data);
                match EzResponse::from_bytes(&raw) {
                    Ok(EzResponse::PeerCaps(entries)) => {
                        let mut st = self.shared.state.write().await;
                        st.peer_caps.clear();
                        for entry in &entries {
                            st.peer_caps.insert(entry.pub_key_prefix, entry.caps);
                        }
                        Ok(entries)
                    }
                    Ok(other) => Err(ClientError::UnexpectedResponse(format!(
                        "expected PeerCaps, got {other:?}"
                    ))),
                    Err(err) => Err(ClientError::Protocol(format!("{err:?}"))),
                }
            }
            IncomingFrame::Err(MeshCoreErrCode::UnsupportedCmd) => {
                debug!("EZ_GET_PEER_CAPS unsupported by firmware");
                Ok(Vec::new())
            }
            IncomingFrame::Err(code) => Err(ClientError::DeviceError(code)),
            other => Err(ClientError::UnexpectedResponse(format!(
                "expected EzPeerCaps, got {other:?}"
            ))),
        }
    }

    /// Send a rich messaging payload (`EZ_SEND_RICH`, `0xE9`) to a channel or direct contact.
    pub async fn send_rich(
        &self,
        target: EzRichTarget,
        payload: EzRichPayload,
    ) -> Result<(), ClientError> {
        self.ensure_ezcore_allowed().await?;
        match self
            .request_one(
                &EzCommand::SendRich { target, payload }.to_bytes(),
                DEFAULT_CMD_TIMEOUT,
                "SendRich",
            )
            .await?
        {
            IncomingFrame::Ok | IncomingFrame::Sent(_) => Ok(()),
            IncomingFrame::Err(code) => Err(ClientError::DeviceError(code)),
            other => Err(ClientError::UnexpectedResponse(format!(
                "expected Ok/Sent for SendRich, got {other:?}"
            ))),
        }
    }

    // -----------------------------------------------------------------------
    // Internal Request / Response Plumbing
    // -----------------------------------------------------------------------

    fn install_pending(&self, tx: PendingTx) -> PendingGuard<'_> {
        if let Ok(mut guard) = self.shared.pending_resp.lock() {
            *guard = Some(tx);
        }
        PendingGuard {
            slot: &self.shared.pending_resp,
        }
    }

    async fn request_one(
        &self,
        payload: &[u8],
        timeout: Duration,
        label: &str,
    ) -> Result<IncomingFrame, ClientError> {
        self.request_matching(payload, timeout, label, |_| true)
            .await
    }

    async fn request_matching<F>(
        &self,
        payload: &[u8],
        timeout: Duration,
        label: &str,
        mut matcher: F,
    ) -> Result<IncomingFrame, ClientError>
    where
        F: FnMut(&IncomingFrame) -> bool,
    {
        let _lock = self.cmd_lock.lock().await;
        let (tx, mut rx) = mpsc::unbounded_channel();
        let _guard = self.install_pending(tx);

        self.shared.mux.send_payload(payload).await?;

        let deadline = tokio::time::Instant::now() + timeout;
        loop {
            let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
            if remaining.is_zero() {
                return Err(ClientError::Timeout(label.to_string()));
            }
            let frame = tokio::time::timeout(remaining, rx.recv())
                .await
                .map_err(|_| ClientError::Timeout(label.to_string()))?
                .ok_or(ClientError::Closed)?;
            if matcher(&frame) {
                return Ok(frame);
            }
            debug!(
                ?frame,
                expected = label,
                "ignoring stale/unrelated frame while waiting"
            );
        }
    }

    async fn expect_ok(
        &self,
        payload: &[u8],
        timeout: Duration,
        label: &str,
    ) -> Result<(), ClientError> {
        match self.request_one(payload, timeout, label).await? {
            IncomingFrame::Ok => Ok(()),
            IncomingFrame::Err(code) => Err(ClientError::DeviceError(code)),
            other => Err(ClientError::UnexpectedResponse(format!(
                "expected Ok for {label}, got {other:?}"
            ))),
        }
    }
}

fn unix_now_secs() -> u32 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as u32)
        .unwrap_or(0)
}

async fn rx_pump_loop(shared: Arc<ClientShared>) {
    let mut mux_events = shared.mux.subscribe();
    let initial_link = shared.mux.active_link().await;
    shared.state.write().await.active_link = initial_link;

    loop {
        if shared.mux.active_link().await == ActiveLink::Disconnected {
            match mux_events.recv().await {
                Ok(MuxEvent::ActiveLinkChanged(link)) => {
                    shared.state.write().await.active_link = link;
                    let _ = shared.events_tx.send(ClientEvent::LinkChanged(link));
                }
                Ok(MuxEvent::TransportDetached(_)) => {}
                Err(broadcast::error::RecvError::Lagged(_)) => {}
                Err(broadcast::error::RecvError::Closed) => break,
            }
            continue;
        }

        tokio::select! {
            ev = mux_events.recv() => {
                match ev {
                    Ok(MuxEvent::ActiveLinkChanged(link)) => {
                        shared.state.write().await.active_link = link;
                        let _ = shared.events_tx.send(ClientEvent::LinkChanged(link));
                    }
                    Ok(MuxEvent::TransportDetached(_)) => {}
                    Err(broadcast::error::RecvError::Lagged(_)) => {}
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
            rx_res = shared.mux.recv_payload() => {
                match rx_res {
                    Ok((kind, raw)) => {
                        trace!(?kind, bytes = raw.len(), "client RX frame");
                        match IncomingFrame::from_bytes(&raw) {
                            Ok(frame) => dispatch_incoming(&shared, frame).await,
                            Err(err) => warn!(?err, "failed to decode incoming MeshCore/ezCORE frame"),
                        }
                    }
                    Err(TransportError::Disconnected) => {
                        let link = shared.mux.active_link().await;
                        let mut st = shared.state.write().await;
                        if st.active_link != link {
                            st.active_link = link;
                            drop(st);
                            let _ = shared.events_tx.send(ClientEvent::LinkChanged(link));
                        }
                    }
                    Err(err) => {
                        debug!(error = %err, "client RX error");
                    }
                }
            }
        }
    }
}

async fn dispatch_incoming(shared: &ClientShared, frame: IncomingFrame) {
    // 1. Asynchronous push frames ALWAYS go to event subscribers (never consume a command waiter).
    match &frame {
        IncomingFrame::PushMsgWaiting => {
            let mut st = shared.state.write().await;
            st.unread_count = st.unread_count.saturating_add(1);
            drop(st);
            let _ = shared.events_tx.send(ClientEvent::MessagesWaiting);
            return;
        }
        IncomingFrame::PushSendConfirmed(confirmed) => {
            let _ = shared
                .events_tx
                .send(ClientEvent::DeliveryConfirmed(*confirmed));
            return;
        }
        IncomingFrame::PushAdvert(pk) | IncomingFrame::PushPathUpdated(pk) => {
            let _ = shared.events_tx.send(ClientEvent::AdvertReceived(*pk));
            return;
        }
        IncomingFrame::EzEvent(ev) => {
            let _ = shared.events_tx.send(ClientEvent::EzEvent(*ev));
            return;
        }
        IncomingFrame::Unknown { opcode, data } if *opcode == EzOpcode::PushRich as u8 => {
            let mut raw = Vec::with_capacity(1 + data.len());
            raw.push(*opcode);
            raw.extend_from_slice(data);
            match EzResponse::from_bytes(&raw) {
                Ok(EzResponse::PushRich(push)) => {
                    let _ = shared.events_tx.send(ClientEvent::RichReceived(push));
                }
                Ok(other) => {
                    warn!(?other, "unexpected decoded EzResponse for 0xEA frame");
                }
                Err(err) => {
                    warn!(?err, "failed to decode incoming EZ_PUSH_RICH (0xEA) frame");
                }
            }
            return;
        }
        _ => {}
    }

    // 2. Synchronous command responses route to the pending waiter if one is active.
    let pending = shared
        .pending_resp
        .lock()
        .ok()
        .and_then(|guard| guard.clone());
    if let Some(tx) = pending
        && tx.send(frame.clone()).is_ok()
    {
        return;
    }

    // 3. Unsolicited data frames arriving outside a command still update state & notify UI.
    match frame {
        IncomingFrame::ContactMsgRecv(msg) => {
            let _ = shared.events_tx.send(ClientEvent::ContactMessage(msg));
        }
        IncomingFrame::ChannelMsgRecv(msg) => {
            let _ = shared.events_tx.send(ClientEvent::ChannelMessage(msg));
        }
        IncomingFrame::EzStatus(status) => {
            {
                let mut st = shared.state.write().await;
                st.unread_count = status.unread_count;
                st.ez_status = Some(status.clone());
            }
            let _ = shared.events_tx.send(ClientEvent::StatusUpdated(status));
        }
        IncomingFrame::Contact(contact) => {
            let _ = shared.events_tx.send(ClientEvent::ContactUpdated(contact));
        }
        other => {
            debug!(?other, "unhandled unsolicited frame");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::transport::{Transport, TransportKind};
    use async_trait::async_trait;
    use ezcore_proto::{
        ActiveTransport, EzFeatures, EzOpcode, HardwareRev, MeshCoreCmd, MeshCoreResp, PowerFlags,
    };
    use std::collections::VecDeque;

    #[derive(Clone, Copy)]
    enum SimMode {
        EzCore,
        StandardError,
        StandardSilent,
    }

    struct SimState {
        mode: SimMode,
        status: EzStatus,
        pub_key: [u8; 32],
        node_name: String,
        offline_queue: VecDeque<Vec<u8>>,
        last_power_profile: Option<PowerProfile>,
        last_led_cfg: Option<LedConfig>,
        last_button_cfg: Option<ButtonConfig>,
        last_ble_action: Option<BleControlAction>,
        powered_off: bool,
        dfu_entered: Option<(DfuMode, bool)>,
        peer_caps: Vec<EzPeerCapsEntry>,
        sent_rich: Vec<(EzRichTarget, EzRichPayload)>,
    }

    struct VirtualTagTransport {
        kind: TransportKind,
        sim: Mutex<SimState>,
        rx: Mutex<mpsc::Receiver<Vec<u8>>>,
        tx: mpsc::Sender<Vec<u8>>,
    }

    impl VirtualTagTransport {
        fn new(kind: TransportKind, mode: SimMode, status: EzStatus) -> Arc<Self> {
            let (tx, rx) = mpsc::channel(64);
            let mut pub_key = [0u8; 32];
            for (i, b) in pub_key.iter_mut().enumerate() {
                *b = (i as u8).wrapping_add(0x10);
            }
            Arc::new(Self {
                kind,
                sim: Mutex::new(SimState {
                    mode,
                    status,
                    pub_key,
                    node_name: "ezCORE-Test".into(),
                    offline_queue: VecDeque::new(),
                    last_power_profile: None,
                    last_led_cfg: None,
                    last_button_cfg: None,
                    last_ble_action: None,
                    powered_off: false,
                    dfu_entered: None,
                    peer_caps: vec![EzPeerCapsEntry {
                        pub_key_prefix: [0xAA; 6],
                        caps: EzPeerCaps::new(true, true, false, 1, 1),
                    }],
                    sent_rich: Vec::new(),
                }),
                rx: Mutex::new(rx),
                tx,
            })
        }

        async fn enqueue_offline_raw(&self, frame: Vec<u8>) {
            self.sim.lock().await.offline_queue.push_back(frame);
        }

        async fn push_async(&self, frame: Vec<u8>) {
            self.tx.send(frame).await.expect("push async frame");
        }
    }

    fn encode_self_info(pub_key: &[u8; 32], name: &str) -> Vec<u8> {
        let mut buf = vec![0u8; 58];
        buf[0] = MeshCoreResp::SelfInfo as u8;
        buf[1] = 1; // adv_type
        buf[2] = 20; // tx_power
        buf[3] = 22; // max_tx_power
        buf[4..36].copy_from_slice(pub_key);
        buf[48..52].copy_from_slice(&869_525u32.to_le_bytes());
        buf[52..56].copy_from_slice(&250_000u32.to_le_bytes());
        buf[56] = 11; // sf
        buf[57] = 5; // cr
        buf.extend_from_slice(name.as_bytes());
        buf
    }

    fn encode_device_info() -> Vec<u8> {
        let mut buf = vec![0u8; 80];
        buf[0] = MeshCoreResp::DeviceInfo as u8;
        buf[1] = 3;
        buf[2] = 50; // max_contacts = 100
        buf[3] = 8; // max_channels
        buf[4..8].copy_from_slice(&123_456u32.to_le_bytes());
        buf[8..18].copy_from_slice(b"2026-12-18");
        buf[20..26].copy_from_slice(b"ezCORE");
        buf[60..66].copy_from_slice(b"v0.1.0");
        buf
    }

    fn encode_contact(key_byte: u8, name: &str) -> Vec<u8> {
        let mut buf = vec![0u8; 148];
        buf[0] = MeshCoreResp::Contact as u8;
        buf[1..33].fill(key_byte);
        buf[33] = 1; // chat node
        buf[35] = 0xFF; // flood path
        let name_bytes = name.as_bytes();
        buf[100..100 + name_bytes.len()].copy_from_slice(name_bytes);
        buf
    }

    fn encode_channel_info(idx: u8, name: &str, secret_fill: u8) -> Vec<u8> {
        let mut buf = vec![0u8; 50];
        buf[0] = MeshCoreResp::ChannelInfo as u8;
        buf[1] = idx;
        let nb = name.as_bytes();
        buf[2..2 + nb.len()].copy_from_slice(nb);
        buf[34..50].fill(secret_fill);
        buf
    }

    fn encode_contact_msg(prefix: [u8; 6], text: &str) -> Vec<u8> {
        let mut buf = Vec::new();
        buf.push(MeshCoreResp::ContactMsgRecv as u8);
        buf.extend_from_slice(&prefix);
        buf.push(0); // path_len
        buf.push(TXT_TYPE_PLAIN);
        buf.extend_from_slice(&1_700_000_000u32.to_le_bytes());
        buf.extend_from_slice(text.as_bytes());
        buf
    }

    fn encode_channel_msg(ch_idx: u8, text: &str) -> Vec<u8> {
        let mut buf = vec![
            MeshCoreResp::ChannelMsgRecv as u8,
            ch_idx,
            1,
            TXT_TYPE_PLAIN,
        ];
        buf.extend_from_slice(&1_700_000_001u32.to_le_bytes());
        buf.extend_from_slice(text.as_bytes());
        buf
    }

    #[async_trait]
    impl Transport for VirtualTagTransport {
        fn kind(&self) -> TransportKind {
            self.kind
        }
        fn device_id(&self) -> &str {
            "virtual-ezcore-tag"
        }
        fn is_connected(&self) -> bool {
            true
        }
        async fn send_payload(&self, payload: &[u8]) -> Result<(), TransportError> {
            let Some(&op) = payload.first() else {
                return Ok(());
            };
            let mut st = self.sim.lock().await;
            let mut replies: Vec<Vec<u8>> = Vec::new();

            if op == MeshCoreCmd::DeviceQuery as u8 {
                replies.push(encode_device_info());
            } else if op == MeshCoreCmd::AppStart as u8 {
                replies.push(encode_self_info(&st.pub_key, &st.node_name));
            } else if op == MeshCoreCmd::SetDeviceTime as u8 {
                replies.push(vec![MeshCoreResp::Ok as u8]);
            } else if op == MeshCoreCmd::GetContacts as u8 {
                let mut start = vec![MeshCoreResp::ContactsStart as u8];
                start.extend_from_slice(&2u32.to_le_bytes());
                replies.push(start);
                replies.push(encode_contact(0xAA, "Alice"));
                replies.push(encode_contact(0xBB, "Bob"));
                let mut end = vec![MeshCoreResp::EndOfContacts as u8];
                end.extend_from_slice(&42u32.to_le_bytes());
                replies.push(end);
            } else if op == MeshCoreCmd::GetChannel as u8 {
                match payload.get(1).copied() {
                    Some(0) => replies.push(encode_channel_info(0, "Public", 0x11)),
                    Some(1) => replies.push(encode_channel_info(1, "FieldOps", 0x22)),
                    _ => replies.push(vec![
                        MeshCoreResp::Err as u8,
                        MeshCoreErrCode::NotFound.as_u8(),
                    ]),
                }
            } else if op == MeshCoreCmd::SyncNextMessage as u8 {
                if let Some(msg) = st.offline_queue.pop_front() {
                    replies.push(msg);
                } else {
                    replies.push(vec![MeshCoreResp::NoMoreMessages as u8]);
                }
            } else if op == MeshCoreCmd::SendTxtMsg as u8 {
                let mut sent = vec![MeshCoreResp::Sent as u8, 0];
                sent.extend_from_slice(&0xCAFE_BABEu32.to_le_bytes());
                sent.extend_from_slice(&1200u32.to_le_bytes());
                replies.push(sent);
                // Immediately enqueue async delivery confirmation right after SentAck!
                let mut conf = vec![MeshCoreResp::PushSendConfirmed as u8];
                conf.extend_from_slice(&0xCAFE_BABEu32.to_le_bytes());
                conf.extend_from_slice(&340u32.to_le_bytes());
                replies.push(conf);
            } else if op == MeshCoreCmd::SendChannelTxtMsg as u8
                || op == MeshCoreCmd::SendSelfAdvert as u8
            {
                replies.push(vec![MeshCoreResp::Ok as u8]);
            } else if op == MeshCoreCmd::SetAdvertName as u8 {
                st.node_name = String::from_utf8_lossy(&payload[1..]).into_owned();
                replies.push(vec![MeshCoreResp::Ok as u8]);
            } else if op == MeshCoreCmd::GetBattAndStorage as u8 {
                let mut b = vec![MeshCoreResp::BattAndStorage as u8];
                b.extend_from_slice(&st.status.batt_mv.to_le_bytes());
                b.extend_from_slice(&24u32.to_le_bytes());
                b.extend_from_slice(&512u32.to_le_bytes());
                replies.push(b);
            } else if (0xE0..=0xE9).contains(&op) {
                match st.mode {
                    SimMode::StandardSilent => {
                        // Simulate standard MeshCore firmware ignoring unknown opcode
                    }
                    SimMode::StandardError => {
                        replies.push(vec![
                            MeshCoreResp::Err as u8,
                            MeshCoreErrCode::UnsupportedCmd.as_u8(),
                        ]);
                    }
                    SimMode::EzCore => match EzCommand::from_bytes(payload) {
                        Ok(EzCommand::GetCaps) => {
                            let caps = EzCapabilities {
                                proto_ver: 1,
                                hw_rev: HardwareRev::EzCoreV5,
                                fw_major: 0,
                                fw_minor: 1,
                                fw_patch: 0,
                                features_mask: EzFeatures::BLE_WATCH_LOW_POWER
                                    | EzFeatures::USB_ARBITER
                                    | EzFeatures::BLE_OTA_DFU
                                    | EzFeatures::USB_SERIAL_DFU,
                            };
                            replies.push(caps.to_response_payload());
                        }
                        Ok(EzCommand::GetStatus) => {
                            replies.push(st.status.to_response_payload());
                        }
                        Ok(EzCommand::SetPowerProfile(p)) => {
                            st.last_power_profile = Some(p);
                            replies.push(vec![MeshCoreResp::Ok as u8]);
                        }
                        Ok(EzCommand::SetLedConfig(cfg)) => {
                            st.last_led_cfg = Some(cfg);
                            replies.push(vec![MeshCoreResp::Ok as u8]);
                        }
                        Ok(EzCommand::SetButtonConfig(cfg)) => {
                            st.last_button_cfg = Some(cfg);
                            replies.push(vec![MeshCoreResp::Ok as u8]);
                        }
                        Ok(EzCommand::BleControl(a)) => {
                            st.last_ble_action = Some(a);
                            replies.push(vec![MeshCoreResp::Ok as u8]);
                        }
                        Ok(EzCommand::EnterDfu {
                            mode,
                            force_low_batt,
                        }) => {
                            if mode == DfuMode::BleOtaDfu
                                && !force_low_batt
                                && !st.status.power_flags.vbus_present()
                                && st.status.batt_pct < 25
                            {
                                replies.push(vec![
                                    MeshCoreResp::Err as u8,
                                    MeshCoreErrCode::EzLowBattery.as_u8(),
                                ]);
                            } else {
                                st.dfu_entered = Some((mode, force_low_batt));
                                replies.push(vec![MeshCoreResp::Ok as u8]);
                            }
                        }
                        Ok(EzCommand::PowerOff) => {
                            st.powered_off = true;
                            replies.push(vec![MeshCoreResp::Ok as u8]);
                        }
                        Ok(EzCommand::GetPeerCaps) => {
                            replies.push(EzResponse::PeerCaps(st.peer_caps.clone()).to_bytes());
                        }
                        Ok(EzCommand::SendRich { target, payload }) => {
                            st.sent_rich.push((target, payload));
                            replies.push(vec![MeshCoreResp::Ok as u8]);
                        }
                        Err(_) => {
                            replies.push(vec![
                                MeshCoreResp::Err as u8,
                                MeshCoreErrCode::IllegalArg.as_u8(),
                            ]);
                        }
                    },
                }
            } else {
                replies.push(vec![
                    MeshCoreResp::Err as u8,
                    MeshCoreErrCode::UnsupportedCmd.as_u8(),
                ]);
            }

            drop(st);
            for r in replies {
                let _ = self.tx.send(r).await;
            }
            let _ = EzOpcode::GetCaps; // silence unused if needed
            Ok(())
        }

        async fn recv_payload(&self) -> Result<Vec<u8>, TransportError> {
            let mut rx = self.rx.lock().await;
            rx.recv().await.ok_or(TransportError::Disconnected)
        }
    }

    fn healthy_status() -> EzStatus {
        EzStatus {
            batt_mv: 4120,
            batt_pct: 92,
            power_flags: PowerFlags(PowerFlags::VBUS_PRESENT | PowerFlags::USB_CDC_READY),
            ble_state: 1,
            unread_count: 2,
            active_transport: ActiveTransport::Usb,
        }
    }

    #[tokio::test]
    async fn full_ezcore_handshake_messaging_and_vendor_commands() {
        let mux = Arc::new(TransportMux::new());
        let tag = VirtualTagTransport::new(TransportKind::Usb, SimMode::EzCore, healthy_status());
        tag.enqueue_offline_raw(encode_contact_msg([0xAA; 6], "Salut depuis la montagne"))
            .await;
        tag.enqueue_offline_raw(encode_channel_msg(0, "Ping canal public"))
            .await;

        mux.attach(tag.clone()).await;

        let client = EzCoreClient::new(Arc::clone(&mux));
        let mut events = client.subscribe();

        // 1. Handshake
        let hs = client.handshake().await.expect("ezcore handshake");
        assert_eq!(hs.self_info.node_name, "ezCORE-Test");
        assert!(hs.device_info.is_some());
        assert!(matches!(hs.device_mode, DeviceMode::EzCore(_)));
        assert_eq!(hs.ez_status, Some(healthy_status()));
        assert_eq!(mux.device_identity().await, Some(hs.self_info.pub_key));

        // 2. Contacts & Channels sync (also refreshes ezCORE peer caps)
        let contacts = client.sync_contacts().await.expect("sync contacts");
        assert_eq!(contacts.len(), 2);
        assert_eq!(contacts[0].name, "Alice");
        assert_eq!(contacts[1].name, "Bob");
        let snap = client.snapshot().await;
        let alice_caps = snap
            .peer_caps
            .get(&[0xAA; 6])
            .copied()
            .expect("alice peer caps populated");
        assert!(alice_caps.supports_rich_reply());
        assert!(alice_caps.supports_reactions());
        assert_eq!(alice_caps.hw_family(), 1);
        assert!(!snap.peer_caps.contains_key(&[0xBB; 6]));

        let channels = client.sync_channels(8).await.expect("sync channels");
        assert_eq!(channels.len(), 2);
        assert_eq!(channels[0].name, "Public");
        assert_eq!(channels[1].name, "FieldOps");

        // 3. Offline message queue draining
        let offline = client
            .sync_offline_messages()
            .await
            .expect("sync offline messages");
        assert_eq!(offline.len(), 2);
        assert!(matches!(&offline[0], SyncedMessage::Contact(m) if m.text.contains("montagne")));
        assert!(matches!(&offline[1], SyncedMessage::Channel(m) if m.channel_idx == 0));
        assert_eq!(client.snapshot().await.unread_count, 0);

        // 4. Send direct message + receive PushSendConfirmed
        let ack = client
            .send_direct_message([0xAA; 6], "Bien recu!")
            .await
            .expect("send DM");
        assert_eq!(ack.expected_ack, 0xCAFE_BABE);

        // Wait for DeliveryConfirmed event
        let mut confirmed = None;
        let deadline = tokio::time::Instant::now() + Duration::from_secs(1);
        while tokio::time::Instant::now() < deadline {
            if let Ok(Ok(ev)) =
                tokio::time::timeout(Duration::from_millis(100), events.recv()).await
                && let ClientEvent::DeliveryConfirmed(sc) = ev
            {
                confirmed = Some(sc);
                break;
            }
        }
        assert_eq!(
            confirmed,
            Some(SendConfirmed {
                ack_code: 0xCAFE_BABE,
                round_trip_ms: 340
            })
        );

        // 5. Channel message, advert, name update, batt/storage
        client
            .send_channel_message(0, "Hello Mesh")
            .await
            .expect("send channel msg");
        client.send_self_advert(true).await.expect("advert");
        client
            .set_advert_name("ezCORE-Arthur")
            .await
            .expect("set advert name");
        assert_eq!(
            client
                .snapshot()
                .await
                .self_info
                .expect("self info")
                .node_name,
            "ezCORE-Arthur"
        );
        let bs = client
            .get_batt_and_storage()
            .await
            .expect("batt and storage");
        assert_eq!(bs.batt_mv, 4120);
        assert_eq!(bs.total_kb, 512);

        // 6. ezCORE vendor commands
        client
            .set_power_profile(PowerProfile::Eco)
            .await
            .expect("set power");
        let led_cfg = LedConfig {
            enabled: true,
            brightness: 60,
            unread_blink: true,
        };
        client.set_led_config(led_cfg).await.expect("set led");
        let btn_cfg = ButtonConfig {
            double_click_action: 1,
            triple_click_action: 2,
        };
        client.set_button_config(btn_cfg).await.expect("set btn");
        client
            .ble_control(BleControlAction::EnterPairing60s)
            .await
            .expect("ble ctrl");

        // 7. Async EzEvent push
        tag.push_async(EzEvent::ButtonPressed(2).to_push_payload().to_vec())
            .await;
        let mut saw_btn = false;
        let ev_deadline = tokio::time::Instant::now() + Duration::from_secs(1);
        while tokio::time::Instant::now() < ev_deadline {
            if let Ok(Ok(ClientEvent::EzEvent(EzEvent::ButtonPressed(2)))) =
                tokio::time::timeout(Duration::from_millis(100), events.recv()).await
            {
                saw_btn = true;
                break;
            }
        }
        assert!(saw_btn);

        // 7b. Rich messaging send & async 0xEA PushRich
        let rich_payload = EzRichPayload::reaction_add(0x1234_5678, "🔥");
        client
            .send_rich(EzRichTarget::Direct([0xAA; 6]), rich_payload.clone())
            .await
            .expect("send rich direct");
        let reply_payload = EzRichPayload::reply_link(0xDEAD_BEEF, 0xCAFE_BABE);
        client
            .send_rich(EzRichTarget::Channel(0), reply_payload.clone())
            .await
            .expect("send rich channel");

        let push = EzRichPush {
            target: EzRichTarget::Direct([0xAA; 6]),
            sender_prefix: [0xAA; 6],
            payload: EzRichPayload::reaction_add(0x1234_5678, "👍"),
        };
        tag.push_async(EzResponse::PushRich(push.clone()).to_bytes())
            .await;
        let mut received_rich = None;
        let rich_deadline = tokio::time::Instant::now() + Duration::from_secs(1);
        while tokio::time::Instant::now() < rich_deadline {
            if let Ok(Ok(ClientEvent::RichReceived(p))) =
                tokio::time::timeout(Duration::from_millis(100), events.recv()).await
            {
                received_rich = Some(p);
                break;
            }
        }
        assert_eq!(received_rich, Some(push));

        client.power_off().await.expect("power off");
        {
            let st = tag.sim.lock().await;
            assert_eq!(st.last_power_profile, Some(PowerProfile::Eco));
            assert_eq!(st.last_led_cfg, Some(led_cfg));
            assert_eq!(st.last_button_cfg, Some(btn_cfg));
            assert_eq!(st.last_ble_action, Some(BleControlAction::EnterPairing60s));
            assert_eq!(st.sent_rich.len(), 2);
            assert_eq!(st.sent_rich[0], (EzRichTarget::Direct([0xAA; 6]), rich_payload));
            assert_eq!(st.sent_rich[1], (EzRichTarget::Channel(0), reply_payload));
            assert!(st.powered_off);
        }
    }

    #[tokio::test]
    async fn standard_meshcore_fallback_on_error_and_timeout() {
        for sim_mode in [SimMode::StandardError, SimMode::StandardSilent] {
            let mux = Arc::new(TransportMux::new());
            let tag = VirtualTagTransport::new(TransportKind::Ble, sim_mode, healthy_status());
            mux.attach(tag).await;

            let client = EzCoreClient::new(mux);
            let hs = client
                .handshake()
                .await
                .expect("standard meshcore handshake");
            assert_eq!(hs.device_mode, DeviceMode::StandardMeshCore);
            assert!(hs.ez_status.is_none());

            // Standard MeshCore commands still work
            let bs = client
                .get_batt_and_storage()
                .await
                .expect("standard batt works");
            assert_eq!(bs.batt_mv, 4120);

            // Vendor commands are cleanly rejected
            let err = client.get_status().await.expect_err("vendor blocked");
            assert!(matches!(err, ClientError::UnsupportedInStandardMode));

            // get_peer_caps degrades gracefully to empty list on standard MeshCore
            let caps = client
                .get_peer_caps()
                .await
                .expect("get_peer_caps graceful fallback");
            assert!(caps.is_empty());

            // send_rich is blocked on standard MeshCore
            let rich_err = client
                .send_rich(
                    EzRichTarget::Channel(0),
                    EzRichPayload::reaction_add(1, "👍"),
                )
                .await
                .expect_err("send_rich blocked in standard mode");
            assert!(matches!(rich_err, ClientError::UnsupportedInStandardMode));
        }
    }

    #[tokio::test]
    async fn enter_dfu_enforces_battery_guard_and_allows_force() {
        let low_batt = EzStatus {
            batt_mv: 3520,
            batt_pct: 14,
            power_flags: PowerFlags(0), // on battery, not charging
            ble_state: 1,
            unread_count: 0,
            active_transport: ActiveTransport::Ble,
        };
        let mux = Arc::new(TransportMux::new());
        let tag = VirtualTagTransport::new(TransportKind::Ble, SimMode::EzCore, low_batt);
        mux.attach(tag.clone()).await;

        let client = EzCoreClient::new(mux);
        let _ = client.handshake().await.expect("handshake");

        // Safe BLE OTA blocked by client-side guard
        let err = client
            .enter_dfu(DfuMode::BleOtaDfu, false)
            .await
            .expect_err("blocked on low batt");
        assert!(matches!(
            err,
            ClientError::Ota(OtaError::BatteryTooLow { current_pct: 14 })
        ));

        // Forced BLE OTA succeeds
        client
            .enter_dfu(DfuMode::BleOtaDfu, true)
            .await
            .expect("forced ble dfu");
        assert_eq!(
            tag.sim.lock().await.dfu_entered,
            Some((DfuMode::BleOtaDfu, true))
        );
    }
}
