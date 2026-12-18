#include "ez_button.h"
#include "board_config.h"

static constexpr uint32_t DEBOUNCE_MS      = 25;
static constexpr uint32_t MULTI_CLICK_MS   = 350;
static constexpr uint32_t HOLD_PAIRING_MS  = 2000;
static constexpr uint32_t HOLD_POWEROFF_MS = 3500;
static constexpr uint32_t HOLD_DFU_MS      = 9000;
static constexpr uint32_t STUCK_GUARD_MS   = 15000;

void EzButton::begin() {
    pinMode(PIN_USER_BTN, INPUT_PULLUP);
}

bool EzButton::is_pressed() const {
    return digitalRead(PIN_USER_BTN) == LOW;
}

ButtonEvent EzButton::poll(uint32_t now_ms) {
    bool raw = is_pressed();
    if (raw != raw_state_) {
        raw_state_ = raw;
        last_change_ms_ = now_ms;
    }

    if ((now_ms - last_change_ms_) >= DEBOUNCE_MS && raw != debounced_) {
        debounced_ = raw;
        if (debounced_) {
            press_start_ms_ = now_ms;
            hold_pairing_emitted_ = false;
            hold_dfu_emitted_ = false;
            pending_power_off_ = false;
        } else {
            // Relâchement
            if (stuck_) {
                stuck_ = false;
                click_count_ = 0;
                return ButtonEvent::None;
            }
            if (pending_power_off_) {
                pending_power_off_ = false;
                return ButtonEvent::HoldPowerOff;
            }
            uint32_t held = now_ms - press_start_ms_;
            if (held < HOLD_PAIRING_MS) {
                click_count_++;
                last_release_ms_ = now_ms;
            }
        }
    }

    if (debounced_ && !stuck_) {
        uint32_t held = now_ms - press_start_ms_;
        if (held >= STUCK_GUARD_MS) {
            stuck_ = true;
            pending_power_off_ = false;
            return ButtonEvent::None;
        }
        if (held >= HOLD_DFU_MS && !hold_dfu_emitted_) {
            hold_dfu_emitted_ = true;
            pending_power_off_ = false;
            click_count_ = 0;
            return ButtonEvent::HoldDfu;
        }
        if (held >= HOLD_POWEROFF_MS) {
            pending_power_off_ = true;
            click_count_ = 0;
        } else if (held >= HOLD_PAIRING_MS && !hold_pairing_emitted_) {
            hold_pairing_emitted_ = true;
            click_count_ = 0;
            return ButtonEvent::HoldPairing;
        }
    } else if (click_count_ > 0 && (now_ms - last_release_ms_) >= MULTI_CLICK_MS) {
        uint8_t count = click_count_;
        click_count_ = 0;
        if (count == 1) return ButtonEvent::SingleClick;
        if (count == 2) return ButtonEvent::DoubleClick;
        return ButtonEvent::TripleClick;
    }

    return ButtonEvent::None;
}
