#include "ez_dfu.h"
#include "board_config.h"

#if defined(ARDUINO) && (defined(NRF52_PLATFORM) || defined(NRF52840_XXAA))
#include <Arduino.h>
#include <nrf.h>
#include <nrf_gpio.h>
#include <nrf_soc.h>
#include <nrf_sdm.h>
#endif

namespace ez_dfu {

static bool sd_is_enabled() {
#if defined(NRF52_PLATFORM) || defined(NRF52840_XXAA)
    uint8_t enabled = 0;
    sd_softdevice_is_enabled(&enabled);
    return enabled != 0;
#else
    return false;
#endif
}

uint8_t read_gpregret() {
#if defined(NRF52_PLATFORM) || defined(NRF52840_XXAA)
    if (sd_is_enabled()) {
        uint32_t val = 0;
        sd_power_gpregret_get(0, &val);
        return (uint8_t)(val & 0xFFu);
    }
    return (uint8_t)(NRF_POWER->GPREGRET & 0xFFu);
#else
    return 0;
#endif
}

void write_gpregret(uint8_t val) {
#if defined(NRF52_PLATFORM) || defined(NRF52840_XXAA)
    if (sd_is_enabled()) {
        sd_power_gpregret_clr(0, 0xFFu);
        if (val != 0) {
            sd_power_gpregret_set(0, val);
        }
    } else {
        NRF_POWER->GPREGRET = val;
    }
#else
    (void)val;
#endif
}

void clear_gpregret() {
    write_gpregret(0);
}

bool woke_from_user_off() {
    return read_gpregret() == EZ_MAGIC_USER_OFF;
}

bool vbus_present() {
#if defined(NRF52_PLATFORM) || defined(NRF52840_XXAA)
    if (sd_is_enabled()) {
        uint32_t usb_status = 0;
        sd_power_usbregstatus_get(&usb_status);
        return (usb_status & POWER_USBREGSTATUS_VBUSDETECT_Msk) != 0;
    }
    return (NRF_POWER->USBREGSTATUS & POWER_USBREGSTATUS_VBUSDETECT_Msk) != 0;
#else
    return false;
#endif
}

void configure_wake_pin() {
#if defined(ARDUINO) && (defined(NRF52_PLATFORM) || defined(NRF52840_XXAA))
    uint32_t nrf_pin = g_ADigitalPinMap[PIN_USER_BTN];
    nrf_gpio_cfg_sense_input(nrf_pin, NRF_GPIO_PIN_PULLUP, NRF_GPIO_PIN_SENSE_LOW);
#endif
}

[[noreturn]] void enter_dfu(EzDfuMode mode) {
#if defined(ARDUINO) && (defined(NRF52_PLATFORM) || defined(NRF52840_XXAA))
    Serial.flush();
    delay(20);
    switch (mode) {
        case EzDfuMode::UsbUf2:       enterUf2Dfu();    break;
        case EzDfuMode::UsbSerialDfu: enterSerialDfu(); break;
        case EzDfuMode::BleOtaDfu:    enterOTADfu();    break;
    }
    // Fallback if enter*Dfu somehow returned
    uint8_t magic = EZ_MAGIC_UF2_RESET;
    if (mode == EzDfuMode::UsbSerialDfu) magic = EZ_MAGIC_SERIAL_DFU_RESET;
    if (mode == EzDfuMode::BleOtaDfu)    magic = EZ_MAGIC_BLE_OTA_RESET;
    write_gpregret(magic);
    NVIC_SystemReset();
#else
    (void)mode;
#endif
    for (;;) {}
}

[[noreturn]] void enter_system_off(void (*shutdown_hook)()) {
#if defined(ARDUINO) && (defined(NRF52_PLATFORM) || defined(NRF52840_XXAA))
    if (shutdown_hook) {
        shutdown_hook();
    }

    // Wait briefly if button is still held so release doesn't immediately re-wake
    uint32_t wait_start = millis();
    while (digitalRead(PIN_USER_BTN) == LOW && (millis() - wait_start) < 2000u) {
        delay(10);
    }

    // Turn off all LEDs (active low)
    pinMode(PIN_EZ_LED_RED, OUTPUT);
    pinMode(PIN_EZ_LED_GREEN, OUTPUT);
    digitalWrite(PIN_EZ_LED_RED, EZ_LED_ACTIVE_LOW ? HIGH : LOW);
    digitalWrite(PIN_EZ_LED_GREEN, EZ_LED_ACTIVE_LOW ? HIGH : LOW);
#ifdef LED_RED
    pinMode(LED_RED, OUTPUT);
    digitalWrite(LED_RED, HIGH);
#endif
#ifdef LED_GREEN
    pinMode(LED_GREEN, OUTPUT);
    digitalWrite(LED_GREEN, HIGH);
#endif
#ifdef LED_BLUE
    pinMode(LED_BLUE, OUTPUT);
    digitalWrite(LED_BLUE, HIGH);
#endif

    // Persist user-off flag so dock VBUS wake enters charge-only mode
    write_gpregret(EZ_MAGIC_USER_OFF);

    // Arm SW1 low-sense wake from System OFF
    configure_wake_pin();

    Serial.flush();
    delay(30);

    if (sd_is_enabled()) {
        sd_power_system_off();
    }
    NRF_POWER->SYSTEMOFF = POWER_SYSTEMOFF_SYSTEMOFF_Enter;
    NVIC_SystemReset();
#else
    (void)shutdown_hook;
#endif
    for (;;) {}
}

} // namespace ez_dfu
