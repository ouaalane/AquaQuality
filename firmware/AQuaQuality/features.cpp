// features.cpp - see features.h.
#include "features.h"
#include <math.h>

// Mean, min, max and population standard deviation of the last n values.
static void statistics(const float* w, int n, double& mean, double& lo, double& hi, double& std) {
  double total = 0;
  lo = hi = w[0];
  for (int i = 0; i < n; i++) {
    total += w[i];
    if (w[i] < lo) lo = w[i];
    if (w[i] > hi) hi = w[i];
  }
  mean = total / n;
  double squares = 0;
  for (int i = 0; i < n; i++) squares += (w[i] - mean) * (w[i] - mean);
  std = sqrt(squares / n);
}

static double slope(const float* w, int n) {
  double xMean = (n - 1) / 2.0, yMean = 0;
  for (int i = 0; i < n; i++) yMean += w[i];
  yMean /= n;
  double num = 0, den = 0;
  for (int i = 0; i < n; i++) {
    num += (i - xMean) * (w[i] - yMean);
    den += (i - xMean) * (i - xMean);
  }
  return num / den;
}

bool computeFeatures(const float* window, float* out) {
  for (int i = 0; i < FEATURE_WINDOW_HOURS; i++) {
    if (isnan(window[i])) return false;  // never fill a missing hour
  }
  const float* end = window + FEATURE_WINDOW_HOURS;  // end[-1] is the latest hour
  double last = end[-1];
  int f = 0;

  static const int LAGS[] = {1, 2, 3, 6, 12, 24, 48};
  for (int k : LAGS) out[f++] = (float)(last - end[-1 - k]);

  static const int ROLLING[] = {6, 24, 72};
  for (int n : ROLLING) {
    double mean, lo, hi, std;
    statistics(end - n, n, mean, lo, hi, std);
    out[f++] = (float)(mean - last);
    out[f++] = (float)(lo - last);
    out[f++] = (float)(hi - last);
    out[f++] = (float)std;
  }
  out[f++] = (float)slope(end - 24, 24);
  out[f++] = 0;  // forecast offset, set by rfPredict()
  return f == FEATURE_COUNT;
}
