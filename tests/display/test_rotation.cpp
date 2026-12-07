#include <Arduino.h>
#include <LiquidCrystal_I2C.h>
#include "config.h"
#include "display.h"

int main() {
  Reading reading;
  reading.alarmOn = true;
  reading.assessment.severity = CRITICAL;
  reading.assessment.qualityIndex = 10;
  Diagnostic problem;
  problem.parameter = TURBIDITY;
  problem.severity = CRITICAL;
  problem.problem = TOO_HIGH;
  reading.assessment.add(problem);
  Forecast forecast;
  forecast.available = true;
  forecast.horizonHours = 24;
  for (int s = 0; s < FORECAST_SENSORS; s++) {
    forecast.sensors[s].status = FC_EXPERIMENTAL;
    forecast.sensors[s].count = 24;
    for (int i = 0; i < 24; i++) forecast.sensors[s].values[i] = 7;
  }
  display::begin();
  display::showReading(reading);
  display::showForecast(forecast);
  for (displayTestMs = 0; displayTestMs <= 25000; displayTestMs += 1000) {
    if (displayTestMs % 10000 == 0) display::showReading(reading);
    display::loop();
  }
  bool ok = displayTestSawForecast && (FORECAST_TEST_INTERVAL_MS == 0 || displayTestSawDemo);
  printf("%s  forecast page remains reachable with critical readings every 10 seconds%s\n",
         ok ? "PASS" : "FAIL", FORECAST_TEST_INTERVAL_MS > 0 ? " and is labelled DEMO" : "");
  return ok ? 0 : 1;
}
