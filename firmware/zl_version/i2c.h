#ifndef I2C_H
#define I2C_H

#include <stdbool.h>
#include <stdint.h>

void i2c_init(void);
/* Last transaction: 0=OK; 0x1xx=timeout awaiting xx; 0x2xx=status xx; 0x300=STOP timeout. */
uint16_t i2c_last_error(void);
bool i2c_read(uint8_t address, uint8_t reg, uint8_t *data, uint8_t count);
bool i2c_read_with_stop(uint8_t address, uint8_t reg, uint8_t *data, uint8_t count);
bool i2c_write(uint8_t address, uint8_t reg, uint8_t value);
bool i2c_write_bytes(uint8_t address, uint8_t reg, const uint8_t *data, uint8_t count);

#endif
