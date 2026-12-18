#include <Arduino.h>
#include "board_config.h"
#include "ez_button.h"
#include "ez_leds.h"
#include "ez_dfu.h"

static EzButton g_button;
static EzLeds   g_leds;
static bool     g_dock_charge_only = false;

void setup() {
    g_button.begin();
    g_leds.begin();

    // Si le tag était éteint volontairement et vient d'être posé sur le dock (VBUS),
    // on reste en mode "charge seule" (radios coupées) et on retourne en System OFF au retrait.
    if (ez_dfu::woke_from_user_off() && ez_dfu::vbus_present() && !g_button.is_pressed()) {
        g_dock_charge_only = true;
        g_leds.set_pattern(LedPattern::ChargingPulse);
        return;
    }

    // Boot normal : efface le flag d'extinction volontaire
    NRF_POWER->GPREGRET = 0;
    Serial.begin(115200);
    g_leds.set_pattern(LedPattern::BootOk);

    // TODO: Initialiser le moteur MeshCore (Wio-SX1262 + BLE NUS + file messages)
}

void loop() {
    uint32_t now = millis();
    ButtonEvent ev = g_button.poll(now);

    if (g_dock_charge_only) {
        if (!ez_dfu::vbus_present()) {
            ez_dfu::enter_system_off();
        }
        if (ev == ButtonEvent::SingleClick) {
            // Clic sur le dock → allumage normal
            NRF_POWER->GPREGRET = 0;
            NVIC_SystemReset();
        }
        g_leds.update(now);
        delay(10);
        return;
    }

    switch (ev) {
        case ButtonEvent::SingleClick:
            g_leds.set_pattern(LedPattern::BootOk);
            break;
        case ButtonEvent::DoubleClick:
            // TODO: MeshCore sendSelfAdvert()
            g_leds.set_pattern(LedPattern::BootOk);
            break;
        case ButtonEvent::TripleClick:
            // TODO: Toggle BLE advertising / disconnect
            break;
        case ButtonEvent::HoldPairing:
            g_leds.set_pattern(LedPattern::PairingPulse);
            // TODO: Open BLE pairing window (60 s)
            break;
        case ButtonEvent::HoldPowerOff:
            g_leds.set_pattern(LedPattern::PowerOffFade);
            delay(500);
            ez_dfu::enter_system_off();
            break;
        case ButtonEvent::HoldDfu:
            g_leds.set_pattern(LedPattern::DfuAlternate);
            ez_dfu::enter_dfu(EzDfuMode::UsbUf2);
            break;
        case ButtonEvent::None:
            break;
    }

    g_leds.update(now);
    delay(5);
}
