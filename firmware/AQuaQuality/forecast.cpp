// forecast.cpp - see forecast.h.
#include "forecast.h"
#include <string.h>
#include "assessment.h"
#include "config.h"
#include "holt.h"

// ---- BucketAverager ----------------------------------------------------------------

void BucketAverager::startBucket(uint32_t startUtc) {
  startUtc_ = startUtc;
  for (int p = 0; p < PARAMETER_COUNT; p++) {
    sum_[p] = 0;
    count_[p] = 0;
  }
}

bool BucketAverager::add(uint32_t utc, const Measurement& m) {
  uint32_t bucketStart = utc - (utc % BUCKET_SECONDS);  // e.g. 10:07 -> 10:00
  bool previousCompleted = false;

  if (bucketStart != startUtc_) {
    if (startUtc_ != 0) {
      // Close the previous bucket.
      completedStartUtc = startUtc_;
      for (int p = 0; p < PARAMETER_COUNT; p++) {
        bool enoughReadings = count_[p] >= BUCKET_MIN_READINGS;
        completedAverages[p] = enoughReadings ? sum_[p] / count_[p] : NAN;
      }
      previousCompleted = true;
    }
    startBucket(bucketStart);
  }

  for (int p = 0; p < PARAMETER_COUNT; p++) {
    if (m.values[p].isOk()) {
      sum_[p] += m.values[p].value;
      count_[p]++;
    }
  }
  return previousCompleted;
}

// ---- History ------------------------------------------------------------------------

static const uint32_t MAX_FILLED_GAP_BUCKETS = 4;  // 1 hour

void History::append(const float averages[PARAMETER_COUNT]) {
  if (count_ == CAPACITY) {
    // Full: drop the oldest bucket by shifting everything one place to the left.
    for (int p = 0; p < PARAMETER_COUNT; p++) {
      memmove(values_[p], values_[p] + 1, (CAPACITY - 1) * sizeof(float));
    }
    count_--;
  }
  for (int p = 0; p < PARAMETER_COUNT; p++) values_[p][count_] = averages[p];
  count_++;
}

void History::add(uint32_t bucketStartUtc, const float averages[PARAMETER_COUNT]) {
  for (int p = 0; p < PARAMETER_COUNT; p++) {
    if (isnan(averages[p])) {
      clear();  // a sensor was broken for this whole bucket: the series is interrupted
      return;
    }
  }

  if (count_ > 0) {
    if (bucketStartUtc <= lastBucketUtc_) return;  // old or duplicate bucket
    uint32_t missing = (bucketStartUtc - lastBucketUtc_) / BUCKET_SECONDS - 1;
    if (missing > MAX_FILLED_GAP_BUCKETS) {
      clear();  // too long without data: old history no longer matches the present
    } else {
      float last[PARAMETER_COUNT];
      for (int p = 0; p < PARAMETER_COUNT; p++) last[p] = values_[p][count_ - 1];
      for (uint32_t i = 0; i < missing; i++) append(last);
    }
  }
  append(averages);
  lastBucketUtc_ = bucketStartUtc;
}

// ---- Forecast -------------------------------------------------------------------------

int forecastHorizonHours(float historyHours) {
  if (historyHours >= 14 * 24) return 7 * 24;
  if (historyHours >= 7 * 24) return 3 * 24;
  if (historyHours >= 3 * 24) return 24;
  if (historyHours >= FORECAST_MIN_HISTORY_HOURS) return 3;
  return 0;
}

// Predictions can leave the physically possible range: bring them back inside it.
static float keepPhysical(int parameter, float value) {
  if (parameter == PH) return fminf(fmaxf(value, 0.0f), 14.0f);
  if (parameter == TDS || parameter == TURBIDITY) return fmaxf(value, 0.0f);
  return value;  // temperature can be negative
}

Forecast makeForecast(const History& history, const Profile& profile, uint32_t nowUtc) {
  static const int POINT_HOURS[MAX_FORECAST_POINTS] = {1, 3, 6, 12, 24, 48, 72, 120, 168};

  Forecast f;
  f.createdUtc = nowUtc;
  f.historyHours = history.hours();
  int horizonHours = forecastHorizonHours(f.historyHours);
  if (horizonHours == 0 || history.count() < 2) return f;  // not enough history yet

  HoltModel models[PARAMETER_COUNT];
  for (int p = 0; p < PARAMETER_COUNT; p++) models[p] = fitHolt(history.series(p), history.count());

  for (int hours : POINT_HOURS) {
    if (hours > horizonHours) break;
    ForecastPoint& point = f.points[f.pointCount++];
    int steps = hours * 4;  // four 15-minute steps per hour
    point.hoursAhead = hours;
    point.utc = history.lastBucketUtc() + steps * BUCKET_SECONDS;
    for (int p = 0; p < PARAMETER_COUNT; p++) {
      point.values[p] = keepPhysical(p, holtForecast(models[p], steps));
    }
    Assessment a = assessValues(profile, point.values);
    point.qualityIndex = a.qualityIndex;
    point.severity = a.severity;
  }
  f.available = true;
  f.reason = nullptr;
  return f;
}
