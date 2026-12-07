"""Feature schema v1: univariate features from the last 72 hourly means.

The firmware computes the same numbers in features.cpp. To keep both identical:
  * every sum is a plain left-to-right loop in float64 (no numpy pairwise summation),
  * the result is rounded to float32 at the end,
  * the window must be complete (no NaN), otherwise no features (no gap filling).
"""
import math
import numpy as np
from .config import LAGS, ROLLING, SLOPE_HOURS, WINDOW_HOURS, N_FEATURES, OFFSET_FEATURE


def _mean_min_max_std(values):
    """Population statistics computed with sequential float64 loops (mirrors C++)."""
    total = 0.0
    lo, hi = values[0], values[0]
    for v in values:
        total += v
        lo = min(lo, v)
        hi = max(hi, v)
    mean = total / len(values)
    sq = 0.0
    for v in values:
        sq += (v - mean) * (v - mean)
    return mean, lo, hi, math.sqrt(sq / len(values))


def _slope(values):
    """Least-squares slope (units per hour) of equally spaced values."""
    n = len(values)
    x_mean = (n - 1) / 2.0
    y_mean = 0.0
    for v in values:
        y_mean += v
    y_mean /= n
    num = 0.0
    den = 0.0
    for i, v in enumerate(values):
        num += (i - x_mean) * (v - y_mean)
        den += (i - x_mean) * (i - x_mean)
    return num / den


def compute_features(window, offset_h=0):
    """window: WINDOW_HOURS hourly means, oldest first. Returns float32[N_FEATURES] or None."""
    w = [float(np.float32(v)) for v in window]  # the device stores hourly means as float32
    if len(w) != WINDOW_HOURS or any(math.isnan(v) for v in w):
        return None
    last = w[-1]  # not a feature itself: the model predicts a change relative to it
    out = [last - w[-1 - k] for k in LAGS]
    for n in ROLLING:
        mean, lo, hi, std = _mean_min_max_std(w[-n:])
        out += [mean - last, lo - last, hi - last, std]
    out.append(_slope(w[-SLOPE_HOURS:]))
    out.append(float(offset_h))
    assert len(out) == N_FEATURES
    return np.asarray(out, dtype=np.float32)


def with_offset(features, offset_h):
    f = features.copy()
    f[OFFSET_FEATURE] = np.float32(offset_h)
    return f
