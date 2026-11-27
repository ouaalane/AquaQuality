// assessment.h - judges the water: fuzzy quality index + simple limit checks.
//
// Final severity (worst wins):
//   CRITICAL  if a critical limit is crossed, or the quality index is below 35
//   FAULT     if a sensor is broken (we cannot judge the water)
//   WARNING   if a warning limit is crossed, the water level is low, or the index is below 60
//   NORMAL    otherwise
#pragma once
#include "profiles.h"

// Judges a real measurement (includes sensor errors and the water level).
Assessment assessMeasurement(const Profile& profile, const Measurement& m);

// Judges 4 predicted values (used by the forecast; no sensors, no water level).
Assessment assessValues(const Profile& profile, const float values[PARAMETER_COUNT]);
