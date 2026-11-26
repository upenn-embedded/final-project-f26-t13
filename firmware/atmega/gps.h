#ifndef PAW_GPS_H
#define PAW_GPS_H

#include <stdbool.h>
#include <stdint.h>
#include "../esp32/paw_bridge/wire_protocol.h"

/* GPS is received/parsed on ESP32 D9. ATmega caches UART0 return frames only;
 * USART1 and PB4 are unused. Keep gps.c in the MPLAB source list. */
void gps_init(void);
void gps_receive(const paw_gps *gps, uint32_t now_ms);
void gps_poll(uint32_t now_ms);

/* Return a recent, checksum-verified RMC fix in signed microdegrees. */
bool gps_position(uint32_t now_ms, int32_t *latitude_e6, int32_t *longitude_e6);

#endif
