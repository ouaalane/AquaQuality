// hourly_history.cpp - see hourly_history.h.
#include "hourly_history.h"
#include <string.h>
#include "rf_model.h"  // crc32Update

static const uint32_t HOUR = 3600;
static const uint16_t MAX_RUN = 60000;  // enough for any horizon tier

void HourlyHistory::clear() {
  hourStart_ = 0;
  head_ = 0;
  lastHourEnd_ = 0;
  for (int p = 0; p < SERIES_COUNT; p++) {
    sum_[p] = 0;
    count_[p] = 0;
    run_[p] = 0;
    for (int i = 0; i < WINDOW; i++) ring_[p][i] = NAN;
  }
}

void HourlyHistory::closeHour() {
  uint32_t hourEnd = hourStart_ + HOUR;
  // A gap since the previous hour (device off, clock problem): every series is interrupted.
  if (lastHourEnd_ != 0 && hourEnd != lastHourEnd_ + HOUR) {
    for (int p = 0; p < SERIES_COUNT; p++) run_[p] = 0;
  }
  for (int p = 0; p < SERIES_COUNT; p++) {
    bool valid = count_[p] >= minReadings_;
    ring_[p][head_] = valid ? (float)(sum_[p] / count_[p]) : NAN;
    run_[p] = valid ? (run_[p] < MAX_RUN ? run_[p] + 1 : MAX_RUN) : 0;
    sum_[p] = 0;
    count_[p] = 0;
  }
  head_ = (head_ + 1) % WINDOW;
  lastHourEnd_ = hourEnd;
}

bool HourlyHistory::addReading(uint32_t utc, const Measurement& m) {
  if (utc == 0) return false;  // unknown time: cannot be placed in an hour
  uint32_t start = utc - (utc % HOUR);
  bool closed = false;
  if (start != hourStart_) {
    if (hourStart_ != 0 && start > hourStart_) {
      closeHour();
      closed = true;
    } else if (hourStart_ != 0) {
      clear();  // the clock went backwards: the history can no longer be trusted
    }
    hourStart_ = start;
    for (int p = 0; p < SERIES_COUNT; p++) {
      sum_[p] = 0;
      count_[p] = 0;
    }
  }
  for (int p = 0; p < PARAMETER_COUNT; p++) {
    if (m.values[p].isOk()) {
      sum_[p] += m.values[p].value;
      count_[p]++;
    }
  }
  if (!isnan(m.level.cm)) {
    sum_[WATER_LEVEL] += m.level.cm;
    count_[WATER_LEVEL]++;
  }
  return closed;
}

bool HourlyHistory::window(int p, float* out) const {
  if (run_[p] < WINDOW) return false;
  for (int i = 0; i < WINDOW; i++) out[i] = ring_[p][(head_ + i) % WINDOW];  // oldest first
  return true;
}

// ---- Binary form: "AQHH" | version u16 | head u16 | lastHourEnd u32 | run u16 x5 | ring f32 x5x72
//      | hourStart u32 | sum f32 x5 | count u16 x5 | CRC
// Version 2 added the water level, version 3 the hour in progress. Older files are refused
// (the history restarts).

static void put16(uint8_t*& p, uint16_t v) { *p++ = v & 0xFF; *p++ = v >> 8; }
static void put32(uint8_t*& p, uint32_t v) {
  for (int i = 0; i < 4; i++) *p++ = (v >> (8 * i)) & 0xFF;
}
static uint16_t get16(const uint8_t*& p) { uint16_t v = p[0] | (p[1] << 8); p += 2; return v; }
static uint32_t get32(const uint8_t*& p) {
  uint32_t v = (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
  p += 4;
  return v;
}

void HourlyHistory::serialize(uint8_t* out) const {
  uint8_t* p = out;
  memcpy(p, "AQHH", 4);
  p += 4;
  put16(p, 3);
  put16(p, (uint16_t)head_);
  put32(p, lastHourEnd_);
  for (int s = 0; s < SERIES_COUNT; s++) put16(p, run_[s]);
  for (int s = 0; s < SERIES_COUNT; s++)
    for (int i = 0; i < WINDOW; i++) {
      uint32_t bits;
      memcpy(&bits, &ring_[s][i], 4);
      put32(p, bits);
    }
  put32(p, hourStart_);
  for (int s = 0; s < SERIES_COUNT; s++) {
    uint32_t bits;
    memcpy(&bits, &sum_[s], 4);
    put32(p, bits);
  }
  for (int s = 0; s < SERIES_COUNT; s++) put16(p, count_[s]);
  put32(p, crc32Update(0, out, p - out));
}

bool HourlyHistory::deserialize(const uint8_t* in, int length) {
  if (length != SERIAL_BYTES || memcmp(in, "AQHH", 4) != 0) return false;
  if (crc32Update(0, in, SERIAL_BYTES - 4) != (uint32_t)(in[SERIAL_BYTES - 4] | (in[SERIAL_BYTES - 3] << 8) |
                                                         (in[SERIAL_BYTES - 2] << 16) |
                                                         ((uint32_t)in[SERIAL_BYTES - 1] << 24)))
    return false;
  const uint8_t* p = in + 4;
  if (get16(p) != 3) return false;
  int head = get16(p);
  if (head >= WINDOW) return false;
  clear();
  head_ = head;
  lastHourEnd_ = get32(p);
  for (int s = 0; s < SERIES_COUNT; s++) run_[s] = get16(p);
  for (int s = 0; s < SERIES_COUNT; s++)
    for (int i = 0; i < WINDOW; i++) {
      uint32_t bits = get32(p);
      memcpy(&ring_[s][i], &bits, 4);
    }
  hourStart_ = get32(p);
  for (int s = 0; s < SERIES_COUNT; s++) {
    uint32_t bits = get32(p);
    memcpy(&sum_[s], &bits, 4);
  }
  for (int s = 0; s < SERIES_COUNT; s++) count_[s] = get16(p);
  return true;
}
