// PC tests of the firmware logic (fuzzy logic, assessment, alarm, forecasting).
// Run with:  bash tests/host/run.sh
#include <stdio.h>
#include "alarm.h"
#include "assessment.h"
#include "forecast.h"
#include "fuzzy.h"
#include "holt.h"
#include "profiles.h"

static int failures = 0;

static void check(bool ok, const char* what) {
  printf("%s  %s\n", ok ? "PASS" : "FAIL", what);
  if (!ok) failures++;
}

static Measurement goodAquariumWater() {
  Measurement m;
  float values[PARAMETER_COUNT] = {7.0f, 26.0f, 250.0f, 2.0f};
  for (int p = 0; p < PARAMETER_COUNT; p++) {
    m.values[p].value = values[p];
    m.values[p].status = SENSOR_OK;
  }
  m.level.rawMv = 1800;
  return m;
}

static void testMembership() {
  const FuzzyInput& ph = profileAt(findProfileIndex("aquarium")).fuzzy[PH];  // 6.0 6.5 7.8 8.3
  check(membershipLow(ph, 5.0f) == 1 && membershipMiddle(ph, 5.0f) == 0, "pH 5.0 is fully 'low'");
  check(membershipMiddle(ph, 7.0f) == 1, "pH 7.0 is fully 'optimal'");
  check(membershipHigh(ph, 9.0f) == 1, "pH 9.0 is fully 'high'");
  float sum = membershipLow(ph, 6.2f) + membershipMiddle(ph, 6.2f) + membershipHigh(ph, 6.2f);
  check(fabsf(sum - 1) < 1e-5f, "memberships always add up to 1");
}

static void testAssessment() {
  const Profile& aquarium = profileAt(findProfileIndex("aquarium"));

  Assessment good = assessMeasurement(aquarium, goodAquariumWater());
  check(good.severity == NORMAL && good.qualityIndex > 80, "good aquarium water is NORMAL with a high index");

  Measurement hot = goodAquariumWater();
  hot.values[TEMPERATURE].value = 33.0f;  // above the critical limit (31)
  Assessment a = assessMeasurement(aquarium, hot);
  check(a.severity == CRITICAL, "33 °C in an aquarium is CRITICAL");
  check(a.diagnosticCount == 1 && a.diagnostics[0].problem == TOO_HIGH, "  ... with one 'too_high' diagnostic");

  Measurement broken = goodAquariumWater();
  broken.values[PH] = SensorValue();  // missing pH sensor
  a = assessMeasurement(aquarium, broken);
  check(a.severity == FAULT && isnan(a.qualityIndex), "missing pH sensor gives FAULT and no index");

  Measurement lowLevel = goodAquariumWater();
  lowLevel.level.isLow = true;
  check(assessMeasurement(aquarium, lowLevel).severity == WARNING, "low water level gives WARNING");
}

static void testAlarm() {
  Alarm alarm(3);
  check(alarm.update(WARNING), "alarm turns on at the first WARNING");
  alarm.update(NORMAL);
  alarm.update(NORMAL);
  check(alarm.isOn(), "alarm still on after 2 normal readings");
  check(!alarm.update(NORMAL), "alarm off after 3 normal readings");
}

static void testHolt() {
  float rising[50];
  for (int i = 0; i < 50; i++) rising[i] = 10 + 0.5f * i;  // perfect straight line
  HoltModel model = fitHolt(rising, 50);
  float next = holtForecast(model, 1);
  check(fabsf(next - 35.0f) < 0.5f, "Holt continues a straight line (expected ~35)");

  float flat[50];
  for (int i = 0; i < 50; i++) flat[i] = 7.0f;
  check(fabsf(holtForecast(fitHolt(flat, 50), 96) - 7.0f) < 1e-3f, "Holt keeps a constant series constant");
}

static History history;  // large object: keep it out of the stack

static void testHistoryAndForecast() {
  const Profile& aquarium = profileAt(findProfileIndex("aquarium"));
  float values[PARAMETER_COUNT] = {7.0f, 26.0f, 250.0f, 2.0f};
  uint32_t t = 1767225600;  // 2026-01-01 00:00

  for (int i = 0; i < 10; i++) history.add(t + i * BUCKET_SECONDS, values);
  check(history.count() == 10, "history stores consecutive buckets");

  history.add(t + 12 * BUCKET_SECONDS, values);  // 2 buckets missing -> filled
  check(history.count() == 13, "a short gap is filled with the last values");

  history.add(t + 30 * BUCKET_SECONDS, values);  // long gap -> restart
  check(history.count() == 1, "a long gap restarts the history");

  Forecast none = makeForecast(history, aquarium, t);
  check(!none.available, "no forecast with 15 minutes of history");

  history.clear();
  for (int i = 0; i < 3 * 96; i++) history.add(t + i * BUCKET_SECONDS, values);  // 3 days
  Forecast f = makeForecast(history, aquarium, t);
  check(f.available && f.points[f.pointCount - 1].hoursAhead == 24, "3 days of history -> forecast up to 24 h");
  check(f.points[0].severity == NORMAL, "forecast of stable good water is NORMAL");
}

int main() {
  testMembership();
  testAssessment();
  testAlarm();
  testHolt();
  testHistoryAndForecast();
  printf("\n%s (%d failure(s))\n", failures ? "TESTS FAILED" : "ALL TESTS PASSED", failures);
  return failures ? 1 : 0;
}
