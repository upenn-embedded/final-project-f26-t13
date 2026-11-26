#pragma once
#include "nmea_rmc.h"
#include "wire_protocol.h"

struct GpsReceived {
    GpsFix fix;
    uint32_t arrival = 0;
    bool haveFix = false;
    bool fresh(uint32_t now) const {
        return haveFix && (uint32_t)(now - arrival) < PAW_GPS_TIMEOUT_MS;
    }
    paw_gps returnFrame(uint32_t now) const {
        paw_gps result = {};
        if (fresh(now)) {
            result.valid = 1;
            result.age_ms = (uint16_t)(now - arrival);
            result.latitude_e6 = fix.latitude_e6;
            result.longitude_e6 = fix.longitude_e6;
        }
        return result;
    }
};

class GpsReceiver {
    RmcParser parser;
    GpsReceived latest;
public:
    bool feed(char byte, uint32_t now) {
        GpsFix fix;
        if (!parser.feed(byte, fix)) return false;
        // As in GPS-only, repeated UTC must not become a new observation.
        if (latest.haveFix && !strcmp(latest.fix.utc, fix.utc)) return false;
        latest.fix = fix;
        latest.arrival = now;
        latest.haveFix = true;
        return true;
    }
    const GpsReceived &snapshot() const { return latest; }
};
