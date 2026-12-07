// assessment.cpp - see assessment.h.
#include "assessment.h"
#include "config.h"
#include "fuzzy.h"

static const float INDEX_WARNING_BELOW = 60;
static const float INDEX_CRITICAL_BELOW = 35;

static Diagnostic makeDiagnostic(Parameter p, Problem problem, Severity s, float value, float limit) {
  Diagnostic d;
  d.parameter = p;
  d.problem = problem;
  d.severity = s;
  d.value = value;
  d.limit = limit;
  return d;
}

// Compares one value with the profile limits. Critical limits are checked first.
// NAN limits are skipped automatically (any comparison with NAN is false).
static void checkLimits(const Limits& lim, Parameter p, float v, Assessment& out) {
  if (v < lim.criticalLow) out.add(makeDiagnostic(p, TOO_LOW, CRITICAL, v, lim.criticalLow));
  else if (v > lim.criticalHigh) out.add(makeDiagnostic(p, TOO_HIGH, CRITICAL, v, lim.criticalHigh));
  else if (v < lim.warningLow) out.add(makeDiagnostic(p, TOO_LOW, WARNING, v, lim.warningLow));
  else if (v > lim.warningHigh) out.add(makeDiagnostic(p, TOO_HIGH, WARNING, v, lim.warningHigh));
}

// Combines the fuzzy index and the diagnostics into one severity (see assessment.h).
static Severity overallSeverity(const Assessment& a) {
  bool critical = false, fault = false, warning = false;
  for (int i = 0; i < a.diagnosticCount; i++) {
    Severity s = a.diagnostics[i].severity;
    if (s == CRITICAL) critical = true;
    if (s == FAULT) fault = true;
    if (s == WARNING) warning = true;
  }
  if (critical || a.qualityIndex < INDEX_CRITICAL_BELOW) return CRITICAL;
  if (fault || isnan(a.qualityIndex)) return FAULT;
  if (warning || a.qualityIndex < INDEX_WARNING_BELOW) return WARNING;
  return NORMAL;
}

// Shared part: limit checks on the available values + fuzzy index + severity.
static void assessValuesInto(const Profile& profile, const float values[PARAMETER_COUNT], Assessment& a) {
  for (int p = 0; p < PARAMETER_COUNT; p++) {
    if (!isnan(values[p])) checkLimits(profile.limits[p], (Parameter)p, values[p], a);
  }
  a.qualityIndex = fuzzyQualityIndex(profile, values);  // NAN if a value is missing
  a.severity = overallSeverity(a);
}

Assessment assessMeasurement(const Profile& profile, const Measurement& m) {
  Assessment a;
  float values[PARAMETER_COUNT];
  for (int p = 0; p < PARAMETER_COUNT; p++) {
    values[p] = m.values[p].value;
    if (!m.values[p].isOk()) a.add(makeDiagnostic((Parameter)p, SENSOR_FAILED, FAULT, NAN, NAN));
  }
  // Same unit as the water level forecast: cm (NAN if the strip reading is unusable).
  if (m.level.isLow) a.add(makeDiagnostic(WATER_LEVEL, LEVEL_LOW, WARNING, m.level.cm, WATER_LEVEL_LOW_CM));
  assessValuesInto(profile, values, a);
  return a;
}

Assessment assessValues(const Profile& profile, const float values[PARAMETER_COUNT]) {
  Assessment a;
  assessValuesInto(profile, values, a);
  return a;
}
