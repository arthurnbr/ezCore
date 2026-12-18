#pragma once

#define RADIOLIB_STATIC_ONLY 1
#include <RadioLib.h>
#include <helpers/radiolib/RadioLibWrappers.h>
#include <helpers/radiolib/CustomSX1262Wrapper.h>
#include <helpers/NRF52Board.h>
#include <helpers/ArduinoHelpers.h>
#include <helpers/SensorManager.h>

class EzBoard : public NRF52BoardDCDC {
public:
  EzBoard() : NRF52Board((char*)"ezCORE-DFU") {}

  void begin() override;
  uint16_t getBattMilliVolts() override;

  const char* getManufacturerName() const override {
#if defined(EZCORE_BOARD_V5)
    return "ezCORE V5";
#else
    return "ezCORE DevKit";
#endif
  }

  void powerOff() override;
};

extern EzBoard board;
extern WRAPPER_CLASS radio_driver;
extern VolatileRTCClock rtc_clock;
extern SensorManager sensors;

bool radio_init();
mesh::LocalIdentity radio_new_identity();
