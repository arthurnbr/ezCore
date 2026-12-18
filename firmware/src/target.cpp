#include <Arduino.h>
#include <SPI.h>
#include "target.h"
#include "ezcore/board_config.h"
#include "ezcore/ez_dfu.h"

EzBoard board;

RADIO_CLASS radio = new Module(P_LORA_NSS, P_LORA_DIO_1, P_LORA_RESET, P_LORA_BUSY, SPI);

WRAPPER_CLASS radio_driver(radio, board);

VolatileRTCClock rtc_clock;

SensorManager sensors;

void EzBoard::begin() {
  NRF52BoardDCDC::begin();

  // Configure XIAO nRF52840 battery ADC
  pinMode(PIN_VBAT, INPUT);
  pinMode(VBAT_ENABLE, OUTPUT);
  digitalWrite(VBAT_ENABLE, LOW);
  analogReadResolution(12);
  analogReference(AR_INTERNAL_3_0);

  // Configure SW1 button pull-up
  pinMode(PIN_USER_BTN, INPUT_PULLUP);

  // IMPORTANT: DO NOT call Wire.begin() on D6/D7!
  // On ezcore_v5, D6/D7 are external LEDs D1 (red) and D2 (green) in High Drive.

  // Ensure built-in XIAO LEDs start dark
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

  delay(10); // Give Wio-SX1262 time to power up
}

uint16_t EzBoard::getBattMilliVolts() {
  digitalWrite(VBAT_ENABLE, LOW);
  uint32_t sum = 0;
  for (int i = 0; i < 4; ++i) {
    sum += (uint32_t)analogRead(PIN_VBAT);
  }
  float avg = (float)sum / 4.0f;
  return (uint16_t)((avg * ADC_MULTIPLIER * AREF_VOLTAGE * 1000.0f) / 4096.0f);
}

void EzBoard::powerOff() {
  shutdownPeripherals();
  ez_dfu::enter_system_off(nullptr);
}

bool radio_init() {
  // Never call Wire.begin() here (D6/D7 are LEDs on ezcore_v5).
  SPI.setPins(P_LORA_MISO, P_LORA_SCLK, P_LORA_MOSI);
  return radio.std_init(&SPI);
}

mesh::LocalIdentity radio_new_identity() {
  RadioNoiseListener rng(radio);
  return mesh::LocalIdentity(&rng);
}
