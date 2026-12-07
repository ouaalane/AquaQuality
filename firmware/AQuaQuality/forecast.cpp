// forecast.cpp - see forecast.h.
#include "forecast.h"
#include <string.h>
#include "config.h"
#include "features.h"

static RfWorkspace workspace;  // 4.6 KB, reused for every sensor (never two models at once)

const char* sensorForecastStatusName(SensorForecastStatus s) {
  static const char* names[] = {"unavailable", "available", "experimental"};
  return names[s];
}

const char* environmentName(int profileIndex) {
  // Same order as the profiles: normal_water = natural freshwater (USGS river data).
  static const char* names[] = {"natural_freshwater", "aquarium", "aquaculture", "swimming_pool"};
  return (profileIndex >= 0 && profileIndex < ENVIRONMENT_COUNT) ? names[profileIndex] : "?";
}

// ---- Manifest ------------------------------------------------------------------------------------

static uint16_t le16(const uint8_t* p) { return (uint16_t)(p[0] | (p[1] << 8)); }
static uint32_t le32(const uint8_t* p) {
  return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

bool parseManifest(const uint8_t* d, int length, Manifest& m) {
  m = Manifest();
  const int slots = ENVIRONMENT_COUNT * MODEL_SENSOR_COUNT;
  if (length != 8 + slots * 16 + 4 || memcmp(d, "AQMF", 4) != 0 || le16(d + 4) != 1 || le16(d + 6) != slots)
    return false;
  if (crc32Update(0, d, length - 4) != le32(d + length - 4)) return false;
  for (int i = 0; i < slots; i++) {
    const uint8_t* s = d + 8 + i * 16;
    int env = s[0], sensor = s[1];
    if (env >= ENVIRONMENT_COUNT || sensor >= MODEL_SENSOR_COUNT || s[2] > SLOT_EXPERIMENTAL) return false;
    ManifestSlot& slot = m.slots[env][sensor];
    slot.status = s[2];
    slot.modelVersion = le16(s + 4);
    slot.payloadCrc = le32(s + 8);
    slot.fileSize = le32(s + 12);
  }
  m.loaded = true;
  return true;
}

// ---- Horizon ---------------------------------------------------------------------------------------

int horizonForHistory(int runHours) {
  if (runHours >= 14 * 24) return 168;
  if (runHours >= 7 * 24) return 72;
  if (runHours >= HourlyHistory::WINDOW) return 24;  // 3 days
  return 0;
}

void makeUnavailableForecast(Forecast& f, int profileIndex, uint32_t nowUtc, const char* reason) {
  f.createdUtc = nowUtc;
  f.originUtc = 0;
  f.profileIndex = profileIndex;
  f.historyHours = 0;
  f.horizonHours = 0;
  f.available = false;
  f.reason = reason;
  f.urgent = UrgentForecast();
  for (int s = 0; s < FORECAST_SENSORS; s++) {
    f.sensors[s].status = FC_UNAVAILABLE;
    f.sensors[s].reason = reason;
    f.sensors[s].modelVersion = 0;
    f.sensors[s].count = 0;
  }
}

// ---- Job -------------------------------------------------------------------------------------------

void ForecastJob::start(const HourlyHistory& history, int profileIndex, uint32_t nowUtc, Forecast& out) {
  history_ = &history;
  out_ = &out;
  makeUnavailableForecast(out, profileIndex, nowUtc, nowUtc == 0 ? "time_unknown" : "not_enough_history");
  out.originUtc = history.lastHourEndUtc();
  next_ = 0;
  running_ = nowUtc != 0 && out.originUtc != 0;
}

bool ForecastJob::step(ModelSource& models) {
  if (!running_) return true;
  runSensor(models, next_++);
  if (next_ < FORECAST_SENSORS) return false;
  finish();
  running_ = false;
  return true;
}

// Runs the model of one sensor; any problem only marks THIS sensor unavailable.
void ForecastJob::runSensor(ModelSource& models, int sensor) {
  SensorForecast& sf = out_->sensors[sensor];
  int env = out_->profileIndex;
  int run = history_->runHours(sensor);
  int wanted = horizonForHistory(run);

  if (!models.storageAvailable()) { sf.reason = "sd_unavailable"; return; }
  const Manifest& manifest = models.manifest();
  if (!manifest.loaded) { sf.reason = "model_missing"; return; }
  const ManifestSlot& slot = manifest.slots[env][sensor];
  if (slot.status == SLOT_NO_MODEL) { sf.reason = "no_model"; return; }
  if (wanted == 0) { sf.reason = "not_enough_history"; return; }

  float window[HourlyHistory::WINDOW];
  float features[FEATURE_COUNT];
  if (!history_->window(sensor, window) || !computeFeatures(window, features)) {
    sf.reason = "invalid_input";
    return;
  }
  float last = window[HourlyHistory::WINDOW - 1];

  ByteReader* file = models.open(env, sensor);
  if (!file) { sf.reason = "model_missing"; return; }
  RfHeader h;
  RfResult r = rfReadHeader(*file, h);
  // The file must be exactly the model the manifest announces, for this environment and sensor.
  bool matches = r == RF_OK && h.environment == env && h.sensor == sensor && h.modelVersion == slot.modelVersion &&
                 h.featureSchema == FEATURE_SCHEMA_VERSION && h.featureCount == FEATURE_COUNT &&
                 h.windowHours == HourlyHistory::WINDOW;
  uint32_t crc = 0;
  int count = wanted < h.maxHorizonHours ? wanted : h.maxHorizonHours;
  if (matches) r = rfPredict(*file, h, features, last, count, sf.values, workspace, &crc);
  models.close();
  if (!matches || r != RF_OK || crc != slot.payloadCrc) {
    sf.reason = "model_invalid";
    return;
  }
  for (int i = 0; i < count; i++) {
    if (!isfinite(sf.values[i])) { sf.reason = "model_invalid"; return; }
  }

  sf.count = count;
  sf.modelVersion = h.modelVersion;
  sf.status = h.status == RF_STATUS_AVAILABLE ? FC_AVAILABLE : FC_EXPERIMENTAL;
  sf.reason = nullptr;
  // A Random Forest cannot predict outside what it has seen: never use it for warnings then.
  if (last < h.trainMin || last > h.trainMax) {
    sf.status = FC_EXPERIMENTAL;
    sf.reason = "out_of_training_range";
  }
}

// Same limit checks as the live assessment (critical first). Returns false if no limit is crossed.
static bool crossedLimit(const Limits& lim, float v, Problem& problem, Severity& severity, float& limit) {
  if (v < lim.criticalLow) { problem = TOO_LOW; severity = CRITICAL; limit = lim.criticalLow; }
  else if (v > lim.criticalHigh) { problem = TOO_HIGH; severity = CRITICAL; limit = lim.criticalHigh; }
  else if (v < lim.warningLow) { problem = TOO_LOW; severity = WARNING; limit = lim.warningLow; }
  else if (v > lim.warningHigh) { problem = TOO_HIGH; severity = WARNING; limit = lim.warningHigh; }
  else return false;
  return true;
}

void ForecastJob::finish() {
  Forecast& f = *out_;
  // One common horizon: the shortest one among the sensors that produced values.
  int horizon = 0, history = 0, longestRun = 0;
  for (int s = 0; s < FORECAST_SENSORS; s++) {
    int run = history_->runHours(s);
    if (run > longestRun) longestRun = run;
    if (f.sensors[s].status == FC_UNAVAILABLE) continue;
    if (horizon == 0 || f.sensors[s].count < horizon) horizon = f.sensors[s].count;
    if (history == 0 || run < history) history = run;
  }
  f.available = horizon > 0;
  f.horizonHours = horizon;
  f.historyHours = f.available ? history : longestRun;
  if (f.available) f.reason = nullptr;
  else {
    // Report the reason of the first sensor (they are usually all the same).
    f.reason = f.sensors[0].reason;
  }

  // Earliest predicted limit crossing, validated ("available") sensors only.
  const Profile& profile = profileAt(f.profileIndex);
  f.urgent = UrgentForecast();
  for (int i = 0; i < horizon && !f.urgent.present; i++) {
    for (int s = 0; s < FORECAST_SENSORS; s++) {
      if (f.sensors[s].status != FC_AVAILABLE) continue;
      Problem problem;
      Severity severity;
      float limit;
      float v = f.sensors[s].values[i];
      if (s == WATER_LEVEL) {  // same rule as the live reading: below the "low" line -> warning
        if (v >= WATER_LEVEL_LOW_CM) continue;
        problem = TOO_LOW;  // forecast contract: urgent.problem is too_low / too_high only
        severity = WARNING;
        limit = WATER_LEVEL_LOW_CM;
      } else if (!crossedLimit(profile.limits[s], v, problem, severity, limit)) {
        continue;
      }
      if (f.urgent.present && severity <= f.urgent.severity) continue;
      f.urgent.present = true;
      f.urgent.hoursAhead = i + 1;
      f.urgent.parameter = (Parameter)s;
      f.urgent.problem = problem;
      f.urgent.severity = severity;
      f.urgent.value = v;
      f.urgent.limit = limit;
    }
  }
}
