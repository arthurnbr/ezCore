#pragma once

#include <stddef.h>
#include <stdint.h>

// Persistent offline message ring buffer (RAM + LittleFS /ez_queue.bin).
// Core ring buffer and binary serializer are 100% portable C++ for [env:native] testing.
class EzQueue {
public:
    static constexpr uint16_t CAPACITY       = 64;
    static constexpr uint16_t MAX_FRAME_LEN  = 176;
    static constexpr uint32_t FILE_MAGIC     = 0x31515A45u; // "EZQ1" LE
    static constexpr uint8_t  FILE_VERSION   = 1;

    struct Frame {
        uint8_t len;
        uint8_t data[MAX_FRAME_LEN];
    };

    EzQueue() { clear(); }

    void clear();

    // Push frame at tail. If full, overwrites oldest frame (preferring oldest channel msg if found,
    // otherwise oldest entry) so newest messages are never silently lost.
    bool push(const uint8_t* frame, size_t len);

    // Pop oldest frame from head into dest (must be >= MAX_FRAME_LEN).
    // Returns frame length or 0 if empty.
    size_t pop(uint8_t* dest, size_t dest_cap);

    // Peek frame at logical index 0..count()-1 without removing.
    const Frame* peek(uint16_t logical_idx) const;

    uint16_t count() const { return count_; }
    bool empty() const { return count_ == 0; }
    bool full() const { return count_ >= CAPACITY; }

    // Pure portable binary serialization (header + CRC32 + packed frames) for flash persistence
    size_t serialized_size() const;
    size_t serialize(uint8_t* out, size_t out_cap) const;
    bool deserialize(const uint8_t* src, size_t src_len);

    // LittleFS persistence on nRF52840 (/ez_queue.bin)
    bool load_from_flash(const char* path = "/ez_queue.bin");
    bool save_to_flash(const char* path = "/ez_queue.bin") const;

    static uint32_t crc32(const uint8_t* data, size_t len);

private:
    static bool is_channel_frame(const Frame& f);

    uint16_t head_  = 0;
    uint16_t count_ = 0;
    Frame    slots_[CAPACITY];
};
