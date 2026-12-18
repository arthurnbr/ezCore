#include "ez_leds.h"
#include "board_config.h"

void EzLeds::begin() {
    pinMode(PIN_EZ_LED_RED, OUTPUT);
    pinMode(PIN_EZ_LED_GREEN, OUTPUT);
    set_raw(false, false);
}

void EzLeds::set_raw(bool red, bool green) {
#if EZ_LED_ACTIVE_LOW
    digitalWrite(PIN_EZ_LED_RED, red ? LOW : HIGH);
    digitalWrite(PIN_EZ_LED_GREEN, green ? LOW : HIGH);
#else
    digitalWrite(PIN_EZ_LED_RED, red ? HIGH : LOW);
    digitalWrite(PIN_EZ_LED_GREEN, green ? HIGH : LOW);
#endif
}

void EzLeds::set_pattern(LedPattern pattern) {
    if (pattern_ != pattern) {
        pattern_ = pattern;
        pattern_start_ms_ = millis();
    }
}

void EzLeds::update(uint32_t now_ms) {
    uint32_t elapsed = now_ms - pattern_start_ms_;
    switch (pattern_) {
        case LedPattern::Off:
            set_raw(false, false);
            break;
        case LedPattern::BootOk:
            set_raw(false, elapsed < 400);
            if (elapsed >= 400) pattern_ = LedPattern::Off;
            break;
        case LedPattern::PairingPulse:
            set_raw(false, (elapsed % 1600) < 400);
            break;
        case LedPattern::UnreadBlink:
            set_raw(false, (elapsed % 5000) < 40);
            break;
        case LedPattern::ChargingPulse:
            set_raw((elapsed % 2400) < 600, false);
            break;
        case LedPattern::ChargedSteady:
            set_raw(false, true);
            break;
        case LedPattern::LowBatteryBlink:
            set_raw((elapsed % 10000) < 40, false);
            break;
        case LedPattern::DfuAlternate: {
            bool phase = ((elapsed / 250) % 2) == 0;
            set_raw(phase, !phase);
            break;
        }
        case LedPattern::PowerOffFade:
            set_raw(elapsed < 500, false);
            break;
    }
}
