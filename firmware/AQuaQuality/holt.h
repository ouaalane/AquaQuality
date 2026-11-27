// holt.h - Holt's damped-trend exponential smoothing (the forecasting model).
//
//   level[t] = alpha * y[t] + (1 - alpha) * (level[t-1] + phi * trend[t-1])
//   trend[t] = beta * (level[t] - level[t-1]) + (1 - beta) * phi * trend[t-1]
//   forecast(h steps ahead) = level + trend * (phi + phi^2 + ... + phi^h)
//
// alpha, beta and phi are chosen by trying a grid of values and keeping the one with the
// smallest one-step-ahead error on the history (see fitHolt).
#pragma once
#include <stdint.h>

struct HoltModel {
  float alpha = 0.5f;  // how fast the level follows new values
  float beta = 0.1f;   // how fast the trend follows changes
  float phi = 0.9f;    // damping: the trend fades out over time (0 < phi < 1)
  float level = 0;     // state after the last observation
  float trend = 0;
};

// Fits the model on `count` equally spaced values (oldest first). Needs count >= 2.
HoltModel fitHolt(const float* series, int count);

// Predicts the value `steps` steps after the last observation.
float holtForecast(const HoltModel& model, int steps);
