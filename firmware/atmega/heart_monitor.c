#include "heart_monitor.h"
#include "../zl_version/i2c.h"
#include "../zl_version/timebase.h"

/* DFRobot SEN0344 V2.0. Startup, register layout and three-failure recovery
 * are adapted from LiamLI's 1c1e9e2 driver, scheduled by the ATmega main loop.
 */
enum {
    SEN0344_ADDRESS = 0x57,
    REG_MEASUREMENT = 0x0C,
    REG_COLLECT = 0x20,
    POLL_MS = 1000,
    MAX_READ_FAILURES = 3,
    BPM_MAX_AGE_MS = 6000,
    MAX_UPLOAD_BPM = 400,
};

static bool started;
static uint32_t due_ms, bpm_time_ms;
static uint16_t current_bpm;
static heart_diagnostics diagnostics;

void heart_monitor_init(void)
{
    started = false;
    due_ms = millis();
    current_bpm = 0;
    diagnostics = (heart_diagnostics){ .state = "starting" };
}

void heart_monitor_poll(uint32_t now_ms)
{
    if (now_ms - due_ms >= 0x80000000UL) return;
    if (!started) {
        const uint8_t start_command[] = {0x00, 0x01};
        started = i2c_write_bytes(SEN0344_ADDRESS, REG_COLLECT,
                                  start_command, sizeof start_command);
        diagnostics = (heart_diagnostics){
            .state = started ? "starting" : "i2c-start",
            .i2c_error = started ? 0 : i2c_last_error(),
        };
        due_ms = millis() + POLL_MS;
        return;
    }

    uint8_t data[8];
    const bool ok = i2c_read_with_stop(SEN0344_ADDRESS, REG_MEASUREMENT, data, sizeof data);
    due_ms = millis() + POLL_MS;
    current_bpm = 0;
    if (!ok) {
        diagnostics.state = "i2c-read";
        diagnostics.i2c_error = i2c_last_error();
        diagnostics.raw_bpm = 0;
        if (++diagnostics.failures >= MAX_READ_FAILURES) started = false;
        return;
    }

    const uint32_t reading = ((uint32_t)data[2] << 24) | ((uint32_t)data[3] << 16) |
                             ((uint32_t)data[4] << 8) | data[5];
    diagnostics = (heart_diagnostics){ .state = "no-result", .raw_bpm = reading };
    if (reading == 0 || reading == UINT32_MAX) return;
    if (reading > MAX_UPLOAD_BPM) {
        diagnostics.state = "invalid-bpm";
        return;
    }
    current_bpm = (uint16_t)reading;
    bpm_time_ms = millis();
    diagnostics.state = "valid";
}

bool heart_monitor_bpm(uint32_t now_ms, uint16_t *bpm)
{
    if (current_bpm && now_ms - bpm_time_ms >= BPM_MAX_AGE_MS) {
        diagnostics.state = "stale";
        current_bpm = 0;
    }
    if (!current_bpm) return false;
    *bpm = current_bpm;
    return true;
}

const heart_diagnostics *heart_monitor_diagnostics(void)
{
    return &diagnostics;
}
