#pragma once

#include <stdint.h>

enum class ButtonEvent : uint8_t {
    None = 0,
    SingleClick,
    DoubleClick,
    TripleClick,
    HoldPairing,   // ~2.0 s
    HoldPowerOff,  // ~3.5 s (trigger on release)
    HoldDfu,       // ~9.0 s
};

class EzButton {
public:
    void begin();
    ButtonEvent poll(uint32_t now_ms);
    bool is_pressed() const;

private:
    bool raw_state_ = false;
    bool debounced_ = false;
    bool stuck_ = false;
    uint32_t last_change_ms_ = 0;
    uint32_t press_start_ms_ = 0;
    uint32_t last_release_ms_ = 0;
    uint8_t click_count_ = 0;
    bool hold_pairing_emitted_ = false;
    bool hold_dfu_emitted_ = false;
    bool pending_power_off_ = false;
};
