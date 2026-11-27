// timeutil.cpp - see timeutil.h.
#include "timeutil.h"
#include <Arduino.h>
#include <time.h>
#include "config.h"

namespace timeutil {

// Before NTP answers, the ESP32 clock starts at 1970. Any time before 2026 means "not set".
static const uint32_t EARLIEST_VALID_UTC = 1767225600UL;  // 2026-01-01

void begin() { configTime(0, 0, NTP_SERVER); }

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
