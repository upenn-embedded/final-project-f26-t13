#ifndef ESP_LINK_H
#define ESP_LINK_H
#include "../esp32/paw_bridge/wire_protocol.h"

/* USART0: J201 pin 2 PD1/TXD0 -> shifter B1/A1 -> ESP GPIO9 (silkscreen 9).
 * TX-only; no return wire is connected in the current wiring plan.
 * Call init before sei(); call try_send from main context only.
 */
void esp_link_init(void);
uint8_t esp_link_try_send(const paw_sample *sample);
extern volatile uint16_t esp_link_dropped;
#endif
