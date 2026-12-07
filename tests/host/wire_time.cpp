// PC replacement of timeutil.cpp (no NTP on a PC): only the formatting is needed by messages.cpp.
#include <stdio.h>
#include <time.h>
#include "timeutil.h"

namespace timeutil {
void begin() {}
uint32_t nowUtc() { return 0; }
void formatIso(uint32_t utc, char out[21]) {
  time_t t = utc;
  struct tm tmv;
  gmtime_s(&tmv, &t);
  strftime(out, 21, "%Y-%m-%dT%H:%M:%SZ", &tmv);
}
void formatDate(uint32_t utc, char out[11]) {
  time_t t = utc;
  struct tm tmv;
  gmtime_s(&tmv, &t);
  strftime(out, 11, "%Y-%m-%d", &tmv);
}
}  // namespace timeutil
