#ifndef HEART_MONITOR_H
#define HEART_MONITOR_H

#include <stdbool.h>
#include <stdint.h>

/* DFRobot SEN0344 V2.0 / MAX30102 with onboard MCU. Init uses the running millisecond clock.
 * Poll frequently from main; each call issues at most one I2C transaction.
 */
void heart_monitor_init(void);
void heart_monitor_poll(uint32_t now_ms);
bool heart_monitor_bpm(uint32_t now_ms, uint16_t *bpm);

typedef struct {
    const char *state;
    uint32_t raw_bpm;
    uint16_t i2c_error;
    uint8_t failures;
} heart_diagnostics;

/* Local serial diagnostics. The device telemetry contract is unchanged. */
const heart_diagnostics *heart_monitor_diagnostics(void);

#endif
