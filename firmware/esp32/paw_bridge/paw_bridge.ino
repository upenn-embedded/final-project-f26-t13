/* Feather ESP32-S3 transport: bidirectional UART and HTTPS.
 * Arduino-ESP32 3.x; uses its bundled cJSON, no extra Arduino library.
 */
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiMulti.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <cJSON.h>
#include <esp_system.h>
#include <sys/time.h>
#include <time.h>
#include <math.h>
#include <atomic>
#include "wire_protocol.h"
#include "resample.h"
#include "cloud_step_totals.h"
#include "telemetry_epoch.h"
#include "gps_receiver.h"
#if __has_include("config.h")
#include "config.h"
#else
#include "config.example.h"
#endif

static constexpr size_t BATCH_SAMPLES = 200; /* four-second batches reduce request overhead */
static constexpr size_t QUEUE_SAMPLES = 1000; /* twenty seconds at 50 Hz; bounded, not permanent storage */
static constexpr uint16_t SAMPLE_RATE = 50;
static constexpr int8_t ATMEGA_RX_PIN = 11; /* Move ATmega uplink off GPS D9. */
static constexpr int8_t ATMEGA_TX_PIN = 10; /* Feather pad 10, return link. */
static constexpr int8_t GPS_RX_PIN = 9; /* Same tested GPS TXO -> D9 wiring. */
static constexpr uint32_t GPS_BAUD = 9600;
static_assert(GPS_RX_PIN != ATMEGA_RX_PIN && GPS_RX_PIN != ATMEGA_TX_PIN,
              "GPS and ATmega must have separate UART pins");
struct Received { paw_sample sample; uint32_t arrival, generation; };
struct StatusReceived { paw_status status; uint32_t arrival, generation; Received imu; };
static QueueHandle_t sampleQueue, statusQueue, commandAckQueue, gpsQueue;
static SemaphoreHandle_t linkTxMutex;
static std::atomic<uint32_t> goodFrames{0}, badFrames{0}, queueDrops{0};
static bool cloudHalted;
static uint32_t sessionNumber;
static char espEpoch[18];
/* Updated only by uploaderTask. These are server totals, not local estimates. */
static paw_cloud_step_totals cloudSteps = {};
static bool cloudStepsValid;
static WiFiMulti wifiMulti;

/* loop() returns GPS locally while uploaderTask sends steps/commands. Keep
 * complete frames together; GPS returns must not wait for a cloud response. */
static void sendReturnFrame(const uint8_t frame[PAW_FRAME_SIZE]) {
    xSemaphoreTake(linkTxMutex, portMAX_DELAY);
    Serial1.write(frame, PAW_FRAME_SIZE);
    xSemaphoreGive(linkTxMutex);
}

static void setClockFromGps(const GpsFix &fix) {
    if (time(nullptr) >= 1700000000) return;
    struct tm utc = {};
    utc.tm_year = fix.year - 1900; utc.tm_mon = fix.month - 1; utc.tm_mday = fix.day;
    utc.tm_hour = fix.hour; utc.tm_min = fix.minute; utc.tm_sec = fix.second;
    struct timeval tv = {mktime(&utc), fix.millis * 1000};
    settimeofday(&tv, nullptr);
}

/* HTTPClient decodes chunked responses through writeToStream(). Cap memory
 * even if the server/proxy sends a missing or incorrect Content-Length.
 */
class BoundedResponse : public Stream {
public:
    String body;
    bool overflow = false;
    BoundedResponse() { body.reserve(16384); }
    int available() override { return 0; }
    int read() override { return -1; }
    int peek() override { return -1; }
    void flush() override {}
    size_t write(uint8_t b) override { return write(&b, 1); }
    size_t write(const uint8_t *p, size_t n) override {
        if (n > 16384U - body.length()) { overflow = true; return 0; }
        return body.concat(reinterpret_cast<const char *>(p), n) ? n : 0;
    }
};

static struct {
    bool active;
    char id[37];
    paw_command frame;
    time_t expires;
    uint8_t ack;
} pendingCommand;

static uint8_t uuidNibble(char digit) {
    if (digit >= '0' && digit <= '9') return digit - '0';
    if (digit >= 'a' && digit <= 'f') return digit - 'a' + 10;
    return 0xff;
}

static bool uuidBytes(const char *text, uint8_t *out) {
    if (!text || strlen(text) != 36) return false;
    uint8_t byte = 0;
    for (uint8_t pos = 0; pos < 36;) {
        if (pos == 8 || pos == 13 || pos == 18 || pos == 23) {
            if (text[pos++] != '-') return false;
            continue;
        }
        uint8_t high = uuidNibble(text[pos++]);
        uint8_t low = uuidNibble(text[pos++]);
        if (high > 15 || low > 15) return false;
        out[byte++] = (high << 4) | low;
    }
    return true;
}

static time_t commandExpiry(const cJSON *item) {
    const char *text = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(item, "expires_at"));
    if (!text || strlen(text) != 24 || text[19] != '.' || text[23] != 'Z') return 0;
    struct tm utc = {};
    const char *end = strptime(text, "%Y-%m-%dT%H:%M:%S", &utc);
    /* configTzTime sets UTC0 so mktime interprets this server timestamp as UTC. */
    return end == text + 19 ? mktime(&utc) : 0;
}

static bool readBpmLimit(const cJSON *item, uint8_t flag, uint16_t &value, uint8_t &flags) {
    if (!item) return true;
    if (!cJSON_IsNumber(item) || item->valuedouble < 1 || item->valuedouble > 400 ||
        item->valuedouble != item->valueint) return false;
    value = item->valueint;
    flags |= flag;
    return true;
}

static bool encodeCloudCommand(const cJSON *item, const char *id, paw_command &command) {
    const char *type = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(item, "type"));
    if (!type || !uuidBytes(id, command.id)) return false;
    if (strcmp(type, "test_buzzer") == 0) {
        command.type = PAW_TEST_BUZZER;
        return true;
    }
    if (strcmp(type, "set_thresholds") != 0) return false;
    command.type = PAW_SET_THRESHOLDS;
    const cJSON *payload = cJSON_GetObjectItemCaseSensitive(item, "payload");
    if (!cJSON_IsObject(payload)) return false;

    const cJSON *enabled = cJSON_GetObjectItemCaseSensitive(payload, "thresholdsEnabled");
    if (enabled) {
        if (!cJSON_IsBool(enabled)) return false;
        command.flags |= PAW_HAS_ENABLED;
        if (cJSON_IsTrue(enabled)) command.flags |= PAW_THRESHOLDS_ENABLED;
    }
    const cJSON *temperature = cJSON_GetObjectItemCaseSensitive(payload, "temperatureHighC");
    if (temperature) {
        if (!cJSON_IsNumber(temperature) || temperature->valuedouble < -20 ||
            temperature->valuedouble > 80) return false;
        command.high_centi_c = (int16_t)lround(temperature->valuedouble * 100.0);
        command.flags |= PAW_HAS_TEMP_LIMIT;
    }
    return readBpmLimit(cJSON_GetObjectItemCaseSensitive(payload, "heartRateLowBpm"),
                        PAW_HAS_LOW_LIMIT, command.low_bpm, command.flags) &&
           readBpmLimit(cJSON_GetObjectItemCaseSensitive(payload, "heartRateHighBpm"),
                        PAW_HAS_HIGH_LIMIT, command.high_bpm, command.flags);
}

static void acknowledgeAtmega() {
    paw_ack reply;
    if (xQueueReceive(commandAckQueue, &reply, 0) != pdTRUE || !pendingCommand.active) return;
    if (memcmp(reply.id, pendingCommand.frame.id, PAW_COMMAND_ID_SIZE) != 0) return;
    if (reply.result != PAW_ACK_APPLIED && reply.result != PAW_ACK_REJECTED) return;
    pendingCommand.ack = reply.result;
    Serial.printf("[Return] ATmega %s command %s\n",
                  reply.result == PAW_ACK_APPLIED ? "applied" : "rejected", pendingCommand.id);
}

/* Called only after the device telemetry receipt was accepted. Any pending
 * ACK was included in that same immutable request, including its retries. */
static void handleCloudCommands(const cJSON *commands) {
    const time_t now = time(nullptr);
    if (pendingCommand.ack || (pendingCommand.active && pendingCommand.expires <= now)) {
        pendingCommand = {};
    }
    if (!cJSON_IsArray(commands)) return;
    const cJSON *item;
    cJSON_ArrayForEach(item, commands) {
        const char *id = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(item, "id"));
        if (!id || (pendingCommand.active && strcmp(id, pendingCommand.id) != 0)) continue;
        const time_t expires = commandExpiry(item);
        if (expires <= now) continue;
        paw_command command = {};
        if (!encodeCloudCommand(item, id, command)) continue;
        pendingCommand.active = true;
        pendingCommand.frame = command;
        pendingCommand.expires = expires;
        memcpy(pendingCommand.id, id, sizeof pendingCommand.id);
        uint8_t frame[PAW_FRAME_SIZE];
        paw_encode_command(frame, &pendingCommand.frame);
        sendReturnFrame(frame);
        Serial.printf("[Return] Sent command %s\n", pendingCommand.id);
        break;
    }
}

static void sendStepTotals(const paw_cloud_step_totals &totals) {
    if (totals.lifetime > UINT32_MAX) return;
    const paw_steps steps = {(uint32_t)totals.today, (uint32_t)totals.week,
                            (uint32_t)totals.lifetime, (uint32_t)totals.boot};
    uint8_t frame[PAW_FRAME_SIZE];
    paw_encode_steps(frame, &steps);
    sendReturnFrame(frame);
    Serial.printf("[Return] TODAY=%lu WEEK=%lu\n", (unsigned long)steps.today,
                  (unsigned long)steps.week);
}

static String bootName(uint32_t boot) {
    char text[20]; snprintf(text, sizeof text, "avr-%08lx", (unsigned long)boot);
    return String(text);
}
static String newSession(uint32_t boot) {
    ++sessionNumber;
    return bootName(boot) + "-" + espEpoch + "-" + String(sessionNumber);
}
static void appendVector(String &out, const paw_sample &s, unsigned start) {
    out += '[';
    for (unsigned i = start; i < start + 3; ++i) {
        if (i != start) out += ',';
        out += String(s.raw[i] * (i < 3 ? ACCEL_G_PER_LSB : GYRO_DPS_PER_LSB), 6);
    }
    out += ']';
}
static String stepBody(const paw_sample *samples, const String &session, uint32_t seq) {
    String body; body.reserve(BATCH_SAMPLES * 80 + 256);
    body = "{\"device_id\":\"paw-collar-01\",\"session_id\":\"" + session;
    body += "\",\"boot_id\":\"esp-" + String(espEpoch) + "\",\"seq\":" + String(seq);
    body += ",\"start_time_ms\":" + String(samples[0].time_ms);
    body += ",\"sampleRateHz\":50,\"source\":\"device\",\"samples\":[";
    for (size_t row = 0; row < BATCH_SAMPLES; ++row) {
        if (row) body += ',';
        body += '[';
        for (unsigned axis = 0; axis < 6; ++axis) {
            if (axis) body += ',';
            body += String(samples[row].raw[axis] *
                (axis < 3 ? ACCEL_G_PER_LSB : GYRO_DPS_PER_LSB), 6);
        }
        body += ']';
    }
    body += "]}";
    return body;
}
/* Temporary bench adaptation: true 50 Hz acquisition, linearly resampled
 * onto the model's 100 Hz grid. Not native 100 Hz, not accuracy-validated.
 * source=simulation and reference metadata remain explicit.
 */
static String inferenceBody(const paw_sample *samples) {
    String body; body.reserve(8192);
    body = "{\"device_id\":\"paw-collar-01\",\"source\":\"simulation\",\"sampleRateHz\":100,";
    body += "\"referenceMeanMetadata\":true,\"samples\":[";
    for (unsigned row = 0; row < 100; ++row) {
        if (row) body += ',';
        body += '[';
        for (unsigned axis = 0; axis < 6; ++axis) {
            if (axis) body += ',';
            float raw = paw_resample50to100_raw(samples, BATCH_SAMPLES, row, axis);
            body += String(raw * (axis < 3 ? ACCEL_G_PER_LSB : GYRO_DPS_PER_LSB), 6);
        }
        body += ']';
    }
    body += "]}";
    return body;
}

static String telemetryBody(const Received &last, const paw_status &status, uint32_t generation) {
    const paw_sample &s = last.sample;
    bool fresh = last.generation == generation && s.boot == status.boot && s.rate_hz == SAMPLE_RATE &&
                 (uint32_t)(millis() - last.arrival) <= 1500;
    bool heartValid = (status.valid & PAW_BPM_VALID) && status.bpm >= 1 && status.bpm <= 400;
    bool tempValid = (status.valid & PAW_TEMP_VALID) &&
                     status.centi_c >= -4000 && status.centi_c <= 12500;
    GpsReceived gps;
    const bool gpsValid = xQueuePeek(gpsQueue, &gps, 0) == pdTRUE && gps.fresh(millis());
    String body; body.reserve(1200);
    body = "{\"schema_version\":1,\"device_id\":\"paw-collar-01\",\"boot_id\":\"";
    /* EEPROM erase can reuse an AVR boot counter. Distinguish observations of
     * that counter both within this ESP boot and across ESP reboots.
     */
    body += bootName(status.boot) + "-" + espEpoch + "-" + String(generation) + "\",\"seq\":" + String(status.seq);
    body += ",\"uptime_ms\":" + String(status.time_ms);
    body += ",\"recorded_at\":";
    if (gpsValid) body += "\"" + String(gps.fix.utc) + "\""; else body += "null";
    body += ",\"source\":\"device\",\"sensors\":{\"imu\":{\"valid\":";
    body += fresh ? "true" : "false";
    body += fresh ? ",\"sample_rate_hz\":50,\"accel_g\":" : ",\"sample_rate_hz\":0,\"accel_g\":";
    if (fresh) appendVector(body, s, 0); else body += "null";
    body += ",\"gyro_dps\":";
    if (fresh) appendVector(body, s, 3); else body += "null";
    body += "},\"heart_rate\":{\"valid\":";
    body += heartValid ? "true" : "false";
    body += ",\"bpm\":";
    if (heartValid) body += String(status.bpm); else body += "null";
    body += "},\"temperature\":{\"valid\":";
    body += tempValid ? "true" : "false";
    body += ",\"celsius\":";
    if (tempValid) body += String(status.centi_c / 100.0, 2); else body += "null";
    body += "},\"gps\":{\"valid\":";
    body += gpsValid ? "true" : "false";
    body += ",\"latitude\":";
    if (gpsValid) body += String(gps.fix.latitude_e6 / 1000000.0, 6); else body += "null";
    body += ",\"longitude\":";
    if (gpsValid) body += String(gps.fix.longitude_e6 / 1000000.0, 6); else body += "null";
    body += "}},";
    body += "\"step_count\":null,\"alarms\":{\"temperature_high\":";
    body += status.valid & PAW_TEMP_ALARM ? "true" : "false";
    body += ",\"heart_rate_low\":";
    body += status.valid & PAW_LOW_BPM_ALARM ? "true" : "false";
    body += ",\"heart_rate_high\":";
    body += status.valid & PAW_HIGH_BPM_ALARM ? "true" : "false";
    body += "},\"battery_mv\":null,\"rssi_dbm\":" + String(WiFi.RSSI());
    body += ",\"command_acks\":[";
    if (pendingCommand.ack) {
        body += "{\"id\":\"" + String(pendingCommand.id) + "\",\"status\":\"";
        body += pendingCommand.ack == PAW_ACK_APPLIED ? "applied" : "rejected";
        body += "\"}";
    }
    body += "]}";
    return body;
}

/* Body is const and survives all retries, including lost success responses.
 * A permanent failure drops this batch visibly; the next batch starts a new
 * step session. 401/403 halt all cloud writes until configuration is fixed.
 */
static bool upload(const char *path, const String &body, bool telemetry) {
    // One uploader task owns this connection. Keep TLS alive across endpoints.
    static WiFiClientSecure tls;
    static HTTPClient http;
    const bool inference = strcmp(path, "/api/v1/inference") == 0;
    uint32_t backoff = 500;
    for (;;) {
        int code = -1;
        bool responseOK = false;
        const int wifiState = WiFi.status();
        const time_t clockNow = time(nullptr);
        if (wifiState != WL_CONNECTED) {
            Serial.printf("[WiFi] Not connected: status=%d (0=idle,1=SSID unavailable,3=connected,4=failed,5=lost,6=disconnected). Check hotspot/password/2.4GHz.\n", wifiState);
        } else if (clockNow <= 1700000000) {
            Serial.printf("[Time] WiFi connected, IP=%s; waiting for SNTP or GPS UTC. unix=%lld; HTTPS not attempted.\n", WiFi.localIP().toString().c_str(), (long long)clockNow);
        } else {
            Serial.printf("[Network] IP=%s RSSI=%d unix=%lld; attempting HTTPS.\n", WiFi.localIP().toString().c_str(), WiFi.RSSI(), (long long)clockNow);
            tls.setCACert(ROOT_CA_PEM);
            tls.setHandshakeTimeout(5); /* seconds, distinct from HTTP timeout */
            http.setConnectTimeout(5000);
            http.setTimeout(5000);
            http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
            if (http.begin(tls, String(CLOUD_ORIGIN) + path)) {
                http.setReuse(true);
                http.addHeader("Content-Type", "application/json");
                http.addHeader("Authorization", String("Bearer ") + DEVICE_API_KEY);
                code = http.POST(body);
                if (code < 0) {
                    char tlsMessage[256] = {};
                    int tlsError = tls.lastError(tlsMessage, sizeof tlsMessage);
                    Serial.printf("[Connect] HTTPClient=%s; TLS=%d %s\n",
                                  HTTPClient::errorToString(code).c_str(), tlsError, tlsMessage);
                    IPAddress resolved;
                    int dnsOK = WiFi.hostByName("paw-pulse-t13.appreciativecalf8.chatgpt.site", resolved);
                    Serial.printf("[DNS] site resolved=%d IP=%s\n", dnsOK, resolved.toString().c_str());
                }
                BoundedResponse response;
                int transferred = code > 0 ? http.writeToStream(&response) : -1;
                cJSON *root = (transferred >= 0 && !response.overflow)
                    ? cJSON_Parse(response.body.c_str()) : nullptr;
                if (code == 200 && root) {
                    if (telemetry) {
                        responseOK = cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(root, "accepted"));
                        if (responseOK) handleCloudCommands(cJSON_GetObjectItemCaseSensitive(root, "commands"));
                    } else if (inference) {
                        cJSON *label = cJSON_GetObjectItemCaseSensitive(root, "label");
                        cJSON *score = cJSON_GetObjectItemCaseSensitive(root, "confidence");
                        responseOK = cJSON_IsString(label) && cJSON_IsNumber(score);
                        if (responseOK) Serial.printf("[Behavior simulation] label=%s score=%.3f (not calibrated accuracy)\n",
                                                      label->valuestring, score->valuedouble);
                    } else {
                        cJSON *total = cJSON_GetObjectItemCaseSensitive(root, "totalSteps");
                        responseOK = cJSON_IsNumber(total);
                        if (responseOK) {
                            cJSON *lifetime = cJSON_GetObjectItemCaseSensitive(root, "lifetimeSteps");
                            cJSON *today = cJSON_GetObjectItemCaseSensitive(root, "todaySteps");
                            cJSON *week = cJSON_GetObjectItemCaseSensitive(root, "weekSteps");
                            cJSON *boot = cJSON_GetObjectItemCaseSensitive(root, "bootSteps");
                            cJSON *bootId = cJSON_GetObjectItemCaseSensitive(root, "boot_id");
                            const String expectedBoot = String("esp-") + espEpoch;
                            cloudStepsValid = cJSON_IsNumber(lifetime) && cJSON_IsNumber(today)
                                && cJSON_IsNumber(week) && cJSON_IsNumber(boot)
                                && cJSON_IsString(bootId) && expectedBoot == bootId->valuestring
                                && paw_cloud_step_update(&cloudSteps, lifetime->valuedouble,
                                    today->valuedouble, week->valuedouble, boot->valuedouble);
                            if (cloudStepsValid) {
                                sendStepTotals(cloudSteps);
                                Serial.printf("[Steps] lifetime=%llu today=%llu week=%llu esp_boot=%llu session=%.0f\n",
                                    (unsigned long long)cloudSteps.lifetime, (unsigned long long)cloudSteps.today,
                                    (unsigned long long)cloudSteps.week, (unsigned long long)cloudSteps.boot,
                                    total->valuedouble);
                            } else Serial.printf("[Steps] session=%.0f; aggregate summary unavailable or invalid.\n", total->valuedouble);
                        }
                    }
                }
                if (code >= 400 && code < 500)
                    Serial.printf("[API error] %s\n", response.body.substring(0, 240).c_str());
                cJSON_Delete(root);
                http.end();
            } else {
                Serial.println("[HTTPS setup] http.begin failed before sending request.");
            }
        }
        Serial.printf("[HTTPS] %s status=%d confirmed=%d\n", path, code, responseOK);
        if (responseOK) return true;
        if (code == 401 || code == 403 || (code >= 300 && code < 400)) {
            cloudHalted = true;
            Serial.println("[STOP] Check device key, permissions or unexpected redirect; reboot after fixing.");
            return false;
        }
        if (inference) {
            // The inference API has no idempotency key. Avoid duplicate windows
            // after a lost success response; skip this window and log the loss.
            Serial.println("[Behavior] Unconfirmed test window skipped; next batch continues.");
            return false;
        }
        if (code >= 400 && code < 500 && code != 429 && code != 408) {
            Serial.println("[Drop] Permanent request error; inspect schema/sequence. No unchanged rapid retry.");
            return false;
        }
        /* Keep draining UART in loop() while this task waits for network/TLS. */
        vTaskDelay(pdMS_TO_TICKS(backoff + esp_random() % 250));
        backoff = backoff >= 15000 ? 30000 : backoff * 2;
    }
}

static bool cloudConfigOK() {
    return IMU_SCALE_CONFIRMED && ACCEL_G_PER_LSB > 0 && GYRO_DPS_PER_LSB > 0
        && strlen(DEVICE_API_KEY) >= 32
        && strstr(ROOT_CA_PEM, "PASTE_TRUSTED_ROOT_CA_HERE") == nullptr;
}

static bool configureKnownNetworks() {
    size_t count = 0;
    for (const auto &network : WIFI_NETWORKS) {
        if (!network.ssid || !network.ssid[0]
            || strcmp(network.ssid, "YOUR_WIFI_SSID") == 0) continue;
        if (!wifiMulti.addAP(network.ssid, network.password)) {
            Serial.printf("[WiFi] Could not register network: %s\n", network.ssid);
            return false;
        }
        ++count;
    }
    Serial.printf("[WiFi] %u saved networks configured.\n", (unsigned)count);
    return count != 0;
}

/* Scanning/connecting can block for seconds. Keep it off loop() so UART
 * reception continues, and off the uploader so retries also work without data.
 */
static void wifiTask(void *) {
    bool wasConnected = false;
    for (;;) {
        const bool connected = wifiMulti.run(30000) == WL_CONNECTED;
        if (connected && !wasConnected) {
            Serial.printf("[WiFi] Connected to %s; IP=%s RSSI=%d\n",
                          WiFi.SSID().c_str(), WiFi.localIP().toString().c_str(), WiFi.RSSI());
        } else if (!connected) {
            Serial.println("[WiFi] No saved network connected; retrying available networks.");
        }
        wasConnected = connected;
        vTaskDelay(pdMS_TO_TICKS(connected ? 1000 : 2000));
    }
}

static void uploaderTask(void *) {
    paw_sample batch[BATCH_SAMPLES];
    size_t count = 0;
    bool havePrevious = false;
    paw_sample previous = {};
    uint32_t previousGeneration = 0;
    String session;
    uint32_t batchSeq = 0;
    bool sentStatus = false;
    uint32_t lastStatusGeneration = 0, lastStatusSeq = 0, lastTelemetryAt = 0;
    for (;;) {
        acknowledgeAtmega();
        StatusReceived latest = {};
        bool haveStatus = xQueuePeek(statusQueue, &latest, 0) == pdTRUE;
        const uint32_t now = millis();
        if (CLOUD_UPLOAD_ENABLED && !cloudHalted && haveStatus &&
            now - latest.arrival <= 1500 &&
            (!sentStatus || lastStatusGeneration != latest.generation ||
             (lastStatusSeq != latest.status.seq && now - lastTelemetryAt >= 4000))) {
            sentStatus = true;
            lastStatusGeneration = latest.generation;
            lastStatusSeq = latest.status.seq;
            lastTelemetryAt = now;
            const String telemetry = telemetryBody(latest.imu, latest.status, latest.generation);
            (void)upload("/api/v1/telemetry", telemetry, true);
        }
        Received received;
        if (xQueueReceive(sampleQueue, &received, pdMS_TO_TICKS(250)) != pdTRUE) continue;
        if (!CLOUD_UPLOAD_ENABLED || cloudHalted) continue;
        const paw_sample &s = received.sample;
        if (s.rate_hz != SAMPLE_RATE) {
            Serial.println("[Drop] Expected measured 50 Hz; reflash ATmega first; do not relabel another rate.");
            havePrevious = false; count = 0; continue;
        }
        const bool sameGeneration = havePrevious && received.generation == previousGeneration;
        if (sameGeneration && s.seq == previous.seq) continue;
        bool consecutive = sameGeneration
            && s.seq > previous.seq && s.seq == previous.seq + 1
            && s.time_ms > previous.time_ms && s.time_ms == previous.time_ms + 20;
        if (!consecutive) {
            if (havePrevious) Serial.println("[Gap] New step session; partial batch discarded, count restarts.");
            session = newSession(s.boot); batchSeq = 0; count = 0;
        }
        previous = s; havePrevious = true;
        previousGeneration = received.generation;
        batch[count++] = s;
        if (count != BATCH_SAMPLES) continue;
        /* Each JSON is serialized once. Never rebuild a retry with a new RSSI,
         * seq, session ID, timestamp, or validity flag.
         */
        Serial.printf("[Batch] seq=%lu samples=%u queued=%u session=%s\n",
                      (unsigned long)batchSeq, (unsigned)BATCH_SAMPLES,
                      (unsigned)uxQueueMessagesWaiting(sampleQueue), session.c_str());
        const uint32_t uploadStarted = millis();
        bool stepsOK;
        { // Release the large step JSON before serializing the behavior window.
            const String steps = stepBody(batch, session, batchSeq);
            stepsOK = upload("/api/v1/steps", steps, false);
        }
        /* Old MCU builds send IMU frames only. Keep their batch telemetry. */
        haveStatus = xQueuePeek(statusQueue, &latest, 0) == pdTRUE;
        if (!cloudHalted && (!haveStatus || latest.generation < received.generation) &&
            !(sentStatus && lastStatusGeneration >= received.generation)) {
            paw_status legacy = {};
            legacy.boot = s.boot;
            legacy.seq = s.seq;
            legacy.time_ms = s.time_ms;
            const String telemetry = telemetryBody(received, legacy, received.generation);
            (void)upload("/api/v1/telemetry", telemetry, true);
        }
        if (!cloudHalted && stepsOK) {
            Serial.println("[Behavior input] raw=50Hz -> linear resample=100Hz; 51 raw samples -> 100 model rows; simulation only.");
            const String inference = inferenceBody(batch);
            (void)upload("/api/v1/inference", inference, false);
        }
        Serial.printf("[Batch] upload_ms=%lu queued=%u\n",
                      (unsigned long)(millis() - uploadStarted),
                      (unsigned)uxQueueMessagesWaiting(sampleQueue));
        if (stepsOK) ++batchSeq; else havePrevious = false;
        count = 0;
    }
}

void setup() {
    Serial.begin(115200); /* native USB CDC; independent of sample UART */
    delay(300);
    Serial.println("Paw Pulse - 50Hz IMU -> cloud steps; 50-to-100Hz resampled behavior SIMULATION");
    snprintf(espEpoch, sizeof espEpoch, "%08lx%08lx",
             (unsigned long)esp_random(), (unsigned long)esp_random());
    sampleQueue = xQueueCreate(QUEUE_SAMPLES, sizeof(Received));
    statusQueue = xQueueCreate(1, sizeof(StatusReceived));
    commandAckQueue = xQueueCreate(1, sizeof(paw_ack));
    gpsQueue = xQueueCreate(1, sizeof(GpsReceived));
    linkTxMutex = xSemaphoreCreateMutex();
    if (!sampleQueue || !statusQueue || !commandAckQueue || !gpsQueue || !linkTxMutex) {
        Serial.println("[STOP] Queue allocation failed."); for (;;) delay(1000);
    }
    Serial1.setRxBufferSize(4096);
    Serial1.begin(PAW_UART_BAUD, SERIAL_8N1, ATMEGA_RX_PIN, ATMEGA_TX_PIN);
    Serial2.setRxBufferSize(4096);
    Serial2.begin(GPS_BAUD, SERIAL_8N1, GPS_RX_PIN, -1); /* RX only; D10 belongs to Serial1. */
    setenv("TZ", "UTC0", 1); tzset();
    Serial.println("[Pins] GPS TXO -> D9 (9600); ATmega uplink -> D11, return D10 (38400).");
    if (CLOUD_UPLOAD_ENABLED) {
        cloudHalted = !cloudConfigOK() || !configureKnownNetworks();
        if (cloudHalted) Serial.println("[Config] Fill config.h, CA and verified IMU scales; UART remains active.");
        else {
            WiFi.mode(WIFI_STA);
            WiFi.setAutoReconnect(false); /* WiFiMulti owns reconnection/failover. */
            WiFi.setSleep(false); /* Same hotspot setting as the tested GPS-only sketch. */
            configTzTime("UTC0", "pool.ntp.org", "time.nist.gov");
            if (xTaskCreate(wifiTask, "wifi_multi", 4096, nullptr, 1, nullptr) != pdPASS) {
                cloudHalted = true;
                Serial.println("[STOP] WiFi task allocation failed; UART remains active.");
            }
        }
     } else Serial.println("[UART-only] Cloud disabled in config; expect real raw IMU frames below.");
    if (xTaskCreate(uploaderTask, "https_upload", 24576, nullptr, 1, nullptr) != pdPASS) {
        Serial.println("[STOP] Task allocation failed."); for (;;) delay(1000);
    }
}

void loop() {
    static GpsReceiver gpsReceiver;
    static uint32_t gpsBytes, lastGpsReturn;
    static paw_parser parser = {};
    static TelemetryEpoch epoch;
    static uint32_t lastLog;
    static paw_sample last = {};
    static uint32_t lastArrival;
    static bool haveImu;
    static bool haveStatus;
    static uint32_t statusFrames, statusArrival;
    static paw_status status = {};
    // Bound each drain so neither GPS nor the 50 Hz ATmega stream can starve the other.
    for (unsigned remaining = 512; remaining && Serial2.available(); --remaining) {
        ++gpsBytes;
        if (gpsReceiver.feed((char)Serial2.read(), millis())) {
            const GpsReceived &gps = gpsReceiver.snapshot();
            setClockFromGps(gps.fix);
            xQueueOverwrite(gpsQueue, &gps);
        }
    }
    if (millis() - lastGpsReturn >= 1000) {
        lastGpsReturn = millis();
        const paw_gps gps = gpsReceiver.snapshot().returnFrame(lastGpsReturn);
        uint8_t frame[PAW_FRAME_SIZE];
        paw_encode_gps(frame, &gps);
        sendReturnFrame(frame);
    }
    for (unsigned remaining = 512; remaining && Serial1.available(); --remaining) {
        uint8_t next = (uint8_t)Serial1.read();
        int result = paw_feed_frame(&parser, next);
        if (result < 0) { ++badFrames; continue; }
        if (!result) continue;
        if (result == PAW_ACK_FRAME) {
            paw_ack reply;
            paw_unpack_ack(parser.bytes, &reply);
            xQueueOverwrite(commandAckQueue, &reply);
            continue;
        }
        if (result == PAW_STATUS_FRAME) {
            paw_unpack_status(parser.bytes, &status);
            if (epoch.observe(status.boot, status.seq)) haveImu = false;
            statusArrival = millis();
            ++statusFrames;
            haveStatus = true;
            StatusReceived latest = {status, statusArrival, epoch.generation, {}};
            if (haveImu) latest.imu = {last, lastArrival, epoch.generation};
            xQueueOverwrite(statusQueue, &latest);
            continue;
        }
        if (result != PAW_IMU_FRAME) continue;
        paw_sample s;
        paw_unpack_sample(parser.bytes, &s);
        if (epoch.observe(s.boot, s.seq) && haveStatus) {
            xQueueReset(statusQueue);
            haveStatus = false;
        }
        haveImu = true;
        ++goodFrames; last = s; lastArrival = millis();
        Received received = {s, lastArrival, epoch.generation};
        if (xQueueSend(sampleQueue, &received, 0) != pdTRUE) ++queueDrops;
    }
    if (millis() - lastLog >= 1000) {
        lastLog = millis();
        Serial.printf("[UART] good=%lu crc_bad=%lu queue_drop=%lu age_ms=%lu seq=%lu raw=%d,%d,%d,%d,%d,%d\n",
            (unsigned long)goodFrames.load(), (unsigned long)badFrames.load(),
            (unsigned long)queueDrops.load(), (unsigned long)(millis() - lastArrival),
            (unsigned long)last.seq, last.raw[0], last.raw[1], last.raw[2],
            last.raw[3], last.raw[4], last.raw[5]);
        if (haveStatus && millis() - statusArrival <= 1500) {
            Serial.printf("[Sensors] frames=%lu seq=%lu temp_c=",
                          (unsigned long)statusFrames, (unsigned long)status.seq);
            if (status.valid & PAW_TEMP_VALID) Serial.printf("%.2f", status.centi_c / 100.0);
            else Serial.print("NA");
            Serial.print(" bpm=");
            if (status.valid & PAW_BPM_VALID) Serial.print(status.bpm);
            else Serial.print("NA");
            Serial.println();
        }
        const GpsReceived &gps = gpsReceiver.snapshot();
        Serial.printf("[GPS] rx_bytes=%lu recent_real_fix=%d",
                      (unsigned long)gpsBytes, gps.fresh(millis()));
        if (gps.fresh(millis()))
            Serial.printf(" UTC=%s lat=%.6f lon=%.6f", gps.fix.utc,
                          gps.fix.latitude_e6 / 1000000.0, gps.fix.longitude_e6 / 1000000.0);
        Serial.println();
    }
    delay(1);
}
