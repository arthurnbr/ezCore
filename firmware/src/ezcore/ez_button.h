#pragma once

#include <stdint.h>

enum class ButtonEvent : uint8_t {
    None = 0,
    SingleClick,
    DoubleClick,
    TripleClick,
    HoldPairing,          // >= 2.0 s continuous hold
    HoldPowerOffPreview,  // >= 3.5 s continuous hold (visual feedback; does NOT power off yet)
    HoldPowerOff,         // released after >= 3.5 s and < 9.0 s (trigger power off on release!)
    HoldDfu,              // >= 9.0 s continuous hold
    StuckDetected,        // >= 15.0 s continuous hold (pocket guard)
};

class EzButton {
public:
    static constexpr uint32_t DEBOUNCE_MS          = 25;
    static constexpr uint32_t MULTI_CLICK_MS       = 350;
    static constexpr uint32_t HOLD_PAIRING_MS      = 2000;
    static constexpr uint32_t HOLD_POWER_OFF_MS    = 3500;
    static constexpr uint32_t HOLD_DFU_MS          = 9000;
    static constexpr uint32_t STUCK_GUARD_MS       = 15000;

    void begin();
    void reset();

    // Pure portable state machine step: pass active-high logical pressed state and timestamp.
    ButtonEvent update(bool raw_pressed, uint32_t now_ms);

    // Hardware poll wrapper (reads PIN_USER_BTN active-low on Arduino).
    ButtonEvent poll(uint32_t now_ms);

    // Current debounced logical state (true = pressed).
    bool is_pressed() const { return debounced_; }
    bool is_stuck() const { return stuck_; }

    // Hardware helper: returns true if SW1 is physically held at boot for > hold_ms (default 3000 ms).
    static bool check_boot_dfu_hold(uint32_t hold_ms = 3000);

private:
    bool     initialized_              = false;
    bool     raw_state_                = false;
    bool     debounced_                = false;
    bool     stuck_                    = false;
    uint32_t last_raw_change_ms_       = 0;
    uint32_t press_start_ms_           = 0;
    uint32_t last_release_ms_          = 0;
    uint8_t  click_count_              = 0;
    bool     hold_pairing_emitted_     = false;
    bool     hold_poweroff_previewed_  = false;
    bool     pending_power_off_        = false;
    bool     hold_dfu_emitted_         = false;
};
