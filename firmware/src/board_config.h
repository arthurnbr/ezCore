#pragma once

#include <Arduino.h>

// Brochage identique à la variante MeshCore Xiao_nrf52 (voir README.md)
#define PIN_USER_BTN   D0   // P0.02 — SW1 (actif bas, pull-up interne)
#define PIN_LORA_DIO1  D1   // P0.03
#define PIN_LORA_RST   D2   // P0.28
#define PIN_LORA_BUSY  D3   // P0.29
#define PIN_LORA_NSS   D4   // P0.04
#define PIN_LORA_RXEN  D5   // P0.05
#define PIN_SPI_SCK    D8   // P1.13
#define PIN_SPI_MISO   D9   // P1.14
#define PIN_SPI_MOSI   D10  // P1.15

#if defined(EZCORE_BOARD_V5)
  // PCB fini ezCORE V5 : D6/D7 dédiés aux LED externes (I2C désactivé)
  #define PIN_EZ_LED_RED    D6   // P1.11, R1 = 330R, actif bas
  #define PIN_EZ_LED_GREEN  D7   // P1.12, R2 = 1k, actif bas
  #define EZ_LED_ACTIVE_LOW 1
#else
  // Kit de dev Seeed XIAO : utilise les LED intégrées du XIAO
  #define PIN_EZ_LED_RED    LED_RED
  #define PIN_EZ_LED_GREEN  LED_GREEN
  #define EZ_LED_ACTIVE_LOW 1
#endif

// Valeurs GPREGRET du bootloader Adafruit nRF52840 + flag ezCORE
#define EZ_MAGIC_UF2_RESET        0x57
#define EZ_MAGIC_SERIAL_DFU_RESET 0x4E
#define EZ_MAGIC_BLE_OTA_RESET    0xB1
#define EZ_MAGIC_USER_OFF         0xA1
