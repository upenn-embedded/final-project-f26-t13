#include "../esp32/paw_bridge/gps_receiver.h"
extern "C" {
#include "../atmega/gps.h"
}
#include <assert.h>
#include <string>
#include <stdio.h>

static std::string sentence(const std::string &body) {
    unsigned char sum = 0;
    for (char c : body) sum ^= c;
    char checksum[8]; snprintf(checksum, sizeof checksum, "*%02X\r\n", sum);
    return "$" + body + checksum;
}

static bool feed(GpsReceiver &receiver, const std::string &line, uint32_t now) {
    bool accepted = false;
    for (char c : line) accepted |= receiver.feed(c, now);
    return accepted;
}

int main() {
    GpsReceiver receiver;
    gps_init();
    int32_t lat, lon;
    assert(!gps_position(0, &lat, &lon));
    assert(!receiver.snapshot().fresh(0));
    const std::string valid = sentence("GNRMC,180001.25,A,3957.1234,N,07511.5678,W,0,0,241126,,,A");
    assert(feed(receiver, valid, 100));
    assert(receiver.snapshot().fresh(3099));
    assert(!receiver.snapshot().fresh(3100));
    assert(!feed(receiver, valid, 2000)); // Identical UTC cannot prolong a fix.
    assert(!receiver.snapshot().fresh(3100));

    // Actual ESP -> wire -> AVR path, preserving negative longitude and original age.
    paw_gps returned = receiver.snapshot().returnFrame(1100);
    assert(returned.valid == 1 && returned.age_ms == 1000);
    uint8_t frame[PAW_FRAME_SIZE];
    paw_encode_gps(frame, &returned);
    assert(frame[3] == 6 && paw_frame_type(frame) == PAW_GPS_FRAME);
    const uint8_t fixture[] = {1, 0xe8, 3, 0xb9, 0x9e, 0x61, 2, 0x23, 0xa6, 0x84, 0xfb};
    assert(!memcmp(frame + 4, fixture, sizeof fixture));
    paw_parser parser = {};
    for (size_t i = 0; i < sizeof frame; ++i)
        assert(paw_feed_frame(&parser, frame[i]) == (i == sizeof frame - 1 ? PAW_GPS_FRAME : 0));
    paw_gps decoded;
    paw_unpack_gps(parser.bytes, &decoded);
    gps_receive(&decoded, 1110); // Ten milliseconds of UART transit.
    assert(gps_position(1110, &lat, &lon));
    assert(lat == 39952057 && lon == -75192797);
    assert(gps_position(3109, &lat, &lon));
    assert(!gps_position(3110, &lat, &lon));
    for (unsigned bit = 0; bit < PAW_FRAME_SIZE * 8; ++bit) {
        frame[bit / 8] ^= 1U << (bit % 8);
        assert(paw_frame_type(frame) < 0);
        frame[bit / 8] ^= 1U << (bit % 8);
    }

    // A no-fix or simulated sentence cannot replace the real fix or refresh its age.
    for (const std::string &body : {
        "GNRMC,180002,V,,,,,,,241126,,,N",
        "GNRMC,180002,A,3957.1,N,07511.1,W,0,0,241126,,,S",
        "GNRMC,180002,A,3957.1,N,07511.1,W,0,0,241126,,,E"
    }) assert(!feed(receiver, sentence(body), 2100));
    std::string damaged = valid;
    damaged[10] ^= 1;
    assert(!feed(receiver, damaged, 2200));
    assert(!receiver.snapshot().returnFrame(3100).valid);
    returned = receiver.snapshot().returnFrame(3100);
    gps_receive(&returned, 3100);
    assert(!gps_position(3100, &lat, &lon));

    // Bad return data is invalidated instead of displaying impossible coordinates.
    returned = {1, 0, 90000001, 0};
    gps_receive(&returned, 4000);
    assert(!gps_position(4000, &lat, &lon));
    returned = {1, 3000, 0, 0};
    gps_receive(&returned, 4000);
    assert(!gps_position(4000, &lat, &lon));
    returned = {1, 0, 0, 0};
    gps_receive(&returned, UINT32_MAX - 500U);
    assert(gps_position(1000, &lat, &lon)); // Millisecond counter wrap.
    assert(!gps_position(2499, &lat, &lon));
    GpsReceiver wrapped;
    assert(feed(wrapped, valid, UINT32_MAX - 500U));
    assert(wrapped.snapshot().fresh(1000));
    assert(!wrapped.snapshot().fresh(2499));
    gps_receive(&returned, 5000);
    gps_poll(8000);
    assert(!gps_position(8000, &lat, &lon));
    puts("PASS: GPS parser, freshness, return frame CRC/coordinates, AVR cache and timer wrap");
}
