#pragma once
/* Copy to config.h and fill locally. Do not commit real credentials. */
struct WifiNetwork { const char *ssid; const char *password; };
static constexpr WifiNetwork WIFI_NETWORKS[] = {
    {"YOUR_WIFI_SSID", "YOUR_WIFI_PASSWORD"},
};
static constexpr char DEVICE_API_KEY[] = "YOUR_PAW_DEVICE_API_KEY";
static constexpr char CLOUD_ORIGIN[] = "https://paw-pulse-t13.appreciativecalf8.chatgpt.site";

/* GTS Root R4 for the site's chain verified on 2026-11-13.
 * Re-check the trust anchor if the hosting certificate chain changes. */
#include "cloud_ca.h"

/* EXAMPLE ONLY: LSM6DSO, +/-2 g -> 0.000061 g/LSB;
 * +/-250 dps -> 0.00875 dps/LSB. Confirm your actual CTRL1_XL/CTRL2_G.
 * These defaults are deliberately disabled until hardware is checked.
 */
static constexpr bool IMU_SCALE_CONFIRMED = false;
static constexpr float ACCEL_G_PER_LSB = 0.000061f;
static constexpr float GYRO_DPS_PER_LSB = 0.00875f;
static constexpr bool CLOUD_UPLOAD_ENABLED = false; /* UART-only first */
