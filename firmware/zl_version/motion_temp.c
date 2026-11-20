#include "motion_temp.h"
#include "i2c.h"
#include "timebase.h"

#include <util/delay.h>

enum {
    IMU_ADDRESS_LOW = 0x6A,
    IMU_WHO_AM_I = 0x0F,
    IMU_XL_AND_G_READY = 0x03,
    LSM6DS0_ID = 0x68,
    LSM6DS0_CTRL_REG1_G = 0x10,
    LSM6DS0_STATUS_REG = 0x17,
    LSM6DS0_OUT_X_L_G = 0x18,
    LSM6DS0_CTRL_REG4 = 0x1E,
    LSM6DS0_CTRL_REG5_XL = 0x1F,
    LSM6DS0_CTRL_REG6_XL = 0x20,
    LSM6DS0_CTRL_REG8 = 0x22,
    LSM6DSO_ID = 0x6C,
    LSM6DSO_CTRL1_XL = 0x10,
    LSM6DSO_CTRL2_G = 0x11,
    LSM6DSO_CTRL3_C = 0x12,
    LSM6DSO_CTRL9_XL = 0x18,
    LSM6DSO_STATUS_REG = 0x1E,
    LSM6DSO_OUTX_L_G = 0x22,
    LSM6DSO_I3C_DISABLE = 0x02,

    BMP280_ADDRESS_LOW = 0x76,
    BMP280_ID_REG = 0xD0,
    BMP280_ID = 0x58,
    BMP280_RESET_REG = 0xE0,
    BMP280_STATUS_REG = 0xF3,
    BMP280_NVM_BUSY = 0x01,
    BMP280_CTRL_MEAS = 0xF4,
    BMP280_TEMP_NORMAL = 0x23,
    BMP280_CONFIG = 0xF5,
    BMP280_DIG_T1 = 0x88,
    BMP280_TEMP_MSB = 0xFA,
};

static uint8_t imu_address;
static uint8_t imu_id;
static uint8_t temp_address;
static uint16_t dig_t1;
static int16_t dig_t2;
static int16_t dig_t3;

static uint8_t find_device(uint8_t low_address, uint8_t reg, uint8_t expected_id)
{
    for (uint8_t offset = 0; offset < 2; ++offset) {
        uint8_t address = (uint8_t)(low_address + offset);
        uint8_t id;
        if (i2c_read(address, reg, &id, 1) && id == expected_id) {
            return address;
        }
    }
    return 0;
}

static uint16_t read_u16_le(const uint8_t *bytes)
{
    return (uint16_t)bytes[0] | ((uint16_t)bytes[1] << 8);
}

static int16_t read_i16_le(const uint8_t *bytes)
{
    uint16_t value = read_u16_le(bytes);
    return value > INT16_MAX ? (int16_t)((int32_t)value - 65536L) : (int16_t)value;
}

static bool lsm6ds0_configure(uint8_t address)
{
    return i2c_write(address, LSM6DS0_CTRL_REG8, 0x44) &&   /* BDU, address increment, little endian */
           i2c_write(address, LSM6DS0_CTRL_REG4, 0x38) &&   /* Gyroscope X/Y/Z enabled */
           i2c_write(address, LSM6DS0_CTRL_REG5_XL, 0x38) && /* Accelerometer X/Y/Z enabled */
           i2c_write(address, LSM6DS0_CTRL_REG6_XL, 0x00) && /* Accelerometer ±2 g */
           i2c_write(address, LSM6DS0_CTRL_REG1_G, 0x60);  /* Both sensors at 119 Hz, gyro ±245 dps */
}

static bool lsm6dso_configure(uint8_t address)
{
    uint8_t ctrl9;
    return i2c_read(address, LSM6DSO_CTRL9_XL, &ctrl9, 1) &&
           i2c_write(address, LSM6DSO_CTRL9_XL, ctrl9 | LSM6DSO_I3C_DISABLE) &&
           i2c_write(address, LSM6DSO_CTRL3_C, 0x44) && /* BDU and address increment */
           i2c_write(address, LSM6DSO_CTRL1_XL, 0x40) && /* 104 Hz, ±2 g */
           i2c_write(address, LSM6DSO_CTRL2_G, 0x40);   /* 104 Hz, ±250 dps */
}

bool imu_init(void)
{
    imu_address = 0;
    for (uint8_t offset = 0; offset < 2; ++offset) {
        uint8_t address = IMU_ADDRESS_LOW + offset;
        uint8_t id;
        if (!i2c_read(address, IMU_WHO_AM_I, &id, 1)) {
            continue;
        }
        bool configured = id == LSM6DS0_ID ? lsm6ds0_configure(address) :
                          id == LSM6DSO_ID && lsm6dso_configure(address);
        if (configured) {
            imu_address = address;
            imu_id = id;
            return true;
        }
    }
    return false;
}

bool imu_read(int16_t accel[3], int16_t gyro[3])
{
    uint8_t status;
    uint8_t samples[12];
    uint8_t status_reg = imu_id == LSM6DSO_ID ? LSM6DSO_STATUS_REG : LSM6DS0_STATUS_REG;
    uint8_t output_reg = imu_id == LSM6DSO_ID ? LSM6DSO_OUTX_L_G : LSM6DS0_OUT_X_L_G;

    /* Both burst reads return gyro XYZ followed by accelerometer XYZ. */
    if (!imu_address ||
        !i2c_read(imu_address, status_reg, &status, 1) ||
        (status & IMU_XL_AND_G_READY) != IMU_XL_AND_G_READY ||
        !i2c_read(imu_address, output_reg, samples, sizeof samples)) {
        return false;
    }

    for (uint8_t axis = 0; axis < 3; ++axis) {
        gyro[axis] = read_i16_le(&samples[axis * 2]);
        accel[axis] = read_i16_le(&samples[6 + axis * 2]);
    }
    return true;
}

static bool bmp280_wait_for_calibration(uint8_t address)
{
    _delay_ms(2);
    for (uint8_t attempt = 0; attempt < 5; ++attempt) {
        uint8_t status;
        if (i2c_read(address, BMP280_STATUS_REG, &status, 1) &&
            !(status & BMP280_NVM_BUSY)) {
            return true;
        }
        _delay_ms(1);
    }
    return false;
}

bool temp_init(void)
{
    temp_address = 0;
    uint8_t address = find_device(BMP280_ADDRESS_LOW, BMP280_ID_REG, BMP280_ID);
    uint8_t calibration[6];

    /* Reset puts the device in sleep so the config register accepts writes. */
    if (!address ||
        !i2c_write(address, BMP280_RESET_REG, 0xB6) ||
        !bmp280_wait_for_calibration(address) ||
        !i2c_read(address, BMP280_DIG_T1, calibration, sizeof calibration)) {
        return false;
    }

    dig_t1 = read_u16_le(&calibration[0]);
    dig_t2 = read_i16_le(&calibration[2]);
    dig_t3 = read_i16_le(&calibration[4]);

    if (dig_t1 == 0 || dig_t1 == UINT16_MAX ||
        !i2c_write(address, BMP280_CONFIG, 0x20) ||     /* 62.5 ms standby, filter off */
        !i2c_write(address, BMP280_CTRL_MEAS, BMP280_TEMP_NORMAL)) { /* Temperature ×1, pressure skipped */
        return false;
    }

    temp_address = address;
    return true;
}

static int32_t bmp280_compensate_temperature(uint32_t raw)
{
    /* Bosch datasheet §3.11.3. Widen products for the full ADC and trim ranges. */
    int32_t delta = (int32_t)(raw >> 3) - 2L * dig_t1;
    int32_t linear = (int32_t)(((int64_t)delta * dig_t2) >> 11);
    int32_t offset = (int32_t)(raw >> 4) - dig_t1;
    int32_t quadratic = (int32_t)(((((int64_t)offset * offset) >> 12) * dig_t3) >> 14);
    return ((linear + quadratic) * 5L + 128L) >> 8;
}

bool temp_read(int16_t *centi_c)
{
    uint8_t bytes[3];
    if (!temp_address || !i2c_read(temp_address, BMP280_TEMP_MSB, bytes, sizeof bytes)) {
        return false;
    }

    uint32_t raw = ((uint32_t)bytes[0] << 12) | ((uint32_t)bytes[1] << 4) | (bytes[2] >> 4);
    if (raw == 0x80000UL) {
        /* A valid conversion can equal the reset value. Check the mode in that case. */
        uint8_t ctrl_meas;
        if (!i2c_read(temp_address, BMP280_CTRL_MEAS, &ctrl_meas, 1) ||
            ctrl_meas != BMP280_TEMP_NORMAL) {
            return false;
        }
    }

    int32_t compensated = bmp280_compensate_temperature(raw);
    if (compensated < INT16_MIN || compensated > INT16_MAX) {
        return false;
    }

    *centi_c = (int16_t)compensated;
    return true;
}
