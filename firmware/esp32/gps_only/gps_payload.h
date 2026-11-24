#pragma once
#include "nmea_rmc.h"

// Immutable capture body. Upload retries must reuse these exact bytes.
inline size_t gpsPayload(char *out, size_t capacity, const GpsFix &fix,
                         const char *boot, uint32_t seq, uint64_t uptime, const char *rssi) {
    int n = snprintf(out, capacity,
        "{\"schema_version\":1,\"device_id\":\"paw-collar-01\",\"boot_id\":\"%s\","
        "\"seq\":%lu,\"uptime_ms\":%llu,\"recorded_at\":\"%s\",\"source\":\"device\","
        "\"sensors\":{\"imu\":{\"valid\":false,\"sample_rate_hz\":0,\"accel_g\":null,\"gyro_dps\":null},"
        "\"heart_rate\":{\"valid\":false,\"bpm\":null},\"temperature\":{\"valid\":false,\"celsius\":null},"
        "\"gps\":{\"valid\":true,\"latitude\":%.6f,\"longitude\":%.6f}},"
        "\"step_count\":null,\"alarms\":{\"temperature_high\":false,\"heart_rate_low\":false,\"heart_rate_high\":false},"
        "\"battery_mv\":null,\"rssi_dbm\":%s,\"command_acks\":[]}",
        boot, (unsigned long)seq, (unsigned long long)uptime, fix.utc,
        fix.latitude_e6 / 1000000.0, fix.longitude_e6 / 1000000.0, rssi);
    return n > 0 && (size_t)n < capacity ? (size_t)n : 0;
}
