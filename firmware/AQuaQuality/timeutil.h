// timeutil.h - current UTC time from the internet (NTP) and date formatting.
#pragma once
#include <stdint.h>

namespace timeutil {

void begin();                                 // starts NTP synchronisation (needs Wi-Fi)
void loop();                                  // if NTP does not answer: time from our HTTP server
uint32_t nowUtc();                            // seconds since 1970, or 0 if not synchronised yet
void formatIso(uint32_t utc, char out[21]);   // "2026-11-27T10:15:00Z"
void formatDate(uint32_t utc, char out[11]);  // "2026-11-27"

}  // namespace timeutil
