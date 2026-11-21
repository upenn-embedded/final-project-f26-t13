#include <assert.h>
#include <stdio.h>
#define PAW_I2C_ADAPTER_TEST
#include "../atmega/i2c.c"

int main(void) {
    uint8_t buffer[3] = {0};
    i2c_init(1000000UL,100000UL);
    assert(fake_init==1);
    assert(i2c_write_register(0x6b,0x10,0x40)==I2C_OK);
    assert(fake_address==0x6b && fake_register==0x10 && fake_value==0x40);
    assert(i2c_read_register(0x6b,0x0f,buffer)==I2C_OK);
    assert(fake_count==1 && buffer[0]==0x80);
    assert(i2c_read_burst(0x6b,0x22,buffer,3)==I2C_OK);
    assert(fake_count==3 && buffer[0]==0x80 && buffer[2]==0x82);
    assert(i2c_read_burst(0x6b,0x22,NULL,1)!=I2C_OK);
    assert(i2c_read_burst(0x6b,0x22,buffer,0)!=I2C_OK);
    assert(i2c_start(0x6b,I2C_WRITE)==I2C_OK);
    assert(fake_address==0xd6 && !fake_repeated);
    assert(i2c_write(0x22)==I2C_OK && fake_value==0x22);
    assert(i2c_start(0x6b,I2C_READ)==I2C_OK);
    assert(fake_address==0xd7 && fake_repeated);
    TWDR0=0x81;
    assert(i2c_read_ack()==0x81 && (TWCR0&_BV(TWEA)));
    assert(i2c_read_nack()==0x81 && !(TWCR0&_BV(TWEA)));
    i2c_stop();
    assert(fake_stop==1);
    i2c_stop();
    assert(fake_stop==1);
    fake_ok=false;
    const uint16_t errors[] = {0x220,0x248,0x230,0x238,0x108,0x300};
    const i2c_status_t expected[] = {I2C_ERROR_ADDR_NACK,I2C_ERROR_ADDR_NACK,I2C_ERROR_DATA_NACK,I2C_ERROR_ARBITRATION,I2C_ERROR_START,I2C_ERROR_START};
    for (unsigned i=0;i<sizeof errors/sizeof errors[0];i++) {
        last_error=errors[i];
        assert(i2c_read_register(0x6b,0x0f,buffer)==expected[i]);
    }
    assert(i2c_start(0x6b,I2C_WRITE)!=I2C_OK && fake_abort==1);
    i2c_stop();
    assert(fake_stop==1); /* failed START was already aborted */
    assert(i2c_start(0x80,I2C_WRITE)!=I2C_OK);
    puts("PASS: legacy IMU ABI, boolean/status conversion, address direction, burst forwarding, repeated START, ACK/NACK, failures");
    return 0;
}
