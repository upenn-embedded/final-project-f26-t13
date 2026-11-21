/* Feather ESP32-S3 transport only: USART -> queue -> HTTPS.
 * Arduino-ESP32 3.x; uses its bundled cJSON, no extra Arduino library.
 */
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <cJSON.h>
#include <esp_system.h>
#include <time.h>
#include <atomic>
#include "wire_protocol.h"
#include "resample.h"
#include "cloud_step_totals.h"
#if __has_include("config.h")
#include "config.h"
#else
#include "config.example.h"
#endif

static constexpr size_t BATCH_SAMPLES = 200; /* four-second batches reduce request overhead */
static constexpr size_t QUEUE_SAMPLES = 1000; /* twenty seconds at 50 Hz; bounded, not permanent storage */
static constexpr uint16_t SAMPLE_RATE = 50;
static constexpr int8_t ATMEGA_RX_PIN = 9; /* Feather pad marked 9 */
struct Received { paw_sample sample; uint32_t arrival; };
static QueueHandle_t sampleQueue;
static std::atomic<uint32_t> goodFrames{0}, badFrames{0}, queueDrops{0};
static bool cloudHalted;
static uint32_t sessionNumber;
static char espEpoch[18];
/* Updated only by uploaderTask. These are server totals, not local estimates. */
static paw_cloud_step_totals cloudSteps = {};
static bool cloudStepsValid;
static uint32_t cloudStepsUpdatedAt;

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

static String telemetryBody(const Received &last) {
    const paw_sample &s = last.sample;
    bool fresh = (uint32_t)(millis() - last.arrival) <= 1500;
    String body; body.reserve(1200);
    body = "{\"schema_version\":1,\"device_id\":\"paw-collar-01\",\"boot_id\":\"";
    body += bootName(s.boot) + "\",\"seq\":" + String(s.seq);
    body += ",\"uptime_ms\":" + String(s.time_ms);
    body += ",\"recorded_at\":null,\"source\":\"device\",\"sensors\":{\"imu\":{\"valid\":";
    body += fresh ? "true" : "false";
    body += ",\"sample_rate_hz\":50,\"accel_g\":";
    if (fresh) appendVector(body, s, 0); else body += "null";
    body += ",\"gyro_dps\":";
    if (fresh) appendVector(body, s, 3); else body += "null";
    body += "},\"heart_rate\":{\"valid\":false,\"bpm\":null},";
    body += "\"temperature\":{\"valid\":false,\"celsius\":null},";
    body += "\"gps\":{\"valid\":false,\"latitude\":null,\"longitude\":null}},";
    body += "\"step_count\":null,\"alarms\":{\"temperature_high\":false,";
    body += "\"heart_rate_low\":false,\"heart_rate_high\":false},";
    body += "\"battery_mv\":null,\"rssi_dbm\":" + String(WiFi.RSSI());
    body += ",\"command_acks\":[]}";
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
            Serial.printf("[Time] WiFi connected, IP=%s; waiting for SNTP. unix=%lld; HTTPS not attempted.\n", WiFi.localIP().toString().c_str(), (long long)clockNow);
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
                        cJSON *commands = cJSON_GetObjectItemCaseSensitive(root, "commands");
                        if (cJSON_IsArray(commands) && cJSON_GetArraySize(commands)) {
                            Serial.printf("[Commands] %d pending; upstream-only build, no execution/ACK.\n",
                                          cJSON_GetArraySize(commands));
                        }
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
                                cloudStepsUpdatedAt = millis();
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
        && strcmp(WIFI_SSID, "YOUR_WIFI_SSID") != 0
        && strlen(DEVICE_API_KEY) >= 32
        && strstr(ROOT_CA_PEM, "PASTE_TRUSTED_ROOT_CA_HERE") == nullptr;
}

static void uploaderTask(void *) {
    paw_sample batch[BATCH_SAMPLES];
    size_t count = 0;
    bool havePrevious = false;
    paw_sample previous = {};
    String session;
    uint32_t batchSeq = 0;
    for (;;) {
        Received received;
        if (xQueueReceive(sampleQueue, &received, pdMS_TO_TICKS(1000)) != pdTRUE) {
            continue; /* no fabricated readings/heartbeats without MCU samples */
        }
        if (!CLOUD_UPLOAD_ENABLED || cloudHalted) continue;
        const paw_sample &s = received.sample;
        if (s.rate_hz != SAMPLE_RATE) {
            Serial.println("[Drop] Expected measured 50 Hz; reflash ATmega first; do not relabel another rate.");
            havePrevious = false; count = 0; continue;
        }
        if (havePrevious && s.boot == previous.boot && s.seq == previous.seq) continue;
        bool consecutive = havePrevious && s.boot == previous.boot
            && s.seq > previous.seq && s.seq == previous.seq + 1
            && s.time_ms > previous.time_ms && s.time_ms == previous.time_ms + 20;
        if (!consecutive) {
            if (havePrevious) Serial.println("[Gap] New step session; partial batch discarded, count restarts.");
            session = newSession(s.boot); batchSeq = 0; count = 0;
        }
        previous = s; havePrevious = true;
        batch[count++] = s;
        if (count != BATCH_SAMPLES) continue;
        /* Each JSON is serialized once. Never rebuild a retry with a new RSSI,
         * seq, session ID, timestamp, or validity flag.
         */
        Serial.printf("[Batch] seq=%lu samples=%u queued=%u session=%s\n",
                      (unsigned long)batchSeq, (unsigned)BATCH_SAMPLES,
                      (unsigned)uxQueueMessagesWaiting(sampleQueue), session.c_str());
        const uint32_t uploadStarted = millis();
        const String telemetry = telemetryBody(received);
        bool stepsOK;
        { // Release the large step JSON before serializing the behavior window.
            const String steps = stepBody(batch, session, batchSeq);
            stepsOK = upload("/api/v1/steps", steps, false);
        }
        if (!cloudHalted) (void)upload("/api/v1/telemetry", telemetry, true);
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
    if (!sampleQueue) { Serial.println("[STOP] Queue allocation failed."); for (;;) delay(1000); }
    Serial1.setRxBufferSize(4096);
    Serial1.begin(PAW_UART_BAUD, SERIAL_8N1, ATMEGA_RX_PIN, -1); /* GPIO9 RX; no TX pin */
    if (CLOUD_UPLOAD_ENABLED) {
        cloudHalted = !cloudConfigOK();
        if (cloudHalted) Serial.println("[Config] Fill config.h, CA and verified IMU scales; UART remains active.");
        else {
            WiFi.mode(WIFI_STA); WiFi.setAutoReconnect(true);
            WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
            configTime(0, 0, "pool.ntp.org", "time.nist.gov");
        }
     } else Serial.println("[UART-only] Cloud disabled in config; expect real raw IMU frames below.");
    if (xTaskCreate(uploaderTask, "https_upload", 24576, nullptr, 1, nullptr) != pdPASS) {
        Serial.println("[STOP] Task allocation failed."); for (;;) delay(1000);
    }
}

void loop() {
    static paw_parser parser = {};
    static uint32_t lastLog;
    static paw_sample last = {};
    static uint32_t lastArrival;
    while (Serial1.available()) {
        uint8_t next = (uint8_t)Serial1.read();
        paw_sample s;
        int result = paw_feed(&parser, next, &s);
        if (result < 0) { ++badFrames; continue; }
        if (!result) continue;
        ++goodFrames; last = s; lastArrival = millis();
        Received received = {s, lastArrival};
        if (xQueueSend(sampleQueue, &received, 0) != pdTRUE) ++queueDrops;
    }
    if (millis() - lastLog >= 1000) {
        lastLog = millis();
        Serial.printf("[UART] good=%lu crc_bad=%lu queue_drop=%lu age_ms=%lu seq=%lu raw=%d,%d,%d,%d,%d,%d\n",
            (unsigned long)goodFrames.load(), (unsigned long)badFrames.load(),
            (unsigned long)queueDrops.load(), (unsigned long)(millis() - lastArrival),
            (unsigned long)last.seq, last.raw[0], last.raw[1], last.raw[2],
            last.raw[3], last.raw[4], last.raw[5]);
    }
    delay(1);
}
