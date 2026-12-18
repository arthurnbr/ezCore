#if __has_include(<unity.h>)
  #include <unity.h>
#else
  #include <stdlib.h>
  static int s_test_failures = 0;
  static int s_test_count = 0;
  #define UNITY_BEGIN() do { s_test_failures = 0; s_test_count = 0; } while (0)
  #define UNITY_END() (printf("\n%d tests, %d failures\n", s_test_count, s_test_failures), s_test_failures)
  #define RUN_TEST(fn) do { s_test_count++; int _b = s_test_failures; fn(); printf("[%s] %s\n", (s_test_failures == _b ? "PASS" : "FAIL"), #fn); } while (0)
  #define TEST_ASSERT_TRUE(cond) do { if (!(cond)) { fprintf(stderr, "FAIL %s:%d: expected true: %s\n", __FILE__, __LINE__, #cond); s_test_failures++; } } while (0)
  #define TEST_ASSERT_FALSE(cond) TEST_ASSERT_TRUE(!(cond))
  #define TEST_ASSERT_EQUAL_UINT8(exp, act) do { if ((uint8_t)(exp) != (uint8_t)(act)) { fprintf(stderr, "FAIL %s:%d: expected %u got %u\n", __FILE__, __LINE__, (unsigned)(uint8_t)(exp), (unsigned)(uint8_t)(act)); s_test_failures++; } } while (0)
  #define TEST_ASSERT_EQUAL_UINT16(exp, act) do { if ((uint16_t)(exp) != (uint16_t)(act)) { fprintf(stderr, "FAIL %s:%d: expected %u got %u\n", __FILE__, __LINE__, (unsigned)(uint16_t)(exp), (unsigned)(uint16_t)(act)); s_test_failures++; } } while (0)
  #define TEST_ASSERT_EQUAL_UINT32(exp, act) do { if ((uint32_t)(exp) != (uint32_t)(act)) { fprintf(stderr, "FAIL %s:%d: expected %u got %u\n", __FILE__, __LINE__, (unsigned)(uint32_t)(exp), (unsigned)(uint32_t)(act)); s_test_failures++; } } while (0)
  #define TEST_ASSERT_EQUAL_UINT8_ARRAY(exp, act, n) do { for (size_t _i = 0; _i < (size_t)(n); ++_i) { if (((const uint8_t*)(exp))[_i] != ((const uint8_t*)(act))[_i]) { fprintf(stderr, "FAIL %s:%d: byte[%zu] expected 0x%02x got 0x%02x\n", __FILE__, __LINE__, _i, ((const uint8_t*)(exp))[_i], ((const uint8_t*)(act))[_i]); s_test_failures++; break; } } } while (0)
#endif
#include <stdint.h>
#include <string.h>
#include <stdio.h>
#include <vector>
#include <string>

#include "ez_proto.h"
#include "ez_button.h"
#include "ez_queue.h"
#include "ez_power.h"
#include "ez_leds.h"

// Helper: convert hex string (e.g. "e0e001010001007f000000") to bytes
static std::vector<uint8_t> from_hex(const char* hex) {
    std::vector<uint8_t> out;
    size_t len = strlen(hex);
    TEST_ASSERT_EQUAL_UINT32(0, len % 2);
    for (size_t i = 0; i < len; i += 2) {
        unsigned int b = 0;
        sscanf(&hex[i], "%2x", &b);
        out.push_back((uint8_t)b);
    }
    return out;
}

static void assert_bytes_hex(const uint8_t* actual, size_t actual_len, const char* expected_hex) {
    auto exp = from_hex(expected_hex);
    TEST_ASSERT_EQUAL_UINT32(exp.size(), actual_len);
    if (!exp.empty()) {
        TEST_ASSERT_EQUAL_UINT8_ARRAY(exp.data(), actual, exp.size());
    }
}

// Mock CommandHandler for protocol vector & guard testing
class MockHandler : public ez_proto::CommandHandler {
public:
    ez_proto::Caps caps{1, 1, 0, 1, 0, ez_proto::FEAT_ALL_V1};
    ez_proto::Status status{4120, 92, 7, 1, 3, 2};

    ez_proto::PowerProfile last_profile = ez_proto::PowerProfile::Performance;
    ez_proto::LedConfig    last_led{};
    ez_proto::ButtonConfig last_btn{};
    ez_proto::BleControlAction last_ble_action = ez_proto::BleControlAction::Disconnect;
    bool dfu_scheduled = false;
    uint8_t dfu_mode = 255;
    bool pwroff_scheduled = false;

    ez_proto::Caps get_caps() override { return caps; }
    ez_proto::Status get_status() override { return status; }

    bool set_power_profile(ez_proto::PowerProfile p) override {
        last_profile = p;
        return true;
    }
    bool set_led_config(const ez_proto::LedConfig& cfg) override {
        last_led = cfg;
        return true;
    }
    bool set_button_config(const ez_proto::ButtonConfig& cfg) override {
        last_btn = cfg;
        return true;
    }
    bool ble_control(ez_proto::BleControlAction a) override {
        last_ble_action = a;
        return true;
    }
    bool schedule_dfu(uint8_t mode) override {
        dfu_scheduled = true;
        dfu_mode = mode;
        return true;
    }
    bool schedule_power_off() override {
        pwroff_scheduled = true;
        return true;
    }
};

// =============================================================================
// 1. protocol/test_vectors.json — USB Frames (byte-for-byte)
// =============================================================================
void test_vectors_usb_frames() {
    uint8_t buf[64];
    uint8_t dec[64];
    bool h2t = false;

    // ez_get_caps_req_usb: host->tag "e0" -> "3c0100e0"
    {
        auto pl = from_hex("e0");
        size_t n = ez_proto::encode_usb_frame(true, pl.data(), pl.size(), buf, sizeof(buf));
        assert_bytes_hex(buf, n, "3c0100e0");
        size_t dn = ez_proto::decode_usb_frame(buf, n, &h2t, dec, sizeof(dec));
        TEST_ASSERT_TRUE(h2t);
        assert_bytes_hex(dec, dn, "e0");
    }

    // ez_get_status_req_usb: host->tag "e1" -> "3c0100e1"
    {
        auto pl = from_hex("e1");
        size_t n = ez_proto::encode_usb_frame(true, pl.data(), pl.size(), buf, sizeof(buf));
        assert_bytes_hex(buf, n, "3c0100e1");
        size_t dn = ez_proto::decode_usb_frame(buf, n, &h2t, dec, sizeof(dec));
        TEST_ASSERT_TRUE(h2t);
        assert_bytes_hex(dec, dn, "e1");
    }

    // resp_ok_usb: tag->host "00" -> "3e010000"
    {
        auto pl = from_hex("00");
        size_t n = ez_proto::encode_usb_frame(false, pl.data(), pl.size(), buf, sizeof(buf));
        assert_bytes_hex(buf, n, "3e010000");
        size_t dn = ez_proto::decode_usb_frame(buf, n, &h2t, dec, sizeof(dec));
        TEST_ASSERT_FALSE(h2t);
        assert_bytes_hex(dec, dn, "00");
    }

    // ez_enter_dfu_ble_usb: host->tag "e60200" -> "3c0300e60200"
    {
        auto pl = from_hex("e60200");
        size_t n = ez_proto::encode_usb_frame(true, pl.data(), pl.size(), buf, sizeof(buf));
        assert_bytes_hex(buf, n, "3c0300e60200");
        size_t dn = ez_proto::decode_usb_frame(buf, n, &h2t, dec, sizeof(dec));
        TEST_ASSERT_TRUE(h2t);
        assert_bytes_hex(dec, dn, "e60200");
    }
}

// =============================================================================
// 2. protocol/test_vectors.json — ez_commands & ez_responses (byte-for-byte)
// =============================================================================
void test_vectors_ez_commands_and_responses() {
    MockHandler h;
    uint8_t resp[64];

    // get_caps: "e0" -> "e0e001010001007f000000"
    {
        auto req = from_hex("e0");
        size_t n = ez_proto::dispatch_command(req.data(), req.size(), h, resp, sizeof(resp));
        assert_bytes_hex(resp, n, "e0e001010001007f000000");
    }

    // get_status: "e1" -> "e0e118105c0701030002"
    {
        auto req = from_hex("e1");
        size_t n = ez_proto::dispatch_command(req.data(), req.size(), h, resp, sizeof(resp));
        assert_bytes_hex(resp, n, "e0e118105c0701030002");
    }

    // set_power_profile_watch: "e201" -> "00"
    {
        auto req = from_hex("e201");
        size_t n = ez_proto::dispatch_command(req.data(), req.size(), h, resp, sizeof(resp));
        assert_bytes_hex(resp, n, "00");
        TEST_ASSERT_EQUAL_UINT8(1, (uint8_t)h.last_profile);
    }

    // set_led_config_80pct: "e3015001" -> "00"
    {
        auto req = from_hex("e3015001");
        size_t n = ez_proto::dispatch_command(req.data(), req.size(), h, resp, sizeof(resp));
        assert_bytes_hex(resp, n, "00");
        TEST_ASSERT_EQUAL_UINT8(1, h.last_led.enabled);
        TEST_ASSERT_EQUAL_UINT8(80, h.last_led.brightness);
        TEST_ASSERT_EQUAL_UINT8(1, h.last_led.unread_blink);
    }

    // set_button_config: "e40102" -> "00"
    {
        auto req = from_hex("e40102");
        size_t n = ez_proto::dispatch_command(req.data(), req.size(), h, resp, sizeof(resp));
        assert_bytes_hex(resp, n, "00");
        TEST_ASSERT_EQUAL_UINT8(1, h.last_btn.double_click_action);
        TEST_ASSERT_EQUAL_UINT8(2, h.last_btn.triple_click_action);
    }

    // ble_control_pairing_60s: "e501" -> "00"
    {
        auto req = from_hex("e501");
        size_t n = ez_proto::dispatch_command(req.data(), req.size(), h, resp, sizeof(resp));
        assert_bytes_hex(resp, n, "00");
        TEST_ASSERT_EQUAL_UINT8(1, (uint8_t)h.last_ble_action);
    }

    // enter_dfu_ble_safe: "e60200" (status has 92% + VBUS) -> "00"
    {
        auto req = from_hex("e60200");
        size_t n = ez_proto::dispatch_command(req.data(), req.size(), h, resp, sizeof(resp));
        assert_bytes_hex(resp, n, "00");
        TEST_ASSERT_TRUE(h.dfu_scheduled);
        TEST_ASSERT_EQUAL_UINT8(2, h.dfu_mode);
    }

    // enter_dfu_usb_serial_forced: "e60101" -> "00"
    {
        h.dfu_scheduled = false;
        h.dfu_mode = 255;
        auto req = from_hex("e60101");
        size_t n = ez_proto::dispatch_command(req.data(), req.size(), h, resp, sizeof(resp));
        assert_bytes_hex(resp, n, "00");
        TEST_ASSERT_TRUE(h.dfu_scheduled);
        TEST_ASSERT_EQUAL_UINT8(1, h.dfu_mode);
    }

    // power_off: "e7" -> "00"
    {
        auto req = from_hex("e7");
        size_t n = ez_proto::dispatch_command(req.data(), req.size(), h, resp, sizeof(resp));
        assert_bytes_hex(resp, n, "00");
        TEST_ASSERT_TRUE(h.pwroff_scheduled);
    }
}

// =============================================================================
// 3. protocol/test_vectors.json — ez_events (byte-for-byte)
// =============================================================================
void test_vectors_ez_events() {
    uint8_t out[8];
    size_t n;

    n = ez_proto::encode_push_event(ez_proto::PushEventId::UsbAttached, 0, out, sizeof(out));
    assert_bytes_hex(out, n, "ef0100");

    n = ez_proto::encode_push_event(ez_proto::PushEventId::UsbDetached, 0, out, sizeof(out));
    assert_bytes_hex(out, n, "ef0200");

    n = ez_proto::encode_push_event(ez_proto::PushEventId::ButtonPressed, 2, out, sizeof(out));
    assert_bytes_hex(out, n, "ef0302");

    n = ez_proto::encode_push_event(ez_proto::PushEventId::ChargeChanged, 1, out, sizeof(out));
    assert_bytes_hex(out, n, "ef0401");

    n = ez_proto::encode_push_event(ez_proto::PushEventId::LowBatt, 12, out, sizeof(out));
    assert_bytes_hex(out, n, "ef050c");
}

// =============================================================================
// 4. EzProto low-battery DFU guard (RESP_ERR 0x01 0x10)
// =============================================================================
void test_proto_dfu_low_battery_guard() {
    MockHandler h;
    uint8_t resp[16];

    // 12% battery, NOT on VBUS/charging, force=0 -> MUST block with "0110"
    h.status.batt_pct = 12;
    h.status.power_flags = 0;
    {
        auto req = from_hex("e60200");
        size_t n = ez_proto::dispatch_command(req.data(), req.size(), h, resp, sizeof(resp));
        assert_bytes_hex(resp, n, "0110");
        TEST_ASSERT_FALSE(h.dfu_scheduled);
    }

    // Same 12% battery, force=1 -> MUST allow ("00")
    {
        auto req = from_hex("e60101");
        size_t n = ez_proto::dispatch_command(req.data(), req.size(), h, resp, sizeof(resp));
        assert_bytes_hex(resp, n, "00");
        TEST_ASSERT_TRUE(h.dfu_scheduled);
        TEST_ASSERT_EQUAL_UINT8(1, h.dfu_mode);
    }

    // 12% battery, VBUS present (dock), force=0 -> MUST allow ("00")
    h.dfu_scheduled = false;
    h.status.power_flags = ez_proto::PWR_FLAG_VBUS;
    {
        auto req = from_hex("e60200");
        size_t n = ez_proto::dispatch_command(req.data(), req.size(), h, resp, sizeof(resp));
        assert_bytes_hex(resp, n, "00");
        TEST_ASSERT_TRUE(h.dfu_scheduled);
    }

    // 25% battery, on battery, force=0 -> MUST allow ("00")
    h.dfu_scheduled = false;
    h.status.batt_pct = 25;
    h.status.power_flags = 0;
    {
        auto req = from_hex("e60200");
        size_t n = ez_proto::dispatch_command(req.data(), req.size(), h, resp, sizeof(resp));
        assert_bytes_hex(resp, n, "00");
        TEST_ASSERT_TRUE(h.dfu_scheduled);
    }
}

// =============================================================================
// 5. EzButton state machine tests
// =============================================================================
void test_button_debounce_and_clicks() {
    EzButton btn;
    btn.update(false, 0);

    // 10 ms bounce glitch -> must NOT register press or click
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::None, (uint8_t)btn.update(true, 100));
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::None, (uint8_t)btn.update(true, 110));
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::None, (uint8_t)btn.update(false, 115));
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::None, (uint8_t)btn.update(false, 600));
    TEST_ASSERT_FALSE(btn.is_pressed());

    // Single click: press 1000 -> debounce at 1025 -> release at 1080 -> debounce at 1105 -> window expires at 1455
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::None, (uint8_t)btn.update(true, 1000));
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::None, (uint8_t)btn.update(true, 1025));
    TEST_ASSERT_TRUE(btn.is_pressed());
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::None, (uint8_t)btn.update(false, 1080));
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::None, (uint8_t)btn.update(false, 1105));
    TEST_ASSERT_FALSE(btn.is_pressed());
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::None, (uint8_t)btn.update(false, 1450));
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::SingleClick, (uint8_t)btn.update(false, 1455));

    // Double click
    uint32_t t = 2000;
    btn.update(true, t); btn.update(true, t + 25);
    btn.update(false, t + 80); btn.update(false, t + 105);
    btn.update(true, t + 200); btn.update(true, t + 225);
    btn.update(false, t + 280); btn.update(false, t + 305);
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::None, (uint8_t)btn.update(false, t + 650));
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::DoubleClick, (uint8_t)btn.update(false, t + 655));

    // Triple click (fires immediately on 3rd debounced release)
    t = 4000;
    btn.update(true, t);       btn.update(true, t + 25);
    btn.update(false, t + 60); btn.update(false, t + 85);
    btn.update(true, t + 150); btn.update(true, t + 175);
    btn.update(false, t + 210);btn.update(false, t + 235);
    btn.update(true, t + 300); btn.update(true, t + 325);
    btn.update(false, t + 360);
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::TripleClick, (uint8_t)btn.update(false, t + 385));
}

void test_button_holds_and_stuck_guard() {
    EzButton btn;
    btn.update(false, 0);

    // 2.0 s HoldPairing -> release before 3.5 s must NOT emit HoldPowerOff
    btn.update(true, 100);
    btn.update(true, 125); // debounced press_start = 125
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::None, (uint8_t)btn.update(true, 2124));
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::HoldPairing, (uint8_t)btn.update(true, 2125));
    btn.update(false, 2500);
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::None, (uint8_t)btn.update(false, 2525));

    // 3.5 s HoldPowerOffPreview during hold -> HoldPowerOff ON RELEASE
    btn.update(true, 5000);
    btn.update(true, 5025); // press_start = 5025
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::HoldPairing, (uint8_t)btn.update(true, 7025));
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::None, (uint8_t)btn.update(true, 8524));
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::HoldPowerOffPreview, (uint8_t)btn.update(true, 8525));
    // Still held at 8900 -> no HoldPowerOff yet!
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::None, (uint8_t)btn.update(true, 8900));
    // Release at 9000 -> debounced release at 9025 emits HoldPowerOff!
    btn.update(false, 9000);
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::HoldPowerOff, (uint8_t)btn.update(false, 9025));

    // 9.0 s HoldDfu -> cancels pending power-off; 15.0 s StuckDetected ignores until release
    btn.update(true, 20000);
    btn.update(true, 20025); // press_start = 20025
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::HoldPairing, (uint8_t)btn.update(true, 22025));
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::HoldPowerOffPreview, (uint8_t)btn.update(true, 23525));
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::HoldDfu, (uint8_t)btn.update(true, 29025));
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::StuckDetected, (uint8_t)btn.update(true, 35025));
    TEST_ASSERT_TRUE(btn.is_stuck());
    // While stuck, no further events
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::None, (uint8_t)btn.update(true, 45000));
    // Release clears stuck state cleanly without emitting click or power-off
    btn.update(false, 46000);
    TEST_ASSERT_EQUAL_UINT8((uint8_t)ButtonEvent::None, (uint8_t)btn.update(false, 46025));
    TEST_ASSERT_FALSE(btn.is_stuck());
}

// =============================================================================
// 6. EzQueue circular buffer & persistence serialization tests
// =============================================================================
void test_queue_circular_and_persistence() {
    EzQueue q;
    TEST_ASSERT_TRUE(q.empty());
    TEST_ASSERT_EQUAL_UINT16(0, q.count());

    // Push 70 frames (capacity 64) -> circular wrap keeps latest 64
    for (uint8_t i = 0; i < 70; ++i) {
        uint8_t frame[4] = { 16, i, (uint8_t)(i ^ 0xAA), 0x55 };
        TEST_ASSERT_TRUE(q.push(frame, sizeof(frame)));
    }
    TEST_ASSERT_TRUE(q.full());
    TEST_ASSERT_EQUAL_UINT16(EzQueue::CAPACITY, q.count());

    // Serialize -> Deserialize round-trip
    size_t sz = q.serialized_size();
    std::vector<uint8_t> blob(sz);
    size_t written = q.serialize(blob.data(), blob.size());
    TEST_ASSERT_EQUAL_UINT32(sz, written);

    EzQueue q2;
    TEST_ASSERT_TRUE(q2.deserialize(blob.data(), blob.size()));
    TEST_ASSERT_EQUAL_UINT16(EzQueue::CAPACITY, q2.count());

    // Pop first 64 entries and verify exact FIFO order (indices 6..69)
    for (uint8_t expected_i = 6; expected_i < 70; ++expected_i) {
        uint8_t out[EzQueue::MAX_FRAME_LEN];
        size_t n = q2.pop(out, sizeof(out));
        TEST_ASSERT_EQUAL_UINT32(4, n);
        TEST_ASSERT_EQUAL_UINT8(16, out[0]);
        TEST_ASSERT_EQUAL_UINT8(expected_i, out[1]);
        TEST_ASSERT_EQUAL_UINT8((uint8_t)(expected_i ^ 0xAA), out[2]);
    }
    TEST_ASSERT_TRUE(q2.empty());

    // Corruption detection: flip 1 bit in payload -> deserialize MUST fail!
    blob[blob.size() - 1] ^= 0x01;
    EzQueue q3;
    TEST_ASSERT_FALSE(q3.deserialize(blob.data(), blob.size()));
}

// =============================================================================
// 7. EzPower LiPo curve & BLE connection params
// =============================================================================
void test_power_curve_and_ble_params() {
    TEST_ASSERT_EQUAL_UINT8(0, EzPower::mv_to_pct(3100));
    TEST_ASSERT_EQUAL_UINT8(0, EzPower::mv_to_pct(3200));
    TEST_ASSERT_EQUAL_UINT8(50, EzPower::mv_to_pct(3770));
    TEST_ASSERT_EQUAL_UINT8(100, EzPower::mv_to_pct(4200));
    TEST_ASSERT_EQUAL_UINT8(100, EzPower::mv_to_pct(4300));

    auto p_perf = EzPower::ble_params_for(ez_proto::PowerProfile::Performance, false);
    TEST_ASSERT_EQUAL_UINT16(12, p_perf.min_interval_125);
    TEST_ASSERT_EQUAL_UINT16(24, p_perf.max_interval_125);
    TEST_ASSERT_EQUAL_UINT16(0, p_perf.slave_latency);
    TEST_ASSERT_EQUAL_UINT16(400, p_perf.sup_timeout_10ms);

    auto p_watch_idle = EzPower::ble_params_for(ez_proto::PowerProfile::BalancedWatch, false);
    TEST_ASSERT_EQUAL_UINT16(80, p_watch_idle.min_interval_125);
    TEST_ASSERT_EQUAL_UINT16(160, p_watch_idle.max_interval_125);
    TEST_ASSERT_EQUAL_UINT16(4, p_watch_idle.slave_latency);
    TEST_ASSERT_EQUAL_UINT16(600, p_watch_idle.sup_timeout_10ms);

    auto p_eco = EzPower::ble_params_for(ez_proto::PowerProfile::Eco, false);
    TEST_ASSERT_EQUAL_UINT16(320, p_eco.min_interval_125);
    TEST_ASSERT_EQUAL_UINT16(400, p_eco.max_interval_125);
    TEST_ASSERT_EQUAL_UINT16(4, p_eco.slave_latency);
    TEST_ASSERT_EQUAL_UINT16(800, p_eco.sup_timeout_10ms);

    auto p_deep = EzPower::ble_params_for(ez_proto::PowerProfile::DeepEco, false);
    TEST_ASSERT_EQUAL_UINT16(1600, p_deep.adv_slow_0625);
}

int main() {
    UNITY_BEGIN();
    RUN_TEST(test_vectors_usb_frames);
    RUN_TEST(test_vectors_ez_commands_and_responses);
    RUN_TEST(test_vectors_ez_events);
    RUN_TEST(test_proto_dfu_low_battery_guard);
    RUN_TEST(test_button_debounce_and_clicks);
    RUN_TEST(test_button_holds_and_stuck_guard);
    RUN_TEST(test_queue_circular_and_persistence);
    RUN_TEST(test_power_curve_and_ble_params);
    return UNITY_END();
}
