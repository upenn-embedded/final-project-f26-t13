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

    TMP117_ADDRESS_LOW = 0x48,
    TMP117_ID_REG = 0x0F,
    TMP117_ID = 0x0117,
    TMP117_ID_MASK = 0x0FFF,
    TMP117_CONFIG_REG = 0x01,
    TMP117_CONFIG = 0x00A0, /* Continuous, 125 ms cycle, eight averaged conversions. */
    TMP117_CONFIG_MASK = 0x0FFE, /* Ignore read-only flags and reserved bit zero. */
    TMP117_TEMP_REG = 0x00,
    TMP117_NO_CONVERSION = 0x8000,
};

static uint8_t imu_address;
static uint8_t imu_id;
static uint8_t temp_address;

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

static bool tmp117_read_word(uint8_t address, uint8_t reg, uint16_t *word)
{
    uint8_t bytes[2];
    if (!i2c_read(address, reg, bytes, sizeof bytes)) {
        return false;
    }
    *word = ((uint16_t)bytes[0] << 8) | bytes[1];
    return true;
}

bool temp_init(void)
{
    temp_address = 0;
    /* Writes are ignored during the TMP117's approximately 1.5 ms power-up. */
    _delay_ms(2);
    for (uint8_t offset = 0; offset < 4; ++offset) {
        uint8_t address = TMP117_ADDRESS_LOW + offset;
        uint16_t id, config;
        const uint8_t settings[] = {TMP117_CONFIG >> 8, TMP117_CONFIG & 0xFF};
        if (!tmp117_read_word(address, TMP117_ID_REG, &id) ||
            (id & TMP117_ID_MASK) != TMP117_ID ||
            !i2c_write_bytes(address, TMP117_CONFIG_REG, settings, sizeof settings) ||
            !tmp117_read_word(address, TMP117_CONFIG_REG, &config) ||
            (config & TMP117_CONFIG_MASK) != TMP117_CONFIG) {
            continue;
        }
        temp_address = address;
        return true;
    }
    return false;
}

uint8_t temp_i2c_address(void)
{
    return temp_address;
}

bool temp_read(int16_t *centi_c)
{
    uint16_t word;
    if (!temp_address || !tmp117_read_word(temp_address, TMP117_TEMP_REG, &word) ||
        word == TMP117_NO_CONVERSION) {
        return false;
    }

    /* Big-endian signed result, 1/128 degree C per count. Round to 0.01 C. */
    int32_t raw = word > INT16_MAX ? (int32_t)word - 65536L : (int32_t)word;
    int32_t scaled = raw * 100L;
    *centi_c = (int16_t)((scaled + (scaled < 0 ? -64 : 64)) / 128L);
    return true;
}
