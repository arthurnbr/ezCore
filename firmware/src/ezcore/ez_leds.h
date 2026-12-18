#pragma once

#include <stdint.h>

enum class LedPattern : uint8_t {
    Off = 0,
    // Transient (one-shot) foreground patterns:
    BootOk,              // 400 ms smooth green ramp
    StatusConnected,     // 800 ms steady green
    StatusDisconnected,  // 2 green flashes
    StatusLowBatt,       // 2 red flashes
    AdvertPulse,         // Double bright green pulse
    BleToggleOn,         // Red -> Green smooth transition
    BleToggleOff,        // Green -> Red smooth transition
    PairingOk,           // 1000 ms steady green
    PowerOffPreview,     // Steady red while holding >= 3.5 s
    PowerOffFade,        // 500 ms red fade out to black
    // Continuous / passive patterns:
    PairingPulse,        // 1.6 s slow green breath
    UnreadBlink,         // 40 ms green micro-flash every 5 s
    LowBatteryBlink,     // 40 ms red micro-flash every 10 s
    ChargingPulse,       // Gentle 20% max red breath
    ChargedSteady,       // 15% max steady green
    OtaBlink,            // 200 ms green blink
    DfuAlternate,        // 250 ms alternating red/green
};

struct EzLedConfig {
    bool    enabled      = true;
    uint8_t brightness   = 80;    // 0..100
    bool    unread_blink = true;
};

class EzLeds {
public:
    void begin();

    // Configuration (from EZ_SET_LED_CONFIG 0xE3 or persisted config)
    void set_config(const EzLedConfig& cfg);
    const EzLedConfig& get_config() const { return cfg_; }

    // Set a foreground/one-shot pattern (returns automatically to passive background when done)
    // or a continuous override pattern (PairingPulse, OtaBlink, DfuAlternate, PowerOffPreview).
    void set_pattern(LedPattern pattern, uint32_t now_ms = 0);

    // Set the passive background indicator (Off, UnreadBlink, LowBatteryBlink, ChargingPulse, ChargedSteady).
    // At rest, passive pattern is Off so LEDs remain completely dark.
    void set_passive_pattern(LedPattern pattern);

    LedPattern active_pattern() const;

    // Direct intensity override (0..255 logical brightness before global brightness scaling).
    void set_pwm(uint8_t red_level, uint8_t green_level);
    void set_raw(bool red, bool green);

    // Call from main loop to animate PWM smoothly; turns PWM peripheral off when dark (0 uA).
    void update(uint32_t now_ms);

    // Pure intensity evaluator exposed for testing / inspection
    static void eval_pattern(LedPattern pat, uint32_t elapsed_ms,
                             uint8_t& out_red, uint8_t& out_green, bool& out_finished);

private:
    void apply_hardware(uint8_t red_scaled, uint8_t green_scaled);
    void configure_pins_idle();

    EzLedConfig cfg_;
    LedPattern  fg_pattern_    = LedPattern::Off;
    LedPattern  bg_pattern_    = LedPattern::Off;
    uint32_t    fg_start_ms_   = 0;
    uint32_t    bg_start_ms_   = 0;
    bool        pwm_active_    = false;
    uint8_t     last_red_      = 0;
    uint8_t     last_green_    = 0;
};
