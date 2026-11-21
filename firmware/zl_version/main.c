#include "heart.h"
#include "i2c.h"
#include "motion_temp.h"
#include "timebase.h"

#include <avr/interrupt.h>
#include <avr/io.h>
#include <avr/pgmspace.h>

#define UART_BAUD 38400UL
#define HEART_POLL_MS 1000UL
#define FRAME_MS 200UL
#define RETRY_MS 1000UL
#define IMU_SETTLE_MS 50UL
#define TEMP_SETTLE_MS 200UL

typedef struct {
    bool online;
    uint32_t retry_ms;
    uint32_t ready_ms;
} sensor_state_t;

static void uart_init(void)
{
    // Normal speed, rounded baud divisor, USART0 8N1.
    uint16_t divisor = (F_CPU + 8UL * UART_BAUD) / (16UL * UART_BAUD) - 1;
    UBRR0H = divisor >> 8;
    UBRR0L = divisor;
    UCSR0A = 0;
    UCSR0B = _BV(TXEN0);
    UCSR0C = _BV(UCSZ01) | _BV(UCSZ00);
}

static void uart_char(char ch)
{
    while (!(UCSR0A & _BV(UDRE0))) {
    }
    UDR0 = ch;
}

static void uart_flash(const char *s)
{
    char ch;
    while ((ch = pgm_read_byte(s++)) != '\0') {
        uart_char(ch);
    }
}

static void uart_unsigned(uint32_t value)
{
    char digits[10];
    uint8_t count = 0;

    do {
        digits[count++] = '0' + value % 10;
        value /= 10;
    } while (value);

    while (count) {
        uart_char(digits[--count]);
    }
}

static void uart_hex_byte(uint8_t value)
{
    uint8_t high = value >> 4;
    uint8_t low = value & 0x0F;
    uart_char(high < 10 ? '0' + high : 'A' + high - 10);
    uart_char(low < 10 ? '0' + low : 'A' + low - 10);
}

static void uart_fixed(int32_t value, uint16_t scale)
{
    if (value < 0) {
        uart_char('-');
        value = -value;
    }

    uint32_t magnitude = (uint32_t)value;
    uart_unsigned(magnitude / scale);
    uart_char('.');
    uint16_t fraction = magnitude % scale;

    while (scale > 1) {
        scale /= 10;
        uart_char('0' + fraction / scale);
        fraction %= scale;
    }
}

static void report_heart_status(void)
{
    static bool reported;
    static heart_state_t previous_state;
    static uint16_t previous_error;
    heart_status_t status = heart_status();
    if (reported && status.state == previous_state && status.i2c_error == previous_error) {
        return;
    }
    reported = true;
    previous_state = status.state;
    previous_error = status.i2c_error;

    uart_flash(PSTR("# HEART ms="));
    uart_unsigned(millis());
    switch (status.state) {
    case HEART_STARTING:
        uart_flash(PSTR(" START_ACK\r\n"));
        break;
    case HEART_VALID:
        uart_flash(PSTR(" READ_OK BPM_VALID\r\n"));
        break;
    case HEART_NO_RESULT:
        uart_flash(PSTR(" READ_OK BPM_UNAVAILABLE raw=0\r\n"));
        break;
    case HEART_INVALID_DATA:
        uart_flash(PSTR(" READ_OK INVALID_BPM raw="));
        uart_unsigned(status.raw_bpm);
        uart_flash(PSTR("\r\n"));
        break;
    case HEART_START_ERROR:
    case HEART_READ_ERROR:
        uart_flash(status.state == HEART_START_ERROR ?
                   PSTR(" START_I2C_ERROR=") : PSTR(" READ_I2C_ERROR="));
        uart_unsigned(status.i2c_error);
        uart_flash(PSTR("\r\n"));
        break;
    }
}

static bool due(uint32_t now, uint32_t deadline)
{
    return (int32_t)(now - deadline) >= 0;
}

static void try_sensor(sensor_state_t *sensor, bool (*init)(void), uint32_t settle_ms)
{
    uint32_t now = millis();
    if (!sensor->online && due(now, sensor->retry_ms)) {
        sensor->online = init();
        now = millis();
        sensor->retry_ms = now + RETRY_MS;
        sensor->ready_ms = now + settle_ms;
    }
}

static void mark_offline(sensor_state_t *sensor)
{
    sensor->online = false;
    sensor->retry_ms = millis() + RETRY_MS;
}

static void send_frame(uint32_t now, sensor_state_t *imu,
                       sensor_state_t *heart, sensor_state_t *temp)
{
    int16_t accel[3], gyro[3], centi_c;
    bool imu_valid = imu->online && due(now, imu->ready_ms);
    bool temp_valid = temp->online && due(now, temp->ready_ms);

    if (imu_valid && !imu_read(accel, gyro)) {
        mark_offline(imu);
        imu_valid = false;
    }
    if (temp_valid && !temp_read(&centi_c)) {
        mark_offline(temp);
        temp_valid = false;
    }

    uart_unsigned(now);
    for (uint8_t axis = 0; axis < 3; ++axis) {
        uart_char(',');
        if (imu_valid) {
            // 0.061 mg per count, in units of 0.0001 g.
            int32_t scaled = (int32_t)accel[axis] * 61;
            uart_fixed((scaled + (scaled < 0 ? -50 : 50)) / 100, 10000);
        }
    }
    for (uint8_t axis = 0; axis < 3; ++axis) {
        uart_char(',');
        if (imu_valid) {
            // 8.75 mdps per count, in units of 0.001 deg/s.
            int32_t scaled = (int32_t)gyro[axis] * 35;
            uart_fixed((scaled + (scaled < 0 ? -2 : 2)) / 4, 1000);
        }
    }

    uart_char(',');
    if (heart->online) {
        uint16_t bpm = heart_bpm();
        if (bpm) {
            uart_unsigned(bpm);
        }
    }
    uart_char(',');
    if (temp_valid) {
        uart_fixed(centi_c, 100);
    }
    uart_char('\r');
    uart_char('\n');
}

int main(void)
{
    sensor_state_t imu = {0};
    sensor_state_t heart = {0};
    sensor_state_t temp = {0};

    timebase_init();
    uart_init();
    i2c_init();
    sei();

    try_sensor(&imu, imu_init, IMU_SETTLE_MS);
    try_sensor(&temp, temp_init, TEMP_SETTLE_MS);
    try_sensor(&heart, heart_init, 0);

    uart_flash(PSTR("# TEMP TMP117 "));
    if (temp.online) {
        uart_flash(PSTR("OK addr=0x"));
        uart_hex_byte(temp_i2c_address());
        uart_flash(PSTR("\r\n"));
    } else {
        uart_flash(PSTR("NOT_FOUND_OR_CONFIG_ERROR scan=0x48-0x4B\r\n"));
    }
    report_heart_status();

    uart_flash(PSTR("ms,ax_g,ay_g,az_g,gx_dps,gy_dps,gz_dps,bpm,temp_c\r\n"));
    uint32_t next_frame = millis() + FRAME_MS;
    uint32_t next_poll = millis();

    for (;;) {
        try_sensor(&imu, imu_init, IMU_SETTLE_MS);
        try_sensor(&temp, temp_init, TEMP_SETTLE_MS);
        try_sensor(&heart, heart_init, 0);

        uint32_t now = millis();
        if (due(now, next_poll)) {
            next_poll = now + HEART_POLL_MS;
            if (heart.online && !heart_poll()) {
                mark_offline(&heart);
            }
        }
        report_heart_status();

        now = millis();
        if (due(now, next_frame)) {
            next_frame = now + FRAME_MS;
            send_frame(now, &imu, &heart, &temp);
        }
    }
}
