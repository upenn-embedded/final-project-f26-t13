#ifndef HEART_H
#define HEART_H

#include <stdbool.h>
#include <stdint.h>

bool heart_init(void);
bool heart_poll(void);
uint16_t heart_bpm(void);

#endif
