// features.h - feature schema v1 of the Random Forest models.
//
// Input: the last 72 hourly means of ONE sensor (oldest first, no missing hour).
// Output (21 floats, this exact order - identical to tools/ml/aqua_ml/features.py):
//    0..6   last - x[t-k]              k = 1, 2, 3, 6, 12, 24, 48 hours (last = latest hourly mean)
//    7..18  for n = 6, 24, 72 hours:   mean - last, min - last, max - last, standard deviation
//   19      slope of the last 24 h     least squares, units per hour
//   20      forecast offset (hours)    filled in by the inference engine
// The absolute level is deliberately NOT a feature (the models predict a change relative to the
// latest value; a level learned on one river period did not transfer, see tools/ml/reports).
// All sums are computed in double, left to right, then rounded to float (same as Python).
#pragma once

const int FEATURE_SCHEMA_VERSION = 1;
const int FEATURE_WINDOW_HOURS = 72;
const int FEATURE_COUNT = 21;

// Returns false (no features) if a value of the window is missing (NAN).
bool computeFeatures(const float* window, float* features);
