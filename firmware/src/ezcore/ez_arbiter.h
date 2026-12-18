#pragma once

#include <helpers/BaseSerialInterface.h>
#include <helpers/ArduinoSerialInterface.h>
#include <bluefruit.h>
#include "ez_proto.h"
#include "ez_power.h"

#ifndef BLE_TX_POWER
  #define BLE_TX_POWER 4
#endif

// Dual-transport arbiter combining USB CDC (< / > framed) and BLE NUS (+ BAS 0x180F + BLEDfu).
// Enforces USB > BLE priority whenever USB CDC is active, sends EZ_PUSH_EVENT(UsbAttached/UsbDetached)
// over BLE during transitions, and dynamically negotiates BLE 5 connection parameters.
class EzDualTransportInterface : public BaseSerialInterface {
public:
    using PairingDoneCallback = void (*)();

    EzDualTransportInterface();

    // Initialize both USB CDC and BLE NUS + BAS + BLEDfu.
    void begin(Stream& usb_stream, const char* ble_prefix, char* ble_name,
               uint32_t pin_code, ez_proto::PowerProfile initial_profile);

    // Must be called every loop iteration with current USB CDC readiness & timestamp.
    void poll(bool usb_cdc_ready, uint32_t now_ms);

    // BaseSerialInterface overrides (routed to active transport: USB > BLE)
    void enable() override;
    void disable() override;
    bool isEnabled() const override { return enabled_; }
    bool isConnected() const override;
    void loop() override;
    bool isWriteBusy() const override;
    size_t writeFrame(const uint8_t src[], size_t len) override;
    size_t checkRecvFrame(uint8_t dest[]) override;

    // Transport status
    uint8_t active_transport() const; // 0=none, 1=ble, 2=usb
    uint8_t ble_state() const;        // 0=off, 1=connected, 2=advertising, 3=pairing
    bool is_usb_active() const { return usb_active_; }
    bool is_ble_connected() const;
    bool is_ble_enabled() const { return ble_enabled_; }
    bool is_pairing_active() const { return pairing_active_; }

    // BLE & power profile controls
    void set_power_profile(ez_proto::PowerProfile profile);
    void note_activity(uint32_t now_ms); // Wakes BalancedWatch into 15-30 ms burst for 10 s
    void set_battery_level(uint8_t pct); // Updates BLE Battery Service (0x180F)
    void enter_pairing_60s(uint32_t now_ms);
    void disconnect_ble();
    void clear_bonds();
    bool toggle_ble(); // Returns true if BLE is now enabled, false if disabled

    // Send an ezCORE push event [0xEF, ev, arg] to the active transport (or directly to BLE)
    void send_push_event(ez_proto::PushEventId ev, uint8_t arg);
    void send_push_event_ble(ez_proto::PushEventId ev, uint8_t arg);

    void set_pairing_done_callback(PairingDoneCallback cb) { pairing_done_cb_ = cb; }

private:
    struct BleFrame {
        uint8_t len;
        uint8_t buf[MAX_FRAME_SIZE];
    };
    static constexpr uint8_t BLE_QUEUE_SIZE = 12;

    void ble_clear_buffers();
    void ble_shift_send();
    void ble_shift_recv();
    bool ble_is_valid_conn(uint16_t handle, bool require_unsecured = false) const;
    bool ble_is_advertising() const;
    size_t ble_enqueue_tx(const uint8_t* src, size_t len);
    void ble_pump_tx(uint32_t now_ms);
    void ble_apply_conn_params(bool active_burst);
    void ble_configure_advertising(bool pairing_window);

    static void on_ble_connect(uint16_t conn_handle);
    static void on_ble_disconnect(uint16_t conn_handle, uint8_t reason);
    static void on_ble_secured(uint16_t conn_handle);
    static bool on_ble_passkey(uint16_t conn_handle, uint8_t const passkey[6], bool match_request);
    static void on_ble_pair_complete(uint16_t conn_handle, uint8_t auth_status);
    static void on_ble_event(ble_evt_t* evt);
    static void on_ble_uart_rx(uint16_t conn_handle);

    ArduinoSerialInterface usb_iface_;
    BLEDfu  ble_dfu_;
    BLEBas  ble_bas_;
    BLEUart ble_uart_;

    bool enabled_           = false;
    bool usb_active_        = false;
    bool ble_enabled_       = false;
    bool ble_connected_     = false;
    bool ble_uses_mitm_     = false;
    bool pairing_active_    = false;
    uint16_t conn_handle_   = BLE_CONN_HANDLE_INVALID;

    ez_proto::PowerProfile profile_ = ez_proto::PowerProfile::BalancedWatch;
    bool     conn_in_burst_         = true;
    uint32_t last_activity_ms_      = 0;
    uint32_t pairing_end_ms_        = 0;
    uint32_t last_health_check_ms_  = 0;
    uint32_t last_tx_retry_ms_      = 0;
    uint32_t last_param_update_ms_  = 0;
    uint8_t  last_bas_pct_          = 255;

    uint8_t  tx_len_ = 0;
    BleFrame tx_q_[BLE_QUEUE_SIZE];
    uint8_t  rx_len_ = 0;
    BleFrame rx_q_[BLE_QUEUE_SIZE];

    PairingDoneCallback pairing_done_cb_ = nullptr;
};
