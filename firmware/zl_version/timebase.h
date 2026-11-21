#ifndef TIMEBASE_H
#define TIMEBASE_H

#include <stdint.h>

/* Default target clock for the stock ATmega328PB Xplained Mini. */
#ifndef F_CPU
#define F_CPU 16000000UL
#endif

void timebase_init(void);
uint32_t millis(void);

#endif
