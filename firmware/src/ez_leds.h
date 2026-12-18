#pragma once

#include <stdint.h>

enum class LedPattern : uint8_t {
    Off = 0,
    BootOk,
    PairingPulse,
    UnreadBlink,
    ChargingPulse,
    ChargedSteady,
    LowBatteryBlink,
    DfuAlternate,
    PowerOffFade,
};

class EzLeds {
public:
    void begin();
    void set_pattern(LedPattern pattern);
    void set_raw(bool red, bool green);
    void update(uint32_t now_ms);

private:
    LedPattern pattern_ = LedPattern::Off;
    uint32_t pattern_start_ms_ = 0;
};
