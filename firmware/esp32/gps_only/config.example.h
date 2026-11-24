#pragma once
// Copy this file to config.h. Keep passwords and keys out of Git.
static constexpr int GPS_RX_PIN = 9;   // Feather ESP32-S3 pad D9 <- GPS TXO
static constexpr int GPS_TX_PIN = 10;  // Reserved UART TX; leave GPS RXI disconnected
static constexpr unsigned long GPS_BAUD = 9600;
static constexpr uint32_t RECORD_INTERVAL_MS = 2000;
static constexpr size_t MAX_LOG_BYTES = 512 * 1024; // Never overwrite old records
static constexpr bool AUTO_START_RECORDING = true;
static constexpr bool CLOUD_UPLOAD_ENABLED = true;
struct WifiNetwork { const char *ssid; const char *password; };
static constexpr WifiNetwork WIFI_NETWORKS[] = {
    {"YOUR_WIFI_SSID", "YOUR_WIFI_PASSWORD"},
    // {"YOUR_PHONE_HOTSPOT", "YOUR_HOTSPOT_PASSWORD"},
};
static constexpr char CLOUD_ORIGIN[] = "https://paw-pulse-t13.appreciativecalf8.chatgpt.site";
static constexpr char DEVICE_API_KEY[] = "YOUR_PAW_DEVICE_API_KEY";
#include "cloud_ca.h"
