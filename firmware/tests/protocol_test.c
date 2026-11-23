#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "../esp32/paw_bridge/wire_protocol.h"

static void check_return_frames(void) {
    uint8_t frame[PAW_FRAME_SIZE];
    paw_steps steps = {70, 95, 475, 12}, decoded_steps;
    paw_encode_steps(frame, &steps);
    assert(paw_frame_type(frame) == PAW_STEPS_FRAME);
    paw_unpack_steps(frame, &decoded_steps);
    assert(decoded_steps.today == 70 && decoded_steps.week == 95 &&
           decoded_steps.lifetime == 475 && decoded_steps.boot == 12);

    paw_command command = {{0xab, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 0xcc},
                           PAW_SET_THRESHOLDS, 31, -123, 68, 176};
    paw_command decoded_command;
    paw_encode_command(frame, &command);
    assert(paw_frame_type(frame) == PAW_COMMAND_FRAME);
    paw_unpack_command(frame, &decoded_command);
    assert(memcmp(decoded_command.id, command.id, PAW_COMMAND_ID_SIZE) == 0);
    assert(decoded_command.type == PAW_SET_THRESHOLDS && decoded_command.flags == 31);
    assert(decoded_command.high_centi_c == -123 && decoded_command.low_bpm == 68 &&
           decoded_command.high_bpm == 176);

    paw_ack ack = {{0}, PAW_ACK_APPLIED}, decoded_ack;
    memcpy(ack.id, decoded_command.id, PAW_COMMAND_ID_SIZE);
    paw_encode_ack(frame, &ack);
    assert(paw_frame_type(frame) == PAW_ACK_FRAME);
    paw_unpack_ack(frame, &decoded_ack);
    assert(decoded_ack.result == PAW_ACK_APPLIED && !memcmp(decoded_ack.id, command.id, PAW_COMMAND_ID_SIZE));
    frame[21] ^= 1U;
    assert(paw_frame_type(frame) < 0);
}

int main(void) {
    check_return_frames();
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
