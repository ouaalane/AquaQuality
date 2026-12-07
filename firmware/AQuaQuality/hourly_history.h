// hourly_history.h - hourly means of the last 72 hours, the input of the forecast models.
//
//   minute readings --> HourlyHistory.addReading() --> one mean per sensor and per hour
//
// * An hour is valid for a sensor when it has at least `minReadings` good readings (constructor;
//   the firmware passes 2/3 of the readings expected per hour, HOUR_MIN_READINGS in config.h).
// * Hours are labelled by their END (10:00-11:00 -> 11:00), like the training data.
// * Each sensor counts its consecutive valid hours ("run"). A missing or invalid hour resets the
//   run of that sensor to 0: nothing is ever filled in or invented. The other sensors continue.
// * A forecast needs a run of at least 72 hours (3 days) for that sensor.
//
// Plain C++ (no Arduino code): tested on a PC. Saved on the SD card as a small binary file.
#pragma once
#include <stdint.h>
#include "data_types.h"

class HourlyHistory {
 public:
  static const int WINDOW = 72;
  static const int MIN_READINGS = 40;  // default: 2/3 of 60 minute readings
  static const int SERIAL_BYTES = 4 + 4 + 4 + SERIES_COUNT * 2 + SERIES_COUNT * WINDOW * 4  // completed hours
                                 + 4 + SERIES_COUNT * 4 + SERIES_COUNT * 2 + 4;             // hour in progress, CRC

  explicit HourlyHistory(int minReadings = MIN_READINGS) : minReadings_(minReadings) { clear(); }
  int minReadings() const { return minReadings_; }

  // Adds one minute reading. Returns true when it closed an hour (a forecast can then run).
  bool addReading(uint32_t utc, const Measurement& m);
  void clear();

  uint32_t lastHourEndUtc() const { return lastHourEnd_; }  // 0 = no hour yet
  int runHours(int series) const { return run_[series]; }  // series: Parameter or WATER_LEVEL
  // Copies the last 72 hourly means (oldest first). False if the run is shorter than 72 hours.
  bool window(int parameter, float* out) const;

  // Fixed little-endian binary form with a CRC-32 (for /forecast/hourly.bin). It also keeps the
  // hour in progress, so a reboot in the middle of an hour does not lose its readings.
  void serialize(uint8_t* out) const;
  bool deserialize(const uint8_t* in, int length);

 private:
  void closeHour();

  int minReadings_;
  // Hour being filled.
  uint32_t hourStart_ = 0;
  float sum_[SERIES_COUNT] = {0};
  uint16_t count_[SERIES_COUNT] = {0};
  // Completed hours: ring buffer, shared time axis for the 5 series (NAN = invalid hour).
  float ring_[SERIES_COUNT][WINDOW];
  int head_ = 0;  // next position to write
  uint16_t run_[SERIES_COUNT] = {0};
  uint32_t lastHourEnd_ = 0;
};
