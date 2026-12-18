#include "EzMesh.h"
#include "board_config.h"

EzMesh::EzMesh(mesh::Radio& radio, mesh::RNG& rng, mesh::RTCClock& rtc,
               SimpleMeshTables& tables, DataStore& store)
    : MyMesh(radio, rng, rtc, tables, store) {}

void EzMesh::attachEzServices(EzPower* power, EzLeds* leds, EzDualTransportInterface* arbiter) {
    power_   = power;
    leds_    = leds;
    arbiter_ = arbiter;
}

void EzMesh::loadPersistentQueue() {
    ez_queue_.load_from_flash();
    offline_queue_len = (int)ez_queue_.count();
    unread_acked_ = false;
}

void EzMesh::addToOfflineQueue(const uint8_t frame[], int len) {
    if (len <= 0) return;
    if (ez_queue_.push(frame, (size_t)len)) {
        ez_queue_.save_to_flash();
    }
    offline_queue_len = (int)ez_queue_.count();
    unread_acked_ = false;

    // Wake BalancedWatch BLE connection immediately for fast push (<200 ms)
    if (arbiter_) {
        arbiter_->note_activity(millis());
    }
}

int EzMesh::getFromOfflineQueue(uint8_t frame[]) {
    size_t n = ez_queue_.pop(frame, MAX_FRAME_SIZE);
    if (n > 0) {
        ez_queue_.save_to_flash();
    }
    offline_queue_len = (int)ez_queue_.count();
    if (ez_queue_.empty()) {
        unread_acked_ = false;
    }
    return (int)n;
}

void EzMesh::handleCmdFrame(size_t len) {
    if (len > 0 && ez_proto::is_ez_opcode(cmd_frame[0])) {
        size_t resp_len = ez_proto::dispatch_command(cmd_frame, len, *this, out_frame, MAX_FRAME_SIZE);
        if (resp_len > 0 && _serial) {
            _serial->writeFrame(out_frame, resp_len);
        }
        return;
    }
    // 100% standard MeshCore companion fallback
    MyMesh::handleCmdFrame(len);
}

bool EzMesh::triggerSelfAdvert(bool flood) {
    mesh::Packet* pkt = nullptr;
    if (_prefs.advert_loc_policy == ADVERT_LOC_NONE) {
        pkt = createSelfAdvert(_prefs.node_name);
    } else {
        pkt = createSelfAdvert(_prefs.node_name, sensors.node_lat, sensors.node_lon);
    }
    if (!pkt) return false;

    if (flood) {
        TransportKey default_scope;
        memcpy(&default_scope.key, _prefs.default_scope_key, sizeof(default_scope.key));
        sendFloodScoped(default_scope, pkt, 0);
    } else {
        sendZeroHop(pkt);
    }
    return true;
}

bool EzMesh::hasPendingDfu(uint8_t& out_mode, uint32_t now_ms) const {
    if (!dfu_pending_) return false;
    if ((int32_t)(now_ms - dfu_exec_ms_) >= 0) {
        out_mode = dfu_mode_;
        return true;
    }
    return false;
}

bool EzMesh::hasPendingPowerOff(uint32_t now_ms) const {
    if (!pwroff_pending_) return false;
    return (int32_t)(now_ms - pwroff_exec_ms_) >= 0;
}

ez_proto::Caps EzMesh::get_caps() {
    ez_proto::Caps c{};
    c.proto_ver     = EZCORE_PROTO_VER;
    c.hw_rev        = EZCORE_HW_REV;
    c.fw_major      = EZCORE_FW_MAJOR;
    c.fw_minor      = EZCORE_FW_MINOR;
    c.fw_patch      = EZCORE_FW_PATCH;
    c.features_mask = ez_proto::FEAT_ALL_V1;
    return c;
}

ez_proto::Status EzMesh::get_status() {
    ez_proto::Status s{};
    if (power_) {
        s.batt_mv     = power_->batt_mv();
        s.batt_pct    = power_->batt_pct();
        s.power_flags = power_->power_flags();
    }
    if (arbiter_) {
        s.ble_state        = arbiter_->ble_state();
        s.active_transport = arbiter_->active_transport();
    }
    s.unread_count = ez_queue_.count();
    return s;
}

bool EzMesh::set_power_profile(ez_proto::PowerProfile profile) {
    if (power_) {
        power_->config_mut().power_profile = profile;
        power_->save_config();
    }
    if (arbiter_) {
        arbiter_->set_power_profile(profile);
    }
    return true;
}

bool EzMesh::set_led_config(const ez_proto::LedConfig& cfg) {
    EzLedConfig lc;
    lc.enabled      = cfg.enabled != 0;
    lc.brightness   = cfg.brightness;
    lc.unread_blink = cfg.unread_blink != 0;

    if (leds_) {
        leds_->set_config(lc);
    }
    if (power_) {
        power_->config_mut().led_cfg = lc;
        power_->save_config();
    }
    return true;
}

bool EzMesh::set_button_config(const ez_proto::ButtonConfig& cfg) {
    if (power_) {
        power_->config_mut().double_click_action = cfg.double_click_action;
        power_->config_mut().triple_click_action = cfg.triple_click_action;
        power_->save_config();
    }
    return true;
}

bool EzMesh::ble_control(ez_proto::BleControlAction action) {
    if (!arbiter_) return false;
    switch (action) {
        case ez_proto::BleControlAction::Disconnect:
            arbiter_->disconnect_ble();
            return true;
        case ez_proto::BleControlAction::EnterPairing60s:
            arbiter_->enter_pairing_60s(millis());
            if (leds_) leds_->set_pattern(LedPattern::PairingPulse, millis());
            return true;
        case ez_proto::BleControlAction::ClearBonds:
            arbiter_->clear_bonds();
            return true;
    }
    return false;
}

bool EzMesh::schedule_dfu(uint8_t mode) {
    dfu_pending_ = true;
    dfu_mode_    = mode;
    dfu_exec_ms_ = millis() + DEFERRED_ACTION_DELAY_MS;
    if (leds_) {
        leds_->set_pattern(mode == 2 ? LedPattern::OtaBlink : LedPattern::DfuAlternate, millis());
    }
    return true;
}

bool EzMesh::schedule_power_off() {
    pwroff_pending_ = true;
    pwroff_exec_ms_ = millis() + DEFERRED_ACTION_DELAY_MS;
    if (leds_) {
        leds_->set_pattern(LedPattern::PowerOffFade, millis());
    }
    return true;
}
