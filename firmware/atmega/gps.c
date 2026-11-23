#include "gps.h"
#include "../zl_version/timebase.h"

#include <avr/interrupt.h>
#include <avr/io.h>
#include <string.h>
#include <util/atomic.h>

#define GPS_BAUD 9600UL
#define RX_SIZE 128U
#define RX_MASK (RX_SIZE - 1U)
#define POLL_BYTES 24U
#define FIX_TIMEOUT_MS 3000UL

static volatile uint8_t rx_buffer[RX_SIZE];
static volatile uint8_t rx_head, rx_tail;
static volatile bool rx_fault;
/* Allow one full NMEA sentence, including the checksum and optional CR. */
static char sentence[82];
static uint8_t sentence_len;
static int32_t latitude, longitude;
static uint32_t fix_ms;
static bool fix_valid;

void gps_init(void)
{
    const uint16_t divisor = (F_CPU + 8UL * GPS_BAUD) / (16UL * GPS_BAUD) - 1U;
    DDRB &= (uint8_t)~_BV(DDB4);
    PORTB &= (uint8_t)~_BV(PORTB4);
    UCSR1B = 0;
    UCSR1A = 0;
    UBRR1H = (uint8_t)(divisor >> 8);
    UBRR1L = (uint8_t)divisor;
    UCSR1C = _BV(UCSZ11) | _BV(UCSZ10);
    rx_head = rx_tail = 0;
    rx_fault = false;
    sentence_len = 0;
    fix_valid = false;
    /* PB3 is SPI0 MOSI. GPS needs only USART1 RX on PB4. */
    UCSR1B = _BV(RXEN1) | _BV(RXCIE1);
}

ISR(USART1_RX_vect)
{
    const uint8_t status = UCSR1A; /* Read error flags before UDR1. */
    const uint8_t byte = UDR1;
    const uint8_t next = (rx_head + 1U) & RX_MASK;
    if ((status & (_BV(FE1) | _BV(DOR1) | _BV(UPE1))) || next == rx_tail) {
        rx_fault = true;
        return;
    }
    rx_buffer[rx_head] = byte;
    rx_head = next;
}

static bool digit(char c)
{
    return c >= '0' && c <= '9';
}

static int8_t hex_digit(char c)
{
    if (digit(c)) return c - '0';
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    return -1;
}

static bool coordinate(const char *value, const char *hemisphere, uint8_t degree_digits,
                       char positive, char negative, int32_t *result)
{
    if ((*hemisphere != positive && *hemisphere != negative) || hemisphere[1]) return false;
    uint16_t degrees = 0;
    for (uint8_t i = 0; i < degree_digits; ++i) {
        if (!digit(*value)) return false;
        degrees = degrees * 10U + (uint8_t)(*value++ - '0');
    }
    if (!digit(value[0]) || !digit(value[1])) return false;
    const uint8_t minutes = (value[0] - '0') * 10U + (value[1] - '0');
    value += 2;
    const uint8_t max_degrees = degree_digits == 2 ? 90 : 180;
    if (degrees > max_degrees || minutes >= 60 || (degrees == max_degrees && minutes)) return false;

    uint32_t minutes_e6 = minutes * 1000000UL;
    if (*value == '.') {
        ++value;
        if (!digit(*value)) return false;
        uint32_t place = 100000UL;
        while (digit(*value)) {
            const uint8_t fraction = *value++ - '0';
            if (degrees == max_degrees && fraction) return false;
            minutes_e6 += fraction * place;
            place /= 10U;
        }
    }
    if (*value) return false;
    const int32_t microdegrees = degrees * 1000000L + (int32_t)((minutes_e6 + 30U) / 60U);
    *result = *hemisphere == negative ? -microdegrees : microdegrees;
    return true;
}

static void parse_rmc(uint32_t now_ms)
{
    if (sentence_len && sentence[sentence_len - 1] == '\r') --sentence_len;
    if (sentence_len < 10 || (memcmp(sentence, "$GPRMC,", 7) && memcmp(sentence, "$GNRMC,", 7))) return;
    char *checksum = &sentence[sentence_len - 3];
    if (*checksum != '*') return;
    const int8_t high = hex_digit(checksum[1]);
    const int8_t low = hex_digit(checksum[2]);
    if (high < 0 || low < 0) return;
    uint8_t actual = 0;
    for (const char *c = sentence + 1; c < checksum; ++c) actual ^= (uint8_t)*c;
    if (actual != (uint8_t)(high * 16 + low)) return;
    *checksum = '\0';

    /* Empty fields are significant, particularly on an RMC with no fix. */
    enum { UTC, STATUS, LATITUDE, NORTH_SOUTH, LONGITUDE, EAST_WEST, SPEED,
           COURSE, DATE, MAGNETIC_VARIATION, MAGNETIC_DIRECTION, MODE, FIELD_COUNT };
    char *fields[FIELD_COUNT] = {sentence + 7};
    uint8_t field = UTC;
    for (char *c = fields[UTC]; *c; ++c) {
        if (*c == ',') {
            *c = '\0';
            /* Ignore any navigation-status field after the mode. */
            if (field == MODE) break;
            fields[++field] = c + 1;
        }
    }

    fix_valid = false;
    if (field < EAST_WEST || strcmp(fields[STATUS], "A") ||
        (fields[MODE] && !strcmp(fields[MODE], "N"))) return;
    int32_t lat, lon;
    if (!coordinate(fields[LATITUDE], fields[NORTH_SOUTH], 2, 'N', 'S', &lat) ||
        !coordinate(fields[LONGITUDE], fields[EAST_WEST], 3, 'E', 'W', &lon)) return;
    latitude = lat;
    longitude = lon;
    fix_ms = now_ms;
    fix_valid = true;
}

void gps_poll(uint32_t now_ms)
{
    bool fault;
    ATOMIC_BLOCK(ATOMIC_RESTORESTATE) {
        fault = rx_fault;
        if (fault) {
            rx_tail = rx_head;
            rx_fault = false;
        }
    }
    if (fault) {
        sentence_len = 0;
    }
    if (fault || (fix_valid && now_ms - fix_ms >= FIX_TIMEOUT_MS)) {
        fix_valid = false;
    }

    for (uint8_t i = 0; i < POLL_BYTES && rx_tail != rx_head && !rx_fault; ++i) {
        const char byte = (char)rx_buffer[rx_tail];
        rx_tail = (rx_tail + 1U) & RX_MASK;
        if (byte == '$') {
            sentence[0] = byte;
            sentence_len = 1;
        } else if (sentence_len) {
            if (byte == '\n') {
                parse_rmc(now_ms);
                sentence_len = 0;
            } else if (sentence_len == sizeof sentence || (byte < ' ' && byte != '\r') || byte > '~') {
                sentence_len = 0;
            } else {
                sentence[sentence_len++] = byte;
            }
        }
    }
}

bool gps_position(uint32_t now_ms, int32_t *latitude_e6, int32_t *longitude_e6)
{
    if (!fix_valid || rx_fault || now_ms - fix_ms >= FIX_TIMEOUT_MS) return false;
    *latitude_e6 = latitude;
    *longitude_e6 = longitude;
    return true;
}
