#pragma once
// Copy to config.h (do not commit). Device key is shown once when the bin is created in the dashboard.
#define WIFI_SSID "your-wifi"
#define WIFI_PASS "your-password"
#define API_URL   "http://192.168.1.10:5000/api/iot/sensor-data"   // use https:// in production
#define DEVICE_ID "BIN-001"
#define DEVICE_KEY "paste-device-key-here"
#define BIN_EMPTY_CM 100.0   // sensor -> bottom of empty bin
#define BIN_FULL_CM  0.0     // sensor -> surface when full (keep >= 5 for the HC-SR04 blind zone)
#define SEND_INTERVAL_SEC 300
