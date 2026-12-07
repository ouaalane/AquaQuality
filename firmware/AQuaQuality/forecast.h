// forecast.h - Random Forest forecast of the next hours / days, computed on the ESP32.
//
//   HourlyHistory --> features (last 72 h) --> model of (environment, sensor) on the SD card
//                                               --> predicted hourly means, 1..H hours ahead
//
// The models are run ONE SENSOR AT A TIME (ForecastJob::step), so only one model is being read
// and only one tree is in RAM at any moment. A missing or broken model only affects its sensor.
//
// Horizon H grows with the uninterrupted history of the current water (per sensor):
//   3 days -> 24 h,  7 days -> 72 h,  14 days -> 168 h
// and is also limited by the horizon each model was validated for (model header).
//
// Plain C++ (no Arduino code): the SD card is reached through the ModelSource interface.
#pragma once
#include "data_types.h"
#include "hourly_history.h"
#include "profiles.h"
#include "rf_model.h"

const int FORECAST_MAX_HOURS = RF_MAX_OFFSETS;  // 168
const int FORECAST_SENSORS = SERIES_COUNT;      // pH, temperature, TDS, turbidity, water level (cm)
const int ENVIRONMENT_COUNT = 4;                // = PROFILE_COUNT (environment id = profile index)
const int MODEL_SENSOR_COUNT = 5;               // manifest slots per environment (incl. water level)

// ---- Model manifest (/models/manifest.bin) ---------------------------------------------------

enum SlotStatus { SLOT_NO_MODEL = 0, SLOT_AVAILABLE = 1, SLOT_EXPERIMENTAL = 2 };

struct ManifestSlot {
  uint8_t status = SLOT_NO_MODEL;
  uint16_t modelVersion = 0;
  uint32_t payloadCrc = 0;
  uint32_t fileSize = 0;
};

struct Manifest {
  bool loaded = false;  // false: missing/corrupted manifest -> every model is "model_missing"
  ManifestSlot slots[ENVIRONMENT_COUNT][MODEL_SENSOR_COUNT];
};

// Decodes manifest.bin ("AQMF", version 1, 20 slots of 16 B, CRC-32). False if invalid.
bool parseManifest(const uint8_t* data, int length, Manifest& manifest);

// Access to the model files (SD card on the ESP32, memory/files in the PC tests).
class ModelSource {
 public:
  virtual ~ModelSource() {}
  virtual bool storageAvailable() = 0;
  virtual const Manifest& manifest() = 0;
  virtual ByteReader* open(int environment, int sensor) = 0;  // nullptr if the file is missing
  virtual void close() = 0;                                   // closes the file opened last
};

// ---- Forecast result ---------------------------------------------------------------------------

enum SensorForecastStatus { FC_UNAVAILABLE, FC_AVAILABLE, FC_EXPERIMENTAL };
const char* sensorForecastStatusName(SensorForecastStatus s);

struct SensorForecast {
  SensorForecastStatus status = FC_UNAVAILABLE;
  const char* reason = "not_enough_history";  // nullptr when there is nothing to explain
  uint16_t modelVersion = 0;
  int count = 0;  // number of predicted hours (before truncation to the common horizon)
  float values[FORECAST_MAX_HOURS];
};

// Earliest predicted crossing of a profile limit (only from validated "available" sensors).
struct UrgentForecast {
  bool present = false;
  int hoursAhead = 0;
  Parameter parameter = PH;
  Problem problem = TOO_HIGH;
  Severity severity = WARNING;
  float value = NAN, limit = NAN;
};

struct Forecast {
  uint32_t createdUtc = 0;
  uint32_t originUtc = 0;  // end of the last complete hour used as input
  int profileIndex = 0;
  int historyHours = 0;
  int horizonHours = 0;    // same for every sensor that has values
  bool available = false;  // at least one sensor has values
  const char* reason = "not_enough_history";
  SensorForecast sensors[FORECAST_SENSORS];
  UrgentForecast urgent;
};

// Folder of the models of an environment: natural_freshwater, aquarium, aquaculture, swimming_pool.
const char* environmentName(int profileIndex);

// History needed for a horizon (0 = no forecast yet).
int horizonForHistory(int runHours);

// An "unavailable" forecast (after a reset, without time, ...).
void makeUnavailableForecast(Forecast& f, int profileIndex, uint32_t nowUtc, const char* reason);

// Runs the models sensor by sensor. Usage: start(), then step() until it returns true.
class ForecastJob {
 public:
  void start(const HourlyHistory& history, int profileIndex, uint32_t nowUtc, Forecast& out);
  bool step(ModelSource& models);  // processes one sensor; true when the forecast is complete
  bool running() const { return running_; }
  void cancel() { running_ = false; }

 private:
  void runSensor(ModelSource& models, int sensor);
  void finish();

  const HourlyHistory* history_ = nullptr;
  Forecast* out_ = nullptr;
  int next_ = 0;
  bool running_ = false;
};
