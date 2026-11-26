#include "gps.h"

/* The ESP owns the 9600-baud GPS UART and NMEA parser. This cache preserves
 * the local LCD interface without USART1 interrupts or the PB4 GPS lead. */
static int32_t latitude, longitude;
static uint32_t fix_ms;
static bool fix_valid;

void gps_init(void)
{
    fix_valid = false;
}

void gps_receive(const paw_gps *gps, uint32_t now_ms)
{
    fix_valid = gps->valid == 1 && gps->age_ms < PAW_GPS_TIMEOUT_MS &&
        gps->latitude_e6 >= -90000000L && gps->latitude_e6 <= 90000000L &&
        gps->longitude_e6 >= -180000000L && gps->longitude_e6 <= 180000000L;
    if (!fix_valid) return;
    latitude = gps->latitude_e6;
    longitude = gps->longitude_e6;
    /* Repeated return frames must not extend the lifetime of an old fix. */
    fix_ms = now_ms - gps->age_ms;
}

void gps_poll(uint32_t now_ms)
{
    if (fix_valid && now_ms - fix_ms >= PAW_GPS_TIMEOUT_MS) fix_valid = false;
}

bool gps_position(uint32_t now_ms, int32_t *latitude_e6, int32_t *longitude_e6)
{
    if (!fix_valid || now_ms - fix_ms >= PAW_GPS_TIMEOUT_MS) return false;
    *latitude_e6 = latitude;
    *longitude_e6 = longitude;
    return true;
}
