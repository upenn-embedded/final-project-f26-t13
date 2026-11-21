#include <assert.h>
#include <math.h>
#include <stdio.h>
#include "../esp32/paw_bridge/cloud_step_totals.h"
int main(void) {
    paw_cloud_step_totals result = {0};
    assert(paw_cloud_step_update(&result, 1000, 20, 100, 7));
    assert(result.lifetime == 1000 && result.today == 20 && result.week == 100 && result.boot == 7);
    assert(!paw_cloud_step_update(&result, NAN, 20, 100, 7));
    assert(!paw_cloud_step_update(&result, INFINITY, 20, 100, 7));
    assert(!paw_cloud_step_update(&result, -1, 0, 0, 0));
    assert(!paw_cloud_step_update(&result, 1000, 20.5, 100, 7));
    assert(!paw_cloud_step_update(&result, 1000, 101, 100, 7));
    assert(!paw_cloud_step_update(&result, 1000, 20, 1001, 7));
    assert(!paw_cloud_step_update(&result, 1000, 20, 100, 1001));
    assert(result.lifetime == 1000 && result.boot == 7);
    assert(paw_cloud_step_update(&result, 9007199254740991.0, 0, 0, 0));
    assert(!paw_cloud_step_update(&result, 9007199254740992.0, 0, 0, 0));
    assert(paw_cloud_step_update(&result, 0, 0, 0, 0));
    puts("PASS: cloud step totals, integer bounds, invalid values, atomic update");
    return 0;
}
