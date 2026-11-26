#include "../zl_version/i2c.h"
#include "../zl_version/motion_temp.h"
#include "../zl_version/timebase.h"
#include "esp_link.h"
#include "collar_ui.h"
#include "gps.h"
#include "heart_monitor.h"
#include "tmp117.h"

#include <avr/eeprom.h>
#include <avr/interrupt.h>
#include <avr/io.h>
#include <util/atomic.h>

enum { IMU_RATE_HZ = 50, SLOT_MS = 20, STATUS_SLOTS = IMU_RATE_HZ };
static uint32_t EEMEM saved_boot;
static volatile uint32_t sample_tick;

ISR(TIMER1_COMPA_vect) { ++sample_tick; }

static uint32_t sample_slot(void)
{
    uint32_t tick;
    ATOMIC_BLOCK(ATOMIC_RESTORESTATE) { tick = sample_tick; }
    return tick;
}

static void start_sample_timer(void)
{
    TCCR1A = 0;
    TCNT1 = 0;
    OCR1A = (uint16_t)(F_CPU / 64UL / IMU_RATE_HZ - 1UL);
    TIFR1 = _BV(OCF1A);
    TIMSK1 = _BV(OCIE1A);
    TCCR1B = _BV(WGM12) | _BV(CS11) | _BV(CS10);
}

int main(void)
{
    uint32_t boot = eeprom_read_dword(&saved_boot);
    boot = boot == UINT32_MAX ? 1 : boot + 1;
    eeprom_update_dword(&saved_boot, boot);

    timebase_init();
    esp_link_init();
    gps_init();
    i2c_init();
    sei(); /* team I2C timeout depends on the Timer0 millisecond tick */

    bool imu_online = imu_init();
    bool temp_online = tmp117_init();
    heart_monitor_init();
    collar_ui_init();
    start_sample_timer();

    uint32_t handled = 0, last_imu = 0, last_status = 0;
    uint32_t slot_started = millis(), last_temp_attempt = slot_started;
    bool temp_valid = false;
    int16_t centi_c = 0;
    paw_status status = { .boot = boot };
    paw_steps steps = {0};
    paw_ack last_ack = {0};
    bool have_steps = false, have_ack = false, ack_pending = false;
    uint32_t steps_ms = 0, last_display = millis() - 250UL;
    const uint16_t alarm_mask = PAW_TEMP_ALARM | PAW_LOW_BPM_ALARM | PAW_HIGH_BPM_ALARM;
    for (;;) {
        uint32_t now = millis();
        gps_poll(now);

        uint32_t tick = sample_slot();
        if (tick != handled) {
            handled = tick;
            slot_started = millis();
            if (!imu_online || tick - last_imu >= IMU_RATE_HZ) {
                if (tick - last_imu >= IMU_RATE_HZ) {
                    imu_online = imu_init();
                    last_imu = tick; /* rate-limit reprobes after a disconnect */
                }
            } else {
                paw_sample sample = { .boot = boot, .seq = tick,
                    .time_ms = tick * SLOT_MS, .rate_hz = IMU_RATE_HZ };
                if (imu_read(sample.raw, sample.raw + 3) && sample_slot() == tick) {
                    last_imu = tick;
                    (void)esp_link_try_send(&sample);
                }
            }
            if (tick - last_status >= STATUS_SLOTS) {
                last_status = tick;
                now = millis();
                status.seq = tick;
                status.time_ms = tick * SLOT_MS;
                status.valid = 0;
                if (temp_valid && now - last_temp_attempt <= 1500UL) {
                    status.valid |= PAW_TEMP_VALID;
                    status.centi_c = centi_c;
                }
                if (heart_monitor_bpm(now, &status.bpm)) status.valid |= PAW_BPM_VALID;
                if (gps_position(now, &status.latitude_e6, &status.longitude_e6))
                    status.valid |= PAW_GPS_VALID;
                status.valid |= collar_alarm_flags(&status, now);
                (void)esp_link_try_send_status(&status);
            }
        }

        uint8_t frame[PAW_FRAME_SIZE];
        int received = esp_link_poll(frame);
        now = millis();
        if (received == PAW_STEPS_FRAME) {
            paw_steps incoming;
            paw_unpack_steps(frame, &incoming);
            if (incoming.today <= incoming.week && incoming.week <= incoming.lifetime &&
                incoming.boot <= incoming.lifetime) {
                steps = incoming;
                steps_ms = now;
                have_steps = true;
            }
        } else if (received == PAW_GPS_FRAME) {
            paw_gps incoming;
            paw_unpack_gps(frame, &incoming);
            gps_receive(&incoming, now);
        } else if (received == PAW_COMMAND_FRAME) {
            paw_command command;
            paw_unpack_command(frame, &command);
            if (!have_ack || memcmp(last_ack.id, command.id, PAW_COMMAND_ID_SIZE) != 0) {
                last_ack.result = collar_apply_command(&command, now);
                memcpy(last_ack.id, command.id, PAW_COMMAND_ID_SIZE);
                have_ack = true;
            }
            ack_pending = true;
        }
        /* Refresh display validity even between the once-per-second status frames. */
        status.valid &= (uint16_t)~PAW_GPS_VALID;
        if (gps_position(now, &status.latitude_e6, &status.longitude_e6))
            status.valid |= PAW_GPS_VALID;
        status.valid = (status.valid & (uint16_t)~alarm_mask) | collar_alarm_flags(&status, now);
        if (ack_pending && esp_link_try_ack(&last_ack)) ack_pending = false;

        /* Give the 50 Hz IMU priority. Lower-rate I2C uses the start of a slot;
         * each LCD update transfers at most one character between sample slots. */
        if (sample_slot() != handled) continue;
        if (now - slot_started < 6UL) {
            if (now - last_temp_attempt >= 1000UL) {
                last_temp_attempt = now;
                if (temp_online) {
                    temp_valid = tmp117_read(&centi_c);
                    temp_online = temp_valid;
                } else {
                    temp_online = tmp117_init();
                    temp_valid = false;
                }
            } else {
                heart_monitor_poll(now);
            }
        } else if (now - slot_started <= 14UL) {
            if (now - last_display >= 250UL) {
                last_display = now;
                collar_ui_update(&status, &steps, have_steps && now - steps_ms <= 15000UL, have_steps);
            }
            collar_ui_draw_next();
        }
    }
}
