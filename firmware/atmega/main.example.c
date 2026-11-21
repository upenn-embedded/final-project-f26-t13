/* Integration example, not a replacement for your complete final main.c.
 * Owns Timer1; merge with your scheduler if Timer1 is already in use.
 * Link your existing IMU driver. Never link two main() / timer ISRs.
 */
#ifndef F_CPU
#define F_CPU 16000000UL
#endif
#include <avr/io.h>
#include <avr/interrupt.h>
#include <avr/eeprom.h>
#include <util/atomic.h>
#include "esp_link.h"
#include "imu.h"
#include "../zl_version/timebase.h"

static uint32_t EEMEM saved_boot;
static volatile uint32_t sample_tick;
ISR(TIMER1_COMPA_vect) { ++sample_tick; }

int main(void) {
    uint32_t boot = eeprom_read_dword(&saved_boot);
    boot = (boot == UINT32_MAX) ? 1 : boot + 1;
    eeprom_update_dword(&saved_boot, boot); /* once per MCU boot */
    esp_link_init();
    /* LiZheng's I2C timeout requires the Timer0 millisecond clock to run
     * before IMU_init(). Timer1 acquisition and sensor calls stay unchanged. */
    timebase_init();
    sei();
    /* Verify actual IMU identity, FS and ODR in your driver before streaming.
     * 0x6b comes from the existing Lab 3 example, not an auto-detected address.
     */
    if (IMU_init(0x6b) != 0) { for (;;) {} }

    TCCR1A = 0;
    TCCR1B = _BV(WGM12) | _BV(CS11) | _BV(CS10); /* CTC, /64 */
    OCR1A = (uint16_t)(F_CPU / 64UL / 50UL - 1UL);
    TCNT1 = 0; TIFR1 = _BV(OCF1A); TIMSK1 = _BV(OCIE1A);
    sei();
    uint32_t handled = 0;
    for (;;) {
        uint32_t tick;
        ATOMIC_BLOCK(ATOMIC_RESTORESTATE) { tick = sample_tick; }
        if (tick == handled) continue;
        handled = tick; /* skipped ticks become gaps; never fake catch-up samples */
        IMU_Data_t imu;
        if (!IMU_checkNewData() || IMU_getAll(&imu) != 0) continue;
        uint32_t after;
        ATOMIC_BLOCK(ATOMIC_RESTORESTATE) { after = sample_tick; }
        if (after != tick) continue; /* read overran its acquisition period */
        paw_sample s = {0};
        s.boot = boot; s.seq = tick; s.time_ms = tick * 20UL; s.rate_hz = 50;
        s.raw[0] = imu.acc_x; s.raw[1] = imu.acc_y; s.raw[2] = imu.acc_z;
        s.raw[3] = imu.gyro_x; s.raw[4] = imu.gyro_y; s.raw[5] = imu.gyro_z;
        (void)esp_link_try_send(&s);
        /* Your button, LCD and local alarm tasks run independently here.
         * Acquisition timestamp above is the nominal timer slot. Measure
         * slot-to-I2C-read latency/jitter on hardware; it is not an IMU FIFO timestamp.
         */
    }
}
