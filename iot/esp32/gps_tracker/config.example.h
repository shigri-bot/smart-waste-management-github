#pragma once
// Copy this file to config.h (same folder) and fill it in. config.h is git-ignored.
#define WIFI_SSID "vehicle-hotspot"            // a 4G pocket router or phone hotspot in the vehicle (2.4 GHz)
#define WIFI_PASS "your-password"
// On the road this must be reachable from the internet (HTTPS). A LAN IP only works near your router.
#define API_URL   "http://192.168.1.10:5000/api/iot/vehicle-location"
#define DEVICE_ID "GPS-VEHICLE-001"            // exactly as registered in the dashboard
#define DEVICE_KEY "paste-device-key-here"
#define VEHICLE_ID ""                          // optional cross-check: registration number, e.g. "ICT-1024"
#define MOVING_INTERVAL_SEC 10
#define STOPPED_INTERVAL_SEC 45                // keep below the dashboard's "tracker offline after" (120 s)

// #define ROOT_CA "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----\n"   // verify HTTPS
// #define BATTERY_PIN 34
// #define BATTERY_DIVIDER_RATIO 2.0
// #define BATTERY_EMPTY_V 3.3
// #define BATTERY_FULL_V  4.2
