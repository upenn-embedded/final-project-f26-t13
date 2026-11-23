#ifndef PAW_GPS_H
#define PAW_GPS_H

#include <stdbool.h>
#include <stdint.h>

/* USART1, 9600 8N1: GPS RX on PB4. PB3 is assigned to SPI0. */
void gps_init(void); /* Initialize before enabling global interrupts. */
void gps_poll(uint32_t now_ms); /* Call often from the main loop. */

/* Return a recent, checksum-verified RMC fix in signed microdegrees. */
bool gps_position(uint32_t now_ms, int32_t *latitude_e6, int32_t *longitude_e6);

#endif
