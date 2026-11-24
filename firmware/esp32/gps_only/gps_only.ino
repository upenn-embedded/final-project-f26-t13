/* GPS-only outdoor recorder and HTTPS uploader. Arduino-ESP32 3.x.
 * UART RX stays in loop(); WiFi/TLS run in a separate task, including on single-core boards.
 * LittleFS retains ALL captured records, including successfully uploaded ones.
 */
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiMulti.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <LittleFS.h>
#include <Preferences.h>
#include <cJSON.h>
#include <esp_system.h>
#include <esp_timer.h>
#include <sys/time.h>
#include <time.h>
#include <atomic>
#include "gps_payload.h"
#if __has_include("config.h")
#include "config.h"
#else
#include "config.example.h"
#endif

static constexpr char LOG_PATH[] = "/gps.ndjson";
static constexpr size_t BODY_CAPACITY = 1200;
static SemaphoreHandle_t diskMutex;
static SemaphoreHandle_t consoleMutex;
static Preferences prefs;
static bool fsReady, recording, wifiConfigured, cloudConfigured;
static std::atomic<unsigned> lastWifiDisconnectReason{0};
static std::atomic<bool> wifiScanRequested{true};
static std::atomic<bool> uploadEnabled{CLOUD_UPLOAD_ENABLED}, uploadHalted{false};
static std::atomic<uint32_t> uploadCursor{0};
static char bootId[40];
static uint32_t sequence, savedCount;
static WiFiMulti wifiMulti;

class BoundedResponse : public Stream {
public:
    String body;
    bool overflow = false;
    int available() override { return 0; }
    int read() override { return -1; }
    int peek() override { return -1; }
    void flush() override {}
    size_t write(uint8_t c) override { return write(&c, 1); }
    size_t write(const uint8_t *p, size_t n) override {
        if (n > 4096U - body.length()) { overflow = true; return 0; }
        return body.concat((const char *)p, n) ? n : 0;
    }
};

static void stopWithError(const char *message) {
    recording = false;
    Serial.printf("[STOP recording] %s; existing data retained.\n", message);
}

static size_t logSize() {
    if (!fsReady) return 0;
    xSemaphoreTake(diskMutex, portMAX_DELAY);
    File f = LittleFS.open(LOG_PATH, FILE_READ);
    size_t size = f ? f.size() : 0;
    f.close();
    xSemaphoreGive(diskMutex);
    return size;
}

static bool appendRecord(const char *body, size_t length) {
    xSemaphoreTake(diskMutex, portMAX_DELAY);
    File f = LittleFS.open(LOG_PATH, FILE_APPEND);
    bool ok = f && f.size() + length + 1 <= MAX_LOG_BYTES &&
              LittleFS.usedBytes() + length + 8192 < LittleFS.totalBytes();
    if (ok) {
        ok = f.write((const uint8_t *)body, length) == length && f.write('\n') == 1;
        f.flush();
    }
    f.close();
    xSemaphoreGive(diskMutex);
    return ok;
}

// Commit only after accepted:true. Power loss before this commit causes a safe identical retry.
static bool commitCursor(uint32_t cursor) {
    if (prefs.putULong("cursor", cursor) != sizeof(uint32_t)) {
        uploadHalted = true;
        xSemaphoreTake(consoleMutex, portMAX_DELAY);
        Serial.println("[STOP upload] Could not persist cursor. Fix storage then RETRY.");
        xSemaphoreGive(consoleMutex);
        return false;
    }
    uploadCursor = cursor;
    return true;
}

// 0: no complete line, 1: complete body, 2: damaged/blank line (preserved for export).
static int readNext(char *body, uint32_t &nextCursor) {
    xSemaphoreTake(diskMutex, portMAX_DELAY);
    File f = LittleFS.open(LOG_PATH, FILE_READ);
    if (!f || !f.seek(uploadCursor.load())) {
        f.close(); xSemaphoreGive(diskMutex); return 0;
    }
    size_t length = 0;
    bool complete = false, overflow = false;
    while (f.available()) {
        int c = f.read();
        if (c == '\n') { complete = true; break; }
        if (length < BODY_CAPACITY - 1) body[length++] = (char)c;
        else overflow = true;
    }
    nextCursor = f.position();
    f.close();
    xSemaphoreGive(diskMutex);
    body[length] = '\0';
    if (!complete) return 0;
    if (!length || overflow) return 2;
    cJSON *parsed = cJSON_Parse(body);
    const bool valid = cJSON_IsObject(parsed);
    cJSON_Delete(parsed);
    return valid ? 1 : 2;
}

static bool postRecord(const char *body) {
    WiFiClientSecure tls;
    HTTPClient http;
    tls.setCACert(ROOT_CA_PEM);
    tls.setHandshakeTimeout(5);
    http.setConnectTimeout(5000);
    http.setTimeout(5000);
    http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
    if (!http.begin(tls, String(CLOUD_ORIGIN) + "/api/v1/telemetry")) return false;
    http.addHeader("Content-Type", "application/json");
    http.addHeader("Authorization", String("Bearer ") + DEVICE_API_KEY);
    const int status = http.POST((uint8_t *)body, strlen(body));
    BoundedResponse response;
    int transferred = status > 0 ? http.writeToStream(&response) : -1;
    cJSON *root = transferred >= 0 && !response.overflow ? cJSON_Parse(response.body.c_str()) : nullptr;
    const bool accepted = status == 200 && cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(root, "accepted"));
    cJSON_Delete(root);
    http.end();
    xSemaphoreTake(consoleMutex, portMAX_DELAY);
    Serial.printf("[HTTPS] status=%d accepted=%d cursor=%lu\n", status, accepted,
                  (unsigned long)uploadCursor.load());
    if (!accepted && ((status >= 300 && status < 400) ||
        (status >= 400 && status < 500 && status != 408 && status != 429))) {
        uploadHalted = true;
        Serial.printf("[STOP upload] Check URL/key/schema. Original record retained. %s\n",
                      response.body.substring(0, 200).c_str());
    }
    xSemaphoreGive(consoleMutex);
    // This logger does not execute or acknowledge collar commands.
    return accepted;
}

static void reportSavedHotspots() {
    const int count = WiFi.scanNetworks(false, true);
    xSemaphoreTake(consoleMutex, portMAX_DELAY);
    Serial.printf("[WiFi scan] visible_count=%d (ESP32-S3 scans 2.4GHz)\n", count);
    for (const auto &network : WIFI_NETWORKS) {
        if (!network.ssid || !*network.ssid || !strcmp(network.ssid, "YOUR_WIFI_SSID")) continue;
        bool found = false;
        for (int i = 0; i < count; ++i) {
            if (WiFi.SSID(i) != network.ssid) continue;
            Serial.printf("[WiFi scan] saved SSID=\"%s\" visible=1 RSSI=%d channel=%d auth=%d\n",
                          network.ssid, (int)WiFi.RSSI(i), (int)WiFi.channel(i), (int)WiFi.encryptionType(i));
            found = true;
        }
        if (!found) Serial.printf("[WiFi scan] saved SSID=\"%s\" visible=0\n", network.ssid);
    }
    xSemaphoreGive(consoleMutex);
    WiFi.scanDelete();
}

static void networkTask(void *) {
    uint32_t backoff = 1000;
    bool wasConnected = false, reportedClockWait = false;
    char body[BODY_CAPACITY];
    for (;;) {
        if (!wifiConfigured) {
            vTaskDelay(pdMS_TO_TICKS(500)); continue;
        }
        if (wifiScanRequested.exchange(false)) reportSavedHotspots();
        // Wi-Fi association must not depend on Flash, GPS fix, the API key or upload state.
        const int wifiState = wifiMulti.run(30000);
        if (wifiState != WL_CONNECTED) {
            wasConnected = false;
            xSemaphoreTake(consoleMutex, portMAX_DELAY);
            Serial.printf("[WiFi] Not connected: status=%d disconnect_reason=%u. Check hotspot visibility, SSID/password and 2.4GHz.\n",
                          wifiState, lastWifiDisconnectReason.load());
            xSemaphoreGive(consoleMutex);
            vTaskDelay(pdMS_TO_TICKS(2000)); continue;
        }
        if (!wasConnected) {
            xSemaphoreTake(consoleMutex, portMAX_DELAY);
            Serial.printf("[WiFi] Connected to %s; IP=%s RSSI=%d\n", WiFi.SSID().c_str(),
                          WiFi.localIP().toString().c_str(), WiFi.RSSI());
            xSemaphoreGive(consoleMutex);
            wasConnected = true;
        }
        if (!cloudConfigured || !uploadEnabled || uploadHalted) {
            vTaskDelay(pdMS_TO_TICKS(500)); continue;
        }
        if (time(nullptr) < 1700000000) {
            if (!reportedClockWait) {
                xSemaphoreTake(consoleMutex, portMAX_DELAY);
                Serial.println("[Time] WiFi connected; waiting for SNTP or valid GPS UTC before HTTPS.");
                xSemaphoreGive(consoleMutex);
                reportedClockWait = true;
            }
            vTaskDelay(pdMS_TO_TICKS(1000)); continue;
        }
        reportedClockWait = false;
        uint32_t nextCursor = 0;
        int state = readNext(body, nextCursor);
        if (!state) { vTaskDelay(pdMS_TO_TICKS(500)); continue; }
        if (state == 2) {
            xSemaphoreTake(consoleMutex, portMAX_DELAY);
            Serial.printf("[Recovery] Skipped damaged/blank line at byte %lu; export retains it.\n",
                          (unsigned long)uploadCursor.load());
            xSemaphoreGive(consoleMutex);
            commitCursor(nextCursor);
            continue;
        }
        if (postRecord(body)) {
            commitCursor(nextCursor);
            backoff = 1000;
            vTaskDelay(pdMS_TO_TICKS(1000)); // Matches current API's next_upload_ms.
        } else {
            vTaskDelay(pdMS_TO_TICKS(backoff));
            backoff = backoff >= 15000 ? 30000 : backoff * 2;
        }
    }
}

static bool configureWiFi() {
    size_t count = 0;
    for (const auto &network : WIFI_NETWORKS) {
        if (!network.ssid || !*network.ssid || !strcmp(network.ssid, "YOUR_WIFI_SSID")) continue;
        if (wifiMulti.addAP(network.ssid, network.password)) ++count;
        else Serial.println("[WiFi] Saved network rejected: check SSID/password byte lengths.");
    }
    Serial.printf("[WiFi] %u saved networks configured; passwords are not logged.\n", (unsigned)count);
    if (!count) { Serial.println("[WiFi] No usable network in config.h."); return false; }
    WiFi.onEvent([](WiFiEvent_t, WiFiEventInfo_t info) {
        // The callback runs in another task; let networkTask print under the console mutex.
        lastWifiDisconnectReason = info.wifi_sta_disconnected.reason;
    }, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(false);
    // Dedicated USB-powered GPS logger: prefer a continuous Wi-Fi radio over modem sleep.
    // This is a compatibility trial for observed iPhone timeout disconnects, not proof of their cause.
    WiFi.setSleep(false);
    Serial.println("[WiFi] Modem sleep disabled; connection wait is 30 seconds per attempt.");
    configTzTime("UTC0", "pool.ntp.org", "time.nist.gov");
    return true;
}

static bool cloudSettingsOK() {
    if (!CLOUD_UPLOAD_ENABLED) return false;
    const size_t keyLength = strlen(DEVICE_API_KEY);
    if (keyLength < 32 || keyLength > 256 || strncmp(CLOUD_ORIGIN, "https://", 8)) return false;
    for (const char *p = DEVICE_API_KEY; *p; ++p) {
        if (!isalnum((unsigned char)*p) && *p != '_' && *p != '-') return false;
    }
    return true;
}

static void setClockFromGps(const GpsFix &fix) {
    if (time(nullptr) >= 1700000000) return;
    struct tm utc = {};
    utc.tm_year = fix.year - 1900; utc.tm_mon = fix.month - 1; utc.tm_mday = fix.day;
    utc.tm_hour = fix.hour; utc.tm_min = fix.minute; utc.tm_sec = fix.second;
    struct timeval tv = {mktime(&utc), fix.millis * 1000};
    settimeofday(&tv, nullptr); // Makes verified TLS possible even without SNTP access.
}

static void status() {
    Serial.printf("[STATUS] fs=%d recording=%d saved_this_boot=%lu bytes=%u/%u cursor=%lu "
                  "cloud_configured=%d upload_enabled=%d halted=%d wifi_configured=%d wifi=%d\n",
                  fsReady, recording, (unsigned long)savedCount, (unsigned)logSize(),
                  (unsigned)MAX_LOG_BYTES, (unsigned long)uploadCursor.load(),
                  cloudConfigured, uploadEnabled.load(), uploadHalted.load(), wifiConfigured, (int)WiFi.status());
}

static void command(const String &cmd) {
    if (cmd == "STOP") { recording = false; Serial.println("[Record] Stopped; uploads may continue."); }
    else if (cmd == "START") {
        recording = fsReady;
        Serial.println(recording ? "[Record] Started; waiting for fresh real fixes." : "[Record] Flash unavailable.");
    } else if (cmd == "STATUS") status();
    else if (cmd == "WIFI SCAN") { wifiScanRequested = true; Serial.println("[WiFi] Saved-hotspot scan requested."); }
    else if (cmd == "UPLOAD OFF") { uploadEnabled = false; Serial.println("[Upload] Paused after any in-flight request."); }
    else if (cmd == "UPLOAD ON") { uploadEnabled = true; Serial.println("[Upload] Enabled if cloud configured."); }
    else if (cmd == "RETRY") { uploadHalted = false; Serial.println("[Upload] Retrying original pending record."); }
    else if (cmd == "EXPORT") {
        recording = false; // Avoid missing points silently during a long USB dump.
        if (!fsReady) { Serial.println("[Export] Flash unavailable."); return; }
        xSemaphoreTake(diskMutex, portMAX_DELAY);
        xSemaphoreTake(consoleMutex, portMAX_DELAY);
        File f = LittleFS.open(LOG_PATH, FILE_READ);
        Serial.println("--- GPS NDJSON BEGIN ---");
        uint8_t buffer[256];
        while (f && f.available()) {
            size_t n = f.read(buffer, sizeof buffer);
            if (!n) break;
            Serial.write(buffer, n);
            delay(1);
        }
        f.close();
        Serial.println("--- GPS NDJSON END ---");
        xSemaphoreGive(consoleMutex);
        xSemaphoreGive(diskMutex);
        Serial.println("[Export] Recording remains stopped. Send START to resume.");
    } else if (cmd == "FORMAT" && !fsReady) {
        // Explicit one-time initialization on a fresh board. Never auto-format on mount failure.
        if (LittleFS.begin(true)) { Serial.println("[Flash] Initialized. Rebooting."); delay(100); ESP.restart(); }
        else Serial.println("[Flash] Initialization failed. Select a partition scheme with filesystem space.");
    } else Serial.println("Commands: STATUS | WIFI SCAN | START | STOP | EXPORT | UPLOAD ON | UPLOAD OFF | RETRY. FORMAT only if unmounted.");
}

void setup() {
    Serial.begin(115200);
    delay(500);
    Serial.println("Paw Pulse GPS-only: UART -> Flash -> HTTPS; no other sensors.");
    setenv("TZ", "UTC0", 1); tzset();
    diskMutex = xSemaphoreCreateMutex();
    consoleMutex = xSemaphoreCreateMutex();
    if (!diskMutex || !consoleMutex) { Serial.println("[FATAL] No mutex."); for (;;) delay(1000); }
    snprintf(bootId, sizeof bootId, "gps-%08lx%08lx%08lx%08lx", (unsigned long)esp_random(),
             (unsigned long)esp_random(), (unsigned long)esp_random(), (unsigned long)esp_random());
    fsReady = LittleFS.begin(false);
    if (fsReady) {
        // Isolate an interrupted final write so later records remain separate JSON lines.
        File f = LittleFS.open(LOG_PATH, FILE_READ);
        bool partial = false;
        if (f && f.size()) { f.seek(f.size() - 1); partial = f.read() != '\n'; }
        f.close();
        if (partial) {
            f = LittleFS.open(LOG_PATH, FILE_APPEND);
            if (!f || f.write('\n') != 1) fsReady = false;
            f.close();
            Serial.println("[Recovery] Interrupted tail isolated; inspect EXPORT for an incomplete last record.");
        }
    }
    if (!fsReady) Serial.println("[Flash] Not mounted. Fresh board: send FORMAT once. Existing data: recover before formatting.");
    bool prefsReady = prefs.begin("gps-upload", false);
    if (prefsReady) uploadCursor = prefs.getULong("cursor", 0);
    if (uploadCursor > logSize()) uploadCursor = 0; // Lost/erased log; unchanged old requests are deduplicated.
    recording = fsReady && AUTO_START_RECORDING;
    Serial1.setRxBufferSize(4096);
    Serial1.begin(GPS_BAUD, SERIAL_8N1, GPS_RX_PIN, GPS_TX_PIN);
    wifiConfigured = configureWiFi();
    cloudConfigured = fsReady && prefsReady && cloudSettingsOK();
    if (!cloudConfigured) Serial.println("[Cloud] Disabled or config/storage missing; local recording still works.");
    if (xTaskCreate(networkTask, "gps_https", 16384, nullptr, 1, nullptr) != pdPASS)
        Serial.println("[Cloud] Task allocation failed; local recording still works.");
    status();
}

void loop() {
    static RmcParser parser;
    static uint32_t lastSavedAt, lastFixAt, lastReportAt, uartBytes;
    static bool haveSaved, haveFix;
    static char lastUtc[25] = {};
    static String serialCommand;
    while (Serial.available()) {
        char c = (char)Serial.read();
        if (c == '\n' || c == '\r') {
            serialCommand.trim();
            if (serialCommand.length()) command(serialCommand);
            serialCommand = "";
        } else if (serialCommand.length() < 40) serialCommand += c;
    }
    while (Serial1.available()) {
        GpsFix fix;
        ++uartBytes;
        if (!parser.feed((char)Serial1.read(), fix)) continue;
        const uint32_t now = millis();
        haveFix = true; lastFixAt = now;
        setClockFromGps(fix);
        if (!recording || (haveSaved && now - lastSavedAt < RECORD_INTERVAL_MS) || !strcmp(fix.utc, lastUtc)) continue;
        char rssi[16] = "null", body[BODY_CAPACITY];
        if (WiFi.status() == WL_CONNECTED) snprintf(rssi, sizeof rssi, "%d", WiFi.RSSI());
        size_t length = gpsPayload(body, sizeof body, fix, bootId, sequence,
                                   (uint64_t)esp_timer_get_time() / 1000, rssi);
        if (!length || !appendRecord(body, length)) {
            stopWithError("Flash full or write failed"); continue;
        }
        ++sequence; ++savedCount; haveSaved = true; lastSavedAt = now;
        memcpy(lastUtc, fix.utc, sizeof lastUtc);
        Serial.printf("[GPS saved] seq=%lu UTC=%s lat=%.6f lon=%.6f\n", (unsigned long)(sequence - 1),
                      fix.utc, fix.latitude_e6 / 1000000.0, fix.longitude_e6 / 1000000.0);
    }
    if (millis() - lastReportAt >= 10000) {
        lastReportAt = millis();
        Serial.printf("[GPS] rx_bytes=%lu recent_real_fix=%d (no stale/no-fix points are recorded)\n",
                      (unsigned long)uartBytes, haveFix && millis() - lastFixAt < 3000);
        status();
    }
    delay(1);
}
