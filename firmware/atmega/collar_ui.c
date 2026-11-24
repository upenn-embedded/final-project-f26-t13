#include "../zl_version/timebase.h"
#include "collar_ui.h"
#include "esp_link.h"

#include <avr/io.h>
#include <avr/pgmspace.h>
#include <util/delay.h>
#include "collar_font.h"

/* Adafruit 4311 uses the full ST7789 address space in landscape. */
enum {
    TFT_WIDTH = 320, TFT_HEIGHT = 240,
    ROWS = 7, COLUMNS = 19, CELL_WIDTH = 12, CELL_HEIGHT = 16, ROW_PITCH = 21,
    TEXT_LEFT = (TFT_WIDTH - COLUMNS * CELL_WIDTH) / 2,
    TEXT_TOP = (TFT_HEIGHT - ((ROWS - 1) * ROW_PITCH + CELL_HEIGHT)) / 2
};
#define TFT_CS PB2
#define TFT_DC PC2
#define TFT_RST PC3
#define BUZZER PD3  /* OC2B, J201-4. */
#define BUZZER_TOP ((F_CPU / 32UL / 2500UL) - 1UL)

static char desired[ROWS][COLUMNS];
static char drawn[ROWS][COLUMNS];
static uint8_t draw_position;
static bool alarm_active, test_active;
static uint32_t alarm_started, test_started;
static struct {
    bool enabled;
    int16_t high_centi_c;
    uint16_t low_bpm, high_bpm;
} limits = { false, 4000, 60, 180 };

static void spi_byte(uint8_t value)
{
    SPDR0 = value;
    while (!(SPSR0 & _BV(SPIF))) { }
    (void)SPDR0;
}

static void tft_command(uint8_t command, const uint8_t *data, uint8_t size)
{
    PORTB &= (uint8_t)~_BV(TFT_CS);
    PORTC &= (uint8_t)~_BV(TFT_DC);
    spi_byte(command);
    PORTC |= _BV(TFT_DC);
    while (size--) spi_byte(*data++);
    PORTB |= _BV(TFT_CS);
}

static void tft_window(uint16_t x, uint16_t y, uint16_t width, uint16_t height)
{
    uint16_t x1 = x + width - 1U;
    uint16_t y1 = y + height - 1U;
    uint8_t columns[] = { x >> 8, x, x1 >> 8, x1 };
    uint8_t rows[] = { y >> 8, y, y1 >> 8, y1 };
    tft_command(0x2a, columns, sizeof columns);
    tft_command(0x2b, rows, sizeof rows);
    PORTB &= (uint8_t)~_BV(TFT_CS);
    PORTC &= (uint8_t)~_BV(TFT_DC);
    spi_byte(0x2c);
    PORTC |= _BV(TFT_DC);
}

static void tft_pixel(uint16_t color)
{
    spi_byte(color >> 8);
    spi_byte((uint8_t)color);
}

void collar_ui_init(void)
{
    DDRD |= _BV(BUZZER);
    PORTD &= (uint8_t)~_BV(BUZZER);
    /* Fast PWM, TOP=OCR2A, clock /32. Connect OC2B only while sounding. */
    TCCR2B = 0;
    TCCR2A = _BV(WGM21) | _BV(WGM20);
    OCR2A = BUZZER_TOP;
    OCR2B = (BUZZER_TOP + 1UL) / 2UL;
    TCNT2 = 0;
    TCCR2B = _BV(WGM22) | _BV(CS21) | _BV(CS20);

    PORTB |= _BV(TFT_CS);
    DDRB |= _BV(TFT_CS) | _BV(PB3) | _BV(PB5);
    PORTC |= _BV(TFT_RST);
    DDRC |= _BV(TFT_DC) | _BV(TFT_RST);
    SPCR0 = _BV(SPE) | _BV(MSTR); /* SPI mode 0, F_CPU / 4. */
    SPSR0 = 0;
    PORTC &= (uint8_t)~_BV(TFT_RST);
    _delay_ms(20);
    PORTC |= _BV(TFT_RST);
    _delay_ms(120);
    tft_command(0x01, 0, 0); /* Software reset. */
    _delay_ms(150);
    tft_command(0x11, 0, 0); /* Sleep out. */
    _delay_ms(120);
    const uint8_t rgb565 = 0x55, landscape = 0xa0;
    tft_command(0x3a, &rgb565, 1);
    tft_command(0x36, &landscape, 1);
    tft_command(0x21, 0, 0); /* Panel requires inversion. */
    tft_command(0x13, 0, 0);
    tft_window(0, 0, TFT_WIDTH, TFT_HEIGHT);
    for (uint32_t pixels = (uint32_t)TFT_WIDTH * TFT_HEIGHT; pixels; --pixels) {
        tft_pixel(0);
    }
    PORTB |= _BV(TFT_CS);
    tft_command(0x29, 0, 0);
}

uint8_t collar_apply_command(const paw_command *command, uint32_t now)
{
    if (command->type == PAW_TEST_BUZZER && command->flags == 0) {
        test_started = now;
        test_active = true;
        return PAW_ACK_APPLIED;
    }
    if (command->type != PAW_SET_THRESHOLDS || !command->flags || (command->flags & ~31U)) {
        return PAW_ACK_REJECTED;
    }
    int16_t temp = (command->flags & PAW_HAS_TEMP_LIMIT) ? command->high_centi_c : limits.high_centi_c;
    uint16_t low = (command->flags & PAW_HAS_LOW_LIMIT) ? command->low_bpm : limits.low_bpm;
    uint16_t high = (command->flags & PAW_HAS_HIGH_LIMIT) ? command->high_bpm : limits.high_bpm;
    if (temp < -2000 || temp > 8000 || !low || high > 400 || low >= high) {
        return PAW_ACK_REJECTED;
    }
    limits.high_centi_c = temp;
    limits.low_bpm = low;
    limits.high_bpm = high;
    if (command->flags & PAW_HAS_ENABLED) limits.enabled = (command->flags & PAW_THRESHOLDS_ENABLED) != 0;
    return PAW_ACK_APPLIED;
}

uint16_t collar_alarm_flags(const paw_status *sensors, uint32_t now)
{
    uint16_t flags = 0;
    if (limits.enabled) {
        if ((sensors->valid & PAW_TEMP_VALID) && sensors->centi_c >= limits.high_centi_c) flags |= PAW_TEMP_ALARM;
        if (sensors->valid & PAW_BPM_VALID) {
            if (sensors->bpm <= limits.low_bpm) flags |= PAW_LOW_BPM_ALARM;
            if (sensors->bpm >= limits.high_bpm) flags |= PAW_HIGH_BPM_ALARM;
        }
    }
    if (flags && !alarm_active) alarm_started = now;
    alarm_active = flags != 0;
    if (test_active && now - test_started >= 350UL) test_active = false;
    bool sounding = test_active || (alarm_active && (now - alarm_started) % 1000UL < 180UL);
    if (sounding) TCCR2A |= _BV(COM2B1);
    else TCCR2A &= (uint8_t)~_BV(COM2B1);
    return flags;
}

static char *append_text(char *text, PGM_P source)
{
    char c;
    while ((c = (char)pgm_read_byte(source++)) != '\0') *text++ = c;
    return text;
}

static char *append_number(char *text, uint32_t value)
{
    char reversed[10];
    uint8_t used = 0;
    do {
        reversed[used++] = '0' + value % 10U;
        value /= 10U;
    } while (value);
    while (used) *text++ = reversed[--used];
    return text;
}

static void finish_row(char *start, char *end)
{
    memset(end, ' ', COLUMNS - (end - start));
}

void collar_ui_update(const paw_status *sensors, const paw_steps *steps, bool steps_fresh, bool have_steps)
{
    finish_row(desired[0], append_text(desired[0], PSTR("PAW PULSE")));
    char *end = append_text(desired[1], PSTR("TODAY "));
    end = steps_fresh ? append_number(end, steps->today) : append_text(end, PSTR("--"));
    finish_row(desired[1], end);

    end = append_text(desired[2], PSTR("WEEK  "));
    end = steps_fresh ? append_number(end, steps->week) : append_text(end, PSTR("--"));
    finish_row(desired[2], end);

    end = append_text(desired[3], PSTR("TEMP  "));
    if (sensors->valid & PAW_TEMP_VALID) {
        int16_t value = sensors->centi_c;
        uint16_t magnitude = value < 0 ? (uint16_t)(-(int32_t)value) : (uint16_t)value;
        if (value < 0) *end++ = '-';
        end = append_number(end, magnitude / 100U);
        *end++ = '.';
        *end++ = '0' + (magnitude % 100U) / 10U;
        *end++ = '0' + magnitude % 10U;
        end = append_text(end, PSTR(" C"));
    } else end = append_text(end, PSTR("--"));
    finish_row(desired[3], end);

    end = append_text(desired[4], PSTR("HEART "));
    if (sensors->valid & PAW_BPM_VALID) {
        end = append_number(end, sensors->bpm);
        end = append_text(end, PSTR(" BPM"));
    } else end = append_text(end, PSTR("--"));
    finish_row(desired[4], end);

    PGM_P state = PSTR("GPS --");
    if (sensors->valid & PAW_GPS_VALID) state = PSTR("GPS FIX");
    if (sensors->valid & PAW_TEMP_ALARM) state = PSTR("ALARM TEMP HIGH");
    else if (sensors->valid & PAW_LOW_BPM_ALARM) state = PSTR("ALARM BPM LOW");
    else if (sensors->valid & PAW_HIGH_BPM_ALARM) state = PSTR("ALARM BPM HIGH");
    if (test_active) state = PSTR("BUZZER TEST");
    finish_row(desired[5], append_text(desired[5], state));

    if (steps_fresh) state = PSTR("RX STEPS OK");
    else if (have_steps) state = PSTR("RX STEPS STALE");
    else {
        switch (esp_link_rx_progress()) {
        case ESP_RX_FRAME: state = PSTR("RX NO STEPS"); break;
        case ESP_RX_BYTES: state = PSTR("RX NO FRAME"); break;
        default: state = PSTR("RX NO BYTES"); break;
        }
    }
    finish_row(desired[6], append_text(desired[6], state));
}

static void draw_character(uint8_t row, uint8_t column, char letter)
{
    uint8_t bits[5];
    uint8_t index = (uint8_t)letter - 32U;
    if (index >= 96) index = 0;
    for (uint8_t i = 0; i < 5; ++i) bits[i] = pgm_read_byte(&ASCII[index][i]);
    uint16_t color = row == 0 ? 0x5e7f : 0xffff;
    tft_window(TEXT_LEFT + column * CELL_WIDTH, TEXT_TOP + row * ROW_PITCH, CELL_WIDTH, CELL_HEIGHT);
    for (uint8_t y = 0; y < CELL_HEIGHT; ++y) {
        for (uint8_t x = 0; x < CELL_WIDTH; ++x) {
            uint8_t glyph_column = x / 2;
            bool set = glyph_column < 5 && (bits[glyph_column] & (1U << (y / 2)));
            tft_pixel(set ? color : 0);
        }
    }
    PORTB |= _BV(TFT_CS);
}

void collar_ui_draw_next(void)
{
    for (uint8_t scanned = 0; scanned < ROWS * COLUMNS; ++scanned) {
        uint8_t row = draw_position / COLUMNS;
        uint8_t column = draw_position % COLUMNS;
        if (++draw_position == ROWS * COLUMNS) draw_position = 0;
        if (drawn[row][column] == desired[row][column]) continue;
        drawn[row][column] = desired[row][column];
        draw_character(row, column, drawn[row][column]);
        return;
    }
}
