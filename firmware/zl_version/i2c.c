#include "i2c.h"
#include "timebase.h"

#include <avr/io.h>
#include <util/delay.h>
#include <util/twi.h>

#define I2C_HZ 100000UL
#define I2C_TIMEOUT_MS 5UL

static uint16_t last_error;

uint16_t i2c_last_error(void)
{
    return last_error;
}

void i2c_init(void)
{
    TWCR0 = 0;
    // External pull-ups provide the logic levels on both sides of the shifter.
    DDRC &= (uint8_t)~(_BV(PC4) | _BV(PC5));
    PORTC &= (uint8_t)~(_BV(PC4) | _BV(PC5));
    TWSR0 = 0;  // Prescaler = 1.
    TWBR0 = (F_CPU / I2C_HZ - 16UL) / 2UL;
    TWCR0 = _BV(TWEN);
}

static bool wait_status(uint8_t expected)
{
    uint32_t start = millis();

    while (!(TWCR0 & _BV(TWINT))) {
        if (millis() - start >= I2C_TIMEOUT_MS) {
            if (!last_error) {
                last_error = 0x100u | expected;
            }
            i2c_init();
            return false;
        }
    }
    uint8_t actual = TWSR0 & 0xF8;
    if (actual != expected) {
        if (!last_error) {
            last_error = 0x200u | actual;
        }
        return false;
    }
    return true;
}

static bool stop(void)
{
    uint32_t start = millis();
    TWCR0 = _BV(TWINT) | _BV(TWEN) | _BV(TWSTO);

    while (TWCR0 & _BV(TWSTO)) {
        if (millis() - start >= I2C_TIMEOUT_MS) {
            if (!last_error) {
                last_error = 0x300u;
            }
            i2c_init();
            return false;
        }
    }
    _delay_us(5); // Standard-mode I2C requires at least 4.7 us between STOP and START.
    return true;
}

static bool abort_transfer(void)
{
    if (TWCR0 & _BV(TWINT)) {
        if ((TWSR0 & 0xF8) == TW_MT_ARB_LOST) {
            i2c_init();
        } else {
            (void)stop();
        }
    }
    return false;
}

static bool send_byte(uint8_t value, uint8_t expected)
{
    TWDR0 = value;
    TWCR0 = _BV(TWINT) | _BV(TWEN);
    return wait_status(expected);
}

static bool start_transfer(uint8_t address_rw, bool repeated)
{
    TWCR0 = _BV(TWINT) | _BV(TWEN) | _BV(TWSTA);
    if (!wait_status(repeated ? TW_REP_START : TW_START)) {
        return false;
    }
    return send_byte(address_rw, (address_rw & 1) ? TW_MR_SLA_ACK : TW_MT_SLA_ACK);
}

static bool read_register(uint8_t address, uint8_t reg, uint8_t *data,
                          uint8_t count, bool stop_before_read)
{
    uint8_t address_rw = address << 1;

    if (!count) {
        return false;
    }
    if (!start_transfer(address_rw, false) ||
        !send_byte(reg, TW_MT_DATA_ACK)) {
        return abort_transfer();
    }
    if (stop_before_read && !stop()) {
        return false;
    }
    if (!start_transfer(address_rw | 1, !stop_before_read)) {
        return abort_transfer();
    }

    while (count) {
        --count;
        TWCR0 = _BV(TWINT) | _BV(TWEN) | (count ? _BV(TWEA) : 0);
        if (!wait_status(count ? TW_MR_DATA_ACK : TW_MR_DATA_NACK)) {
            return abort_transfer();
        }
        *data++ = TWDR0;
    }
    return stop();
}

bool i2c_read(uint8_t address, uint8_t reg, uint8_t *data, uint8_t count)
{
    last_error = 0;
    return read_register(address, reg, data, count, false);
}

bool i2c_read_with_stop(uint8_t address, uint8_t reg, uint8_t *data, uint8_t count)
{
    last_error = 0;
    return read_register(address, reg, data, count, true);
}

bool i2c_write_bytes(uint8_t address, uint8_t reg, const uint8_t *data, uint8_t count)
{
    last_error = 0;
    if (!start_transfer(address << 1, false) ||
        !send_byte(reg, TW_MT_DATA_ACK)) {
        return abort_transfer();
    }
    for (uint8_t index = 0; index < count; ++index) {
        if (!send_byte(data[index], TW_MT_DATA_ACK)) {
            return abort_transfer();
        }
    }
    return stop();
}

bool i2c_write(uint8_t address, uint8_t reg, uint8_t value)
{
    return i2c_write_bytes(address, reg, &value, 1);
}
