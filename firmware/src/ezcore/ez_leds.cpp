#include "ez_leds.h"
#include "board_config.h"

#if defined(ARDUINO)
#include <Arduino.h>
#if defined(NRF52_PLATFORM) || defined(NRF52840_XXAA)
#include <nrf.h>
#include <nrf_gpio.h>
#endif
#endif

// Smooth sine-like triangle/quadratic ease in [0..period) -> [0..255]
static uint8_t breath_wave(uint32_t phase_ms, uint32_t period_ms, uint8_t max_val) {
    if (period_ms == 0) return 0;
    uint32_t t = phase_ms % period_ms;
    uint32_t half = period_ms / 2;
    uint32_t norm = (t < half) ? (t * 255u / half) : ((period_ms - t) * 255u / half);
    // Smoothstep approximation: (3*x^2 - 2*x^3) in fixed-point
    uint32_t x2 = (norm * norm) >> 8;
    uint32_t s = (3u * x2 - ((2u * x2 * norm) >> 8));
    if (s > 255u) s = 255u;
    return (uint8_t)((s * max_val) / 255u);
}

void EzLeds::configure_pins_idle() {
#if defined(ARDUINO)
    const uint8_t off_level = EZ_LED_ACTIVE_LOW ? HIGH : LOW;
    pinMode(PIN_EZ_LED_RED, OUTPUT);
    pinMode(PIN_EZ_LED_GREEN, OUTPUT);
    digitalWrite(PIN_EZ_LED_RED, off_level);
    digitalWrite(PIN_EZ_LED_GREEN, off_level);

#if (defined(NRF52_PLATFORM) || defined(NRF52840_XXAA)) && EZ_LED_HIGH_DRIVE
    // On ezcore_v5, configure D6 (P1.11) and D7 (P1.12) in High Drive (H0D1: high-drive 0, disconnect 1)
    // suitable for active-low external LEDs without back-feeding.
    uint32_t pin_r = g_ADigitalPinMap[PIN_EZ_LED_RED];
    uint32_t pin_g = g_ADigitalPinMap[PIN_EZ_LED_GREEN];
    nrf_gpio_pin_set(pin_r);
    nrf_gpio_pin_set(pin_g);
    nrf_gpio_cfg(pin_r, NRF_GPIO_PIN_DIR_OUTPUT, NRF_GPIO_PIN_INPUT_DISCONNECT,
                 NRF_GPIO_PIN_NOPULL, NRF_GPIO_PIN_H0D1, NRF_GPIO_PIN_NOSENSE);
    nrf_gpio_cfg(pin_g, NRF_GPIO_PIN_DIR_OUTPUT, NRF_GPIO_PIN_INPUT_DISCONNECT,
                 NRF_GPIO_PIN_NOPULL, NRF_GPIO_PIN_H0D1, NRF_GPIO_PIN_NOSENSE);
#endif

    // Ensure internal XIAO LEDs stay dark on V5 (and blue stays dark on both targets)
#ifdef LED_BLUE
    pinMode(LED_BLUE, OUTPUT);
    digitalWrite(LED_BLUE, HIGH);
#endif
#if defined(EZCORE_BOARD_V5)
  #ifdef LED_RED
    pinMode(LED_RED, OUTPUT);
    digitalWrite(LED_RED, HIGH);
  #endif
  #ifdef LED_GREEN
    pinMode(LED_GREEN, OUTPUT);
    digitalWrite(LED_GREEN, HIGH);
  #endif
#endif
#endif
    pwm_active_ = false;
    last_red_   = 0;
    last_green_ = 0;
}

void EzLeds::begin() {
    configure_pins_idle();
    fg_pattern_ = LedPattern::Off;
    bg_pattern_ = LedPattern::Off;
}

void EzLeds::set_config(const EzLedConfig& cfg) {
    cfg_ = cfg;
    if (cfg_.brightness > 100) cfg_.brightness = 100;
    if (!cfg_.enabled) {
        apply_hardware(0, 0);
    }
}

void EzLeds::set_pattern(LedPattern pattern, uint32_t now_ms) {
#if defined(ARDUINO)
    if (now_ms == 0) now_ms = millis();
#endif
    fg_pattern_  = pattern;
    fg_start_ms_ = now_ms;
    if (pattern == LedPattern::Off && bg_pattern_ == LedPattern::Off) {
        apply_hardware(0, 0);
    }
}

void EzLeds::set_passive_pattern(LedPattern pattern) {
    if (bg_pattern_ != pattern) {
        bg_pattern_ = pattern;
#if defined(ARDUINO)
        bg_start_ms_ = millis();
#else
        bg_start_ms_ = 0;
#endif
    }
}

LedPattern EzLeds::active_pattern() const {
    return (fg_pattern_ != LedPattern::Off) ? fg_pattern_ : bg_pattern_;
}

void EzLeds::set_pwm(uint8_t red_level, uint8_t green_level) {
    if (!cfg_.enabled || cfg_.brightness == 0) {
        apply_hardware(0, 0);
        return;
    }
    uint8_t r = (uint8_t)(((uint16_t)red_level   * cfg_.brightness) / 100u);
    uint8_t g = (uint8_t)(((uint16_t)green_level * cfg_.brightness) / 100u);
    apply_hardware(r, g);
}

void EzLeds::set_raw(bool red, bool green) {
    set_pwm(red ? 255 : 0, green ? 255 : 0);
}

void EzLeds::apply_hardware(uint8_t red_scaled, uint8_t green_scaled) {
    if (red_scaled == last_red_ && green_scaled == last_green_ &&
        ((red_scaled == 0 && green_scaled == 0) == !pwm_active_)) {
        return;
    }
    last_red_   = red_scaled;
    last_green_ = green_scaled;

#if defined(ARDUINO)
    if (red_scaled == 0 && green_scaled == 0) {
        // Detach PWM completely so NRF_PWM0 consumes 0 uA at rest
#if defined(NRF52_PLATFORM) || defined(NRF52840_XXAA)
        HwPWM0.stop();
        HwPWM0.removePin(PIN_EZ_LED_RED);
        HwPWM0.removePin(PIN_EZ_LED_GREEN);
#endif
        configure_pins_idle();
        return;
    }

#if defined(NRF52_PLATFORM) || defined(NRF52840_XXAA)
    if (!pwm_active_) {
        HwPWM0.addPin(PIN_EZ_LED_RED);
        HwPWM0.addPin(PIN_EZ_LED_GREEN);
        HwPWM0.setResolution(8);
        HwPWM0.setClockDiv(PWM_PRESCALER_PRESCALER_DIV_16); // ~3.9 kHz smooth flicker-free PWM
#if EZ_LED_HIGH_DRIVE
        // Re-apply High Drive (H0D1) on V5 external LEDs after HwPWM0 claims pins
        uint32_t pin_r = g_ADigitalPinMap[PIN_EZ_LED_RED];
        uint32_t pin_g = g_ADigitalPinMap[PIN_EZ_LED_GREEN];
        nrf_gpio_cfg(pin_r, NRF_GPIO_PIN_DIR_OUTPUT, NRF_GPIO_PIN_INPUT_DISCONNECT,
                     NRF_GPIO_PIN_NOPULL, NRF_GPIO_PIN_H0D1, NRF_GPIO_PIN_NOSENSE);
        nrf_gpio_cfg(pin_g, NRF_GPIO_PIN_DIR_OUTPUT, NRF_GPIO_PIN_INPUT_DISCONNECT,
                     NRF_GPIO_PIN_NOPULL, NRF_GPIO_PIN_H0D1, NRF_GPIO_PIN_NOSENSE);
#endif
        pwm_active_ = true;
    }
    // HwPWM0 writePin takes duty in [0..255]; invert for active-low LEDs
    uint8_t hw_r = EZ_LED_ACTIVE_LOW ? (uint8_t)(255u - red_scaled)   : red_scaled;
    uint8_t hw_g = EZ_LED_ACTIVE_LOW ? (uint8_t)(255u - green_scaled) : green_scaled;
    HwPWM0.writePin(PIN_EZ_LED_RED, hw_r, false);
    HwPWM0.writePin(PIN_EZ_LED_GREEN, hw_g, false);
#else
    analogWrite(PIN_EZ_LED_RED,   EZ_LED_ACTIVE_LOW ? (255 - red_scaled)   : red_scaled);
    analogWrite(PIN_EZ_LED_GREEN, EZ_LED_ACTIVE_LOW ? (255 - green_scaled) : green_scaled);
    pwm_active_ = true;
#endif
#endif
}

void EzLeds::eval_pattern(LedPattern pat, uint32_t dt,
                          uint8_t& r, uint8_t& g, bool& finished) {
    r = 0;
    g = 0;
    finished = false;

    switch (pat) {
        case LedPattern::Off:
            break;

        case LedPattern::BootOk:
            // 400 ms smooth green ramp up + 150 ms gentle fade out
            if (dt < 400u) {
                g = (uint8_t)((dt * 255u) / 400u);
            } else if (dt < 550u) {
                g = (uint8_t)(((550u - dt) * 255u) / 150u);
            } else {
                finished = true;
            }
            break;

        case LedPattern::StatusConnected:
            // 800 ms steady green
            if (dt < 800u) {
                g = 220;
            } else {
                finished = true;
            }
            break;

        case LedPattern::StatusDisconnected:
            // 2 green flashes (120 ms on, 120 ms off, 120 ms on)
            if (dt < 120u || (dt >= 240u && dt < 360u)) {
                g = 230;
            } else if (dt >= 400u) {
                finished = true;
            }
            break;

        case LedPattern::StatusLowBatt:
            // 2 red flashes
            if (dt < 120u || (dt >= 240u && dt < 360u)) {
                r = 240;
            } else if (dt >= 400u) {
                finished = true;
            }
            break;

        case LedPattern::AdvertPulse:
            // Double bright green pulse
            if (dt < 90u || (dt >= 180u && dt < 270u)) {
                g = 255;
            } else if (dt >= 320u) {
                finished = true;
            }
            break;

        case LedPattern::BleToggleOn:
            // Red -> Green transition (200 ms red, 250 ms green)
            if (dt < 200u) {
                r = 200;
            } else if (dt < 450u) {
                g = 220;
            } else {
                finished = true;
            }
            break;

        case LedPattern::BleToggleOff:
            // Green -> Red transition (200 ms green, 250 ms red)
            if (dt < 200u) {
                g = 200;
            } else if (dt < 450u) {
                r = 220;
            } else {
                finished = true;
            }
            break;

        case LedPattern::PairingOk:
            // 1000 ms steady green
            if (dt < 1000u) {
                g = 230;
            } else {
                finished = true;
            }
            break;

        case LedPattern::PairingPulse:
            // 1.6 s slow green breath
            g = breath_wave(dt, 1600u, 220u);
            break;

        case LedPattern::UnreadBlink:
            // 40 ms green micro-flash every 5 s
            if ((dt % 5000u) < 40u) {
                g = 220;
            }
            break;

        case LedPattern::LowBatteryBlink:
            // 40 ms red micro-flash every 10 s
            if ((dt % 10000u) < 40u) {
                r = 230;
            }
            break;

        case LedPattern::ChargingPulse:
            // Gentle 20% max red breath (period 3.2 s)
            r = breath_wave(dt, 3200u, 51u); // 20% of 255 = 51
            break;

        case LedPattern::ChargedSteady:
            // 15% max steady green
            g = 38; // 15% of 255 = 38
            break;

        case LedPattern::OtaBlink:
            // 200 ms green blink (100 ms on, 100 ms off)
            if ((dt % 200u) < 100u) {
                g = 240;
            }
            break;

        case LedPattern::DfuAlternate:
            // 250 ms alternating red / green
            if (((dt / 250u) & 1u) == 0u) {
                r = 255;
            } else {
                g = 255;
            }
            break;

        case LedPattern::PowerOffPreview:
            // Steady red while user holds >= 3.5 s before release
            r = 240;
            break;

        case LedPattern::PowerOffFade:
            // 500 ms red fade out to black
            if (dt < 500u) {
                r = (uint8_t)(((500u - dt) * 240u) / 500u);
            } else {
                finished = true;
            }
            break;
    }
}

void EzLeds::update(uint32_t now_ms) {
    // Critical modes (DFU, PowerOff) always show even if user disabled passive LEDs
    const bool critical = (fg_pattern_ == LedPattern::DfuAlternate ||
                           fg_pattern_ == LedPattern::PowerOffPreview ||
                           fg_pattern_ == LedPattern::PowerOffFade ||
                           fg_pattern_ == LedPattern::OtaBlink);
    if (!cfg_.enabled && !critical) {
        apply_hardware(0, 0);
        return;
    }

    uint8_t r = 0, g = 0;
    bool finished = false;

    if (fg_pattern_ != LedPattern::Off) {
        eval_pattern(fg_pattern_, (uint32_t)(now_ms - fg_start_ms_), r, g, finished);
        if (finished) {
            fg_pattern_ = LedPattern::Off;
            // Immediately evaluate passive background for this tick
            eval_pattern(bg_pattern_, (uint32_t)(now_ms - bg_start_ms_), r, g, finished);
        }
    } else if (bg_pattern_ != LedPattern::Off) {
        if (bg_pattern_ == LedPattern::UnreadBlink && !cfg_.unread_blink) {
            r = 0;
            g = 0;
        } else {
            eval_pattern(bg_pattern_, (uint32_t)(now_ms - bg_start_ms_), r, g, finished);
        }
    }

    uint8_t scale = critical ? 100u : cfg_.brightness;
    uint8_t r_s = (uint8_t)(((uint16_t)r * scale) / 100u);
    uint8_t g_s = (uint8_t)(((uint16_t)g * scale) / 100u);
    apply_hardware(r_s, g_s);
}
