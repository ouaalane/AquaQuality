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
    {0, 2000},   // TDS (ppm)
    {0, 3000},   // turbidity (NTU)
};

static SensorValue checked(Parameter p, float value) {
  SensorValue s;
  if (isnan(value) || value < PLAUSIBLE[p].min || value > PLAUSIBLE[p].max) {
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
  Serial.printf("[sensors] %s pin: %d mV\n", name, median);
  return median;
}

// DS18B20 (only one sensor on the bus). Returns NAN if absent or the data is corrupted.
static float readTemperatureC() {
  if (!oneWire.reset()) return NAN;  // no sensor answered
  oneWire.skip();                    // talk to the only sensor on the bus
  oneWire.write(0x44);               // start a temperature conversion
  delay(800);                        // a 12-bit conversion takes up to 750 ms

  if (!oneWire.reset()) return NAN;
  oneWire.skip();
  oneWire.write(0xBE);  // read the 9-byte scratchpad
  uint8_t data[9];
  for (int i = 0; i < 9; i++) data[i] = oneWire.read();
  if (OneWire::crc8(data, 8) != data[8]) return NAN;  // corrupted transfer

  float celsius = (int16_t)((data[1] << 8) | data[0]) / 16.0f;
  if (celsius == 85.0f) return NAN;  // 85 °C = power-on value, conversion did not run
  return celsius;
}

// ---- Voltage -> physical value -------------------------------------------------------

static SensorValue readPh() {
  int mv = readMillivolts(PIN_PH, "pH");
  if (mv >= ADC_MAX_MV) return checked(PH, NAN);  // saturated
  float volts = mv / 1000.0f;
  return checked(PH, PH_SLOPE * volts + PH_OFFSET);
}

static SensorValue readTds(float temperatureC) {
  int mv = readMillivolts(PIN_TDS, "TDS");
  if (mv >= ADC_MAX_MV) return checked(TDS, NAN);
  if (isnan(temperatureC)) temperatureC = 25;  // no temperature: assume 25 °C
  // Temperature compensation to 25 °C, then the DFRobot TDS meter formula.
  float v = (mv / 1000.0f) / (1.0f + 0.02f * (temperatureC - 25.0f));
  float ppm = (133.42f * v * v * v - 255.86f * v * v + 857.39f * v) * 0.5f * TDS_K_FACTOR;
  return checked(TDS, ppm);
}

static SensorValue readTurbidity() {
  int mv = readMillivolts(PIN_TURBIDITY, "turbidity");
  if (mv >= ADC_MAX_MV) return checked(TURBIDITY, NAN);
  float v = mv / 1000.0f * TURBIDITY_DIVIDER_RATIO;  // undo the voltage divider
  return checked(TURBIDITY, TURBIDITY_A * v * v + TURBIDITY_B * v + TURBIDITY_C);
}

static WaterLevel readWaterLevel() {
  WaterLevel level;
  level.rawMv = readMillivolts(PIN_WATER_LEVEL, "water level");
  level.isLow = level.rawMv < WATER_LEVEL_LOW_MV;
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
  m.level.rawMv = 1800;
  m.level.isLow = false;
  return m;
}

// ---- Public functions --------------------------------------------------------------------

void begin() {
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
  float temperatureC = readTemperatureC();
  m.values[TEMPERATURE] = isnan(temperatureC) ? SensorValue() : checked(TEMPERATURE, temperatureC);
  m.values[PH] = readPh();
  m.values[TDS] = readTds(m.values[TEMPERATURE].value);
  m.values[TURBIDITY] = readTurbidity();
  m.level = readWaterLevel();
  return m;
}

}  // namespace sensors
