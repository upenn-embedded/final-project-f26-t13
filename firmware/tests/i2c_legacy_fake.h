#ifndef PAW_I2C_LEGACY_FAKE_H
#define PAW_I2C_LEGACY_FAKE_H
#define _BV(bit) (1U << (bit))
#define TWINT 7
#define TWEN 2
#define TWEA 6
#define TW_MT_ARB_LOST 0x38
#define TW_MT_SLA_NACK 0x20
#define TW_MR_SLA_NACK 0x48
#define TW_MT_DATA_NACK 0x30
#define TW_MT_DATA_ACK 0x28
#define TW_MR_DATA_ACK 0x50
#define TW_MR_DATA_NACK 0x58
static uint16_t last_error;
static uint8_t TWCR0, TWDR0;
static bool fake_ok = true, fake_repeated;
static unsigned fake_init, fake_stop, fake_abort;
static uint8_t fake_address, fake_register, fake_value, fake_count;
static void zl_i2c_init(void) { ++fake_init; }
static uint16_t zl_i2c_last_error(void) { return last_error; }
static bool start_transfer(uint8_t address, bool repeated) { fake_address=address; fake_repeated=repeated; return fake_ok; }
static bool send_byte(uint8_t value, uint8_t expected) { fake_value=value; (void)expected; return fake_ok; }
static bool stop(void) { ++fake_stop; return fake_ok; }
static bool abort_transfer(void) { ++fake_abort; return false; }
static bool wait_status(uint8_t expected) { (void)expected; return fake_ok; }
static bool zl_i2c_write(uint8_t address, uint8_t reg, uint8_t value) {
    fake_address=address; fake_register=reg; fake_value=value; return fake_ok;
}
static bool zl_i2c_read(uint8_t address, uint8_t reg, uint8_t *data, uint8_t count) {
    fake_address=address; fake_register=reg; fake_count=count;
    if (fake_ok) for (uint8_t i=0;i<count;i++) data[i]=(uint8_t)(0x80+i);
    return fake_ok;
}
#endif
