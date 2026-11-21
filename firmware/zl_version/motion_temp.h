#ifndef MOTION_TEMP_H
#define MOTION_TEMP_H

#include <stdbool.h>
#include <stdint.h>

bool imu_init(void);

/* Return signed IMU samples in X, Y, Z order. */
bool imu_read(int16_t accel[3], int16_t gyro[3]);

bool temp_init(void);

/* Configured TMP117 seven-bit address, or zero if initialization failed. */
uint8_t temp_i2c_address(void);

/* Wait at least 200 ms after init; return TMP117 temperature in 0.01 degree C. */
bool temp_read(int16_t *centi_c);

#endif
