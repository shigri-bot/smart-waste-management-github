/*
 * Smart Bin node - ESP32 + HC-SR04
 * Reads distance to the waste surface, filters bad readings, and POSTs to /api/iot/sensor-data.
 * Copy config.example.h to config.h and fill in your values (config.h is git-ignored).
 *
 * Wiring:  HC-SR04 VCC->5V, GND->GND, TRIG->GPIO 5, ECHO->GPIO 18 through a voltage divider
 *          (ECHO is 5 V, ESP32 pins are 3.3 V tolerant only: 1k + 2k resistor divider).
 * Libraries: ArduinoJson (v7), built-in WiFi / HTTPClient / WiFiClientSecure; optional "DHT sensor library".
 * Full setup guide: docs/hardware/
 */
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <ArduinoJson.h>
#include <time.h>
#include "config.h"
#ifdef USE_DHT22
#include <DHT.h>
DHT dht(4, DHT22);
#endif

const int TRIG_PIN = 5, ECHO_PIN = 18;
const float MIN_CM = 2.0, MAX_CM = 400.0;
const int SAMPLES = 7;                 // median of 7 pings rejects spikes
const int MAX_RETRIES = 4;
#define FIRMWARE_VERSION "esp32-bin-1.2"

float readDistanceOnce() {
  digitalWrite(TRIG_PIN, LOW);  delayMicroseconds(3);
  digitalWrite(TRIG_PIN, HIGH); delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  long us = pulseIn(ECHO_PIN, HIGH, 30000);   // 30 ms timeout ~ 5 m
  if (us == 0) return -1;
  return us * 0.0343f / 2.0f;
}

// Returns median distance in cm, or -1 if the sensor produced no valid reading.
float readDistance() {
  float v[SAMPLES]; int n = 0;
  for (int i = 0; i < SAMPLES; i++) {
    float d = readDistanceOnce();
    if (d >= MIN_CM && d <= MAX_CM) v[n++] = d;
    delay(60);
  }
  if (n < 3) return -1;
  for (int i = 1; i < n; i++) { float k = v[i]; int j = i - 1; while (j >= 0 && v[j] > k) { v[j + 1] = v[j]; j--; } v[j + 1] = k; }
  return v[n / 2];
}

bool connectWifi() {
  if (WiFi.status() == WL_CONNECTED) return true;
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.disconnect();                     // clear a half-open attempt before starting again
  delay(100);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  for (int i = 0; i < 40 && WiFi.status() != WL_CONNECTED; i++) delay(500);
  return WiFi.status() == WL_CONNECTED;
}

String isoNow() {
  time_t now = time(nullptr);
  if (now < 1700000000) return "";             // NTP not synced yet; server stamps the reading
  struct tm t; gmtime_r(&now, &t); char b[25]; strftime(b, sizeof b, "%Y-%m-%dT%H:%M:%SZ", &t); return String(b);
}

// distance < 0 means the sensor failed: send a heartbeat so the dashboard knows the node itself is alive.
bool postReading(float distance) {
  float level = constrain((BIN_EMPTY_CM - distance) / (BIN_EMPTY_CM - BIN_FULL_CM) * 100.0f, 0.0f, 100.0f);
  JsonDocument doc;
  doc["deviceId"] = DEVICE_ID;
  if (distance < 0) doc["sensorError"] = true;
  else {
    doc["distance"] = round(distance * 10) / 10.0;
    doc["wasteLevel"] = round(level * 10) / 10.0; // informational: the server recomputes with its own calibration
  }
#ifdef USE_DHT22
  float t = dht.readTemperature(); if (!isnan(t)) doc["temperature"] = round(t * 10) / 10.0;
#endif
#ifdef BATTERY_PIN
  float volts = analogReadMilliVolts(BATTERY_PIN) / 1000.0f * BATTERY_DIVIDER_RATIO;
  doc["battery"] = (int)constrain((volts - BATTERY_EMPTY_V) / (BATTERY_FULL_V - BATTERY_EMPTY_V) * 100.0f, 0.0f, 100.0f);
#endif
  String ts = isoNow(); if (ts.length()) doc["timestamp"] = ts;
  doc["rssi"] = WiFi.RSSI();                      // connectivity status
  doc["firmware"] = FIRMWARE_VERSION;
  doc["uptime"] = millis() / 1000;
  String body; serializeJson(doc, body);

  WiFiClientSecure secure; HTTPClient http;
  bool https = String(API_URL).startsWith("https");
  if (https) {
#ifdef ROOT_CA
    secure.setCACert(ROOT_CA);
#else
    secure.setInsecure();   // encrypted but unverified: define ROOT_CA in config.h for production
#endif
    http.begin(secure, API_URL);
  }
  else http.begin(API_URL);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", DEVICE_KEY);
  int code = http.POST(body);
  if (code >= 400) Serial.println(http.getString());   // e.g. wrong key (401) or not linked to a bin (409)
  http.end();
  Serial.printf("POST %s -> %d (distance %.1f cm, level %.1f%%)\n", API_URL, code, distance, level);
  return code >= 200 && code < 300;
}

void setup() {
  Serial.begin(115200);
  pinMode(TRIG_PIN, OUTPUT); pinMode(ECHO_PIN, INPUT);
#ifdef USE_DHT22
  dht.begin();
#endif
  configTime(0, 0, "pool.ntp.org");
}

void loop() {
  float d = readDistance();
  if (d < 0) Serial.println("No valid ultrasonic reading - check wiring; reporting a sensor error");
  bool sent = false;
  for (int attempt = 0; attempt < MAX_RETRIES && !sent; attempt++) {
    if (!connectWifi()) { Serial.println("Wi-Fi down, retrying"); delay(2000 << attempt); continue; }
    sent = postReading(d);
    if (!sent) delay(2000 << attempt);            // exponential back-off: 2s, 4s, 8s, 16s
  }
  if (!sent) Serial.println("Giving up this cycle; server will mark the bin offline if this persists");
  delay(SEND_INTERVAL_SEC * 1000UL);
}
