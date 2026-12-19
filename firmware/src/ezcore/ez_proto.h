#pragma once

#include <stddef.h>
#include <stdint.h>

namespace ez_proto {

// Standard MeshCore response opcodes reused by ezCORE vendor layer
static constexpr uint8_t RESP_OK  = 0x00;
static constexpr uint8_t RESP_ERR = 0x01;

// Standard / vendor error codes
static constexpr uint8_t ERR_UNSUPPORTED_CMD = 0x01;
static constexpr uint8_t ERR_NOT_FOUND       = 0x02;
static constexpr uint8_t ERR_TABLE_FULL      = 0x03;
static constexpr uint8_t ERR_ILLEGAL_ARG     = 0x04;
static constexpr uint8_t ERR_EZ_LOW_BATT     = 0x10;

// ezCORE vendor command opcodes (0xE0..0xE9)
static constexpr uint8_t CMD_EZ_GET_CAPS          = 0xE0;
static constexpr uint8_t CMD_EZ_GET_STATUS        = 0xE1;
static constexpr uint8_t CMD_EZ_SET_POWER_PROFILE = 0xE2;
static constexpr uint8_t CMD_EZ_SET_LED_CONFIG    = 0xE3;
static constexpr uint8_t CMD_EZ_SET_BUTTON_CONFIG = 0xE4;
static constexpr uint8_t CMD_EZ_BLE_CONTROL       = 0xE5;
static constexpr uint8_t CMD_EZ_ENTER_DFU         = 0xE6;
static constexpr uint8_t CMD_EZ_POWER_OFF         = 0xE7;
static constexpr uint8_t EZ_CMD_GET_PEER_CAPS     = 0xE8;
static constexpr uint8_t EZ_CMD_SEND_RICH         = 0xE9;

// ezCORE vendor response / push opcodes
static constexpr uint8_t RESP_EZ_PREFIX   = 0xE0;
static constexpr uint8_t EZ_PUSH_RICH     = 0xEA;
static constexpr uint8_t PUSH_EZ_EVENT    = 0xEF;

// Peer capability advertisement (MeshCore ADVERT _extra1 / _extra2)
static constexpr uint16_t EZ_ADVERT_MAGIC      = 0x455A; // "EZ"
static constexpr uint16_t EZ_CAP_RICH_REPLY    = 0x0001;
static constexpr uint16_t EZ_CAP_REACTIONS     = 0x0002;
static constexpr uint16_t EZ_CAP_RICH_META     = 0x0004;
static constexpr uint16_t EZ_DEFAULT_PEER_CAPS = 0x1103; // Traveler V1: hw=1, ver=1, REPLY|REACTIONS
static constexpr uint16_t EZ_DEVKIT_PEER_CAPS  = 0x2103; // DevKit V1:   hw=2, ver=1, REPLY|REACTIONS

// Compact Rich Payload v1 (EZR1) framing constants
static constexpr uint8_t EZ_RICH_MAGIC_0     = 0x45; // 'E'
static constexpr uint8_t EZ_RICH_MAGIC_1     = 0x5A; // 'Z'
static constexpr uint8_t EZ_RICH_VERSION     = 1;
static constexpr size_t  EZ_RICH_HEADER_LEN  = 8;
static constexpr size_t  EZ_RICH_MAX_PAYLOAD = 32;
static constexpr size_t  EZ_RICH_MAX_LEN     = EZ_RICH_HEADER_LEN + EZ_RICH_MAX_PAYLOAD;

// USB CDC framing markers (identical to MeshCore Companion)
static constexpr uint8_t USB_FRAME_HOST_TO_TAG = 0x3C; // '<'
static constexpr uint8_t USB_FRAME_TAG_TO_HOST = 0x3E; // '>'

// Features bitmask in EZ_GET_CAPS
static constexpr uint32_t FEAT_BLE_WATCH        = (1u << 0);
static constexpr uint32_t FEAT_USB_ARBITER      = (1u << 1);
static constexpr uint32_t FEAT_BLE_OTA          = (1u << 2);
static constexpr uint32_t FEAT_USB_SERIAL_DFU   = (1u << 3);
static constexpr uint32_t FEAT_PWM_LEDS         = (1u << 4);
static constexpr uint32_t FEAT_PERSISTENT_QUEUE = (1u << 5);
static constexpr uint32_t FEAT_HW_WDT           = (1u << 6);
static constexpr uint32_t FEAT_ALL_V1           = 0x7Fu;

// Power flags bitmask in EZ_GET_STATUS
static constexpr uint8_t PWR_FLAG_VBUS             = (1u << 0);
static constexpr uint8_t PWR_FLAG_USB_CDC          = (1u << 1);
static constexpr uint8_t PWR_FLAG_CHARGING         = (1u << 2);
static constexpr uint8_t PWR_FLAG_DOCK_CHARGE_ONLY = (1u << 3);

// Minimum battery percentage required for DFU when not on VBUS/charging
static constexpr uint8_t DFU_MIN_BATT_PCT = 25;

// Power profiles
enum class PowerProfile : uint8_t {
    Performance   = 0,
    BalancedWatch = 1,
    Eco           = 2,
    DeepEco       = 3,
};

// BLE state values reported in EZ_GET_STATUS
enum class BleState : uint8_t {
    Off         = 0,
    Connected   = 1,
    Advertising = 2,
    Pairing     = 3,
};

// Active transport values reported in EZ_GET_STATUS
enum class ActiveTransport : uint8_t {
    None = 0,
    Ble  = 1,
    Usb  = 2,
};

// BLE control actions (EZ_BLE_CONTROL 0xE5)
enum class BleControlAction : uint8_t {
    Disconnect      = 0,
    EnterPairing60s = 1,
    ClearBonds      = 2,
};

// Button configurable actions (EZ_SET_BUTTON_CONFIG 0xE4)
enum class ButtonAction : uint8_t {
    None      = 0,
    Advert    = 1,
    ToggleBle = 2,
    Status    = 3,
};

// Async push events (EZ_PUSH_EVENT 0xEF)
enum class PushEventId : uint8_t {
    UsbAttached   = 1,
    UsbDetached   = 2,
    ButtonPressed = 3,
    ChargeChanged = 4,
    LowBatt       = 5,
};

struct Caps {
    uint8_t  proto_ver;
    uint8_t  hw_rev;
    uint8_t  fw_major;
    uint8_t  fw_minor;
    uint8_t  fw_patch;
    uint32_t features_mask;
};

struct Status {
    uint16_t batt_mv;
    uint8_t  batt_pct;
    uint8_t  power_flags;
    uint8_t  ble_state;
    uint16_t unread_count;
    uint8_t  active_transport;
};

struct LedConfig {
    uint8_t enabled;       // 0 or 1
    uint8_t brightness;    // 0..100
    uint8_t unread_blink;  // 0 or 1
};

struct ButtonConfig {
    uint8_t double_click_action;
    uint8_t triple_click_action;
};

// Abstract callback handler implemented by firmware (and mocked in native unit tests)
class CommandHandler {
public:
    virtual ~CommandHandler() = default;

    virtual Caps get_caps() = 0;
    virtual Status get_status() = 0;
    virtual bool set_power_profile(PowerProfile profile) = 0;
    virtual bool set_led_config(const LedConfig& cfg) = 0;
    virtual bool set_button_config(const ButtonConfig& cfg) = 0;
    virtual bool ble_control(BleControlAction action) = 0;
    // Called only after battery safety check has passed
    virtual bool schedule_dfu(uint8_t mode) = 0;
    virtual bool schedule_power_off() = 0;

    // Rich messaging & peer capabilities (0xE8, 0xE9)
    virtual size_t get_peer_caps_response(uint8_t* out, size_t out_cap) {
        (void)out;
        (void)out_cap;
        return 0;
    }
    virtual uint8_t send_rich_channel(uint8_t ch_idx, const uint8_t* rich, size_t rich_len) {
        (void)ch_idx;
        (void)rich;
        (void)rich_len;
        return ERR_UNSUPPORTED_CMD;
    }
    virtual uint8_t send_rich_direct(const uint8_t peer_prefix[6], const uint8_t* rich, size_t rich_len) {
        (void)peer_prefix;
        (void)rich;
        (void)rich_len;
        return ERR_UNSUPPORTED_CMD;
    }
};

// Deterministic 32-bit message ID: IEEE 802.3 CRC32 over
//   sender_prefix[0..6] || timestamp_le[4] || text[0..text_len]
uint32_t ez_compute_msg_id_32(const uint8_t sender_prefix[6], uint32_t timestamp,
                              const char* text, size_t text_len);

// Strict validation of an unpadded EZR1 rich payload buffer.
bool ez_is_rich_payload(const uint8_t* data, size_t len);

// Extracts the exact EZR1 payload length from a possibly zero-padded AES-decrypted
// LoRa buffer. Returns 0 if not a valid EZR1 payload.
size_t ez_extract_rich_payload_len(const uint8_t* data, size_t len);

// Fixed-capacity table mapping 6-byte peer pubkey prefix -> 16-bit ezCORE peer caps.
struct EzPeerCapsTable {
    static constexpr size_t CAPACITY = 64;

    struct Entry {
        uint8_t  prefix[6];
        uint16_t caps;
    };

    Entry  entries[CAPACITY]{};
    size_t count_ = 0;

    size_t count() const { return count_; }
    void clear() { count_ = 0; }

    void upsert(const uint8_t prefix[6], uint16_t caps);
    uint16_t find(const uint8_t prefix[6]) const;

    // Encodes [0xE8, count, (prefix[6], caps_le[2]) * count] fitting within max_len.
    size_t encode_response(uint8_t* out, size_t max_len) const;
};

// Returns true if opcode is in the ezCORE vendor range 0xE0..0xEF.
inline bool is_ez_opcode(uint8_t op) {
    return op >= 0xE0u && op <= 0xEFu;
}

// Encoders (return number of bytes written, or 0 if out_cap too small)
size_t encode_resp_ok(uint8_t* out, size_t out_cap);
size_t encode_resp_err(uint8_t err_code, uint8_t* out, size_t out_cap);
size_t encode_caps_resp(const Caps& caps, uint8_t* out, size_t out_cap);
size_t encode_status_resp(const Status& st, uint8_t* out, size_t out_cap);
size_t encode_push_event(PushEventId ev, uint8_t arg, uint8_t* out, size_t out_cap);

// USB CDC framing helpers ('<' host->tag, '>' tag->host)
size_t encode_usb_frame(bool host_to_tag, const uint8_t* payload, size_t payload_len,
                        uint8_t* out, size_t out_cap);
// Decodes a complete USB frame; returns payload length on success, 0 on error.
size_t decode_usb_frame(const uint8_t* frame, size_t frame_len,
                        bool* out_host_to_tag, uint8_t* out_payload, size_t out_cap);

// Dispatches an ezCORE command payload (0xE0..0xE7) to handler and writes response payload into out.
// Returns response length (always >= 1 for valid vendor frames, 0 if not handled).
size_t dispatch_command(const uint8_t* req, size_t req_len,
                        CommandHandler& handler,
                        uint8_t* out, size_t out_cap);

} // namespace ez_proto
