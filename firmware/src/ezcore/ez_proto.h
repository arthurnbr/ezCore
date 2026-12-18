#pragma once

#include <stddef.h>
#include <stdint.h>

namespace ez_proto {

// Standard MeshCore response opcodes reused by ezCORE vendor layer
static constexpr uint8_t RESP_OK  = 0x00;
static constexpr uint8_t RESP_ERR = 0x01;

// Standard / vendor error codes
static constexpr uint8_t ERR_UNSUPPORTED_CMD = 0x01;
static constexpr uint8_t ERR_ILLEGAL_ARG     = 0x04;
static constexpr uint8_t ERR_EZ_LOW_BATT     = 0x10;

// ezCORE vendor command opcodes (0xE0..0xE7)
static constexpr uint8_t CMD_EZ_GET_CAPS          = 0xE0;
static constexpr uint8_t CMD_EZ_GET_STATUS        = 0xE1;
static constexpr uint8_t CMD_EZ_SET_POWER_PROFILE = 0xE2;
static constexpr uint8_t CMD_EZ_SET_LED_CONFIG    = 0xE3;
static constexpr uint8_t CMD_EZ_SET_BUTTON_CONFIG = 0xE4;
static constexpr uint8_t CMD_EZ_BLE_CONTROL       = 0xE5;
static constexpr uint8_t CMD_EZ_ENTER_DFU         = 0xE6;
static constexpr uint8_t CMD_EZ_POWER_OFF         = 0xE7;

// ezCORE vendor response / push opcodes
static constexpr uint8_t RESP_EZ_PREFIX   = 0xE0;
static constexpr uint8_t PUSH_EZ_EVENT    = 0xEF;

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
