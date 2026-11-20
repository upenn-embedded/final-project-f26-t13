#include "timebase.h"

#include <avr/interrupt.h>
#include <avr/io.h>
#include <util/atomic.h>

static volatile uint32_t ticks_ms;

ISR(TIMER0_COMPA_vect)
{
    ++ticks_ms;
}

void timebase_init(void)
{
    // Timer0 CTC with prescaler 64 and a 1 ms interrupt.
    TCCR0A = _BV(WGM01);
    OCR0A = F_CPU / 64UL / 1000UL - 1;
    TIMSK0 = _BV(OCIE0A);
    TCCR0B = _BV(CS01) | _BV(CS00);
}

uint32_t millis(void)
{
    uint32_t now;
    ATOMIC_BLOCK(ATOMIC_RESTORESTATE) {
        now = ticks_ms;
    }
    return now;
}
