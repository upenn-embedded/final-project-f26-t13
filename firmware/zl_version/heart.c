#include "heart.h"
#include "i2c.h"
#include "timebase.h"

/* SEN0344 V2.0 uses the DFRobot MCU's register map at 0x57.
 * See the vendor's DFRobot_BloodOxygen_S I2C driver.
 */
enum {
    SEN0344_ADDRESS = 0x57,
    REG_MEASUREMENT = 0x0C,
    REG_COLLECT = 0x20,
    FIRST_POLL_DELAY_MS = 1000
};

static uint16_t bpm;
static uint32_t start_ms;
static bool starting;

bool heart_init(void)
{
    const uint8_t start_command[] = {0x00, 0x01};
    bpm = 0;
    if (!i2c_write_bytes(SEN0344_ADDRESS, REG_COLLECT, start_command, sizeof start_command)) {
        return false;
    }
    start_ms = millis();
    starting = true;
    return true;
}

bool heart_poll(void)
{
    if (starting && millis() - start_ms < FIRST_POLL_DELAY_MS) {
        return true;
    }
    starting = false;

    uint8_t data[8];
    if (!i2c_read_with_stop(SEN0344_ADDRESS, REG_MEASUREMENT, data, sizeof data)) {
        bpm = 0;
        return false;
    }

    // The module returns a big-endian 32-bit heart rate at byte offsets 2–5.
    uint32_t reading = ((uint32_t)data[2] << 24) | ((uint32_t)data[3] << 16) |
                       ((uint32_t)data[4] << 8) | data[5];
    bpm = reading <= UINT16_MAX ? (uint16_t)reading : 0;
    return true;
}

uint16_t heart_bpm(void)
{
    return bpm;
}
