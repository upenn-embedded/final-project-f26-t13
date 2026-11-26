#pragma once
// Standard C++ so checksum, coordinates and capture timestamps can be tested on a host.
#include <stdint.h>
#include <stddef.h>
#include <string.h>
#include <stdio.h>

struct GpsFix {
    int32_t latitude_e6 = 0, longitude_e6 = 0;
    int year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0, millis = 0;
    char utc[25] = {};
};

class RmcParser {
    char line[128] = {};
    size_t length = 0;
    static bool digit(char c) { return c >= '0' && c <= '9'; }
    static int hex(char c) {
        if (digit(c)) return c - '0';
        if (c >= 'A' && c <= 'F') return c - 'A' + 10;
        if (c >= 'a' && c <= 'f') return c - 'a' + 10;
        return -1;
    }
    static int pair(const char *s) { return (s[0] - '0') * 10 + s[1] - '0'; }
    static bool coordinate(const char *s, const char *hemi, int digits,
                           char positive, char negative, int32_t &out) {
        if (!hemi || (hemi[0] != positive && hemi[0] != negative) || hemi[1]) return false;
        if (strlen(s) < (size_t)digits + 2) return false;
        unsigned degrees = 0;
        for (int i = 0; i < digits; ++i) {
            if (!digit(*s)) return false;
            degrees = degrees * 10 + *s++ - '0';
        }
        if (!digit(s[0]) || !digit(s[1])) return false;
        unsigned minutes = pair(s); s += 2;
        const unsigned limit = digits == 2 ? 90 : 180;
        if (degrees > limit || minutes >= 60 || (degrees == limit && minutes)) return false;
        uint32_t fraction = 0, place = 100000;
        if (*s == '.') {
            ++s;
            if (!digit(*s)) return false;
            while (digit(*s)) {
                unsigned d = *s++ - '0';
                if (degrees == limit && d) return false;
                fraction += d * place; place /= 10;
            }
        }
        if (*s) return false;
        out = degrees * 1000000 + (minutes * 1000000 + fraction + 30) / 60;
        if (*hemi == negative) out = -out;
        return true;
    }
    static bool timestamp(const char *t, const char *d, GpsFix &f) {
        if (strlen(t) < 6 || strlen(d) != 6) return false;
        for (int i = 0; i < 6; ++i) if (!digit(t[i]) || !digit(d[i])) return false;
        f.hour = pair(t); f.minute = pair(t + 2); f.second = pair(t + 4);
        f.day = pair(d); f.month = pair(d + 2); f.year = 2000 + pair(d + 4);
        if (f.year < 2024 || f.month < 1 || f.month > 12 || f.hour > 23 || f.minute > 59 || f.second > 59) return false;
        const int days[] = {31,28,31,30,31,30,31,31,30,31,30,31};
        const bool leap = f.year % 4 == 0 && (f.year % 100 != 0 || f.year % 400 == 0);
        if (f.day < 1 || f.day > days[f.month - 1] + (f.month == 2 && leap ? 1 : 0)) return false;
        f.millis = 0;
        t += 6;
        if (*t == '.') {
            ++t;
            if (!digit(*t)) return false;
            int place = 100;
            while (digit(*t)) { f.millis += (*t++ - '0') * place; place /= 10; }
        }
        if (*t) return false;
        snprintf(f.utc, sizeof f.utc, "%04d-%02d-%02dT%02d:%02d:%02d.%03dZ",
                 f.year, f.month, f.day, f.hour, f.minute, f.second, f.millis);
        return true;
    }
    bool parse(GpsFix &fix) {
        if (length && line[length - 1] == '\r') --length;
        line[length] = '\0';
        if (length < 10 || (memcmp(line, "$GPRMC,", 7) && memcmp(line, "$GNRMC,", 7))) return false;
        char *star = line + length - 3;
        if (*star != '*' || hex(star[1]) < 0 || hex(star[2]) < 0) return false;
        uint8_t checksum = 0;
        for (char *p = line + 1; p < star; ++p) checksum ^= (uint8_t)*p;
        if (checksum != hex(star[1]) * 16 + hex(star[2])) return false;
        *star = '\0';
        char *fields[14] = {line + 7};
        size_t count = 1;
        for (char *p = fields[0]; *p; ++p) {
            if (*p != ',') continue;
            *p = '\0';
            if (count == 14) break;
            fields[count++] = p + 1;
        }
        // Require a real fix. Exclude NMEA estimated/manual/simulator modes.
        if (count < 9 || strcmp(fields[1], "A")) return false;
        if (count > 11 && *fields[11] && strcmp(fields[11], "A") && strcmp(fields[11], "D")) return false;
        GpsFix candidate;
        if (!coordinate(fields[2], fields[3], 2, 'N', 'S', candidate.latitude_e6) ||
            !coordinate(fields[4], fields[5], 3, 'E', 'W', candidate.longitude_e6) ||
            !timestamp(fields[0], fields[8], candidate)) return false;
        fix = candidate;
        return true;
    }
public:
    bool feed(char c, GpsFix &fix) {
        if (c == '$') { line[0] = '$'; length = 1; return false; }
        if (!length) return false;
        if (c == '\n') { bool ok = parse(fix); length = 0; return ok; }
        if (length >= sizeof line - 1 || (c < ' ' && c != '\r') || c > '~') { length = 0; return false; }
        line[length++] = c;
        return false;
    }
};
