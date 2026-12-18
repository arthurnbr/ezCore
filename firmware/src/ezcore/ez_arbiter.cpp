#include "ez_arbiter.h"
#include <stdio.h>
#include <string.h>
#include "ble_gap.h"
#include "ble_hci.h"

static constexpr uint32_t BLE_HEALTH_CHECK_MS   = 10000;
static constexpr uint32_t BLE_TX_RETRY_MS       = 250;
static constexpr uint32_t BLE_PARAM_COOLDOWN_MS = 3000;
static constexpr uint32_t PAIRING_WINDOW_MS     = 60000;

static EzDualTransportInterface* s_arbiter = nullptr;

EzDualTransportInterface::EzDualTransportInterface() = default;

void EzDualTransportInterface::on_ble_connect(uint16_t conn_handle) {
    if (!s_arbiter) return;
    s_arbiter->conn_handle_   = conn_handle;
    s_arbiter->ble_connected_ = !s_arbiter->ble_uses_mitm_;
    s_arbiter->ble_clear_buffers();
    s_arbiter->last_activity_ms_ = millis();
    s_arbiter->conn_in_burst_ = true;

    if (!s_arbiter->ble_uses_mitm_) {
        s_arbiter->ble_apply_conn_params(true);
        if (s_arbiter->pairing_active_) {
            s_arbiter->pairing_active_ = false;
            if (s_arbiter->pairing_done_cb_) s_arbiter->pairing_done_cb_();
        }
    }
}

void EzDualTransportInterface::on_ble_disconnect(uint16_t conn_handle, uint8_t reason) {
    (void)reason;
    if (!s_arbiter) return;
    if (s_arbiter->conn_handle_ == conn_handle) {
        s_arbiter->conn_handle_   = BLE_CONN_HANDLE_INVALID;
        s_arbiter->ble_connected_ = false;
        s_arbiter->ble_clear_buffers();
    }
}

void EzDualTransportInterface::on_ble_secured(uint16_t conn_handle) {
    if (!s_arbiter) return;
    if (s_arbiter->ble_is_valid_conn(conn_handle, true)) {
        s_arbiter->ble_connected_ = true;
        s_arbiter->last_activity_ms_ = millis();
        s_arbiter->conn_in_burst_ = true;
        s_arbiter->ble_apply_conn_params(true);
        if (s_arbiter->pairing_active_) {
            s_arbiter->pairing_active_ = false;
            if (s_arbiter->pairing_done_cb_) s_arbiter->pairing_done_cb_();
        }
    }
}

bool EzDualTransportInterface::on_ble_passkey(uint16_t conn_handle, uint8_t const passkey[6], bool match_request) {
    (void)conn_handle;
    (void)passkey;
    (void)match_request;
    return true;
}

void EzDualTransportInterface::on_ble_pair_complete(uint16_t conn_handle, uint8_t auth_status) {
    if (!s_arbiter) return;
    if (s_arbiter->ble_is_valid_conn(conn_handle)) {
        if (auth_status != BLE_GAP_SEC_STATUS_SUCCESS) {
            s_arbiter->disconnect_ble();
        }
    }
}

void EzDualTransportInterface::on_ble_event(ble_evt_t* evt) {
    if (!s_arbiter || !evt) return;
    if (evt->header.evt_id == BLE_GAP_EVT_CONN_PARAM_UPDATE_REQUEST) {
        uint16_t h = evt->evt.gap_evt.conn_handle;
        if (s_arbiter->ble_is_valid_conn(h)) {
            sd_ble_gap_conn_param_update(h, nullptr);
        }
    }
}

void EzDualTransportInterface::on_ble_uart_rx(uint16_t conn_handle) {
    if (!s_arbiter) return;
    if (s_arbiter->conn_handle_ != conn_handle || !s_arbiter->is_ble_connected()) {
        while (s_arbiter->ble_uart_.available() > 0) {
            s_arbiter->ble_uart_.read();
        }
        return;
    }

    s_arbiter->note_activity(millis());

    while (s_arbiter->ble_uart_.available() > 0) {
        if (s_arbiter->rx_len_ >= BLE_QUEUE_SIZE) {
            while (s_arbiter->ble_uart_.available() > 0) {
                s_arbiter->ble_uart_.read();
            }
            break;
        }
        int avail = s_arbiter->ble_uart_.available();
        if (avail > MAX_FRAME_SIZE) {
            uint8_t drain[32];
            while (s_arbiter->ble_uart_.available() > 0) {
                int chunk = s_arbiter->ble_uart_.available();
                if (chunk > (int)sizeof(drain)) chunk = sizeof(drain);
                s_arbiter->ble_uart_.readBytes(drain, chunk);
            }
            continue;
        }
        s_arbiter->rx_q_[s_arbiter->rx_len_].len = (uint8_t)avail;
        s_arbiter->ble_uart_.readBytes(s_arbiter->rx_q_[s_arbiter->rx_len_].buf, avail);
        s_arbiter->rx_len_++;
    }
}

void EzDualTransportInterface::begin(Stream& usb_stream, const char* ble_prefix, char* ble_name,
                                     uint32_t pin_code, ez_proto::PowerProfile initial_profile) {
    s_arbiter = this;
    profile_  = initial_profile;

    // 1. Setup USB CDC framed interface
    usb_iface_.begin(usb_stream);

    // 2. Setup Bluefruit BLE stack (NEVER let Bluefruit auto-blink blue LED!)
    Bluefruit.autoConnLed(false);
    Bluefruit.configPrphBandwidth(BANDWIDTH_MAX);
    Bluefruit.begin();

    char dev_name[48];
    if (strcmp(ble_name, "@@MAC") == 0) {
        ble_gap_addr_t addr{};
        if (sd_ble_gap_addr_get(&addr) == NRF_SUCCESS) {
            snprintf(ble_name, 16, "%02X%02X%02X%02X%02X%02X",
                     addr.addr[5], addr.addr[4], addr.addr[3],
                     addr.addr[2], addr.addr[1], addr.addr[0]);
        }
    }
    snprintf(dev_name, sizeof(dev_name), "%s%s", ble_prefix ? ble_prefix : "", ble_name);

    // Configure initial PPCP from power profile
    EzBleConnParams p = EzPower::ble_params_for(profile_, true);
    ble_gap_conn_params_t ppcp{};
    ppcp.min_conn_interval = p.min_interval_125;
    ppcp.max_conn_interval = p.max_interval_125;
    ppcp.slave_latency     = p.slave_latency;
    ppcp.conn_sup_timeout  = p.sup_timeout_10ms;
    sd_ble_gap_ppcp_set(&ppcp);

    Bluefruit.setTxPower(BLE_TX_POWER);
    Bluefruit.setName(dev_name);

    ble_uses_mitm_ = (pin_code != 0);
    if (ble_uses_mitm_) {
        char charpin[16];
        snprintf(charpin, sizeof(charpin), "%06lu", (unsigned long)pin_code);
        Bluefruit.Security.setMITM(true);
        Bluefruit.Security.setPIN(charpin);
        Bluefruit.Security.setIOCaps(true, false, false);
        Bluefruit.Security.setPairPasskeyCallback(on_ble_passkey);
        Bluefruit.Security.setPairCompleteCallback(on_ble_pair_complete);
        Bluefruit.Security.setSecuredCallback(on_ble_secured);
    }

    Bluefruit.Periph.setConnectCallback(on_ble_connect);
    Bluefruit.Periph.setDisconnectCallback(on_ble_disconnect);
    Bluefruit.setEventCallback(on_ble_event);

    // Nordic UART Service (NUS) — MeshCore standard
    if (ble_uses_mitm_) {
        ble_uart_.setPermission(SECMODE_ENC_WITH_MITM, SECMODE_ENC_WITH_MITM);
    }
    ble_uart_.begin();
    ble_uart_.setRxCallback(on_ble_uart_rx);

    // Standard Battery Service (0x180F) for native OS battery display
    ble_bas_.begin();
    ble_bas_.write(100);

    // Nordic BLE DFU service (0xFE59) for OTA
    if (ble_uses_mitm_) {
        ble_dfu_.setPermission(SECMODE_ENC_WITH_MITM, SECMODE_ENC_WITH_MITM);
    }
    ble_dfu_.begin();

    // Advertising packet
    Bluefruit.Advertising.addFlags(BLE_GAP_ADV_FLAGS_LE_ONLY_GENERAL_DISC_MODE);
    Bluefruit.Advertising.addTxPower();
    Bluefruit.Advertising.addService(ble_uart_);
    Bluefruit.ScanResponse.addName();

    ble_configure_advertising(false);
    Bluefruit.Advertising.restartOnDisconnect(true);
}

void EzDualTransportInterface::ble_clear_buffers() {
    tx_len_ = 0;
    rx_len_ = 0;
    last_tx_retry_ms_ = 0;
    ble_uart_.flush();
}

void EzDualTransportInterface::ble_shift_send() {
    if (tx_len_ > 0) {
        tx_len_--;
        for (uint8_t i = 0; i < tx_len_; ++i) {
            tx_q_[i] = tx_q_[i + 1];
        }
    }
}

void EzDualTransportInterface::ble_shift_recv() {
    if (rx_len_ > 0) {
        rx_len_--;
        for (uint8_t i = 0; i < rx_len_; ++i) {
            rx_q_[i] = rx_q_[i + 1];
        }
    }
}

bool EzDualTransportInterface::ble_is_valid_conn(uint16_t handle, bool require_unsecured) const {
    if (conn_handle_ != handle) return false;
    BLEConnection* conn = Bluefruit.Connection(handle);
    if (!conn || !conn->connected()) return false;
    if (require_unsecured && ble_connected_) return false;
    return true;
}

bool EzDualTransportInterface::ble_is_advertising() const {
    ble_gap_addr_t adv_addr{};
    return sd_ble_gap_adv_addr_get(0, &adv_addr) == NRF_SUCCESS;
}

void EzDualTransportInterface::ble_configure_advertising(bool pairing_window) {
    EzBleConnParams p = EzPower::ble_params_for(profile_, true);
    if (pairing_window) {
        // Fast 100 ms advertising during 60 s pairing window
        Bluefruit.Advertising.setInterval(160, 160);
        Bluefruit.Advertising.setFastTimeout(60);
    } else {
        Bluefruit.Advertising.setInterval(p.adv_fast_0625, p.adv_slow_0625);
        Bluefruit.Advertising.setFastTimeout(60);
    }
}

void EzDualTransportInterface::ble_apply_conn_params(bool active_burst) {
    if (!is_ble_connected() || conn_handle_ == BLE_CONN_HANDLE_INVALID) return;
    EzBleConnParams p = EzPower::ble_params_for(profile_, active_burst);
    ble_gap_conn_params_t params{};
    params.min_conn_interval = p.min_interval_125;
    params.max_conn_interval = p.max_interval_125;
    params.slave_latency     = p.slave_latency;
    params.conn_sup_timeout  = p.sup_timeout_10ms;
    sd_ble_gap_conn_param_update(conn_handle_, &params);
    conn_in_burst_ = active_burst;
    last_param_update_ms_ = millis();
}

void EzDualTransportInterface::enable() {
    enabled_ = true;
    usb_iface_.enable();

    if (!ble_enabled_) {
        ble_enabled_ = true;
        ble_clear_buffers();
        last_health_check_ms_ = millis();
        Bluefruit.Advertising.restartOnDisconnect(true);
        Bluefruit.Advertising.start(0);
    }
}

void EzDualTransportInterface::disable() {
    enabled_ = false;
    usb_iface_.disable();

    ble_enabled_ = false;
    pairing_active_ = false;
    Bluefruit.Advertising.restartOnDisconnect(false);
    Bluefruit.Advertising.stop();
    disconnect_ble();
}

bool EzDualTransportInterface::is_ble_connected() const {
    return ble_connected_ && Bluefruit.connected() > 0;
}

bool EzDualTransportInterface::isConnected() const {
    return usb_active_ || is_ble_connected();
}

uint8_t EzDualTransportInterface::active_transport() const {
    if (usb_active_) {
        return static_cast<uint8_t>(ez_proto::ActiveTransport::Usb);
    }
    if (is_ble_connected()) {
        return static_cast<uint8_t>(ez_proto::ActiveTransport::Ble);
    }
    return static_cast<uint8_t>(ez_proto::ActiveTransport::None);
}

uint8_t EzDualTransportInterface::ble_state() const {
    if (!ble_enabled_) {
        return static_cast<uint8_t>(ez_proto::BleState::Off);
    }
    if (is_ble_connected()) {
        return static_cast<uint8_t>(ez_proto::BleState::Connected);
    }
    if (pairing_active_) {
        return static_cast<uint8_t>(ez_proto::BleState::Pairing);
    }
    return static_cast<uint8_t>(ez_proto::BleState::Advertising);
}

void EzDualTransportInterface::set_power_profile(ez_proto::PowerProfile profile) {
    profile_ = profile;
    ble_configure_advertising(pairing_active_);
    if (is_ble_connected()) {
        bool want_burst = (profile_ == ez_proto::PowerProfile::Performance) ||
                          (profile_ == ez_proto::PowerProfile::BalancedWatch &&
                           (uint32_t)(millis() - last_activity_ms_) < EzPower::ACTIVE_BURST_MS);
        ble_apply_conn_params(want_burst);
    }
}

void EzDualTransportInterface::note_activity(uint32_t now_ms) {
    last_activity_ms_ = now_ms;
    if (profile_ == ez_proto::PowerProfile::BalancedWatch &&
        is_ble_connected() && !conn_in_burst_ &&
        (uint32_t)(now_ms - last_param_update_ms_) >= BLE_PARAM_COOLDOWN_MS) {
        ble_apply_conn_params(true);
    }
}

void EzDualTransportInterface::set_battery_level(uint8_t pct) {
    if (pct > 100) pct = 100;
    if (pct == last_bas_pct_) return;
    last_bas_pct_ = pct;
    ble_bas_.write(pct);
    if (is_ble_connected()) {
        ble_bas_.notify(pct);
    }
}

void EzDualTransportInterface::enter_pairing_60s(uint32_t now_ms) {
    if (!ble_enabled_) {
        ble_enabled_ = true;
    }
    if (is_ble_connected()) {
        disconnect_ble();
    }
    pairing_active_ = true;
    pairing_end_ms_ = now_ms + PAIRING_WINDOW_MS;
    Bluefruit.Advertising.stop();
    ble_configure_advertising(true);
    Bluefruit.Advertising.restartOnDisconnect(true);
    Bluefruit.Advertising.start(0);
}

void EzDualTransportInterface::disconnect_ble() {
    if (conn_handle_ != BLE_CONN_HANDLE_INVALID) {
        sd_ble_gap_disconnect(conn_handle_, BLE_HCI_REMOTE_USER_TERMINATED_CONNECTION);
    }
}

void EzDualTransportInterface::clear_bonds() {
    disconnect_ble();
    Bluefruit.Periph.clearBonds();
}

bool EzDualTransportInterface::toggle_ble() {
    if (ble_enabled_) {
        ble_enabled_ = false;
        pairing_active_ = false;
        Bluefruit.Advertising.restartOnDisconnect(false);
        Bluefruit.Advertising.stop();
        disconnect_ble();
        return false;
    } else {
        ble_enabled_ = true;
        ble_clear_buffers();
        last_health_check_ms_ = millis();
        ble_configure_advertising(false);
        Bluefruit.Advertising.restartOnDisconnect(true);
        Bluefruit.Advertising.start(0);
        return true;
    }
}

size_t EzDualTransportInterface::ble_enqueue_tx(const uint8_t* src, size_t len) {
    if (!src || len == 0 || len > MAX_FRAME_SIZE) return 0;
    if (!is_ble_connected()) return 0;
    if (tx_len_ >= BLE_QUEUE_SIZE) return 0;
    tx_q_[tx_len_].len = (uint8_t)len;
    memcpy(tx_q_[tx_len_].buf, src, len);
    tx_len_++;
    return len;
}

void EzDualTransportInterface::ble_pump_tx(uint32_t now_ms) {
    if (tx_len_ == 0) return;
    if (!is_ble_connected()) {
        tx_len_ = 0;
        return;
    }
    if (last_tx_retry_ms_ > 0 && (uint32_t)(now_ms - last_tx_retry_ms_) < BLE_TX_RETRY_MS) {
        return;
    }
    const BleFrame& fr = tx_q_[0];
    size_t written = ble_uart_.write(fr.buf, fr.len);
    if (written == fr.len || written > 0) {
        last_tx_retry_ms_ = 0;
        ble_shift_send();
    } else {
        if (!is_ble_connected()) {
            last_tx_retry_ms_ = 0;
            ble_shift_send();
        } else {
            last_tx_retry_ms_ = now_ms;
        }
    }
}

void EzDualTransportInterface::send_push_event(ez_proto::PushEventId ev, uint8_t arg) {
    uint8_t frame[4];
    size_t n = ez_proto::encode_push_event(ev, arg, frame, sizeof(frame));
    if (n > 0 && isConnected()) {
        writeFrame(frame, n);
    }
}

void EzDualTransportInterface::send_push_event_ble(ez_proto::PushEventId ev, uint8_t arg) {
    uint8_t frame[4];
    size_t n = ez_proto::encode_push_event(ev, arg, frame, sizeof(frame));
    if (n > 0 && is_ble_connected()) {
        ble_enqueue_tx(frame, n);
    }
}

void EzDualTransportInterface::poll(bool usb_cdc_ready, uint32_t now_ms) {
    // 1. USB > BLE arbitration transitions
    if (usb_cdc_ready && !usb_active_) {
        usb_active_ = true;
        // Notify mobile BLE peer before pausing BLE companion routing
        if (is_ble_connected()) {
            send_push_event_ble(ez_proto::PushEventId::UsbAttached, 0);
        }
    } else if (!usb_cdc_ready && usb_active_) {
        usb_active_ = false;
        // Resume BLE companion routing and notify BLE peer
        if (is_ble_connected()) {
            send_push_event_ble(ez_proto::PushEventId::UsbDetached, 0);
        }
    }

    // 2. Always pump pending BLE TX queue (so UsbAttached/UsbDetached events flush!)
    ble_pump_tx(now_ms);

    // 3. Pairing window timeout (60 s)
    if (pairing_active_ && (int32_t)(now_ms - pairing_end_ms_) >= 0) {
        pairing_active_ = false;
        if (ble_enabled_ && !is_ble_connected()) {
            Bluefruit.Advertising.stop();
            ble_configure_advertising(false);
            Bluefruit.Advertising.start(0);
        }
    }

    // 4. BalancedWatch dynamic BLE connection parameter downshift after 10 s idle
    if (profile_ == ez_proto::PowerProfile::BalancedWatch &&
        is_ble_connected() && conn_in_burst_ &&
        (uint32_t)(now_ms - last_activity_ms_) >= EzPower::ACTIVE_BURST_MS &&
        (uint32_t)(now_ms - last_param_update_ms_) >= BLE_PARAM_COOLDOWN_MS) {
        ble_apply_conn_params(false);
    }

    // 5. BLE advertising health watchdog
    if (ble_enabled_ && !is_ble_connected() && conn_handle_ == BLE_CONN_HANDLE_INVALID) {
        if ((uint32_t)(now_ms - last_health_check_ms_) >= BLE_HEALTH_CHECK_MS) {
            last_health_check_ms_ = now_ms;
            if (!ble_is_advertising()) {
                Bluefruit.Advertising.start(0);
            }
        }
    }
}

void EzDualTransportInterface::loop() {
    ble_pump_tx(millis());
}

bool EzDualTransportInterface::isWriteBusy() const {
    if (usb_active_) {
        return usb_iface_.isWriteBusy();
    }
    return tx_len_ >= (BLE_QUEUE_SIZE * 2 / 3);
}

size_t EzDualTransportInterface::writeFrame(const uint8_t src[], size_t len) {
    if (usb_active_) {
        return usb_iface_.writeFrame(src, len);
    }
    note_activity(millis());
    return ble_enqueue_tx(src, len);
}

size_t EzDualTransportInterface::checkRecvFrame(uint8_t dest[]) {
    ble_pump_tx(millis());

    if (usb_active_) {
        // Drain any BLE RX frames quietly while USB owns the companion session
        // to avoid duplicate sync/dequeue from a mobile app.
        rx_len_ = 0;
        return usb_iface_.checkRecvFrame(dest);
    }

    // Drain any stray bytes on Serial when USB CDC is not active
    if (rx_len_ > 0) {
        size_t len = rx_q_[0].len;
        memcpy(dest, rx_q_[0].buf, len);
        ble_shift_recv();
        return len;
    }
    return 0;
}
