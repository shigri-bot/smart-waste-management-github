/*
 * Vehicle GPS tracker - ESP32 + NEO-6M, sends over Wi-Fi (use a 4G pocket router / hotspot in the vehicle).
 * Fixes are queued in RAM while the network is down and uploaded oldest-first (about 1 hour; lost on power-off).
 *
 * Wiring:  NEO-6M VCC->3V3 (or 5V if your breakout has a regulator), GND->GND, TX->GPIO 16, RX->GPIO 17.
 * Libraries: TinyGPSPlus (Mikal Hart), ArduinoJson (v7). Guide: docs/hardware/
 */
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <ArduinoJson.h>
#include <TinyGPSPlus.h>
#include <time.h>
#include "config.h"

#define FIRMWARE_VERSION "esp32-gps-1.0"
const int GPS_RX = 16, GPS_TX = 17;
const unsigned long GPS_BAUD = 9600;

struct Fix { double lat, lng; float speed, course, hdop; uint8_t sats; time_t at; };
const int QUEUE_SIZE = 360;
Fix queueBuf[QUEUE_SIZE];
int qHead = 0, qCount = 0;

TinyGPSPlus gps;
HardwareSerial gpsSerial(2);
unsigned long lastSample = 0, lastSend = 0, lastHeartbeat = 0, lastWifiTry = 0, holdUntil = 0;
unsigned long backoff = 2000;

void pushFix(const Fix &f) {
  if (qCount == QUEUE_SIZE) { qHead = (qHead + 1) % QUEUE_SIZE; qCount--; }   // full: drop the oldest
  queueBuf[(qHead + qCount) % QUEUE_SIZE] = f;
  qCount++;
}
void popFix() { qHead = (qHead + 1) % QUEUE_SIZE; qCount--; }

// GPS date/time is already UTC.
time_t gpsEpoch() {
  if (!gps.date.isValid() || !gps.time.isValid() || gps.date.year() < 2024) return 0;
  struct tm t = {};
  t.tm_year = gps.date.year() - 1900; t.tm_mon = gps.date.month() - 1; t.tm_mday = gps.date.day();
  t.tm_hour = gps.time.hour(); t.tm_min = gps.time.minute(); t.tm_sec = gps.time.second();
  return mktime(&t);                                 // TZ is set to UTC0 in setup()
}
bool hasFix() { return gps.location.isValid() && gps.location.age() < 2000 && gpsEpoch() > 0; }

void sample() {
  float speed = gps.speed.isValid() ? gps.speed.kmph() : 0;
  unsigned long interval = (speed > 3 ? MOVING_INTERVAL_SEC : STOPPED_INTERVAL_SEC) * 1000UL;
  if (lastSample && millis() - lastSample < interval) return;
  lastSample = millis();
  Fix f;
  f.lat = gps.location.lat(); f.lng = gps.location.lng(); f.speed = speed;
  f.course = gps.course.isValid() ? gps.course.deg() : -1;
  f.hdop = gps.hdop.isValid() ? gps.hdop.hdop() : -1;
  f.sats = gps.satellites.isValid() ? gps.satellites.value() : 0;
  f.at = gpsEpoch();
  pushFix(f);
}

void addDeviceInfo(JsonDocument &doc) {
  doc["deviceId"] = DEVICE_ID;
  if (strlen(VEHICLE_ID)) doc["vehicleId"] = VEHICLE_ID;
  doc["rssi"] = WiFi.RSSI();
  doc["firmware"] = FIRMWARE_VERSION;
  doc["uptime"] = millis() / 1000;
#ifdef BATTERY_PIN
  float volts = analogReadMilliVolts(BATTERY_PIN) / 1000.0f * BATTERY_DIVIDER_RATIO;
  doc["battery"] = (int)constrain((volts - BATTERY_EMPTY_V) / (BATTERY_FULL_V - BATTERY_EMPTY_V) * 100.0f, 0.0f, 100.0f);
#endif
}

int post(const String &body) {
  WiFiClientSecure secure; HTTPClient http;
  if (String(API_URL).startsWith("https")) {
#ifdef ROOT_CA
    secure.setCACert(ROOT_CA);
#else
    secure.setInsecure();                            // encrypted but unverified
#endif
    http.begin(secure, API_URL);
  } else http.begin(API_URL);
  http.setConnectTimeout(4000); http.setTimeout(5000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", DEVICE_KEY);
  int code = http.POST(body);
  if (code >= 400) Serial.println(http.getString());
  http.end();
  return code;
}

// Decide what to do with the server's answer. Returns true when the item is finished with.
bool handle(int code) {
  if (code >= 200 && code < 300) { backoff = 2000; return true; }
  if (code == 401 || code == 403 || code == 409) {   // key / assignment problem: keep data, retry slowly
    Serial.println("Check device key, device type and vehicle assignment");
    holdUntil = millis() + 60000; return false;
  }
  if (code >= 400 && code < 500 && code != 408 && code != 429) return true;   // this reading is bad: drop it
  holdUntil = millis() + backoff;                    // network, server error or rate limit
  backoff = min(backoff * 2, 60000UL);
  return false;
}

void sendNext() {
  if ((long)(millis() - holdUntil) < 0 || millis() - lastSend < 700) return;   // stays under the server's 120/min
  if (qCount) {
    const Fix &f = queueBuf[qHead];
    JsonDocument doc; addDeviceInfo(doc);
    doc["latitude"] = f.lat; doc["longitude"] = f.lng;
    doc["speed"] = round(f.speed * 10) / 10.0;
    if (f.course >= 0) doc["heading"] = round(f.course);
    if (f.hdop >= 0) doc["hdop"] = round(f.hdop * 10) / 10.0;
    doc["satellites"] = f.sats;
    char ts[25]; struct tm t; gmtime_r(&f.at, &t); strftime(ts, sizeof ts, "%Y-%m-%dT%H:%M:%SZ", &t);
    doc["timestamp"] = ts;
    String body; serializeJson(doc, body);
    int code = post(body); lastSend = millis();
    Serial.printf("fix %.6f,%.6f -> %d (queued %d)\n", f.lat, f.lng, code, qCount);
    if (handle(code)) popFix();
  } else if (!hasFix() && millis() - lastHeartbeat > 30000) {   // online, but no satellites yet
    JsonDocument doc; addDeviceInfo(doc);
    doc["fix"] = false;
    doc["satellites"] = gps.satellites.isValid() ? gps.satellites.value() : 0;
    String body; serializeJson(doc, body);
    lastHeartbeat = lastSend = millis();
    int code = post(body);
    Serial.printf("no fix (GPS chars received: %lu) -> %d\n", gps.charsProcessed(), code);
    handle(code);
  }
}

void setup() {
  Serial.begin(115200);
  setenv("TZ", "UTC0", 1); tzset();
  gpsSerial.setRxBufferSize(2048);                   // do not lose NMEA while an HTTP request blocks
  gpsSerial.begin(GPS_BAUD, SERIAL_8N1, GPS_RX, GPS_TX);
  WiFi.mode(WIFI_STA); WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASS); lastWifiTry = millis();
}

void loop() {
  while (gpsSerial.available()) gps.encode(gpsSerial.read());
  if (hasFix()) sample();
  if (WiFi.status() != WL_CONNECTED) {
    if (millis() - lastWifiTry > 20000) { lastWifiTry = millis(); WiFi.disconnect(); WiFi.begin(WIFI_SSID, WIFI_PASS); }
    return;                                          // keep sampling into the queue while offline
  }
  sendNext();
}
