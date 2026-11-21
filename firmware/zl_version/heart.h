#ifndef HEART_H
#define HEART_H

#include <stdbool.h>
#include <stdint.h>

typedef enum {
    HEART_STARTING,
    HEART_VALID,
    HEART_NO_RESULT,
    HEART_INVALID_DATA,
    HEART_START_ERROR,
    HEART_READ_ERROR
} heart_state_t;

typedef struct {
    heart_state_t state;
    uint32_t raw_bpm;
    uint16_t i2c_error;
} heart_status_t;

bool heart_init(void);
/* Isolated read failures clear BPM but do not request a restart until three in a row. */
bool heart_poll(void);
uint16_t heart_bpm(void);
heart_status_t heart_status(void);

#endif
