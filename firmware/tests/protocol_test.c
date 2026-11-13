#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "../esp32/paw_bridge/wire_protocol.h"

int main(void) {
    assert(paw_crc((const uint8_t *)"123456789", 9) == 0x29b1);
    paw_sample original = {0x12345678, 50, 1000, 50, {-32768,-1,0,1,12345,32767}};
    uint8_t frame[PAW_FRAME_SIZE]; paw_encode(frame, &original);
    paw_sample decoded;
    assert(paw_decode(frame, &decoded));
    assert(decoded.boot == original.boot && decoded.seq == 50 && decoded.time_ms == 1000);
    assert(decoded.rate_hz == 50);
    for (unsigned i = 0; i < 6; ++i) assert(decoded.raw[i] == original.raw[i]);
    for (unsigned bit = 0; bit < PAW_FRAME_SIZE * 8; ++bit) {
        frame[bit / 8] ^= 1U << (bit % 8);
        assert(!paw_decode(frame, &decoded));
        frame[bit / 8] ^= 1U << (bit % 8);
    }
    /* Noise + truncated frame + damaged frame + complete frame. */
    paw_parser parser = {{0}, 0};
    for (unsigned i = 0; i < 23; ++i) assert(paw_feed(&parser, (uint8_t)i, &decoded) == 0);
    for (unsigned i = 0; i < 9; ++i) assert(paw_feed(&parser, frame[i], &decoded) <= 0);
    for (unsigned i = 0; i < PAW_FRAME_SIZE; ++i)
        assert(paw_feed(&parser, frame[i] ^ (i == 17 ? 1 : 0), &decoded) <= 0);
    for (unsigned i = 0; i < PAW_FRAME_SIZE; ++i) {
        int result = paw_feed(&parser, frame[i], &decoded);
        assert(i == PAW_FRAME_SIZE - 1 ? result == 1 : result <= 0);
    }
    /* Missing every possible byte still allows recovery on the next frame. */
    for (unsigned missing = 0; missing < PAW_FRAME_SIZE; ++missing) {
        memset(&parser, 0, sizeof parser);
        for (unsigned i = 0; i < PAW_FRAME_SIZE; ++i)
            if (i != missing) assert(paw_feed(&parser, frame[i], &decoded) <= 0);
        for (unsigned i = 0; i < PAW_FRAME_SIZE; ++i) {
            int result = paw_feed(&parser, frame[i], &decoded);
            assert(i == PAW_FRAME_SIZE - 1 ? result == 1 : result <= 0);
        }
    }
    for (unsigned i = 0; i < PAW_FRAME_SIZE; ++i) printf("%02x", frame[i]);
    puts("");
}
