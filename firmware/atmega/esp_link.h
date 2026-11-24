#ifndef ESP_LINK_H
#define ESP_LINK_H

#include <stdbool.h>
#include "../esp32/paw_bridge/wire_protocol.h"

typedef enum { ESP_RX_IDLE, ESP_RX_BYTES, ESP_RX_FRAME } esp_rx_progress;

/* USART0 38400 8N1: J201-2/PD1 TXD0, J201-1/PD0 RXD0. */
void esp_link_init(void);
uint8_t esp_link_try_send(const paw_sample *sample);
uint8_t esp_link_try_send_status(const paw_status *status);
bool esp_link_try_ack(const paw_ack *ack);
int esp_link_poll(uint8_t frame[PAW_FRAME_SIZE]);
esp_rx_progress esp_link_rx_progress(void);
extern volatile uint16_t esp_link_dropped;
#endif
