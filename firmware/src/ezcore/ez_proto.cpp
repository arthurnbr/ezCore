#include "ez_proto.h"
#include <string.h>

namespace ez_proto {

static inline void put_u16_le(uint8_t* dst, uint16_t v) {
    dst[0] = (uint8_t)(v & 0xFFu);
    dst[1] = (uint8_t)((v >> 8) & 0xFFu);
}

static inline void put_u32_le(uint8_t* dst, uint32_t v) {
    dst[0] = (uint8_t)(v & 0xFFu);
    dst[1] = (uint8_t)((v >> 8) & 0xFFu);
    dst[2] = (uint8_t)((v >> 16) & 0xFFu);
    dst[3] = (uint8_t)((v >> 24) & 0xFFu);
}

static uint32_t crc32_update(uint32_t crc, const uint8_t* data, size_t len) {
    for (size_t i = 0; i < len; ++i) {
        crc ^= (uint32_t)data[i];
        for (int b = 0; b < 8; ++b) {
            uint32_t mask = (uint32_t)(-(int32_t)(crc & 1u));
            crc = (crc >> 1) ^ (0xEDB88320u & mask);
        }
    }
    return crc;
}

uint32_t ez_compute_msg_id_32(const uint8_t sender_prefix[6], uint32_t timestamp,
                              const char* text, size_t text_len) {
    uint32_t crc = 0xFFFFFFFFu;
    if (sender_prefix) {
        crc = crc32_update(crc, sender_prefix, 6);
    }
    uint8_t ts_le[4];
    put_u32_le(ts_le, timestamp);
    crc = crc32_update(crc, ts_le, 4);
    if (text && text_len > 0) {
        crc = crc32_update(crc, reinterpret_cast<const uint8_t*>(text), text_len);
    }
    return crc ^ 0xFFFFFFFFu;
}

bool ez_is_rich_payload(const uint8_t* data, size_t len) {
    if (!data || len < EZ_RICH_HEADER_LEN) return false;
    if (data[0] != EZ_RICH_MAGIC_0 || data[1] != EZ_RICH_MAGIC_1) return false;
    if ((data[2] >> 4) != EZ_RICH_VERSION) return false;
    const uint8_t payload_len = data[7];
    if (payload_len > EZ_RICH_MAX_PAYLOAD) return false;
    return (size_t)(EZ_RICH_HEADER_LEN + payload_len) == len;
}

size_t ez_extract_rich_payload_len(const uint8_t* data, size_t len) {
    if (!data || len < EZ_RICH_HEADER_LEN) return 0;
    const uint8_t payload_len = data[7];
    if (payload_len > EZ_RICH_MAX_PAYLOAD) return 0;
    const size_t rich_len = EZ_RICH_HEADER_LEN + (size_t)payload_len;
    if (rich_len > len) return 0;
    if (!ez_is_rich_payload(data, rich_len)) return 0;
    // Allow zero-padding appended by AES block cipher decryption
    for (size_t i = rich_len; i < len; ++i) {
        if (data[i] != 0) return 0;
    }
    return rich_len;
}

void EzPeerCapsTable::upsert(const uint8_t prefix[6], uint16_t caps) {
    if (!prefix) return;
    for (size_t i = 0; i < count_; ++i) {
        if (memcmp(entries[i].prefix, prefix, 6) == 0) {
            entries[i].caps = caps;
            return;
        }
    }
    if (count_ >= CAPACITY) {
        // Evict oldest entry (index 0) to keep newest 64 peers
        memmove(&entries[0], &entries[1], (CAPACITY - 1) * sizeof(Entry));
        count_ = CAPACITY - 1;
    }
    memcpy(entries[count_].prefix, prefix, 6);
    entries[count_].caps = caps;
    ++count_;
}

uint16_t EzPeerCapsTable::find(const uint8_t prefix[6]) const {
    if (!prefix) return 0;
    for (size_t i = 0; i < count_; ++i) {
        if (memcmp(entries[i].prefix, prefix, 6) == 0) {
            return entries[i].caps;
        }
    }
    return 0;
}

size_t EzPeerCapsTable::encode_response(uint8_t* out, size_t max_len) const {
    if (!out || max_len < 2) return 0;
    const size_t max_entries = (max_len - 2) / 8;
    const size_t n = (count_ < max_entries) ? count_ : max_entries;
    out[0] = EZ_CMD_GET_PEER_CAPS;
    out[1] = (uint8_t)n;
    size_t pos = 2;
    for (size_t i = 0; i < n; ++i) {
        memcpy(&out[pos], entries[i].prefix, 6);
        pos += 6;
        put_u16_le(&out[pos], entries[i].caps);
        pos += 2;
    }
    return pos;
}

size_t encode_resp_ok(uint8_t* out, size_t out_cap) {
    if (!out || out_cap < 1) return 0;
    out[0] = RESP_OK;
    return 1;
}

size_t encode_resp_err(uint8_t err_code, uint8_t* out, size_t out_cap) {
    if (!out || out_cap < 2) return 0;
    out[0] = RESP_ERR;
    out[1] = err_code;
    return 2;
}

size_t encode_caps_resp(const Caps& caps, uint8_t* out, size_t out_cap) {
    // [0xE0, 0xE0, proto_ver, hw_rev, fw_major, fw_minor, fw_patch, features_mask_le32]
    if (!out || out_cap < 11) return 0;
    out[0] = RESP_EZ_PREFIX;
    out[1] = CMD_EZ_GET_CAPS;
    out[2] = caps.proto_ver;
    out[3] = caps.hw_rev;
    out[4] = caps.fw_major;
    out[5] = caps.fw_minor;
    out[6] = caps.fw_patch;
    put_u32_le(&out[7], caps.features_mask);
    return 11;
}

size_t encode_status_resp(const Status& st, uint8_t* out, size_t out_cap) {
    // [0xE0, 0xE1, batt_mv_le16, batt_pct, power_flags, ble_state, unread_count_le16, active_transport]
    if (!out || out_cap < 10) return 0;
    out[0] = RESP_EZ_PREFIX;
    out[1] = CMD_EZ_GET_STATUS;
    put_u16_le(&out[2], st.batt_mv);
    out[4] = st.batt_pct;
    out[5] = st.power_flags;
    out[6] = st.ble_state;
    put_u16_le(&out[7], st.unread_count);
    out[9] = st.active_transport;
    return 10;
}

size_t encode_push_event(PushEventId ev, uint8_t arg, uint8_t* out, size_t out_cap) {
    if (!out || out_cap < 3) return 0;
    out[0] = PUSH_EZ_EVENT;
    out[1] = static_cast<uint8_t>(ev);
    out[2] = arg;
    return 3;
}

size_t encode_usb_frame(bool host_to_tag, const uint8_t* payload, size_t payload_len,
                        uint8_t* out, size_t out_cap) {
    if (!out || !payload || payload_len == 0 || payload_len > 255) return 0;
    if (out_cap < 3 + payload_len) return 0;
    out[0] = host_to_tag ? USB_FRAME_HOST_TO_TAG : USB_FRAME_TAG_TO_HOST;
    put_u16_le(&out[1], (uint16_t)payload_len);
    memcpy(&out[3], payload, payload_len);
    return 3 + payload_len;
}

size_t decode_usb_frame(const uint8_t* frame, size_t frame_len,
                        bool* out_host_to_tag, uint8_t* out_payload, size_t out_cap) {
    if (!frame || !out_payload || frame_len < 4) return 0;
    bool h2t = false;
    if (frame[0] == USB_FRAME_HOST_TO_TAG) {
        h2t = true;
    } else if (frame[0] == USB_FRAME_TAG_TO_HOST) {
        h2t = false;
    } else {
        return 0;
    }
    uint16_t len = (uint16_t)frame[1] | ((uint16_t)frame[2] << 8);
    if (len == 0 || len > 255 || frame_len < (size_t)(3 + len) || out_cap < len) {
        return 0;
    }
    if (out_host_to_tag) {
        *out_host_to_tag = h2t;
    }
    memcpy(out_payload, &frame[3], len);
    return len;
}

size_t dispatch_command(const uint8_t* req, size_t req_len,
                        CommandHandler& handler,
                        uint8_t* out, size_t out_cap) {
    if (!req || req_len == 0 || !out || out_cap < 2) return 0;

    const uint8_t op = req[0];
    switch (op) {
        case CMD_EZ_GET_CAPS: {
            Caps caps = handler.get_caps();
            return encode_caps_resp(caps, out, out_cap);
        }

        case CMD_EZ_GET_STATUS: {
            Status st = handler.get_status();
            return encode_status_resp(st, out, out_cap);
        }

        case CMD_EZ_SET_POWER_PROFILE: {
            if (req_len < 2 || req[1] > 3) {
                return encode_resp_err(ERR_ILLEGAL_ARG, out, out_cap);
            }
            bool ok = handler.set_power_profile(static_cast<PowerProfile>(req[1]));
            return ok ? encode_resp_ok(out, out_cap)
                      : encode_resp_err(ERR_ILLEGAL_ARG, out, out_cap);
        }

        case CMD_EZ_SET_LED_CONFIG: {
            if (req_len < 4 || req[2] > 100) {
                return encode_resp_err(ERR_ILLEGAL_ARG, out, out_cap);
            }
            LedConfig cfg;
            cfg.enabled      = req[1] ? 1 : 0;
            cfg.brightness   = req[2];
            cfg.unread_blink = req[3] ? 1 : 0;
            bool ok = handler.set_led_config(cfg);
            return ok ? encode_resp_ok(out, out_cap)
                      : encode_resp_err(ERR_ILLEGAL_ARG, out, out_cap);
        }

        case CMD_EZ_SET_BUTTON_CONFIG: {
            if (req_len < 3) {
                return encode_resp_err(ERR_ILLEGAL_ARG, out, out_cap);
            }
            ButtonConfig cfg;
            cfg.double_click_action = req[1];
            cfg.triple_click_action = req[2];
            bool ok = handler.set_button_config(cfg);
            return ok ? encode_resp_ok(out, out_cap)
                      : encode_resp_err(ERR_ILLEGAL_ARG, out, out_cap);
        }

        case CMD_EZ_BLE_CONTROL: {
            if (req_len < 2 || req[1] > 2) {
                return encode_resp_err(ERR_ILLEGAL_ARG, out, out_cap);
            }
            bool ok = handler.ble_control(static_cast<BleControlAction>(req[1]));
            return ok ? encode_resp_ok(out, out_cap)
                      : encode_resp_err(ERR_ILLEGAL_ARG, out, out_cap);
        }

        case CMD_EZ_ENTER_DFU: {
            if (req_len < 3 || req[1] > 2) {
                return encode_resp_err(ERR_ILLEGAL_ARG, out, out_cap);
            }
            const uint8_t mode = req[1];
            const bool force_low_batt = (req[2] != 0);
            Status st = handler.get_status();
            const bool external_pwr = (st.power_flags & (PWR_FLAG_VBUS | PWR_FLAG_CHARGING)) != 0;
            if (!force_low_batt && !external_pwr && st.batt_pct < DFU_MIN_BATT_PCT) {
                return encode_resp_err(ERR_EZ_LOW_BATT, out, out_cap);
            }
            bool ok = handler.schedule_dfu(mode);
            return ok ? encode_resp_ok(out, out_cap)
                      : encode_resp_err(ERR_ILLEGAL_ARG, out, out_cap);
        }

        case CMD_EZ_POWER_OFF: {
            bool ok = handler.schedule_power_off();
            return ok ? encode_resp_ok(out, out_cap)
                      : encode_resp_err(ERR_ILLEGAL_ARG, out, out_cap);
        }

        case EZ_CMD_GET_PEER_CAPS: {
            size_t n = handler.get_peer_caps_response(out, out_cap);
            return n > 0 ? n : encode_resp_err(ERR_UNSUPPORTED_CMD, out, out_cap);
        }

        case EZ_CMD_SEND_RICH: {
            if (req_len < 2) {
                return encode_resp_err(ERR_ILLEGAL_ARG, out, out_cap);
            }
            const uint8_t target_kind = req[1];
            uint8_t err = ERR_ILLEGAL_ARG;
            if (target_kind == 0) {
                // Channel: [0xE9, 0, ch_idx, rich_bytes...]
                if (req_len < 3 + EZ_RICH_HEADER_LEN || !ez_is_rich_payload(&req[3], req_len - 3)) {
                    return encode_resp_err(ERR_ILLEGAL_ARG, out, out_cap);
                }
                err = handler.send_rich_channel(req[2], &req[3], req_len - 3);
            } else if (target_kind == 1) {
                // Direct: [0xE9, 1, peer_prefix[6], rich_bytes...]
                if (req_len < 8 + EZ_RICH_HEADER_LEN || !ez_is_rich_payload(&req[8], req_len - 8)) {
                    return encode_resp_err(ERR_ILLEGAL_ARG, out, out_cap);
                }
                err = handler.send_rich_direct(&req[2], &req[8], req_len - 8);
            } else {
                return encode_resp_err(ERR_ILLEGAL_ARG, out, out_cap);
            }
            return (err == RESP_OK) ? encode_resp_ok(out, out_cap)
                                    : encode_resp_err(err, out, out_cap);
        }

        default:
            return encode_resp_err(ERR_UNSUPPORTED_CMD, out, out_cap);
    }
}

} // namespace ez_proto
