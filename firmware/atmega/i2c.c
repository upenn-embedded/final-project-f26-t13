/* Legacy IMU ABI over LiZheng's unchanged I2C implementation.
 * Compile THIS file and ../zl_version/timebase.c, not zl_version/i2c.c again.
 * The archive's imu.o remains unchanged; its old i2c.o must not be linked.
 */
#include "i2c.h"
#include <stdbool.h>

#ifdef PAW_I2C_ADAPTER_TEST
#include "../tests/i2c_legacy_fake.h"
#else
/* Both historical headers use I2C_H. The legacy header above intentionally
 * supplies the public ABI; prefix the new definitions while compiling the
 * original source in this translation unit. Its hardware helpers stay local. */
#define i2c_init zl_i2c_init
#define i2c_last_error zl_i2c_last_error
#define i2c_read zl_i2c_read
#define i2c_read_with_stop zl_i2c_read_with_stop
#define i2c_write zl_i2c_write
#define i2c_write_bytes zl_i2c_write_bytes
#include "../zl_version/i2c.c"
#undef i2c_init
#undef i2c_last_error
#undef i2c_read
#undef i2c_read_with_stop
#undef i2c_write
#undef i2c_write_bytes
#endif

static bool legacy_bus_active;

static i2c_status_t legacy_result(bool success)
{
    if (success) return I2C_OK;
    uint16_t error = zl_i2c_last_error();
    if ((error & 0xF00u) == 0x200u) {
        switch ((uint8_t)error) {
        case TW_MT_ARB_LOST: return I2C_ERROR_ARBITRATION;
        case TW_MT_SLA_NACK:
        case TW_MR_SLA_NACK: return I2C_ERROR_ADDR_NACK;
        case TW_MT_DATA_NACK: return I2C_ERROR_DATA_NACK;
        default: break;
        }
    }
    /* The existing ABI has no timeout/bus-error enum; both remain failures. */
    return I2C_ERROR_START;
}

void i2c_init(uint32_t cpu_freq, uint32_t scl_freq)
{
    /* The old IMU object passes 1 MHz. LiZheng's code uses the build's F_CPU
     * and its existing 100 kHz setting instead; no linker wrap is needed. */
    (void)cpu_freq;
    (void)scl_freq;
    legacy_bus_active = false;
    zl_i2c_init();
}

i2c_status_t i2c_start(uint8_t address, uint8_t read)
{
    last_error = 0;
    if (address > 0x7F || read > I2C_READ) return I2C_ERROR_START;
    bool ok = start_transfer((uint8_t)((address << 1) | read), legacy_bus_active);
    if (!ok) {
        (void)abort_transfer();
        legacy_bus_active = false;
    } else legacy_bus_active = true;
    return legacy_result(ok);
}

void i2c_stop(void)
{
    if (legacy_bus_active) (void)stop();
    legacy_bus_active = false;
}

i2c_status_t i2c_write(uint8_t data)
{
    if (!legacy_bus_active) return I2C_ERROR_START;
    bool ok = send_byte(data, TW_MT_DATA_ACK);
    if (!ok) { (void)abort_transfer(); legacy_bus_active = false; }
    return legacy_result(ok);
}

static uint8_t legacy_read(bool ack)
{
    if (!legacy_bus_active) return 0;
    TWCR0 = _BV(TWINT) | _BV(TWEN) | (ack ? _BV(TWEA) : 0);
    if (!wait_status(ack ? TW_MR_DATA_ACK : TW_MR_DATA_NACK)) {
        (void)abort_transfer();
        legacy_bus_active = false;
        return 0;
    }
    return TWDR0;
}

uint8_t i2c_read_ack(void) { return legacy_read(true); }
uint8_t i2c_read_nack(void) { return legacy_read(false); }

i2c_status_t i2c_write_register(uint8_t address, uint8_t reg, uint8_t data)
{
    legacy_bus_active = false;
    return legacy_result(zl_i2c_write(address, reg, data));
}

i2c_status_t i2c_read_register(uint8_t address, uint8_t reg, uint8_t *data)
{
    legacy_bus_active = false;
    if (!data) return I2C_ERROR_START;
    return legacy_result(zl_i2c_read(address, reg, data, 1));
}

i2c_status_t i2c_read_burst(uint8_t address, uint8_t reg, uint8_t *data, uint8_t length)
{
    legacy_bus_active = false;
    if (!data || !length) return I2C_ERROR_START;
    return legacy_result(zl_i2c_read(address, reg, data, length));
}
