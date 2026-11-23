#ifndef PAW_TELEMETRY_EPOCH_H
#define PAW_TELEMETRY_EPOCH_H

#include <stdint.h>

/* IMU and status frames share one acquisition counter and are sent in order.
 * A single slot may contain both frame types, so equal sequence is valid.
 */
struct TelemetryEpoch {
    uint32_t generation = 0;
    uint32_t lastBoot = 0;
    uint32_t lastSeq = 0;

    bool observe(uint32_t boot, uint32_t seq) {
        const bool changed = generation == 0 || boot != lastBoot || seq < lastSeq;
        if (changed) ++generation;
        lastBoot = boot;
        lastSeq = seq;
        return changed;
    }
};

#endif
