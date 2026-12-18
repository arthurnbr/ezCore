#include <Arduino.h>
#include <InternalFileSystem.h>
#if defined(QSPIFLASH)
  #include <CustomLFS_QSPIFlash.h>
#elif defined(EXTRAFS)
  #include <CustomLFS.h>
#endif

#include <Mesh.h>
#include "target.h"
#include "ezcore/board_config.h"
#include "ezcore/ez_wdt.h"
#include "ezcore/ez_leds.h"
#include "ezcore/ez_button.h"
#include "ezcore/ez_power.h"
#include "ezcore/ez_arbiter.h"
#include "ezcore/ez_dfu.h"
#include "ezcore/EzMesh.h"

#ifndef BLE_NAME_PREFIX
  #define BLE_NAME_PREFIX "ezCORE-"
#endif

// Storage backend matching MeshCore Xiao_nrf52
#if defined(QSPIFLASH)
  static DataStore g_store(InternalFS, QSPIFlash, rtc_clock);
#elif defined(EXTRAFS)
  static CustomLFS g_extra_fs(0xD4000, 0x19000, 128);
  static DataStore g_store(InternalFS, g_extra_fs, rtc_clock);
#else
  static DataStore g_store(InternalFS, rtc_clock);
#endif

// Global mesh & ezCORE subsystems
static StdRNG                   g_fast_rng;
static SimpleMeshTables         g_tables;
static EzMesh                   g_mesh(radio_driver, g_fast_rng, rtc_clock, g_tables, g_store);
static EzDualTransportInterface g_arbiter;
static EzButton                 g_button;
static EzLeds                   g_leds;
static EzPower                  g_power;
static bool                     g_dock_charge_only = false;
static bool                     g_radio_ok         = false;

static void shutdown_radios_hook() {
    if (g_radio_ok) {
        board.shutdownPeripherals();
    }
}

static void on_ble_pairing_done() {
    g_leds.set_pattern(LedPattern::PairingOk, millis());
}

static void execute_button_action(uint8_t action_code, uint32_t now) {
    switch (static_cast<ez_proto::ButtonAction>(action_code)) {
        case ez_proto::ButtonAction::None:
            break;

        case ez_proto::ButtonAction::Advert:
            // Manual user action only (never auto-TX on boot!)
            if (g_radio_ok) {
                g_mesh.triggerSelfAdvert(true);
            }
            g_leds.set_pattern(LedPattern::AdvertPulse, now);
            break;

        case ez_proto::ButtonAction::ToggleBle: {
            bool enabled = g_arbiter.toggle_ble();
            g_leds.set_pattern(enabled ? LedPattern::BleToggleOn : LedPattern::BleToggleOff, now);
            break;
        }

        case ez_proto::ButtonAction::Status:
            if (g_power.batt_pct() < EzPower::LOW_BATT_WARN_PCT && !g_power.vbus_present()) {
                g_leds.set_pattern(LedPattern::StatusLowBatt, now);
            } else if (g_arbiter.isConnected()) {
                g_leds.set_pattern(LedPattern::StatusConnected, now);
            } else {
                g_leds.set_pattern(LedPattern::StatusDisconnected, now);
            }
            break;
    }
}

static void update_passive_leds() {
    // Priority: Pairing > Charging/Charged > Critical Battery (<10%) > Unread (disconnected) > Off (rest!)
    if (g_arbiter.is_pairing_active()) {
        g_leds.set_passive_pattern(LedPattern::PairingPulse);
    } else if (g_power.is_charging()) {
        g_leds.set_passive_pattern(LedPattern::ChargingPulse);
    } else if (g_power.is_charged()) {
        g_leds.set_passive_pattern(LedPattern::ChargedSteady);
    } else if (!g_power.vbus_present() && g_power.batt_pct() < EzPower::CRIT_BATT_PCT) {
        g_leds.set_passive_pattern(LedPattern::LowBatteryBlink);
    } else if (g_mesh.hasUnreadBlink() && !g_arbiter.isConnected()) {
        g_leds.set_passive_pattern(LedPattern::UnreadBlink);
    } else {
        g_leds.set_passive_pattern(LedPattern::Off);
    }
}

void setup() {
    // 1. Initialize LEDs dark and button pull-up immediately (no I2C on D6/D7!)
    g_leds.begin();
    g_button.begin();

    // 2. Boot-time rescue DFU: SW1 held > 3 s during boot -> USB UF2 DFU
    if (EzButton::check_boot_dfu_hold(3000)) {
        g_leds.set_pattern(LedPattern::DfuAlternate, millis());
        for (int i = 0; i < 6; ++i) {
            g_leds.update(millis());
            delay(100);
        }
        ez_dfu::enter_dfu(EzDfuMode::UsbUf2);
    }

    // 3. Dock "charge seule" mode:
    //    If tag was intentionally turned off (GPREGRET == 0xA1) and woke due to VBUS
    //    without the button being pressed, keep LoRa & BLE OFF, show charging LED,
    //    return to System OFF as soon as VBUS drops, or boot normally on 1 click.
    if (ez_dfu::woke_from_user_off() && ez_dfu::vbus_present() && !g_button.is_pressed()) {
        g_dock_charge_only = true;
        ez_wdt::begin(30000);
        g_power.begin(true);
        // Put Wio-SX1262 into sleep if present so charge-only stays minimal power
        if (radio_init()) {
            radio_driver.powerOff();
        }
        g_leds.set_passive_pattern(g_power.is_charging() ? LedPattern::ChargingPulse
                                                         : LedPattern::ChargedSteady);
        return;
    }

    // 4. Normal boot: clear user-off flag & start 30 s hardware watchdog
    ez_dfu::clear_gpregret();
    ez_wdt::begin(30000);

    Serial.begin(115200);
    board.begin();
    g_power.begin(false);

    // 5. Filesystems (InternalFS + QSPIFlash/ExtraFS)
    InternalFS.begin();
#if defined(QSPIFLASH)
    QSPIFlash.begin();
#elif defined(EXTRAFS)
    g_extra_fs.begin();
#endif

    // Load persisted ezCORE config (/ez_cfg.bin)
    if (g_power.load_config()) {
        g_leds.set_config(g_power.config().led_cfg);
    }

    // 6. Initialize LoRa Wio-SX1262 (RX only — ENABLE_ADVERT_ON_BOOT=0, NEVER auto-TX!)
    g_radio_ok = radio_init();
    if (g_radio_ok) {
        g_fast_rng.begin(radio_driver.getRngSeed());
    } else {
        g_fast_rng.begin(micros() ^ 0x5A3C1E79UL);
    }

    // 7. Initialize MeshCore companion engine + persistent offline queue
    g_store.begin();
    g_mesh.begin();
    g_mesh.attachEzServices(&g_power, &g_leds, &g_arbiter);
    g_mesh.loadPersistentQueue();

    // 8. Configure BLE PIN (MeshCore standard)
#ifdef BLE_PIN_CODE
    if (g_mesh.getNodePrefs()->ble_pin == 0) {
        g_mesh.setBLEPin(BLE_PIN_CODE);
    } else {
        g_mesh.setBLEPin(g_mesh.getNodePrefs()->ble_pin);
    }
#else
    g_mesh.setBLEPin(0);
#endif

    // 9. Start dual-transport USB > BLE arbiter (NUS + BAS 0x180F + BLEDfu)
    const char* prefix = BLE_NAME_PREFIX;
    char* ble_name = g_mesh.getNodePrefs()->node_name;
    if (g_mesh.getNodePrefs()->ble_name[0]) {
        prefix = "";
        ble_name = g_mesh.getNodePrefs()->ble_name;
    }
    g_arbiter.begin(Serial, prefix, ble_name, g_mesh.getBLEPin(), g_power.config().power_profile);
    g_arbiter.set_pairing_done_callback(on_ble_pairing_done);
    g_arbiter.set_battery_level(g_power.batt_pct());
    g_mesh.startInterface(g_arbiter);

    // 10. Boot OK feedback (400 ms smooth green ramp, then dark at rest)
    g_leds.set_pattern(LedPattern::BootOk, millis());
    board.onBootComplete();
}

void loop() {
    ez_wdt::feed();
    uint32_t now = millis();

    // --- Mode "charge seule" (tag éteint posé sur le dock) ---
    if (g_dock_charge_only) {
        g_power.update(now);
        if (!g_power.vbus_present()) {
            ez_dfu::enter_system_off(nullptr);
        }
        ButtonEvent ev = g_button.poll(now);
        if (ev == ButtonEvent::SingleClick) {
            // 1 click exits charge-only mode -> normal boot
            ez_dfu::clear_gpregret();
            NVIC_SystemReset();
        }
        g_leds.set_passive_pattern(g_power.is_charging() ? LedPattern::ChargingPulse
                                                         : LedPattern::ChargedSteady);
        g_leds.update(now);
        delay(10);
        return;
    }

    // --- Deferred DFU / Power-Off execution (150 ms after RESP_OK) ---
    uint8_t dfu_mode = 0;
    if (g_mesh.hasPendingDfu(dfu_mode, now)) {
        ez_dfu::enter_dfu(static_cast<EzDfuMode>(dfu_mode));
    }
    if (g_mesh.hasPendingPowerOff(now)) {
        ez_dfu::enter_system_off(shutdown_radios_hook);
    }

    // --- Power telemetry & edge push events ---
    g_power.update(now);
    g_arbiter.set_battery_level(g_power.batt_pct());

    uint8_t charge_state = 0;
    if (g_power.take_charge_changed(charge_state)) {
        g_arbiter.send_push_event(ez_proto::PushEventId::ChargeChanged, charge_state);
    }
    uint8_t low_pct = 0;
    if (g_power.take_low_batt_event(low_pct)) {
        g_arbiter.send_push_event(ez_proto::PushEventId::LowBatt, low_pct);
    }

    // --- USB > BLE arbiter & MeshCore engine ---
    g_arbiter.poll(g_power.usb_cdc_ready(), now);
    g_mesh.loop();
    g_arbiter.loop();
    rtc_clock.tick();
    board.loop();

    // --- SW1 button state machine ---
    ButtonEvent ev = g_button.poll(now);
    switch (ev) {
        case ButtonEvent::SingleClick:
            g_mesh.acknowledgeUnread();
            execute_button_action(static_cast<uint8_t>(ez_proto::ButtonAction::Status), now);
            g_arbiter.send_push_event(ez_proto::PushEventId::ButtonPressed, 1);
            break;

        case ButtonEvent::DoubleClick:
            execute_button_action(g_power.config().double_click_action, now);
            g_arbiter.send_push_event(ez_proto::PushEventId::ButtonPressed, 2);
            break;

        case ButtonEvent::TripleClick:
            execute_button_action(g_power.config().triple_click_action, now);
            g_arbiter.send_push_event(ez_proto::PushEventId::ButtonPressed, 3);
            break;

        case ButtonEvent::HoldPairing:
            g_arbiter.enter_pairing_60s(now);
            g_leds.set_pattern(LedPattern::PairingPulse, now);
            g_arbiter.send_push_event(ez_proto::PushEventId::ButtonPressed, 4);
            break;

        case ButtonEvent::HoldPowerOffPreview:
            g_leds.set_pattern(LedPattern::PowerOffPreview, now);
            break;

        case ButtonEvent::HoldPowerOff:
            g_leds.set_pattern(LedPattern::PowerOffFade, now);
            for (uint32_t t0 = millis(); (uint32_t)(millis() - t0) < 520u; ) {
                ez_wdt::feed();
                g_leds.update(millis());
                delay(10);
            }
            ez_dfu::enter_system_off(shutdown_radios_hook);
            break;

        case ButtonEvent::HoldDfu:
            g_leds.set_pattern(LedPattern::DfuAlternate, now);
            for (uint32_t t0 = millis(); (uint32_t)(millis() - t0) < 500u; ) {
                ez_wdt::feed();
                g_leds.update(millis());
                delay(20);
            }
            ez_dfu::enter_dfu(EzDfuMode::UsbUf2);
            break;

        case ButtonEvent::StuckDetected:
            // Cancel any pending power-off preview LED cleanly
            g_leds.set_pattern(LedPattern::Off, now);
            break;

        case ButtonEvent::None:
            break;
    }

    // --- Smooth PWM LEDs (OFF at rest) ---
    update_passive_leds();
    g_leds.update(now);

    // --- Low-power wait ---
    // Keep USB CDC sessions ultra-responsive (< 5 ms) via FreeRTOS yield;
    // on battery idle, let FreeRTOS tickless idle / WFE save power without blocking USB.
    if (g_power.usb_cdc_ready() || g_mesh.hasPendingWork() ||
        g_leds.active_pattern() != LedPattern::Off || g_button.is_pressed()) {
        delay(2);
    } else {
        delay(10);
    }
}
