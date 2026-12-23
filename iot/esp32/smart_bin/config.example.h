#pragma once
// Copy this file to config.h (same folder) and fill it in. config.h is git-ignored: never publish it.
#define WIFI_SSID "your-wifi"                  // ESP32 supports 2.4 GHz Wi-Fi only
#define WIFI_PASS "your-password"
// The PC running the backend, by its LAN IP. "localhost" will NOT work from the ESP32. Use https:// in production.
#define API_URL   "http://192.168.1.10:5000/api/iot/sensor-data"
#define DEVICE_ID "BIN-013"                    // exactly as registered in the dashboard
#define DEVICE_KEY "paste-device-key-here"     // shown once when the device is created
#define BIN_EMPTY_CM 100.0                     // sensor -> bottom of the empty bin (also set on the bin in the dashboard)
#define BIN_FULL_CM  5.0                       // sensor -> surface when full (the HC-SR04 cannot see closer than ~2 cm)
#define SEND_INTERVAL_SEC 300                  // keep below the dashboard's "sensor offline after" (15 min)

// For https:// paste your server's root CA certificate (PEM). Without it the connection is encrypted but NOT verified.
// #define ROOT_CA "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----\n"

// Optional DHT22 temperature sensor on GPIO 4 (needs "DHT sensor library" by Adafruit)
// #define USE_DHT22
// Optional battery monitor: battery -> divider -> GPIO 34. RATIO = (R1+R2)/R2
// #define BATTERY_PIN 34
// #define BATTERY_DIVIDER_RATIO 2.0
// #define BATTERY_EMPTY_V 3.3
// #define BATTERY_FULL_V  4.2
