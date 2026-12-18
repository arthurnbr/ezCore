#include "ez_wdt.h"

#if defined(NRF52_PLATFORM) || defined(NRF52840_XXAA)
#include <nrf.h>
#endif

namespace ez_wdt {

static bool s_running = false;

void begin(uint32_t timeout_ms) {
#if defined(NRF52_PLATFORM) || defined(NRF52840_XXAA)
    if (s_running) {
        feed();
        return;
    }
    if (timeout_ms < 1000) timeout_ms = 1000;

    // Pause watchdog in CPU sleep (SLEEP=0) and while halted by debugger (HALT=0).
    // LFCLK = 32768 Hz -> CRV = (timeout_ms * 32768 / 1000) - 1
    NRF_WDT->CONFIG = (WDT_CONFIG_SLEEP_Pause << WDT_CONFIG_SLEEP_Pos) |
                      (WDT_CONFIG_HALT_Pause  << WDT_CONFIG_HALT_Pos);
    uint64_t ticks = ((uint64_t)timeout_ms * 32768ULL) / 1000ULL;
    if (ticks < 1) ticks = 1;
    NRF_WDT->CRV = (uint32_t)(ticks - 1ULL);
    NRF_WDT->RREN = WDT_RREN_RR0_Enabled << WDT_RREN_RR0_Pos;
    NRF_WDT->TASKS_START = 1;
    NRF_WDT->RR[0] = WDT_RR_RR_Reload;
    s_running = true;
#else
    (void)timeout_ms;
    s_running = true;
#endif
}

void feed() {
#if defined(NRF52_PLATFORM) || defined(NRF52840_XXAA)
    if (s_running) {
        NRF_WDT->RR[0] = WDT_RR_RR_Reload;
    }
#endif
}

bool is_running() {
    return s_running;
}

} // namespace ez_wdt
