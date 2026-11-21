#ifndef PAW_CLOUD_STEP_TOTALS_H
#define PAW_CLOUD_STEP_TOTALS_H
#include <stdint.h>

typedef struct {
    uint64_t lifetime, today, week, boot;
} paw_cloud_step_totals;

static inline uint8_t paw_cloud_step_integer(double value, uint64_t *out) {
    if (!(value >= 0 && value <= 9007199254740991.0)) return 0;
    uint64_t integer = (uint64_t)value;
    if ((double)integer != value) return 0;
    *out = integer;
    return 1;
}

/* Commit all counters together only after every server value is valid. */
static inline uint8_t paw_cloud_step_update(paw_cloud_step_totals *out,
                                             double lifetime, double today,
                                             double week, double boot) {
    paw_cloud_step_totals next;
    if (!paw_cloud_step_integer(lifetime, &next.lifetime)
        || !paw_cloud_step_integer(today, &next.today)
        || !paw_cloud_step_integer(week, &next.week)
        || !paw_cloud_step_integer(boot, &next.boot)
        || next.today > next.week || next.week > next.lifetime
        || next.boot > next.lifetime) return 0;
    *out = next;
    return 1;
}
#endif
