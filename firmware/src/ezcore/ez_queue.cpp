#include "ez_queue.h"
#include <string.h>

#if defined(ARDUINO) && (defined(NRF52_PLATFORM) || defined(NRF52840_XXAA))
#include <Adafruit_LittleFS.h>
#include <InternalFileSystem.h>
using namespace Adafruit_LittleFS_Namespace;
#endif

// MeshCore channel response opcodes (for smart eviction when full)
static constexpr uint8_t MC_RESP_CHANNEL_MSG     = 8;
static constexpr uint8_t MC_RESP_CHANNEL_MSG_V3  = 17;
static constexpr uint8_t MC_RESP_CHANNEL_DATA    = 28;

// Serialized header (12 bytes):
// [magic u32 LE][version u8][reserved u8][count u16 LE][payload_crc32 u32 LE]
static constexpr size_t SERIAL_HDR_LEN = 12;

static inline void write_u16_le(uint8_t* p, uint16_t v) {
    p[0] = (uint8_t)(v & 0xFFu);
    p[1] = (uint8_t)((v >> 8) & 0xFFu);
}

static inline uint16_t read_u16_le(const uint8_t* p) {
    return (uint16_t)p[0] | ((uint16_t)p[1] << 8);
}

static inline void write_u32_le(uint8_t* p, uint32_t v) {
    p[0] = (uint8_t)(v & 0xFFu);
    p[1] = (uint8_t)((v >> 8) & 0xFFu);
    p[2] = (uint8_t)((v >> 16) & 0xFFu);
    p[3] = (uint8_t)((v >> 24) & 0xFFu);
}

static inline uint32_t read_u32_le(const uint8_t* p) {
    return (uint32_t)p[0] |
           ((uint32_t)p[1] << 8) |
           ((uint32_t)p[2] << 16) |
           ((uint32_t)p[3] << 24);
}

uint32_t EzQueue::crc32(const uint8_t* data, size_t len) {
    uint32_t crc = 0xFFFFFFFFu;
    for (size_t i = 0; i < len; ++i) {
        crc ^= data[i];
        for (int b = 0; b < 8; ++b) {
            if (crc & 1u) {
                crc = (crc >> 1) ^ 0xEDB88320u;
            } else {
                crc >>= 1;
            }
        }
    }
    return ~crc;
}

void EzQueue::clear() {
    head_  = 0;
    count_ = 0;
}

bool EzQueue::is_channel_frame(const Frame& f) {
    if (f.len == 0) return false;
    uint8_t op = f.data[0];
    return op == MC_RESP_CHANNEL_MSG || op == MC_RESP_CHANNEL_MSG_V3 || op == MC_RESP_CHANNEL_DATA;
}

bool EzQueue::push(const uint8_t* frame, size_t len) {
    if (!frame || len == 0 || len > MAX_FRAME_LEN) return false;

    if (count_ >= CAPACITY) {
        // Prefer evicting oldest channel message to protect direct messages;
        // if none found, evict oldest frame at head_.
        int evict_logical = -1;
        for (uint16_t i = 0; i < count_; ++i) {
            uint16_t idx = (uint16_t)((head_ + i) % CAPACITY);
            if (is_channel_frame(slots_[idx])) {
                evict_logical = (int)i;
                break;
            }
        }

        if (evict_logical <= 0) {
            // Evict oldest (head_)
            head_ = (uint16_t)((head_ + 1u) % CAPACITY);
            count_--;
        } else {
            // Shift elements [evict_logical..count_-2] down by 1
            for (uint16_t i = (uint16_t)evict_logical; i + 1u < count_; ++i) {
                uint16_t dst_idx = (uint16_t)((head_ + i) % CAPACITY);
                uint16_t src_idx = (uint16_t)((head_ + i + 1u) % CAPACITY);
                slots_[dst_idx] = slots_[src_idx];
            }
            count_--;
        }
    }

    uint16_t tail = (uint16_t)((head_ + count_) % CAPACITY);
    slots_[tail].len = (uint8_t)len;
    memcpy(slots_[tail].data, frame, len);
    count_++;
    return true;
}

size_t EzQueue::pop(uint8_t* dest, size_t dest_cap) {
    if (count_ == 0 || !dest) return 0;
    const Frame& f = slots_[head_];
    if (dest_cap < f.len) return 0;
    size_t len = f.len;
    memcpy(dest, f.data, len);
    head_ = (uint16_t)((head_ + 1u) % CAPACITY);
    count_--;
    return len;
}

const EzQueue::Frame* EzQueue::peek(uint16_t logical_idx) const {
    if (logical_idx >= count_) return nullptr;
    uint16_t idx = (uint16_t)((head_ + logical_idx) % CAPACITY);
    return &slots_[idx];
}

size_t EzQueue::serialized_size() const {
    size_t total = SERIAL_HDR_LEN;
    for (uint16_t i = 0; i < count_; ++i) {
        const Frame* f = peek(i);
        total += 1u + (size_t)f->len;
    }
    return total;
}

size_t EzQueue::serialize(uint8_t* out, size_t out_cap) const {
    size_t needed = serialized_size();
    if (!out || out_cap < needed) return 0;

    size_t pos = SERIAL_HDR_LEN;
    for (uint16_t i = 0; i < count_; ++i) {
        const Frame* f = peek(i);
        out[pos++] = f->len;
        memcpy(&out[pos], f->data, f->len);
        pos += f->len;
    }

    uint32_t payload_crc = crc32(&out[SERIAL_HDR_LEN], pos - SERIAL_HDR_LEN);
    write_u32_le(&out[0], FILE_MAGIC);
    out[4] = FILE_VERSION;
    out[5] = 0;
    write_u16_le(&out[6], count_);
    write_u32_le(&out[8], payload_crc);
    return pos;
}

bool EzQueue::deserialize(const uint8_t* src, size_t src_len) {
    if (!src || src_len < SERIAL_HDR_LEN) return false;
    if (read_u32_le(&src[0]) != FILE_MAGIC) return false;
    if (src[4] != FILE_VERSION) return false;

    uint16_t n = read_u16_le(&src[6]);
    if (n > CAPACITY) return false;

    uint32_t expected_crc = read_u32_le(&src[8]);
    uint32_t actual_crc = crc32(&src[SERIAL_HDR_LEN], src_len - SERIAL_HDR_LEN);
    if (expected_crc != actual_crc) return false;

    // Validate all frame lengths before mutating state
    size_t pos = SERIAL_HDR_LEN;
    for (uint16_t i = 0; i < n; ++i) {
        if (pos >= src_len) return false;
        uint8_t flen = src[pos++];
        if (flen == 0 || flen > MAX_FRAME_LEN || pos + flen > src_len) return false;
        pos += flen;
    }
    if (pos != src_len) return false;

    clear();
    pos = SERIAL_HDR_LEN;
    for (uint16_t i = 0; i < n; ++i) {
        uint8_t flen = src[pos++];
        push(&src[pos], flen);
        pos += flen;
    }
    return true;
}

bool EzQueue::load_from_flash(const char* path) {
#if defined(ARDUINO) && (defined(NRF52_PLATFORM) || defined(NRF52840_XXAA))
    if (!InternalFS.exists(path)) {
        clear();
        return true;
    }
    File f = InternalFS.open(path, FILE_O_READ);
    if (!f) return false;

    uint8_t hdr[SERIAL_HDR_LEN];
    if (f.read(hdr, SERIAL_HDR_LEN) != SERIAL_HDR_LEN) {
        f.close();
        return false;
    }
    if (read_u32_le(&hdr[0]) != FILE_MAGIC || hdr[4] != FILE_VERSION) {
        f.close();
        return false;
    }
    uint16_t n = read_u16_le(&hdr[6]);
    uint32_t expected_crc = read_u32_le(&hdr[8]);
    if (n > CAPACITY) {
        f.close();
        return false;
    }

    // Stream frames from LittleFS without allocating a huge RAM buffer
    clear();
    uint32_t crc = 0xFFFFFFFFu;
    auto crc_feed = [&crc](const uint8_t* p, size_t len) {
        for (size_t i = 0; i < len; ++i) {
            crc ^= p[i];
            for (int b = 0; b < 8; ++b) {
                crc = (crc & 1u) ? ((crc >> 1) ^ 0xEDB88320u) : (crc >> 1);
            }
        }
    };

    uint8_t tmp[MAX_FRAME_LEN];
    for (uint16_t i = 0; i < n; ++i) {
        uint8_t flen = 0;
        if (f.read(&flen, 1) != 1 || flen == 0 || flen > MAX_FRAME_LEN) {
            f.close();
            clear();
            return false;
        }
        if ((size_t)f.read(tmp, flen) != flen) {
            f.close();
            clear();
            return false;
        }
        crc_feed(&flen, 1);
        crc_feed(tmp, flen);
        push(tmp, flen);
    }
    f.close();

    if ((~crc) != expected_crc) {
        clear();
        return false;
    }
    return true;
#else
    (void)path;
    return false;
#endif
}

bool EzQueue::save_to_flash(const char* path) const {
#if defined(ARDUINO) && (defined(NRF52_PLATFORM) || defined(NRF52840_XXAA))
    // Compute payload CRC incrementally (no temporary buffer needed!)
    uint32_t crc = 0xFFFFFFFFu;
    auto crc_feed = [&crc](const uint8_t* p, size_t len) {
        for (size_t i = 0; i < len; ++i) {
            crc ^= p[i];
            for (int b = 0; b < 8; ++b) {
                crc = (crc & 1u) ? ((crc >> 1) ^ 0xEDB88320u) : (crc >> 1);
            }
        }
    };
    for (uint16_t i = 0; i < count_; ++i) {
        const Frame* fr = peek(i);
        crc_feed(&fr->len, 1);
        crc_feed(fr->data, fr->len);
    }
    uint32_t final_crc = ~crc;

    // Write to temporary file then rename for power-loss safety
    const char* tmp_path = "/ez_queue.tmp";
    InternalFS.remove(tmp_path);
    File f = InternalFS.open(tmp_path, FILE_O_WRITE);
    if (!f) return false;

    uint8_t hdr[SERIAL_HDR_LEN];
    write_u32_le(&hdr[0], FILE_MAGIC);
    hdr[4] = FILE_VERSION;
    hdr[5] = 0;
    write_u16_le(&hdr[6], count_);
    write_u32_le(&hdr[8], final_crc);

    bool ok = (f.write(hdr, SERIAL_HDR_LEN) == SERIAL_HDR_LEN);
    for (uint16_t i = 0; ok && i < count_; ++i) {
        const Frame* fr = peek(i);
        ok = (f.write(&fr->len, 1) == 1) && (f.write(fr->data, fr->len) == fr->len);
    }
    f.close();

    if (!ok) {
        InternalFS.remove(tmp_path);
        return false;
    }

    InternalFS.remove(path);
    return InternalFS.rename(tmp_path, path);
#else
    (void)path;
    return false;
#endif
}
