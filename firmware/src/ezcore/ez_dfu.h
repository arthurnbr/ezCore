#pragma once

#include <stdint.h>

enum class EzDfuMode : uint8_t {
    UsbUf2       = 0,  // GPREGRET = 0x57 (Adafruit UF2 Mass Storage)
    UsbSerialDfu = 1,  // GPREGRET = 0x4E (Nordic Serial DFU)
    BleOtaDfu    = 2,  // GPREGRET = 0xB1 (Nordic BLE OTA DFU 0xFE59)
};

namespace ez_dfu {

// Read/write/clear GPREGRET safely whether SoftDevice is enabled or not.
uint8_t read_gpregret();
void write_gpregret(uint8_t val);
void clear_gpregret();

// Returns true if GPREGRET == EZ_MAGIC_USER_OFF (0xA1).
bool woke_from_user_off();

// Returns true if 5V VBUS is detected on USB/pogo.
bool vbus_present();

// Configures SW1 (PIN_USER_BTN, active low with pull-up) to wake MCU from System OFF.
void configure_wake_pin();

// Cleanly enters the selected Adafruit nRF52840 bootloader mode via GPREGRET + NVIC_SystemReset().
[[noreturn]] void enter_dfu(EzDfuMode mode);

// Enters nRF52840 System OFF with GPREGRET = EZ_MAGIC_USER_OFF (0xA1),
// shuts down LEDs, arms SW1 wake pin (and VBUS wake is automatic on nRF52840).
// Optional pre-shutdown callback allows powering down the SX1262 radio first.
[[noreturn]] void enter_system_off(void (*shutdown_hook)() = nullptr);

} // namespace ez_dfu
