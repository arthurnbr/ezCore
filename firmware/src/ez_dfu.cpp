#include "ez_dfu.h"
#include "board_config.h"
#include <nrf_power.h>
#include <nrf_gpio.h>

namespace ez_dfu {

bool vbus_present() {
    return (NRF_POWER->USBREGSTATUS & POWER_USBREGSTATUS_VBUSDETECT_Msk) != 0;
}

bool woke_from_user_off() {
    return NRF_POWER->GPREGRET == EZ_MAGIC_USER_OFF;
}

[[noreturn]] void enter_dfu(EzDfuMode mode) {
    uint8_t magic = EZ_MAGIC_UF2_RESET;
    if (mode == EzDfuMode::UsbSerialDfu) magic = EZ_MAGIC_SERIAL_DFU_RESET;
    if (mode == EzDfuMode::BleOtaDfu)    magic = EZ_MAGIC_BLE_OTA_RESET;

    delay(150);
    NRF_POWER->GPREGRET = magic;
    NVIC_SystemReset();
    while (true) {}
}

[[noreturn]] void enter_system_off() {
    // Mémorise l'extinction volontaire pour le mode "charge seule" sur dock
    NRF_POWER->GPREGRET = EZ_MAGIC_USER_OFF;
    // Arme le réveil sur appui SW1 (actif bas)
    nrf_gpio_cfg_sense_input(
        digitalPinToPinName(PIN_USER_BTN),
        NRF_GPIO_PIN_PULLUP,
        NRF_GPIO_PIN_SENSE_LOW
    );
    delay(50);
    NRF_POWER->SYSTEMOFF = 1;
    while (true) {}
}

} // namespace ez_dfu
