/*
 * Human step counter for the ESE5190 ICA.
 *
 * Copyright (C) 2021 Gordon Williams <gw@pur3.co.uk>
 * AVR adaptation, 50 Hz input adapter and fixed-width arithmetic: 2026.
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Adapted from Espruino/Bangle.js libs/misc/stepcount.c and stepcount.h:
 * https://github.com/espruino/Espruino/tree/e7d2c4acccc40fc5c39dd483f785716d10c82560/libs/misc
 *
 * Integration (compile this file ONCE alongside your main.c):
 *
 *   // Put these declarations in main.c, or in your own header.
 *   uint8_t ica_init(uint16_t accel_ug_per_lsb);
 *   uint8_t ica_update(uint32_t time_ms, int16_t ax, int16_t ay, int16_t az);
 *   uint32_t ica_get_steps(void);
 *
 *   // At startup, AFTER checking the IMU's configured acceleration range:
 *   if (!ica_init(61)) { ... }  // 61 ug/LSB is an EXAMPLE, not auto-detected.
 *
 *   // After each successful, NEW 50 Hz IMU read:
 *   uint8_t added = ica_update(tick * 20UL,
 *                              imu.acc_x, imu.acc_y, imu.acc_z);
 *   if (added) {
 *       uint32_t steps = ica_get_steps();
 *       // Print steps through YOUR text UART and update YOUR LCD here.
 *       // Do not mix CSV text into PawPulse's existing binary ESP UART.
 *   }
 *
 * Contract:
 * - ax/ay/az are signed sensor register values, NOT g or m/s^2.
 * - accel_ug_per_lsb is the datasheet scale for the ACTUAL configured range.
 *   Initialization returns 0 for an unsupported scale (0 or >1000 ug/LSB).
 * - Feed consecutive 50 Hz samples, exactly 20 ms apart. Four-sample vector
 *   averaging/decimation feeds the original 12.5 Hz detector. This small
 *   averaging filter attenuates some high-frequency motion; it is not a
 *   general-purpose, high-rejection antialias filter.
 * - A missing sample, duplicate or timing discontinuity clears pending
 *   motion/filter state; already confirmed total steps are preserved.
 *   Timestamp wrap is supported by unsigned subtraction.
 * - The detector confirms SIX consecutive candidates before counting them.
 *   added is 0, 1 or 6, so the display initially waits, then catches up.
 *   Valid candidate spacing is 4..16 detector samples (320..1280 ms).
 * - ica_init() resets everything, including the session step total.
 * - Call all functions in main context, not concurrently from an ISR.
 * - Uses no heap, float, gyro, sensor driver, LCD driver or UART driver.
 * - Human walking accuracy still requires testing with your placement.
 *   This file does not implement the ICA's plotting/logging or LCD driver.
 */

#include <stdint.h>

uint8_t ica_init(uint16_t accel_ug_per_lsb);
uint8_t ica_update(uint32_t time_ms, int16_t ax, int16_t ay, int16_t az);
uint32_t ica_get_steps(void);

#define ICA_TAPS 7
#define ICA_DC_SAMPLES 12
#define ICA_MIN_INTERVAL 4
#define ICA_MAX_INTERVAL 16
#define ICA_CONFIRM_STEPS 6
#define ICA_RAW_THRESHOLD 15
#define ICA_ACTIVE_SAMPLES 3

static const int8_t taps[ICA_TAPS] = {-11, -15, 44, 68, 44, -15, -11};

enum { ICA_STILL, ICA_FIRST, ICA_PENDING, ICA_WALKING };

static uint32_t total_steps;
static uint32_t last_time;
static uint16_t scale_ug;
static uint8_t have_time;
static int32_t raw_sum[3];
static uint8_t raw_count;
static int8_t history[ICA_TAPS];
static uint8_t history_pos;
static int32_t dc_total;
static int16_t previous[2];
static uint8_t active_count;
static uint8_t gate_open;
static uint8_t step_age;
static uint8_t phase;
static uint8_t held_steps;

/* Exact integer square root, floor(sqrt(n)); no library/FPU dependency. */
static uint32_t isqrt32(uint32_t n)
{
    uint32_t result = 0;
    uint32_t bit = (uint32_t)1 << 30;
    while (bit > n) bit >>= 2;
    while (bit != 0) {
        if (n >= result + bit) {
            n -= result + bit;
            result = (result >> 1) + bit;
        } else {
            result >>= 1;
        }
        bit >>= 2;
    }
    return result;
}

static void reset_motion(void)
{
    uint8_t i;
    for (i = 0; i < ICA_TAPS; ++i) history[i] = 0;
    raw_sum[0] = raw_sum[1] = raw_sum[2] = 0;
    raw_count = 0;
    history_pos = 0;
    dc_total = (int32_t)8192 * ICA_DC_SAMPLES;
    previous[0] = previous[1] = 0;
    active_count = 0;
    gate_open = 0;
    step_age = 0;
    phase = ICA_STILL;
    held_steps = 0;
}

uint8_t ica_init(uint16_t accel_ug_per_lsb)
{
    scale_ug = (accel_ug_per_lsb > 0 && accel_ug_per_lsb <= 1000)
        ? accel_ug_per_lsb : 0;
    total_steps = 0;
    last_time = 0;
    have_time = 0;
    reset_motion();
    return scale_ug != 0;
}

uint32_t ica_get_steps(void)
{
    return total_steps;
}

static uint8_t candidate(void)
{
    uint8_t in_range = step_age >= ICA_MIN_INTERVAL
                    && step_age <= ICA_MAX_INTERVAL;
    switch (phase) {
    case ICA_STILL:
        phase = ICA_FIRST;
        held_steps = 1;
        break;
    case ICA_FIRST:
        held_steps = 1;
        if (in_range) {
            phase = ICA_PENDING;
            held_steps = 2;
        }
        break;
    case ICA_PENDING:
        if (in_range) {
            if (++held_steps >= ICA_CONFIRM_STEPS) {
                phase = ICA_WALKING;
                return ICA_CONFIRM_STEPS;
            }
        } else {
            phase = ICA_FIRST;
            held_steps = 1;
        }
        break;
    case ICA_WALKING:
        if (in_range) return 1;
        phase = ICA_FIRST;
        held_steps = 1;
        break;
    default:
        phase = ICA_STILL;
        break;
    }
    return 0;
}

/* Bangle.js pipeline at its native 12.5 Hz; magnitude unit is 8192 per g. */
static uint8_t detector(uint32_t magnitude_squared)
{
    int32_t magnitude = (int32_t)isqrt32(magnitude_squared);
    int32_t v;
    int32_t filtered = 0;
    uint8_t i, pos, added = 0;

    dc_total += magnitude - dc_total / ICA_DC_SAMPLES;
    v = (magnitude - dc_total / ICA_DC_SAMPLES) >> 5;
    if (v > 127) v = 127;
    if (v < -128) v = -128;

    history[history_pos++] = (int8_t)v;
    if (history_pos == ICA_TAPS) history_pos = 0;
    pos = history_pos;
    for (i = 0; i < ICA_TAPS; ++i) {
        pos = pos ? pos - 1 : ICA_TAPS - 1;
        /* Cast BEFORE multiplying: AVR int is only 16 bits. */
        filtered += (int32_t)history[pos] * (int32_t)taps[i];
    }
    filtered >>= 2;

    if (v > ICA_RAW_THRESHOLD || v < -ICA_RAW_THRESHOLD) {
        if (active_count < ICA_ACTIVE_SAMPLES) ++active_count;
        if (active_count == ICA_ACTIVE_SAMPLES) gate_open = 1;
    } else {
        if (active_count) --active_count;
        if (!active_count) gate_open = 0;
    }

    if (step_age < 255) ++step_age;
    if (gate_open && previous[1] > previous[0] && previous[1] > filtered) {
        added = candidate();
        step_age = 0;
    }
    previous[0] = previous[1];
    previous[1] = (int16_t)filtered;
    return added;
}

uint8_t ica_update(uint32_t time_ms, int16_t ax, int16_t ay, int16_t az)
{
    int32_t mg, scaled;
    uint32_t magnitude_squared = 0;
    uint8_t axis, added;

    if (!scale_ug) return 0;
    if (have_time && (uint32_t)(time_ms - last_time) != 20UL)
        reset_motion();
    have_time = 1;
    last_time = time_ms;

    raw_sum[0] += ax;
    raw_sum[1] += ay;
    raw_sum[2] += az;
    if (++raw_count < 4) return 0;

    for (axis = 0; axis < 3; ++axis) {
        /* Average first so the product fits int32 even on AVR.
         * Intermediate mg quantization is at most about 1 mg. */
        mg = ((raw_sum[axis] / 4) * (int32_t)scale_ug) / 1000;
        if (mg < -4000 || mg > 4000) {
            /* Out-of-range/large impact: discard pending gait, keep total. */
            reset_motion();
            return 0;
        }
        scaled = (mg * (int32_t)8192) / 1000;
        magnitude_squared += (uint32_t)(scaled * scaled);
    }
    raw_sum[0] = raw_sum[1] = raw_sum[2] = 0;
    raw_count = 0;
    added = detector(magnitude_squared);
    if (UINT32_MAX - total_steps >= added)
        total_steps += added;
    else {
        added = (uint8_t)(UINT32_MAX - total_steps);
        total_steps = UINT32_MAX;
    }
    return added;
}
