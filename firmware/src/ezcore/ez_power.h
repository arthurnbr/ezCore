#pragma once

#include <stdint.h>
#include "ez_proto.h"
#include "ez_leds.h"

struct EzBleConnParams {
    uint16_t min_interval_125;  // units of 1.25 ms
    uint16_t max_interval_125;  // units of 1.25 ms
    uint16_t slave_latency;
    uint16_t sup_timeout_10ms;  // units of 10 ms
    uint16_t adv_fast_0625;     // units of 0.625 ms
    uint16_t adv_slow_0625;     // units of 0.625 ms
};

struct EzConfig {
    ez_proto::PowerProfile power_profile       = ez_proto::PowerProfile::BalancedWatch;
    EzLedConfig            led_cfg;
    uint8_t                double_click_action = static_cast<uint8_t>(ez_proto::ButtonAction::Advert);
    uint8_t                triple_click_action = static_cast<uint8_t>(ez_proto::ButtonAction::ToggleBle);
};

class EzPower {
public:
    static constexpr uint32_t ACTIVE_BURST_MS      = 10000; // 10 s active BLE window in BalancedWatch
    static constexpr uint8_t  LOW_BATT_WARN_PCT    = 15;
    static constexpr uint8_t  CRIT_BATT_PCT        = 10;

    void begin(bool dock_charge_only);

    // Periodic poll (samples battery every ~2 s, detects VBUS / CDC / charging transitions)
    void update(uint32_t now_ms);

    // Battery readings
    uint16_t read_batt_mv_now();
    uint16_t batt_mv() const { return batt_mv_; }
    uint8_t  batt_pct() const { return batt_pct_; }

    // Pure portable LiPo 702030 piecewise-linear discharge curve (3.20 V = 0% .. 4.20 V = 100%)
    static uint8_t mv_to_pct(uint16_t mv);

    // Pure portable BLE connection parameter table for each power profile
    static EzBleConnParams ble_params_for(ez_proto::PowerProfile profile, bool active_burst);

    // Electrical & USB state
    bool vbus_present() const { return vbus_; }
    bool usb_cdc_ready() const { return usb_cdc_; }
    bool is_charging() const { return charging_; }
    bool is_charged() const { return vbus_ && !charging_; }
    bool is_dock_charge_only() const { return dock_charge_only_; }
    uint8_t power_flags() const;

    // Edge flags (cleared on read) for emitting push events
    bool take_charge_changed(uint8_t& out_state); // 0=not charging, 1=charging, 2=charged
    bool take_low_batt_event(uint8_t& out_pct);

    // Persistent config (/ez_cfg.bin in LittleFS)
    const EzConfig& config() const { return cfg_; }
    EzConfig& config_mut() { return cfg_; }
    bool load_config(const char* path = "/ez_cfg.bin");
    bool save_config(const char* path = "/ez_cfg.bin") const;

private:
    EzConfig cfg_;
    bool     dock_charge_only_   = false;
    uint16_t batt_mv_            = 3850;
    uint8_t  batt_pct_           = 65;
    bool     vbus_               = false;
    bool     usb_cdc_            = false;
    bool     charging_           = false;
    uint8_t  last_charge_state_  = 0;
    bool     charge_changed_     = false;
    bool     low_batt_notified_  = false;
    bool     low_batt_pending_   = false;
    uint32_t last_batt_sample_ms_= 0;
};
