#pragma once

#include <stdint.h>

namespace ez_wdt {

// Initializes the nRF52840 hardware watchdog (NRF_WDT) with the given timeout
// (default 8000 ms). Configured to PAUSE during CPU sleep and HALT in debugger
// so low-power __WFE()/sd_app_evt_wait() sleeps do not trigger spurious resets.
void begin(uint32_t timeout_ms = 8000);

// Feeds reload register 0 (call on every loop iteration).
void feed();

// Returns true if the watchdog has been started.
bool is_running();

} // namespace ez_wdt
