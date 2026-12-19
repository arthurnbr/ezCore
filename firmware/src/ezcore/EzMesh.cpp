#include "EzMesh.h"
#include "board_config.h"
#include <helpers/AdvertDataHelpers.h>
#include <string.h>

namespace {
#if defined(EZCORE_BOARD_DEVKIT)
static constexpr uint16_t LOCAL_EZ_PEER_CAPS = ez_proto::EZ_DEVKIT_PEER_CAPS;   // 0x2103
#else
static constexpr uint16_t LOCAL_EZ_PEER_CAPS = ez_proto::EZ_DEFAULT_PEER_CAPS;  // 0x1103
#endif

// Upstream MyMesh companion opcodes intercepted for ezCORE self-advert caps
static constexpr uint8_t MESHCORE_CMD_SEND_SELF_ADVERT     = 7;
static constexpr uint8_t MESHCORE_CMD_EXPORT_CONTACT       = 17;
static constexpr uint8_t MESHCORE_RESP_CODE_EXPORT_CONTACT = 11;
static constexpr uint8_t MESHCORE_ERR_TABLE_FULL           = 3;
} // namespace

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

    // Intercept CMD_SEND_SELF_ADVERT so host-triggered adverts carry ezCORE _extra1/_extra2 caps
    if (len > 0 && cmd_frame[0] == MESHCORE_CMD_SEND_SELF_ADVERT) {
        mesh::Packet* pkt = createEzSelfAdvert();
        if (pkt) {
            if (len >= 2 && cmd_frame[1] == 1) {
                TransportKey default_scope;
                memcpy(&default_scope.key, _prefs.default_scope_key, sizeof(default_scope.key));
                sendFloodScoped(default_scope, pkt, 0);
            } else {
                sendZeroHop(pkt);
            }
            writeOKFrame();
        } else {
            writeErrFrame(MESHCORE_ERR_TABLE_FULL);
        }
        return;
    }

    // Intercept self-export in CMD_EXPORT_CONTACT so exported self-advert includes ezCORE caps
    if (len > 0 && cmd_frame[0] == MESHCORE_CMD_EXPORT_CONTACT && len < 1 + PUB_KEY_SIZE) {
        mesh::Packet* pkt = createEzSelfAdvert();
        if (pkt) {
            pkt->header |= ROUTE_TYPE_FLOOD;
            out_frame[0] = MESHCORE_RESP_CODE_EXPORT_CONTACT;
            uint8_t out_len = pkt->writeTo(&out_frame[1]);
            releasePacket(pkt);
            if (_serial) {
                _serial->writeFrame(out_frame, out_len + 1);
            }
        } else {
            writeErrFrame(MESHCORE_ERR_TABLE_FULL);
        }
        return;
    }

    // 100% standard MeshCore companion fallback
    MyMesh::handleCmdFrame(len);
}

mesh::Packet* EzMesh::createEzSelfAdvert() {
    uint8_t app_data[MAX_ADVERT_DATA_SIZE];
    uint8_t app_data_len = 0;
    if (_prefs.advert_loc_policy == ADVERT_LOC_NONE) {
        AdvertDataBuilder builder(ADV_TYPE_CHAT, _prefs.node_name);
        builder.setFeat1(ez_proto::EZ_ADVERT_MAGIC);
        builder.setFeat2(LOCAL_EZ_PEER_CAPS);
        app_data_len = builder.encodeTo(app_data);
    } else {
        AdvertDataBuilder builder(ADV_TYPE_CHAT, _prefs.node_name, sensors.node_lat, sensors.node_lon);
        builder.setFeat1(ez_proto::EZ_ADVERT_MAGIC);
        builder.setFeat2(LOCAL_EZ_PEER_CAPS);
        app_data_len = builder.encodeTo(app_data);
    }
    return createAdvert(self_id, app_data, app_data_len);
}

bool EzMesh::triggerSelfAdvert(bool flood) {
    mesh::Packet* pkt = createEzSelfAdvert();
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

void EzMesh::onAdvertRecv(mesh::Packet* packet, const mesh::Identity& id, uint32_t timestamp,
                          const uint8_t* app_data, size_t app_data_len) {
    if (app_data && app_data_len > 0 && app_data_len <= 255) {
        AdvertDataParser parser(app_data, (uint8_t)app_data_len);
        if (parser.isValid() && parser.getFeat1() == ez_proto::EZ_ADVERT_MAGIC) {
            peer_caps_.upsert(id.pub_key, parser.getFeat2());
        }
    }
    MyMesh::onAdvertRecv(packet, id, timestamp, app_data, app_data_len);
}

void EzMesh::onGroupDataRecv(mesh::Packet* packet, uint8_t type, const mesh::GroupChannel& channel,
                             uint8_t* data, size_t len) {
    if (type == PAYLOAD_TYPE_GRP_DATA) {
        size_t rich_len = ez_proto::ez_extract_rich_payload_len(data, len);
        if (rich_len > 0) {
            int ch_idx = findChannelIdx(channel);
            if (ch_idx >= 0 && _serial && (9 + rich_len) <= MAX_FRAME_SIZE) {
                uint8_t frame[9 + ez_proto::EZ_RICH_MAX_LEN];
                frame[0] = ez_proto::EZ_PUSH_RICH;
                frame[1] = 0; // channel
                frame[2] = (uint8_t)ch_idx;
                memset(&frame[3], 0, 6); // sender_prefix = 0 for channel
                memcpy(&frame[9], data, rich_len);
                _serial->writeFrame(frame, 9 + rich_len);
            }
            if (arbiter_) {
                arbiter_->note_activity(millis());
            }
            return;
        }
    }
    MyMesh::onGroupDataRecv(packet, type, channel, data, len);
}

void EzMesh::onContactResponse(const ContactInfo& contact, const uint8_t* data, uint8_t len) {
    size_t rich_len = ez_proto::ez_extract_rich_payload_len(data, len);
    if (rich_len > 0) {
        if (_serial && (14 + rich_len) <= MAX_FRAME_SIZE) {
            uint8_t frame[14 + ez_proto::EZ_RICH_MAX_LEN];
            frame[0] = ez_proto::EZ_PUSH_RICH;
            frame[1] = 1; // direct
            memcpy(&frame[2], contact.id.pub_key, 6);
            memcpy(&frame[8], contact.id.pub_key, 6);
            memcpy(&frame[14], data, rich_len);
            _serial->writeFrame(frame, 14 + rich_len);
        }
        if (arbiter_) {
            arbiter_->note_activity(millis());
        }
        return;
    }
    MyMesh::onContactResponse(contact, data, len);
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

size_t EzMesh::get_peer_caps_response(uint8_t* out, size_t out_cap) {
    return peer_caps_.encode_response(out, out_cap);
}

uint8_t EzMesh::send_rich_channel(uint8_t ch_idx, const uint8_t* rich, size_t rich_len) {
    ChannelDetails ch;
    if (!getChannel(ch_idx, ch)) {
        return ez_proto::ERR_NOT_FOUND;
    }
    mesh::Packet* pkt = createGroupDatagram(PAYLOAD_TYPE_GRP_DATA, ch.channel, rich, rich_len);
    if (!pkt) {
        return ez_proto::ERR_TABLE_FULL;
    }
    sendFloodScoped(ch.channel, pkt, 0);
    return ez_proto::RESP_OK;
}

uint8_t EzMesh::send_rich_direct(const uint8_t peer_prefix[6], const uint8_t* rich, size_t rich_len) {
    ContactInfo* recipient = lookupContactByPubKey(peer_prefix, 6);
    if (!recipient) {
        return ez_proto::ERR_NOT_FOUND;
    }
    mesh::Packet* pkt = createDatagram(PAYLOAD_TYPE_RESPONSE, recipient->id,
                                       recipient->getSharedSecret(self_id), rich, rich_len);
    if (!pkt) {
        return ez_proto::ERR_TABLE_FULL;
    }
    if (recipient->out_path_len != OUT_PATH_UNKNOWN) {
        sendDirect(pkt, recipient->out_path, recipient->out_path_len, 0);
    } else {
        sendFloodScoped(*recipient, pkt, 0);
    }
    return ez_proto::RESP_OK;
}
