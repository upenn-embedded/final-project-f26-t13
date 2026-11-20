#ifndef MOTION_TEMP_H
#define MOTION_TEMP_H

#include <stdbool.h>
#include <stdint.h>

bool imu_init(void);

/* Return signed IMU samples in X, Y, Z order. */
bool imu_read(int16_t accel[3], int16_t gyro[3]);

bool temp_init(void);

/* After the first conversion, return BMP280 temperature in hundredths of a degree Celsius. */
bool temp_read(int16_t *centi_c);

#endif
