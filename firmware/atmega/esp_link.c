#ifndef F_CPU
#define F_CPU 16000000UL
#endif
#include <avr/io.h>
#include <avr/interrupt.h>
#include <util/atomic.h>
#include "esp_link.h"

/* 127 usable bytes = three complete frames; ISR drains independently. */
static volatile uint8_t tx[128];
static volatile uint8_t head, tail;
static volatile uint8_t rx[128], rx_head, rx_tail, rx_fault;
static volatile uint8_t rx_bytes_seen;
static bool rx_frame_seen;
static paw_parser rx_parser;
volatile uint16_t esp_link_dropped;

void esp_link_init(void) {
    const uint16_t ubrr = (uint16_t)(F_CPU / (16UL * PAW_UART_BAUD) - 1);
    DDRD |= _BV(DDD1); /* J201-2 TXD0 */
    DDRD &= (uint8_t)~_BV(DDD0); /* J201-1 RXD0 */
    PORTD |= _BV(PORTD0); /* UART idle when the return lead is disconnected. */
    UCSR0A = 0; /* normal speed; 38461.5 actual baud at 16 MHz */
    UBRR0H = (uint8_t)(ubrr >> 8); UBRR0L = (uint8_t)ubrr;
    UCSR0C = _BV(UCSZ01) | _BV(UCSZ00); /* 8N1: USBS0 stays zero */
    head = tail = 0; esp_link_dropped = 0;
    rx_head = rx_tail = rx_fault = rx_parser.used = 0;
    rx_bytes_seen = 0; rx_frame_seen = false;
    UCSR0B = _BV(TXEN0) | _BV(RXEN0) | _BV(RXCIE0);
}

static uint8_t enqueue_frame(const uint8_t frame[PAW_FRAME_SIZE]) {
    uint8_t ok = 0;
    ATOMIC_BLOCK(ATOMIC_RESTORESTATE) {
        uint8_t free_bytes = (uint8_t)((tail - head - 1) & 127);
        if (free_bytes >= PAW_FRAME_SIZE) {
            for (uint8_t i = 0; i < PAW_FRAME_SIZE; ++i) {
                tx[head] = frame[i]; head = (uint8_t)((head + 1) & 127);
            }
            UCSR0B |= _BV(UDRIE0); ok = 1;
        } else { ++esp_link_dropped; }
    }
    return ok; /* no waiting for ESP/Wi-Fi; sample index must still advance */
}

uint8_t esp_link_try_send(const paw_sample *sample) {
    uint8_t frame[PAW_FRAME_SIZE];
    paw_encode(frame, sample);
    return enqueue_frame(frame);
}

uint8_t esp_link_try_send_status(const paw_status *status) {
    uint8_t frame[PAW_FRAME_SIZE];
    paw_encode_status(frame, status);
    return enqueue_frame(frame);
}

ISR(USART0_UDRE_vect) {
    if (tail == head) { UCSR0B &= (uint8_t)~_BV(UDRIE0); return; }
    UDR0 = tx[tail]; tail = (uint8_t)((tail + 1) & 127);
}

bool esp_link_try_ack(const paw_ack *ack) {
    uint8_t frame[PAW_FRAME_SIZE];
    paw_encode_ack(frame, ack);
    return enqueue_frame(frame);
}

ISR(USART0_RX_vect) {
    uint8_t status = UCSR0A;
    uint8_t byte = UDR0;
    rx_bytes_seen = 1;
    uint8_t next = (rx_head + 1U) & 127U;
    if ((status & (_BV(FE0) | _BV(DOR0) | _BV(UPE0))) || next == rx_tail) {
        rx_fault = 1;
        return;
    }
    rx[rx_head] = byte;
    rx_head = next;
}

int esp_link_poll(uint8_t *frame) {
    ATOMIC_BLOCK(ATOMIC_RESTORESTATE) {
        if (rx_fault) {
            rx_parser.used = 0;
            rx_tail = rx_head;
            rx_fault = 0;
        }
    }
    for (uint8_t remaining = 64; remaining && rx_tail != rx_head; --remaining) {
        uint8_t byte = rx[rx_tail];
        rx_tail = (rx_tail + 1U) & 127U;
        int type = paw_feed_frame(&rx_parser, byte);
        if (type == PAW_STEPS_FRAME || type == PAW_COMMAND_FRAME || type == PAW_GPS_FRAME) {
            rx_frame_seen = true;
            memcpy(frame, rx_parser.bytes, PAW_FRAME_SIZE);
            return type;
        }
    }
    return 0;
}

esp_rx_progress esp_link_rx_progress(void) {
    if (rx_frame_seen) return ESP_RX_FRAME;
    return rx_bytes_seen ? ESP_RX_BYTES : ESP_RX_IDLE;
}
