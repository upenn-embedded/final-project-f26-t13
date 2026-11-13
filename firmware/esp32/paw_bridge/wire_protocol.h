#ifndef PAW_WIRE_PROTOCOL_H
#define PAW_WIRE_PROTOCOL_H
#include <stdint.h>
#include <stddef.h>

/* Explicit little-endian encoding; never transmit a compiler-padded struct. */
#define PAW_FRAME_SIZE 32
#define PAW_UART_BAUD 38400UL
typedef struct {
    uint32_t boot, seq, time_ms;
    uint16_t rate_hz;
    int16_t raw[6]; /* ax, ay, az, gx, gy, gz */
} paw_sample;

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
static inline void paw_encode(uint8_t *p, const paw_sample *s) {
    p[0] = 0xa5; p[1] = 0x5a; p[2] = 1; p[3] = 1;
    paw_put32(p + 4, s->boot); paw_put32(p + 8, s->seq);
    paw_put32(p + 12, s->time_ms); paw_put16(p + 16, s->rate_hz);
    for (uint8_t i = 0; i < 6; ++i) paw_put16(p + 18 + 2*i, (uint16_t)s->raw[i]);
    paw_put16(p + 30, paw_crc(p, 30));
}
static inline int paw_decode(const uint8_t *p, paw_sample *s) {
    if (p[0] != 0xa5 || p[1] != 0x5a || p[2] != 1 || p[3] != 1 ||
        paw_get16(p + 30) != paw_crc(p, 30)) return 0;
    s->boot = paw_get32(p + 4); s->seq = paw_get32(p + 8);
    s->time_ms = paw_get32(p + 12); s->rate_hz = paw_get16(p + 16);
    for (uint8_t i = 0; i < 6; ++i) {
        uint16_t v = paw_get16(p + 18 + 2*i);
        s->raw[i] = (int16_t)(v <= 32767 ? (int32_t)v : (int32_t)v - 65536);
    }
    return 1;
}

typedef struct { uint8_t bytes[PAW_FRAME_SIZE]; uint8_t used; } paw_parser;
/* Sliding window recovers after noise, truncated frames or one dropped byte.
 * Returns 1 = complete sample, -1 = bad candidate, 0 = still searching.
 */
static inline int paw_feed(paw_parser *parser, uint8_t byte, paw_sample *s) {
    if (parser->used == PAW_FRAME_SIZE) {
        for (uint8_t i = 1; i < PAW_FRAME_SIZE; ++i)
            parser->bytes[i - 1] = parser->bytes[i];
        --parser->used;
    }
    parser->bytes[parser->used++] = byte;
    if (parser->used != PAW_FRAME_SIZE || parser->bytes[0] != 0xa5 || parser->bytes[1] != 0x5a)
        return 0;
    if (!paw_decode(parser->bytes, s)) return -1;
    parser->used = 0;
    return 1;
}
#endif
