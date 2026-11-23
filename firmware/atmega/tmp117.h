#ifndef TMP117_H
#define TMP117_H

#include <stdbool.h>
#include <stdint.h>

bool tmp117_init(void);
/* Return a fresh conversion in hundredths of a degree Celsius. */
bool tmp117_read(int16_t *centi_c);

#endif
