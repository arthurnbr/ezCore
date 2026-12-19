#pragma once

#include <MyMesh.h>
#include "ez_proto.h"
#include "ez_queue.h"
#include "ez_power.h"
#include "ez_leds.h"
#include "ez_arbiter.h"

// ezCORE Companion Mesh: subclasses upstream MyMesh cleanly to:
//   1. Intercept 0xE0..0xEF vendor opcodes before MyMesh::handleCmdFrame()
//   2. Back MeshCore's offline queue with persistent EzQueue (RAM + LittleFS /ez_queue.bin)
//   3. Trigger immediate BLE notification burst on incoming LoRa messages
//   4. Expose button-triggered Self Advert without auto-TX at boot
class EzMesh : public MyMesh, public ez_proto::CommandHandler {
public:
    EzMesh(mesh::Radio& radio, mesh::RNG& rng, mesh::RTCClock& rtc,
           SimpleMeshTables& tables, DataStore& store);

    void attachEzServices(EzPower* power, EzLeds* leds, EzDualTransportInterface* arbiter);

    // Load persisted offline queue from LittleFS (/ez_queue.bin) on boot
    void loadPersistentQueue();

    // Unread message count & passive indicator acknowledgement
    uint16_t unreadCount() const { return ez_queue_.count(); }
    bool hasUnreadBlink() const { return ez_queue_.count() > 0 && !unread_acked_; }
    void acknowledgeUnread() { unread_acked_ = true; }

    // Manual self-advert (e.g., SW1 double-click); NEVER called automatically at boot!
    bool triggerSelfAdvert(bool flood = true);

    // Deferred action polling (DFU / Power-Off scheduled 150 ms after RESP_OK)
    bool hasPendingDfu(uint8_t& out_mode, uint32_t now_ms) const;
    bool hasPendingPowerOff(uint32_t now_ms) const;

    // MyMesh overrides
    void handleCmdFrame(size_t len) override;

protected:
    void addToOfflineQueue(const uint8_t frame[], int len) override;
    int getFromOfflineQueue(uint8_t frame[]) override;

    // MeshCore RX overrides for peer caps & Rich Messaging (0xEA)
    void onAdvertRecv(mesh::Packet* packet, const mesh::Identity& id, uint32_t timestamp,
                      const uint8_t* app_data, size_t app_data_len) override;
    void onGroupDataRecv(mesh::Packet* packet, uint8_t type, const mesh::GroupChannel& channel,
                         uint8_t* data, size_t len) override;
    void onContactResponse(const ContactInfo& contact, const uint8_t* data, uint8_t len) override;

    // ez_proto::CommandHandler implementation
    ez_proto::Caps get_caps() override;
    ez_proto::Status get_status() override;
    bool set_power_profile(ez_proto::PowerProfile profile) override;
    bool set_led_config(const ez_proto::LedConfig& cfg) override;
    bool set_button_config(const ez_proto::ButtonConfig& cfg) override;
    bool ble_control(ez_proto::BleControlAction action) override;
    bool schedule_dfu(uint8_t mode) override;
    bool schedule_power_off() override;
    size_t get_peer_caps_response(uint8_t* out, size_t out_cap) override;
    uint8_t send_rich_channel(uint8_t ch_idx, const uint8_t* rich, size_t rich_len) override;
    uint8_t send_rich_direct(const uint8_t peer_prefix[6], const uint8_t* rich, size_t rich_len) override;

private:
    static constexpr uint32_t DEFERRED_ACTION_DELAY_MS = 150;

    mesh::Packet* createEzSelfAdvert();

    EzQueue                   ez_queue_;
    ez_proto::EzPeerCapsTable peer_caps_;
    EzPower*                  power_           = nullptr;
    EzLeds*                   leds_            = nullptr;
    EzDualTransportInterface* arbiter_         = nullptr;
    bool                      unread_acked_    = false;

    bool                      dfu_pending_     = false;
    uint8_t                   dfu_mode_        = 0;
    uint32_t                  dfu_exec_ms_     = 0;

    bool                      pwroff_pending_  = false;
    uint32_t                  pwroff_exec_ms_  = 0;
};
