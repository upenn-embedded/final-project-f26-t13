#ifndef PAW_COLLAR_UI_H
#define PAW_COLLAR_UI_H

#include <stdbool.h>
#include "../esp32/paw_bridge/wire_protocol.h"

void collar_ui_init(void);
uint8_t collar_apply_command(const paw_command *command, uint32_t now);
uint16_t collar_alarm_flags(const paw_status *sensors, uint32_t now);
void collar_ui_update(const paw_status *sensors, const paw_steps *steps, bool steps_fresh, bool have_steps);
void collar_ui_draw_next(void);

#endif
