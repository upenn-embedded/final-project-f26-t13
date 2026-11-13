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
volatile uint16_t esp_link_dropped;

void esp_link_init(void) {
    const uint16_t ubrr = (uint16_t)(F_CPU / (16UL * PAW_UART_BAUD) - 1);
    DDRD |= _BV(DDD1); /* J201 pin 2: PD1/TXD0 */
    UCSR0A = 0; /* normal speed; 38461.5 actual baud at 16 MHz */
    UBRR0H = (uint8_t)(ubrr >> 8); UBRR0L = (uint8_t)ubrr;
    UCSR0C = _BV(UCSZ01) | _BV(UCSZ00); /* 8N1: USBS0 stays zero */
    head = tail = 0; esp_link_dropped = 0;
    UCSR0B = _BV(TXEN0); /* TX only in this upstream implementation */
}

uint8_t esp_link_try_send(const paw_sample *sample) {
    uint8_t frame[PAW_FRAME_SIZE];
    paw_encode(frame, sample);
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

ISR(USART0_UDRE_vect) {
    if (tail == head) { UCSR0B &= (uint8_t)~_BV(UDRIE0); return; }
    UDR0 = tx[tail]; tail = (uint8_t)((tail + 1) & 127);
}
