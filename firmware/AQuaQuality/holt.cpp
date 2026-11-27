// holt.cpp - see holt.h.
#include "holt.h"
#include <math.h>

// Runs the Holt equations over the whole series with fixed parameters.
// Updates model.level / model.trend and returns the sum of squared one-step-ahead errors.
static float runHolt(HoltModel& model, const float* y, int count) {
  model.level = y[0];
  model.trend = y[1] - y[0];
  float squaredErrorSum = 0;
  for (int t = 1; t < count; t++) {
    float predicted = model.level + model.phi * model.trend;
    float error = y[t] - predicted;
    squaredErrorSum += error * error;

    float previousLevel = model.level;
    model.level = model.alpha * y[t] + (1 - model.alpha) * predicted;
    model.trend = model.beta * (model.level - previousLevel) + (1 - model.beta) * model.phi * model.trend;
  }
  return squaredErrorSum;
}

HoltModel fitHolt(const float* series, int count) {
  static const float ALPHAS[] = {0.1f, 0.2f, 0.3f, 0.4f, 0.5f, 0.6f, 0.7f, 0.8f, 0.9f};
  static const float BETAS[] = {0.01f, 0.05f, 0.1f, 0.2f};
  static const float PHIS[] = {0.80f, 0.90f, 0.95f, 0.98f};

  HoltModel best;
  float bestError = INFINITY;
  for (float alpha : ALPHAS)
    for (float beta : BETAS)
      for (float phi : PHIS) {
        HoltModel candidate;
        candidate.alpha = alpha;
        candidate.beta = beta;
        candidate.phi = phi;
        float error = runHolt(candidate, series, count);
        if (error < bestError) {
          bestError = error;
          best = candidate;  // also keeps its final level and trend
        }
      }
  return best;
}

float holtForecast(const HoltModel& model, int steps) {
  float dampedSum = 0, phiPower = 1;
  for (int i = 1; i <= steps; i++) {
    phiPower *= model.phi;
    dampedSum += phiPower;  // phi + phi^2 + ... + phi^steps
  }
  return model.level + model.trend * dampedSum;
}
