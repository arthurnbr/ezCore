#include "ez_power.h"
#include "board_config.h"
#include "ez_dfu.h"
#include "ez_queue.h" // for crc32

#if defined(ARDUINO)
#include <Arduino.h>
#if defined(NRF52_PLATFORM) || defined(NRF52840_XXAA)
#include <Adafruit_LittleFS.h>
#include <InternalFileSystem.h>
using namespace Adafruit_LittleFS_Namespace;
#endif
#endif

static constexpr uint32_t CFG_MAGIC   = 0x31435A45u; // "EZC1" LE
static constexpr uint8_t  CFG_VERSION = 1;

// LiPo 702030 (400 mAh) piecewise-linear voltage (mV) -> SoC (%) table
struct VPoint {
    uint16_t mv;
    uint8_t  pct;
};

static constexpr VPoint kLipoCurve[] = {
    { 3200,   0 },
    { 3450,   5 },
    { 3600,  15 },
    { 3700,  30 },
    { 3770,  50 },
    { 3870,  70 },
    { 4000,  85 },
    { 4120,  95 },
    { 4200, 100 },
};

uint8_t EzPower::mv_to_pct(uint16_t mv) {
    constexpr size_t N = sizeof(kLipoCurve) / sizeof(kLipoCurve[0]);
    if (mv <= kLipoCurve[0].mv) return 0;
    if (mv >= kLipoCurve[N - 1].mv) return 100;

    for (size_t i = 0; i + 1 < N; ++i) {
        if (mv >= kLipoCurve[i].mv && mv <= kLipoCurve[i + 1].mv) {
            uint32_t dv   = kLipoCurve[i + 1].mv - kLipoCurve[i].mv;
            uint32_t dpct = kLipoCurve[i + 1].pct - kLipoCurve[i].pct;
            uint32_t num  = (uint32_t)(mv - kLipoCurve[i].mv) * dpct;
            return (uint8_t)(kLipoCurve[i].pct + (num + dv / 2u) / dv);
        }
    }
    return 100;
}

EzBleConnParams EzPower::ble_params_for(ez_proto::PowerProfile profile, bool active_burst) {
    EzBleConnParams p{};
    switch (profile) {
        case ez_proto::PowerProfile::Performance:
            // 15-30 ms, latency 0, timeout 4 s
            p.min_interval_125 = 12;
            p.max_interval_125 = 24;
            p.slave_latency    = 0;
            p.sup_timeout_10ms = 400;
            p.adv_fast_0625    = 32;   // 20 ms
            p.adv_slow_0625    = 244;  // 152.5 ms
            break;

        case ez_proto::PowerProfile::BalancedWatch:
            if (active_burst) {
                // Active 10 s burst: 15-30 ms, latency 0, timeout 4 s
                p.min_interval_125 = 12;
                p.max_interval_125 = 24;
                p.slave_latency    = 0;
                p.sup_timeout_10ms = 400;
            } else {
                // Watch idle: 100-200 ms, latency 4, timeout 6 s
                p.min_interval_125 = 80;
                p.max_interval_125 = 160;
                p.slave_latency    = 4;
                p.sup_timeout_10ms = 600;
            }
            p.adv_fast_0625 = 160;   // 100 ms
            p.adv_slow_0625 = 1600;  // 1000 ms
            break;

        case ez_proto::PowerProfile::Eco:
            // 400-500 ms, latency 4, timeout 8 s
            p.min_interval_125 = 320;
            p.max_interval_125 = 400;
            p.slave_latency    = 4;
            p.sup_timeout_10ms = 800;
            p.adv_fast_0625    = 160;   // 100 ms
            p.adv_slow_0625    = 1600;  // 1000 ms
            break;

        case ez_proto::PowerProfile::DeepEco:
            // 400-500 ms, latency 4, timeout 8 s, slow advertising 1000 ms
            p.min_interval_125 = 320;
            p.max_interval_125 = 400;
            p.slave_latency    = 4;
            p.sup_timeout_10ms = 800;
            p.adv_fast_0625    = 1600;  // 1000 ms
            p.adv_slow_0625    = 1600;  // 1000 ms
            break;
    }
    return p;
}

void EzPower::begin(bool dock_charge_only) {
    dock_charge_only_ = dock_charge_only;
#if defined(ARDUINO)
    // Configure XIAO nRF52840 VBAT divider and BQ25101 ~CHG input
    pinMode(PIN_VBAT, INPUT);
    pinMode(VBAT_ENABLE, OUTPUT);
    digitalWrite(VBAT_ENABLE, LOW); // LOW enables VBAT divider on XIAO nRF52840
    pinMode(PIN_EZ_CHG_STAT, INPUT_PULLUP); // BQ25101 ~CHG is open-drain, active LOW

    analogReadResolution(12);
    analogReference(AR_INTERNAL_3_0);
    delay(5);

    batt_mv_  = read_batt_mv_now();
    batt_pct_ = mv_to_pct(batt_mv_);
    vbus_     = ez_dfu::vbus_present();
    charging_ = vbus_ && (digitalRead(PIN_EZ_CHG_STAT) == LOW);
    usb_cdc_  = vbus_ && static_cast<bool>(Serial);
    last_charge_state_ = vbus_ ? (charging_ ? 1u : 2u) : 0u;
    last_batt_sample_ms_ = millis();
#endif
}

uint16_t EzPower::read_batt_mv_now() {
#if defined(ARDUINO)
    digitalWrite(VBAT_ENABLE, LOW);
    uint32_t sum = 0;
    constexpr int SAMPLES = 8;
    for (int i = 0; i < SAMPLES; ++i) {
        sum += (uint32_t)analogRead(PIN_VBAT);
    }
    float avg = (float)sum / (float)SAMPLES;
    // XIAO nRF52840: 1M / 510k divider -> ADC_MULTIPLIER = 3.0, AREF = 3.0 V, 12-bit (4096)
    float mv = (avg * ADC_MULTIPLIER * AREF_VOLTAGE * 1000.0f) / 4096.0f;
    if (mv < 0.0f) mv = 0.0f;
    if (mv > 5000.0f) mv = 5000.0f;
    return (uint16_t)(mv + 0.5f);
#else
    return batt_mv_;
#endif
}

void EzPower::update(uint32_t now_ms) {
#if defined(ARDUINO)
    vbus_     = ez_dfu::vbus_present();
    charging_ = vbus_ && (digitalRead(PIN_EZ_CHG_STAT) == LOW);
    // USB CDC ready requires VBUS present AND active host DTR / CDC stream
    usb_cdc_  = vbus_ && static_cast<bool>(Serial);

    uint8_t cur_charge_state = vbus_ ? (charging_ ? 1u : 2u) : 0u;
    if (cur_charge_state != last_charge_state_) {
        last_charge_state_ = cur_charge_state;
        charge_changed_ = true;
    }

    if ((uint32_t)(now_ms - last_batt_sample_ms_) >= 2000u) {
        last_batt_sample_ms_ = now_ms;
        uint16_t sample = read_batt_mv_now();
        // Light exponential smoothing (3/4 old + 1/4 new) to avoid ADC jitter
        batt_mv_  = (uint16_t)(((uint32_t)batt_mv_ * 3u + sample + 2u) / 4u);
        batt_pct_ = mv_to_pct(batt_mv_);

        if (!vbus_ && batt_pct_ <= LOW_BATT_WARN_PCT) {
            if (!low_batt_notified_) {
                low_batt_notified_ = true;
                low_batt_pending_  = true;
            }
        } else if (batt_pct_ >= LOW_BATT_WARN_PCT + 5u || vbus_) {
            low_batt_notified_ = false;
        }
    }
#else
    (void)now_ms;
#endif
}

uint8_t EzPower::power_flags() const {
    uint8_t f = 0;
    if (vbus_)             f |= ez_proto::PWR_FLAG_VBUS;
    if (usb_cdc_)          f |= ez_proto::PWR_FLAG_USB_CDC;
    if (charging_)         f |= ez_proto::PWR_FLAG_CHARGING;
    if (dock_charge_only_) f |= ez_proto::PWR_FLAG_DOCK_CHARGE_ONLY;
    return f;
}

bool EzPower::take_charge_changed(uint8_t& out_state) {
    if (!charge_changed_) return false;
    charge_changed_ = false;
    out_state = last_charge_state_;
    return true;
}

bool EzPower::take_low_batt_event(uint8_t& out_pct) {
    if (!low_batt_pending_) return false;
    low_batt_pending_ = false;
    out_pct = batt_pct_;
    return true;
}

struct PersistedCfgBlob {
    uint32_t magic;
    uint8_t  version;
    uint8_t  power_profile;
    uint8_t  led_enabled;
    uint8_t  led_brightness;
    uint8_t  led_unread_blink;
    uint8_t  double_click_action;
    uint8_t  triple_click_action;
    uint8_t  reserved;
    uint32_t crc32;
};

bool EzPower::load_config(const char* path) {
#if defined(ARDUINO) && (defined(NRF52_PLATFORM) || defined(NRF52840_XXAA))
    if (!InternalFS.exists(path)) {
        return false;
    }
    File f = InternalFS.open(path, FILE_O_READ);
    if (!f) return false;
    PersistedCfgBlob blob{};
    size_t n = f.read(reinterpret_cast<uint8_t*>(&blob), sizeof(blob));
    f.close();
    if (n != sizeof(blob)) return false;
    if (blob.magic != CFG_MAGIC || blob.version != CFG_VERSION) return false;

    uint32_t actual = EzQueue::crc32(reinterpret_cast<const uint8_t*>(&blob),
                                     sizeof(blob) - sizeof(uint32_t));
    if (actual != blob.crc32) return false;
    if (blob.power_profile > 3 || blob.led_brightness > 100) return false;

    cfg_.power_profile        = static_cast<ez_proto::PowerProfile>(blob.power_profile);
    cfg_.led_cfg.enabled      = blob.led_enabled != 0;
    cfg_.led_cfg.brightness   = blob.led_brightness;
    cfg_.led_cfg.unread_blink = blob.led_unread_blink != 0;
    cfg_.double_click_action  = blob.double_click_action;
    cfg_.triple_click_action  = blob.triple_click_action;
    return true;
#else
    (void)path;
    return false;
#endif
}

bool EzPower::save_config(const char* path) const {
#if defined(ARDUINO) && (defined(NRF52_PLATFORM) || defined(NRF52840_XXAA))
    PersistedCfgBlob blob{};
    blob.magic               = CFG_MAGIC;
    blob.version             = CFG_VERSION;
    blob.power_profile       = static_cast<uint8_t>(cfg_.power_profile);
    blob.led_enabled         = cfg_.led_cfg.enabled ? 1 : 0;
    blob.led_brightness      = cfg_.led_cfg.brightness;
    blob.led_unread_blink    = cfg_.led_cfg.unread_blink ? 1 : 0;
    blob.double_click_action = cfg_.double_click_action;
    blob.triple_click_action = cfg_.triple_click_action;
    blob.reserved            = 0;
    blob.crc32 = EzQueue::crc32(reinterpret_cast<const uint8_t*>(&blob),
                                sizeof(blob) - sizeof(uint32_t));

    const char* tmp_path = "/ez_cfg.tmp";
    InternalFS.remove(tmp_path);
    File f = InternalFS.open(tmp_path, FILE_O_WRITE);
    if (!f) return false;
    size_t w = f.write(reinterpret_cast<const uint8_t*>(&blob), sizeof(blob));
    f.close();
    if (w != sizeof(blob)) {
        InternalFS.remove(tmp_path);
        return false;
    }
    InternalFS.remove(path);
    return InternalFS.rename(tmp_path, path);
#else
    (void)path;
    return false;
#endif
}
