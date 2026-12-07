// data_types.h - the data types shared by every part of the firmware.
// Plain C++ (no Arduino code) so the logic can also be tested on a PC.
#pragma once
#include <math.h>
#include <stdint.h>

// The four water parameters, always in this order.
enum Parameter { PH = 0, TEMPERATURE = 1, TDS = 2, TURBIDITY = 3, WATER_LEVEL = 4 };
const int PARAMETER_COUNT = 4;  // pH, temperature, TDS, turbidity (water level is separate)
const int SERIES_COUNT = 5;     // the 4 parameters + water level in cm (hourly history, forecasts)

// Names used in JSON messages, CSV files and logs.
inline const char* parameterName(int p) {
  static const char* names[] = {"ph", "temperature", "tds", "turbidity", "waterLevel"};
  return (p >= 0 && p <= WATER_LEVEL) ? names[p] : "?";
}

// ---- Measurements ----------------------------------------------------------------

enum SensorStatus { SENSOR_OK, SENSOR_ERROR, SENSOR_MISSING };

inline const char* sensorStatusName(SensorStatus s) {
  return s == SENSOR_OK ? "ok" : (s == SENSOR_ERROR ? "error" : "missing");
}

// One sensor value. `value` is NAN whenever status is not SENSOR_OK.
struct SensorValue {
  float value = NAN;
  SensorStatus status = SENSOR_MISSING;
  bool isOk() const { return status == SENSOR_OK; }
};

struct WaterLevel {
  int rawMv = 0;      // voltage of the level strip
  bool isLow = false;
  float cm = NAN;     // level converted to cm (config.h calibration), NAN if unreadable
};

// Everything measured in one cycle.
struct Measurement {
  SensorValue values[PARAMETER_COUNT];
  WaterLevel level;
};

// ---- Assessment -------------------------------------------------------------------

// FAULT means "we cannot judge the water" (a sensor is broken or missing).
enum Severity { NORMAL = 0, WARNING = 1, CRITICAL = 2, FAULT = 3 };

inline const char* severityName(Severity s) {
  static const char* names[] = {"normal", "warning", "critical", "fault"};
  return names[s];
}

enum Problem { TOO_LOW, TOO_HIGH, SENSOR_FAILED, LEVEL_LOW };

inline const char* problemName(Problem p) {
  static const char* names[] = {"too_low", "too_high", "sensor_error", "level_low"};
  return names[p];
}

// One detected problem, e.g. "pH too high (8.9 > 8.5), warning".
struct Diagnostic {
  Parameter parameter = PH;
  Problem problem = TOO_HIGH;
  Severity severity = WARNING;
  float value = NAN;  // measured value (NAN if not applicable)
  float limit = NAN;  // limit that was crossed (NAN if not applicable)
};

const int MAX_DIAGNOSTICS = 8;

// The result of judging one measurement.
struct Assessment {
  float qualityIndex = NAN;  // 0 (bad) .. 100 (excellent), NAN if it cannot be computed
  Severity severity = FAULT;
  Diagnostic diagnostics[MAX_DIAGNOSTICS];
  int diagnosticCount = 0;

  void add(const Diagnostic& d) {
    if (diagnosticCount < MAX_DIAGNOSTICS) diagnostics[diagnosticCount++] = d;
  }
};

// One complete minute record: what we measured and what we concluded.
struct Reading {
  uint32_t utc = 0;  // seconds since 1970 (UTC)
  const char* profileId = "";
  Measurement measurement;
  Assessment assessment;
  bool alarmOn = false;
};
