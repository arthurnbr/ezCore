#pragma once

#include <stdint.h>

#if defined(ARDUINO)
#include <Arduino.h>

// Pinout identical to MeshCore Xiao_nrf52 variant (see README.md)
#ifndef PIN_USER_BTN
  #define PIN_USER_BTN D0   // P0.02 — SW1 (active low, internal pull-up)
#endif

#define PIN_LORA_DIO1  D1   // P0.03
#define PIN_LORA_RST   D2   // P0.28
#define PIN_LORA_BUSY  D3   // P0.29
#define PIN_LORA_NSS   D4   // P0.04
#define PIN_LORA_RXEN  D5   // P0.05
#define PIN_LORA_SCK   D8   // P1.13
#define PIN_LORA_MISO  D9   // P1.14
#define PIN_LORA_MOSI  D10  // P1.15

#if defined(EZCORE_BOARD_V5)
  // Final ezCORE V5 PCB: D6/D7 dedicated to external LEDs D1/D2 (I2C DISABLED!)
  // Driven in High Drive (NRF_GPIO_PIN_H0D1) with smooth PWM.
  #define PIN_EZ_LED_RED      D6   // P1.11, R1 = 330R (~4 mA), active low
  #define PIN_EZ_LED_GREEN    D7   // P1.12, R2 = 1k   (~0.6 mA), active low
  #define EZ_LED_ACTIVE_LOW   1
  #define EZ_LED_HIGH_DRIVE   1
#else
  // Seeed XIAO nRF52840 DevKit: uses built-in XIAO LEDs (active low)
  #define PIN_EZ_LED_RED      LED_RED
  #define PIN_EZ_LED_GREEN    LED_GREEN
  #define EZ_LED_ACTIVE_LOW   1
  #define EZ_LED_HIGH_DRIVE   0
#endif

// BQ25101 charging status pin on XIAO nRF52840: P0.17 (active LOW when charging)
#ifndef BAT_NOT_CHARGING
  #define BAT_NOT_CHARGING 23
#endif
#define PIN_EZ_CHG_STAT BAT_NOT_CHARGING

#endif // ARDUINO

// Firmware version / protocol constants (overridable via build_flags)
#ifndef EZCORE_PROTO_VER
  #define EZCORE_PROTO_VER 1
#endif
#ifndef EZCORE_HW_REV
  #if defined(EZCORE_BOARD_V5)
    #define EZCORE_HW_REV 1
  #else
    #define EZCORE_HW_REV 0
  #endif
#endif
#ifndef EZCORE_FW_MAJOR
  #define EZCORE_FW_MAJOR 0
#endif
#ifndef EZCORE_FW_MINOR
  #define EZCORE_FW_MINOR 1
#endif
#ifndef EZCORE_FW_PATCH
  #define EZCORE_FW_PATCH 0
#endif

// Adafruit nRF52840 bootloader GPREGRET magic values (wiring.c) + ezCORE user-off flag
#define EZ_MAGIC_UF2_RESET        0x57u
#define EZ_MAGIC_SERIAL_DFU_RESET 0x4Eu
#define EZ_MAGIC_BLE_OTA_RESET    0xA8u
#define EZ_MAGIC_USER_OFF         0xA1u
