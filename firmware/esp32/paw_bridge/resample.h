#pragma once
#include "wire_protocol.h"
/* 51 original samples at 20 ms intervals span 1000 ms. Output rows 0..99
 * are at 10 ms intervals, 0..990 ms. The 51st input supplies the last
 * midpoint; never extrapolate or stretch 50 samples to a different duration.
 * Caller supplies at least 51 gap-free samples, axis 0..5, row 0..99.
 */
static inline float paw_resample50to100_raw(const paw_sample *samples,
                                          size_t count, unsigned row, unsigned axis) {
    size_t i = count - 51 + row / 2;
    float left = (float)samples[i].raw[axis];
    return (row & 1U) ? 0.5f * (left + (float)samples[i + 1].raw[axis]) : left;
}
