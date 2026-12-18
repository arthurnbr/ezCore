#pragma once

#include <stdint.h>

enum class EzDfuMode : uint8_t {
    UsbUf2       = 0,
    UsbSerialDfu = 1,
    BleOtaDfu    = 2,
};

namespace ez_dfu {
    [[noreturn]] void enter_dfu(EzDfuMode mode);
    [[noreturn]] void enter_system_off();
    bool woke_from_user_off();
    bool vbus_present();
}
