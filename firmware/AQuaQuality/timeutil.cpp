// timeutil.cpp - see timeutil.h.
#include "timeutil.h"
#include <Arduino.h>
#include <WiFi.h>
#include <sys/time.h>
#include <time.h>
#include "config.h"

namespace timeutil {

// Before NTP answers, the ESP32 clock starts at 1970. Any time before 2026 means "not set".
static const uint32_t EARLIEST_VALID_UTC = 1767225600UL;  // 2026-01-01

void begin() {
  configTime(0, 0, NTP_SERVER, NTP_SERVER2, NTP_SERVER3);
  Serial.println("[time] NTP started; HTTP fallback after 10 s of Wi-Fi if still unsynchronized");
}

// ---- Fallback when NTP is blocked: the "Date:" header of an HTTP answer -----------------------

// Days since 1970-01-01 of a calendar date (proleptic Gregorian).
static int32_t daysFromCivil(int y, int m, int d) {
  y -= m <= 2;
  int32_t era = (y >= 0 ? y : y - 399) / 400;
  int32_t yoe = y - era * 400;
  int32_t doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  int32_t doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + doe - 719468;
}

// "Sat, 28 Nov 2026 12:56:08 GMT" -> seconds since 1970 (0 if it cannot be read).
static uint32_t parseHttpDate(const String& v) {
  static const char* MONTHS = "JanFebMarAprMayJunJulAugSepOctNovDec";
  int day, year, h, mi, s;
  char mon[4] = {0};
  if (sscanf(v.c_str(), "%*3s, %d %3s %d %d:%d:%d", &day, mon, &year, &h, &mi, &s) != 6) return 0;
  const char* p = strstr(MONTHS, mon);
  if (!p) return 0;
  int month = (p - MONTHS) / 3 + 1;
  return (uint32_t)(daysFromCivil(year, month, day) * 86400L + h * 3600L + mi * 60L + s);
}

// Asks our server (plain HTTP) for its time. Short timeouts: loop() (and the alarm) waits at most ~2 s.
static bool timeFromHttp() {
  WiFiClient client;
  if (!client.connect(TIME_HTTP_HOST, 80, 1000)) return false;
  client.printf("HEAD /api/health HTTP/1.0\r\nHost: %s\r\nConnection: close\r\n\r\n", TIME_HTTP_HOST);
  uint32_t start = millis();
  uint32_t utc = 0;
  while (millis() - start < 1000 && (client.connected() || client.available())) {
    if (!client.available()) { delay(10); continue; }
    String line = client.readStringUntil('\n');
    if (line.startsWith("Date:") || line.startsWith("date:")) { utc = parseHttpDate(line.substring(5)); break; }
    if (line.length() <= 1) break;  // end of the headers
  }
  client.stop();
  if (utc < EARLIEST_VALID_UTC) return false;
  struct timeval tv = {(time_t)utc, 0};
  settimeofday(&tv, nullptr);
  return true;
}

void loop() {
  static uint32_t lastTryMs = 0;
  static uint32_t wifiSinceMs = 0;
  static bool reportedSync = false;
  uint32_t utc = nowUtc();
  if (utc != 0) {
    if (!reportedSync) {
      char iso[21];
      formatIso(utc, iso);
      Serial.printf("[time] clock synchronized: %s; saving and telemetry enabled\n", iso);
      reportedSync = true;
    }
    return;
  }
  if (WiFi.status() != WL_CONNECTED) { wifiSinceMs = 0; return; }
  if (wifiSinceMs == 0) wifiSinceMs = millis();
  // Give NTP 10 s after Wi-Fi connects, then try HTTP every 15 s until the time is known.
  if (millis() - wifiSinceMs < 10000 || (lastTryMs != 0 && millis() - lastTryMs < 15000)) return;
  lastTryMs = millis();
  if (timeFromHttp()) Serial.printf("[time] NTP not reachable: time taken from http://%s (%lu)\n", TIME_HTTP_HOST, (unsigned long)nowUtc());
  else Serial.println("[time] no NTP and no HTTP time yet, retrying");
}

uint32_t nowUtc() {
  uint32_t now = (uint32_t)time(nullptr);
  return now >= EARLIEST_VALID_UTC ? now : 0;
}

void formatIso(uint32_t utc, char out[21]) {
  time_t t = utc;
  struct tm parts;
  gmtime_r(&t, &parts);
  strftime(out, 21, "%Y-%m-%dT%H:%M:%SZ", &parts);
}

void formatDate(uint32_t utc, char out[11]) {
  time_t t = utc;
  struct tm parts;
  gmtime_r(&t, &parts);
  strftime(out, 11, "%Y-%m-%d", &parts);
}

}  // namespace timeutil
