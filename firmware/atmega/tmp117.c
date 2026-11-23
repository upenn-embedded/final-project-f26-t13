#include "tmp117.h"
#include "../zl_version/i2c.h"

/* Adafruit TMP117, default ADDR = GND. The TI TMP117 datasheet defines
 * big-endian words and a signed temperature resolution of 1/128 Celsius.
 */
enum {
    TMP117_ADDRESS = 0x48,
    REG_TEMPERATURE = 0x00,
    REG_CONFIGURATION = 0x01,
    REG_DEVICE_ID = 0x0F,
    DEVICE_ID = 0x0117,
    DEVICE_ID_MASK = 0x0FFF,
    DATA_READY = 0x2000,
};

static bool read_word(uint8_t reg, uint16_t *word)
{
    uint8_t data[2];
    if (!i2c_read(TMP117_ADDRESS, reg, data, sizeof data)) {
        return false;
    }
    *word = ((uint16_t)data[0] << 8) | data[1];
    return true;
}

bool tmp117_init(void)
{
    uint16_t id;
    /* Continuous conversion, 500 ms cycle, eight-conversion averaging. */
    const uint8_t configuration[] = {0x01, 0xA0};
    return read_word(REG_DEVICE_ID, &id) && (id & DEVICE_ID_MASK) == DEVICE_ID &&
           i2c_write_bytes(TMP117_ADDRESS, REG_CONFIGURATION,
                           configuration, sizeof configuration);
}

bool tmp117_read(int16_t *centi_c)
{
    uint16_t configuration;
    uint16_t word;
    if (!read_word(REG_CONFIGURATION, &configuration) || !(configuration & DATA_READY) ||
        !read_word(REG_TEMPERATURE, &word)) {
        return false;
    }

    int32_t signed_raw = word <= INT16_MAX ? word : (int32_t)word - 65536L;
    int32_t scaled = signed_raw * 100L;
    int32_t temperature = (scaled + (scaled < 0 ? -64L : 64L)) / 128L;
    if (temperature < -4000L || temperature > 12500L) {
        return false; /* outside the TMP117 rated range / cloud schema */
    }
    *centi_c = (int16_t)temperature;
    return true;
}
