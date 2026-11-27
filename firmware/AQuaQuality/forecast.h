// forecast.h - turns minute readings into a forecast of the next hours / days.
//
//   minute readings --> BucketAverager --> 15-minute averages --> History (last 14 days)
//                                                                     |
//                                     makeForecast(): Holt model per parameter
//                                     + fuzzy assessment of each predicted point
//
// The further we look ahead, the more history we need:
//   1 day of history  -> forecast up to 3 hours
//   3 days            -> up to 24 hours
//   7 days            -> up to 3 days
//   14 days           -> up to 7 days
#pragma once
#include "data_types.h"
#include "profiles.h"

const uint32_t BUCKET_SECONDS = 15 * 60;

// Averages one-minute readings into aligned 15-minute buckets (10:00, 10:15, ...).
class BucketAverager {
 public:
  // Adds a reading. Returns true when this reading starts a new 15-minute period:
  // the previous bucket is then complete and available in completedStartUtc/completedAverages.
  bool add(uint32_t utc, const Measurement& m);

  uint32_t completedStartUtc = 0;
  float completedAverages[PARAMETER_COUNT];  // NAN if not enough good readings

 private:
  void startBucket(uint32_t startUtc);
  uint32_t startUtc_ = 0;
  float sum_[PARAMETER_COUNT] = {0, 0, 0, 0};
  int count_[PARAMETER_COUNT] = {0, 0, 0, 0};
};

// The last 14 days of 15-minute averages, oldest first, one array per parameter.
// It is a plain block of memory so it can be saved to the SD card as is.
class History {
 public:
  static const int CAPACITY = 14 * 96;  // 96 buckets per day

  // Adds the averages of one bucket. A short gap (<= 1 hour) is filled by repeating the
  // last values; a longer gap or a bucket with a missing value restarts the history.
  void add(uint32_t bucketStartUtc, const float averages[PARAMETER_COUNT]);
  void clear() { count_ = 0; lastBucketUtc_ = 0; }

  int count() const { return count_; }
  float hours() const { return count_ / 4.0f; }
  uint32_t lastBucketUtc() const { return lastBucketUtc_; }
  const float* series(int parameter) const { return values_[parameter]; }

 private:
  void append(const float averages[PARAMETER_COUNT]);
  int count_ = 0;
  uint32_t lastBucketUtc_ = 0;
  float values_[PARAMETER_COUNT][CAPACITY];
};

// ---- Forecast result ---------------------------------------------------------------

struct ForecastPoint {
  int hoursAhead = 0;
  uint32_t utc = 0;  // time of the predicted point
  float values[PARAMETER_COUNT];
  float qualityIndex = NAN;
  Severity severity = FAULT;
};

const int MAX_FORECAST_POINTS = 9;

struct Forecast {
  uint32_t createdUtc = 0;
  bool available = false;
  const char* reason = "not_enough_history";  // why it is not available
  float historyHours = 0;
  int pointCount = 0;
  ForecastPoint points[MAX_FORECAST_POINTS];
};

// How far ahead (in hours) we may forecast with this much history (0 = not yet).
int forecastHorizonHours(float historyHours);

// Fits one Holt model per parameter and predicts the points up to the allowed horizon.
Forecast makeForecast(const History& history, const Profile& profile, uint32_t nowUtc);
