// sensors.cpp - see sensors.h.
#include "sensors.h"
#include <Arduino.h>
#include <OneWire.h>
#include <algorithm>
#include "config.h"

namespace sensors {

static OneWire oneWire(PIN_TEMPERATURE);

// Plausible ranges: a converted value outside these is treated as a sensor error.
struct Range {
  float min, max;
};
static const Range PLAUSIBLE[PARAMETER_COUNT] = {
    {0, 14},     // pH
    {-5, 60},    // temperature (°C)
    {0, 5000},   // TDS (ppm): above the pool's 3000 ppm critical limit, so it can be reached
    {0, 3000},   // turbidity (NTU)
};

static SensorValue checked(Parameter p, float value) {
  SensorValue s;
  if (isnan(value) || value < PLAUSIBLE[p].min || value > PLAUSIBLE[p].max) {
    Serial.printf("[sensors] %s conversion invalid: %.2f (expected %.2f..%.2f); check raw voltage, wiring and calibration\n",
                  parameterName(p), value, PLAUSIBLE[p].min, PLAUSIBLE[p].max);
    s.status = SENSOR_ERROR;
    return s;
  }
  s.value = value;
  s.status = SENSOR_OK;
  return s;
}

// ---- Raw hardware reads ------------------------------------------------------------

// Median of 21 ADC samples (in millivolts): removes spikes caused by noise.
// The voltage is printed on the serial monitor: you need it to calibrate the sensors.
static int readMillivolts(int pin, const char* name) {
  const int N = 21;
  int samples[N];
  for (int i = 0; i < N; i++) {
    samples[i] = analogReadMilliVolts(pin);
    delay(2);
  }
  std::sort(samples, samples + N);
  int median = samples[N / 2];
  Serial.printf("[sensors] %s GPIO %d: %d mV\n", name, pin, median);
  if (median >= ADC_MAX_MV) {
    Serial.printf("[sensors] %s ADC SATURATED (>= %d mV): reading rejected; check analogue output, input voltage and calibration\n",
                  name, ADC_MAX_MV);
  }
  return median;
}

// Prints why the temperature could not be read (a failed sensor makes the quality index NAN).
static float temperatureFailed(const char* why) {
  Serial.printf("[sensors] temperature: FAILED (%s)\n", why);
  return NAN;
}

// DS18B20 (only one sensor on the bus). Returns NAN if absent or the data is corrupted.
static float readTemperatureC() {
  if (!oneWire.reset()) return temperatureFailed("no DS18B20 answered: check wiring and 4.7k pull-up");
  oneWire.skip();       // talk to the only sensor on the bus
  oneWire.write(0x44);  // start a temperature conversion
  delay(800);           // a 12-bit conversion takes up to 750 ms

  if (!oneWire.reset()) return temperatureFailed("sensor stopped answering");
  oneWire.skip();
  oneWire.write(0xBE);  // read the 9-byte scratchpad
  uint8_t data[9];
  for (int i = 0; i < 9; i++) data[i] = oneWire.read();
  if (OneWire::crc8(data, 8) != data[8]) return temperatureFailed("corrupted data (CRC)");

  float celsius = (int16_t)((data[1] << 8) | data[0]) / 16.0f;
  // 85 °C = power-on value, the conversion did not run.
  if (celsius == 85.0f) return temperatureFailed("85 C power-on value: check the sensor power");
  Serial.printf("[sensors] temperature: %.2f C\n", celsius);
  return celsius;
}

// ---- Voltage -> physical value -------------------------------------------------------

static SensorValue readPh() {
  int mv = readMillivolts(PIN_PH, "pH");
  if (mv >= ADC_MAX_MV) return checked(PH, NAN);  // saturated
  float volts = mv / 1000.0f * PH_DIVIDER_RATIO;
  Serial.printf("[sensors] pH board output estimate: %.3f V (divider ratio %.2f)\n", volts, PH_DIVIDER_RATIO);
  return checked(PH, PH_SLOPE * volts + PH_OFFSET);
}

static SensorValue readTds(float temperatureC) {
  int mv = readMillivolts(PIN_TDS, "TDS");
  if (mv >= ADC_MAX_MV) return checked(TDS, NAN);
  if (isnan(temperatureC)) {
    Serial.println("[sensors] TDS compensation: temperature unavailable, using reference 25 C (not a measured temperature)");
    temperatureC = 25;
  }
  // Temperature compensation to 25 °C, then the DFRobot TDS meter formula.
  float v = (mv / 1000.0f) / (1.0f + 0.02f * (temperatureC - 25.0f));
  float ppm = (133.42f * v * v * v - 255.86f * v * v + 857.39f * v) * 0.5f * TDS_K_FACTOR;
  return checked(TDS, ppm);
}

static SensorValue readTurbidity() {
  int mv = readMillivolts(PIN_TURBIDITY, "turbidity");
  if (mv >= ADC_MAX_MV) return checked(TURBIDITY, NAN);
  float v = mv / 1000.0f * TURBIDITY_DIVIDER_RATIO;  // undo the voltage divider
  if (v >= TURBIDITY_CLEAR_V) return checked(TURBIDITY, 0);  // the curve would give a negative NTU
  // The curve peaks near 2.56 V (~3000 NTU) and wrongly falls again below it. Very muddy water
  // (0.93-2.56 V) is clamped to 3000 NTU. Below 0.93 V the curve is negative: like before, that is
  // a sensor error (e.g. a disconnected sensor reads ~0 V), never a "muddy water" alarm.
  if (v < 2.56f) return checked(TURBIDITY, v < 0.93f ? NAN : 3000);
  return checked(TURBIDITY, TURBIDITY_A * v * v + TURBIDITY_B * v + TURBIDITY_C);
}

static WaterLevel readWaterLevel() {
  WaterLevel level;
  level.rawMv = readMillivolts(PIN_WATER_LEVEL, "water level");
  level.isLow = level.rawMv < WATER_LEVEL_LOW_MV;
  if (level.rawMv >= 0 && level.rawMv < ADC_MAX_MV)  // saturated ADC: unusable
    level.cm = (level.rawMv - WATER_LEVEL_DRY_MV) / WATER_LEVEL_MV_PER_CM;
  Serial.printf("[sensors] water level: %.1f cm (%s)\n", level.cm, level.isLow ? "LOW" : "normal");
  return level;
}

// ---- Simulation (SIMULATE_SENSORS = 1) --------------------------------------------------

static Measurement simulatedMeasurement() {
  float minutes = millis() / 60000.0f;
  Measurement m;
  m.values[PH] = checked(PH, 7.1f + 0.2f * sinf(minutes / 90));
  m.values[TEMPERATURE] = checked(TEMPERATURE, 25.5f + 1.0f * sinf(minutes / 240));
  m.values[TDS] = checked(TDS, 260 + 20 * sinf(minutes / 60));
  m.values[TURBIDITY] = checked(TURBIDITY, 3 + 1 * sinf(minutes / 30));
  m.level.rawMv = 1800 - (int)(40 * sinf(minutes / 720));
  m.level.isLow = false;
  m.level.cm = (m.level.rawMv - WATER_LEVEL_DRY_MV) / WATER_LEVEL_MV_PER_CM;
  return m;
}

// ---- Public functions --------------------------------------------------------------------

void begin() {
  Serial.printf("[sensors] pins: pH=%d TDS=%d turbidity=%d level=%d DS18B20=%d\n",
                PIN_PH, PIN_TDS, PIN_TURBIDITY, PIN_WATER_LEVEL, PIN_TEMPERATURE);
  analogReadResolution(12);
  // 11 dB attenuation = 0..3.1 V input range.
  for (int pin : {PIN_PH, PIN_TDS, PIN_TURBIDITY, PIN_WATER_LEVEL}) {
    pinMode(pin, INPUT);
    analogSetPinAttenuation(pin, ADC_11db);
  }
}

Measurement read() {
  if (SIMULATE_SENSORS) return simulatedMeasurement();

  Measurement m;
  // Read the connected DS18B20 unless bench simulation is explicitly enabled in config.h.
  float temperatureC =
      SIMULATE_TEMPERATURE ? 25.5f + 1.0f * sinf(millis() / 60000.0f / 240) : readTemperatureC();
  m.values[TEMPERATURE] = isnan(temperatureC) ? SensorValue() : checked(TEMPERATURE, temperatureC);
  // Read the connected pH amplifier unless bench simulation is explicitly enabled in config.h.
  m.values[PH] = SIMULATE_PH ? checked(PH, 7.1f + 0.2f * sinf(millis() / 60000.0f / 90)) : readPh();
  m.values[TDS] = readTds(m.values[TEMPERATURE].value);
  m.values[TURBIDITY] = readTurbidity();
  m.level = readWaterLevel();
  return m;
}

}  // namespace sensors
