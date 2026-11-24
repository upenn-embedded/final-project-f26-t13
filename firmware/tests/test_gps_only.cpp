#include "../esp32/gps_only/gps_payload.h"
#include <assert.h>
#include <string>
#include <iostream>

static std::string sentence(const std::string &body) {
    unsigned char sum = 0;
    for (char c : body) sum ^= c;
    char checksum[8]; snprintf(checksum, sizeof checksum, "*%02X\r\n", sum);
    return "$" + body + checksum;
}
static bool feed(RmcParser &parser, const std::string &line, GpsFix &fix) {
    bool accepted = false;
    for (char c : line) accepted |= parser.feed(c, fix);
    return accepted;
}
int main() {
    RmcParser parser;
    GpsFix fix;
    const std::string valid = "GNRMC,180001.25,A,3957.1234,N,07511.5678,W,0.0,0.0,241126,,,A";
    assert(feed(parser, sentence(valid), fix));
    assert(fix.latitude_e6 == 39952057 && fix.longitude_e6 == -75192797);
    assert(!strcmp(fix.utc, "2026-11-24T18:00:01.250Z"));
    // Serial noise, checksum damage and overlong input must not turn into coordinates.
    assert(!feed(parser, "noise\n$GNRMC,garbage*00\r\n", fix));
    std::string bad = sentence(valid); bad[10] ^= 1;
    assert(!feed(parser, bad, fix));
    assert(!feed(parser, "$" + std::string(200, 'X') + "\n", fix));
    assert(feed(parser, sentence(valid), fix));
    for (const std::string &body : {
        "GNRMC,180001,V,,,,,,,241126,,,N", // Receiver says no fix.
        "GNRMC,180001,A,3957.1,N,07511.1,W,0,0,241126,,,S", // Simulator.
        "GNRMC,180001,A,3957.1,N,07511.1,W,0,0,241126,,,E", // Dead reckoning.
        "GNRMC,180001,A,9060.0,N,07511.1,W,0,0,241126,,,A", // Out of range.
        "GNRMC,180001,A,3957.1,N,18000.000001,E,0,0,241126,,,A",
        "GNRMC,180001,A,3957.1,X,07511.1,W,0,0,241126,,,A",
        "GNRMC,180001,A,3957.1,N,07511.1,W,0,0,290226,,,A", // Invalid date.
        "GNRMC,246001,A,3957.1,N,07511.1,W,0,0,241126,,,A",
        "GNRMC,180001,A,3957.1,N,07511.1,W,0,0,241326,,,A", // Invalid month.
        "GNRMC,180001,A,3957.1,N,07511.1,W,0,0,241123,,,A", // Before supported year.
        "GPGGA,180001,3957.1,N,07511.1,W,1,8,1,0,M,0,M,,"
    }) assert(!feed(parser, sentence(body), fix));
    assert(feed(parser, sentence("GPRMC,000000.0019,A,0000.0,S,00000.0,E,0,0,290228,,,D"), fix));
    assert(!strcmp(fix.utc, "2028-02-29T00:00:00.001Z"));
    assert(fix.latitude_e6 == 0 && fix.longitude_e6 == 0); // Zero is a possible coordinate.
    assert(feed(parser, sentence("GPRMC,235959,A,9000.0,S,18000.0,W,0,0,311226"), fix));
    assert(fix.latitude_e6 == -90000000 && fix.longitude_e6 == -180000000);
    assert(feed(parser, sentence(valid), fix));
    char payload[1200];
    assert(gpsPayload(payload, sizeof payload, fix, "gps-test", 3, 123456, "null"));
    char tooSmall[10];
    assert(!gpsPayload(tooSmall, sizeof tooSmall, fix, "gps-test", 3, 123456, "-55"));
    std::cout << payload << std::endl;
}
