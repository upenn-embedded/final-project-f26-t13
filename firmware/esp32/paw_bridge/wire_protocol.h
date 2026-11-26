#ifndef PAW_WIRE_PROTOCOL_H
#define PAW_WIRE_PROTOCOL_H
#include <stdint.h>
#include <stddef.h>
#include <string.h>

/* Explicit little-endian encoding; never transmit a compiler-padded struct. */
#define PAW_FRAME_SIZE 32
#define PAW_UART_BAUD 38400UL
typedef struct {
    uint32_t boot, seq, time_ms;
    uint16_t rate_hz;
    int16_t raw[6]; /* ax, ay, az, gx, gy, gz */
} paw_sample;

enum {
    PAW_IMU_FRAME = 1, PAW_STATUS_FRAME = 2, PAW_STEPS_FRAME = 3,
    PAW_COMMAND_FRAME = 4, PAW_ACK_FRAME = 5, PAW_GPS_FRAME = 6
};
enum {
    PAW_TEMP_VALID = 1, PAW_BPM_VALID = 2, PAW_GPS_VALID = 4,
    PAW_TEMP_ALARM = 8, PAW_LOW_BPM_ALARM = 16, PAW_HIGH_BPM_ALARM = 32
};
enum { PAW_COMMAND_ID_SIZE = 16 };
enum { PAW_TEST_BUZZER = 1, PAW_SET_THRESHOLDS = 2 };
enum { PAW_ACK_APPLIED = 1, PAW_ACK_REJECTED = 2 };
enum {
    PAW_HAS_ENABLED = 1, PAW_THRESHOLDS_ENABLED = 2, PAW_HAS_TEMP_LIMIT = 4,
    PAW_HAS_LOW_LIMIT = 8, PAW_HAS_HIGH_LIMIT = 16
};
typedef struct {
    uint32_t today, week, lifetime, boot;
} paw_steps;
typedef struct {
    uint8_t id[PAW_COMMAND_ID_SIZE];
    uint8_t type, flags;
    int16_t high_centi_c;
    uint16_t low_bpm, high_bpm;
} paw_command;
typedef struct {
    uint8_t id[PAW_COMMAND_ID_SIZE];
    uint8_t result;
} paw_ack;
/* ESP -> ATmega display cache, independent of Wi-Fi/cloud availability. */
#define PAW_GPS_TIMEOUT_MS 3000UL
typedef struct {
    uint8_t valid;
    uint16_t age_ms;
    int32_t latitude_e6, longitude_e6;
} paw_gps;
typedef struct {
    uint32_t boot, seq, time_ms; /* same 20 ms slot numbering as the IMU */
    uint16_t valid;
    int16_t centi_c;
    uint16_t bpm;
    int32_t latitude_e6, longitude_e6;
} paw_status;

static inline uint16_t paw_get16(const uint8_t *p) {
    return (uint16_t)p[0] | ((uint16_t)p[1] << 8);
}
static inline uint32_t paw_get32(const uint8_t *p) {
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) |
           ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}
static inline void paw_put16(uint8_t *p, uint16_t v) {
    p[0] = (uint8_t)v; p[1] = (uint8_t)(v >> 8);
}
static inline void paw_put32(uint8_t *p, uint32_t v) {
    for (uint8_t i = 0; i < 4; ++i) p[i] = (uint8_t)(v >> (8 * i));
}
/* CRC-16/CCITT-FALSE: poly 0x1021, init 0xffff, no reflection/xorout. */
static inline uint16_t paw_crc(const uint8_t *p, size_t n) {
    uint16_t crc = 0xffff;
    while (n--) {
        crc ^= (uint16_t)*p++ << 8;
        for (uint8_t i = 0; i < 8; ++i)
            crc = (uint16_t)((crc & 0x8000) ? (crc << 1) ^ 0x1021 : crc << 1);
    }
    return crc;
}
static inline int paw_frame_type(const uint8_t *p) {
    if (p[0] != 0xa5 || p[1] != 0x5a || p[2] != 1 ||
        paw_get16(p + 30) != paw_crc(p, 30)) return -1;
    return p[3] >= PAW_IMU_FRAME && p[3] <= PAW_GPS_FRAME ? p[3] : -1;
}
static inline int16_t paw_get_i16(const uint8_t *p) {
    uint16_t v = paw_get16(p);
    return v <= INT16_MAX ? (int16_t)v : (int16_t)((int32_t)v - 65536);
}
static inline int32_t paw_get_i32(const uint8_t *p) {
    uint32_t v = paw_get32(p);
    return v <= INT32_MAX ? (int32_t)v : -1 - (int32_t)(UINT32_MAX - v);
}
static inline void paw_encode(uint8_t *p, const paw_sample *s) {
    p[0] = 0xa5; p[1] = 0x5a; p[2] = 1; p[3] = PAW_IMU_FRAME;
    paw_put32(p + 4, s->boot); paw_put32(p + 8, s->seq);
    paw_put32(p + 12, s->time_ms); paw_put16(p + 16, s->rate_hz);
    for (uint8_t i = 0; i < 6; ++i) paw_put16(p + 18 + 2*i, (uint16_t)s->raw[i]);
    paw_put16(p + 30, paw_crc(p, 30));
}
static inline void paw_unpack_sample(const uint8_t *p, paw_sample *s) {
    s->boot = paw_get32(p + 4); s->seq = paw_get32(p + 8);
    s->time_ms = paw_get32(p + 12); s->rate_hz = paw_get16(p + 16);
    for (uint8_t i = 0; i < 6; ++i) s->raw[i] = paw_get_i16(p + 18 + 2*i);
}
static inline int paw_decode(const uint8_t *p, paw_sample *s) {
    if (paw_frame_type(p) != PAW_IMU_FRAME) return 0;
    paw_unpack_sample(p, s);
    return 1;
}

static inline void paw_encode_status(uint8_t *p, const paw_status *s) {
    p[0] = 0xa5; p[1] = 0x5a; p[2] = 1; p[3] = PAW_STATUS_FRAME;
    paw_put32(p + 4, s->boot); paw_put32(p + 8, s->seq);
    paw_put32(p + 12, s->time_ms); paw_put16(p + 16, s->valid);
    paw_put16(p + 18, (uint16_t)s->centi_c);
    paw_put16(p + 20, s->bpm);
    paw_put32(p + 22, (uint32_t)s->latitude_e6);
    paw_put32(p + 26, (uint32_t)s->longitude_e6);
    paw_put16(p + 30, paw_crc(p, 30));
}
static inline void paw_unpack_status(const uint8_t *p, paw_status *s) {
    s->boot = paw_get32(p + 4); s->seq = paw_get32(p + 8);
    s->time_ms = paw_get32(p + 12); s->valid = paw_get16(p + 16);
    s->centi_c = paw_get_i16(p + 18);
    s->bpm = paw_get16(p + 20);
    s->latitude_e6 = paw_get_i32(p + 22);
    s->longitude_e6 = paw_get_i32(p + 26);
}

static inline void paw_start_frame(uint8_t *p, uint8_t type) {
    memset(p, 0, PAW_FRAME_SIZE);
    p[0] = 0xa5; p[1] = 0x5a; p[2] = 1; p[3] = type;
}

static inline void paw_encode_steps(uint8_t *p, const paw_steps *steps) {
    paw_start_frame(p, PAW_STEPS_FRAME);
    paw_put32(p + 4, steps->today); paw_put32(p + 8, steps->week);
    paw_put32(p + 12, steps->lifetime); paw_put32(p + 16, steps->boot);
    paw_put16(p + 30, paw_crc(p, 30));
}

static inline void paw_unpack_steps(const uint8_t *p, paw_steps *steps) {
    steps->today = paw_get32(p + 4); steps->week = paw_get32(p + 8);
    steps->lifetime = paw_get32(p + 12); steps->boot = paw_get32(p + 16);
}

static inline void paw_encode_command(uint8_t *p, const paw_command *command) {
    paw_start_frame(p, PAW_COMMAND_FRAME);
    memcpy(p + 4, command->id, PAW_COMMAND_ID_SIZE);
    p[20] = command->type; p[21] = command->flags;
    paw_put16(p + 22, (uint16_t)command->high_centi_c);
    paw_put16(p + 24, command->low_bpm); paw_put16(p + 26, command->high_bpm);
    paw_put16(p + 30, paw_crc(p, 30));
}

static inline void paw_unpack_command(const uint8_t *p, paw_command *command) {
    memcpy(command->id, p + 4, PAW_COMMAND_ID_SIZE);
    command->type = p[20]; command->flags = p[21];
    command->high_centi_c = paw_get_i16(p + 22);
    command->low_bpm = paw_get16(p + 24); command->high_bpm = paw_get16(p + 26);
}

static inline void paw_encode_ack(uint8_t *p, const paw_ack *ack) {
    paw_start_frame(p, PAW_ACK_FRAME);
    memcpy(p + 4, ack->id, PAW_COMMAND_ID_SIZE);
    p[20] = ack->result;
    paw_put16(p + 30, paw_crc(p, 30));
}

static inline void paw_unpack_ack(const uint8_t *p, paw_ack *ack) {
    memcpy(ack->id, p + 4, PAW_COMMAND_ID_SIZE);
    ack->result = p[20];
}

static inline void paw_encode_gps(uint8_t *p, const paw_gps *gps) {
    paw_start_frame(p, PAW_GPS_FRAME);
    p[4] = gps->valid;
    paw_put16(p + 5, gps->age_ms);
    paw_put32(p + 7, (uint32_t)gps->latitude_e6);
    paw_put32(p + 11, (uint32_t)gps->longitude_e6);
    paw_put16(p + 30, paw_crc(p, 30));
}

static inline void paw_unpack_gps(const uint8_t *p, paw_gps *gps) {
    gps->valid = p[4];
    gps->age_ms = paw_get16(p + 5);
    gps->latitude_e6 = paw_get_i32(p + 7);
    gps->longitude_e6 = paw_get_i32(p + 11);
}

typedef struct { uint8_t bytes[PAW_FRAME_SIZE]; uint8_t used; } paw_parser;
/* Sliding window recovers after noise, truncated frames or one dropped byte.
 * Returns frame type, -1 = bad candidate, 0 = still searching.
 * On success, the frame is in parser->bytes until the next byte.
 */
static inline int paw_feed_frame(paw_parser *parser, uint8_t byte) {
    if (parser->used == PAW_FRAME_SIZE) {
        for (uint8_t i = 1; i < PAW_FRAME_SIZE; ++i)
            parser->bytes[i - 1] = parser->bytes[i];
        --parser->used;
    }
    parser->bytes[parser->used++] = byte;
    if (parser->used != PAW_FRAME_SIZE || parser->bytes[0] != 0xa5 || parser->bytes[1] != 0x5a)
        return 0;
    int type = paw_frame_type(parser->bytes);
    if (type > 0) parser->used = 0;
    return type;
}
static inline int paw_feed(paw_parser *parser, uint8_t byte, paw_sample *s) {
    int type = paw_feed_frame(parser, byte);
    if (type == PAW_IMU_FRAME) paw_unpack_sample(parser->bytes, s);
    return type > 0 && type != PAW_IMU_FRAME ? 0 : type;
}
#endif
