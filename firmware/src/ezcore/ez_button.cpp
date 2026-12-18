#include "ez_button.h"
#include "board_config.h"

#if defined(ARDUINO)
#include <Arduino.h>
#endif

void EzButton::reset() {
    initialized_             = false;
    raw_state_               = false;
    debounced_               = false;
    stuck_                   = false;
    last_raw_change_ms_      = 0;
    press_start_ms_          = 0;
    last_release_ms_         = 0;
    click_count_             = 0;
    hold_pairing_emitted_    = false;
    hold_poweroff_previewed_ = false;
    pending_power_off_       = false;
    hold_dfu_emitted_        = false;
}

void EzButton::begin() {
    reset();
#if defined(ARDUINO)
    pinMode(PIN_USER_BTN, INPUT_PULLUP);
    bool pressed = (digitalRead(PIN_USER_BTN) == LOW);
    raw_state_ = pressed;
    debounced_ = pressed;
    initialized_ = true;
    uint32_t now = millis();
    last_raw_change_ms_ = now;
    if (pressed) {
        press_start_ms_ = now;
    }
#endif
}

ButtonEvent EzButton::update(bool raw_pressed, uint32_t now_ms) {
    if (!initialized_) {
        initialized_ = true;
        raw_state_ = raw_pressed;
        debounced_ = raw_pressed;
        last_raw_change_ms_ = now_ms;
        if (raw_pressed) {
            press_start_ms_ = now_ms;
        }
        return ButtonEvent::None;
    }

    // 1. Debounce raw transitions
    if (raw_pressed != raw_state_) {
        raw_state_ = raw_pressed;
        last_raw_change_ms_ = now_ms;
    }

    if (raw_state_ != debounced_ && (uint32_t)(now_ms - last_raw_change_ms_) >= DEBOUNCE_MS) {
        debounced_ = raw_state_;

        if (debounced_) {
            // Rising edge (button pressed)
            press_start_ms_          = now_ms;
            hold_pairing_emitted_    = false;
            hold_poweroff_previewed_ = false;
            pending_power_off_       = false;
            hold_dfu_emitted_        = false;
            stuck_                   = false;
        } else {
            // Falling edge (button released)
            if (stuck_) {
                stuck_ = false;
                click_count_ = 0;
                pending_power_off_ = false;
                return ButtonEvent::None;
            }

            if (pending_power_off_) {
                pending_power_off_ = false;
                click_count_ = 0;
                return ButtonEvent::HoldPowerOff;
            }

            // Only count as a short click if no long hold fired during this press
            if (!hold_pairing_emitted_ && !hold_poweroff_previewed_ && !hold_dfu_emitted_) {
                click_count_++;
                last_release_ms_ = now_ms;
                if (click_count_ >= 3) {
                    click_count_ = 0;
                    return ButtonEvent::TripleClick;
                }
            } else {
                click_count_ = 0;
            }
        }
    }

    // 2. While held down, evaluate hold thresholds
    if (debounced_) {
        if (stuck_) {
            return ButtonEvent::None;
        }
        uint32_t held_ms = (uint32_t)(now_ms - press_start_ms_);

        // 15 s stuck-button guard (pocket / overlong actuator safety)
        if (held_ms >= STUCK_GUARD_MS) {
            stuck_ = true;
            pending_power_off_ = false;
            click_count_ = 0;
            return ButtonEvent::StuckDetected;
        }

        // 9.0 s -> DFU
        if (held_ms >= HOLD_DFU_MS && !hold_dfu_emitted_) {
            hold_dfu_emitted_ = true;
            pending_power_off_ = false;
            click_count_ = 0;
            return ButtonEvent::HoldDfu;
        }

        // 3.5 s -> Power-off visual preview (actual power-off triggers on release)
        if (held_ms >= HOLD_POWER_OFF_MS && !hold_poweroff_previewed_) {
            hold_poweroff_previewed_ = true;
            pending_power_off_ = true;
            click_count_ = 0;
            return ButtonEvent::HoldPowerOffPreview;
        }

        // 2.0 s -> BLE Pairing 60 s
        if (held_ms >= HOLD_PAIRING_MS && !hold_pairing_emitted_) {
            hold_pairing_emitted_ = true;
            click_count_ = 0;
            return ButtonEvent::HoldPairing;
        }
    } else if (click_count_ > 0) {
        // 3. Multi-click window expiration while released
        if ((uint32_t)(now_ms - last_release_ms_) >= MULTI_CLICK_MS) {
            uint8_t n = click_count_;
            click_count_ = 0;
            if (n == 1) return ButtonEvent::SingleClick;
            if (n == 2) return ButtonEvent::DoubleClick;
            return ButtonEvent::TripleClick;
        }
    }

    return ButtonEvent::None;
}

ButtonEvent EzButton::poll(uint32_t now_ms) {
#if defined(ARDUINO)
    bool raw_pressed = (digitalRead(PIN_USER_BTN) == LOW);
    return update(raw_pressed, now_ms);
#else
    return update(false, now_ms);
#endif
}

bool EzButton::check_boot_dfu_hold(uint32_t hold_ms) {
#if defined(ARDUINO)
    pinMode(PIN_USER_BTN, INPUT_PULLUP);
    delay(10);
    if (digitalRead(PIN_USER_BTN) != LOW) {
        return false;
    }
    uint32_t start = millis();
    while (digitalRead(PIN_USER_BTN) == LOW) {
        if ((uint32_t)(millis() - start) >= hold_ms) {
            return true;
        }
        delay(10);
    }
    return false;
#else
    (void)hold_ms;
    return false;
#endif
}
