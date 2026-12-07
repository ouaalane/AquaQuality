// PC tests of the firmware logic (fuzzy logic, assessment, alarm, Random Forest forecasting).
// Run with:  bash tests/host/run.sh   (from the repository root)
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <string>
#include <vector>
#include "alarm.h"
#include "config.h"
#include "buzzer_pattern.h"
#include "assessment.h"
#include "features.h"
#include "forecast.h"
#include "fuzzy.h"
#include "hourly_history.h"
#include "messages.h"
#include "profiles.h"
#include "rf_model.h"

static int failures = 0;
static std::string repo = ".";  // repository root (first command-line argument)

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
  m.level.cm = 4.0f;
  return m;
}

// ---- Fuzzy logic, assessment, alarm (unchanged subsystems) ---------------------------------------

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
  broken.values[PH] = SensorValue();
  a = assessMeasurement(aquarium, broken);
  check(a.severity == FAULT && isnan(a.qualityIndex), "missing pH sensor gives FAULT and no index");

  Measurement lowLevel = goodAquariumWater();
  lowLevel.level.isLow = true;
  check(assessMeasurement(aquarium, lowLevel).severity == WARNING, "low water level gives WARNING");
}

// Danger = beep-beep-beep-BEEEEP (1.9 s cycle), the only sound: the alarm is on only for CRITICAL.
static void testBuzzerPatterns() {
  check(buzzerOn(0) && !buzzerOn(120) && buzzerOn(200) && buzzerOn(400), "danger: three fast beeps");
  check(buzzerPitch(600) == 1000 && buzzerPitch(50) == 1500, "danger: the long beep has a lower pitch (passive buzzer)");
  check(!buzzerOn(1500) && buzzerOn(1900), "danger: pause, then the pattern repeats");
}

static void testAlarm() {
  Alarm alarm(3);
  check(!alarm.update(WARNING) && !alarm.update(FAULT), "alarm stays off for WARNING and FAULT");
  check(alarm.update(CRITICAL), "alarm turns on at the first CRITICAL");
  alarm.update(WARNING);
  alarm.update(NORMAL);
  check(alarm.isOn(), "alarm still on after 2 readings that are not critical");
  check(!alarm.update(NORMAL), "alarm off after 3 readings that are not critical");
}

// ---- Hourly history ----------------------------------------------------------------------------------

static const uint32_t T0 = 1767225600;  // 2026-01-01 00:00 UTC

// Feeds `hours` complete hours of minute readings (value = f(hour)) starting at hour `first`.
static void feedHours(HourlyHistory& h, int first, int hours, float base, int readingsPerHour = 60) {
  for (int hour = first; hour < first + hours; hour++) {
    Measurement m = goodAquariumWater();
    for (int p = 0; p < PARAMETER_COUNT; p++) m.values[p].value = base + p + 0.01f * hour;
    for (int minute = 0; minute < readingsPerHour; minute++) h.addReading(T0 + hour * 3600 + minute * 60, m);
  }
  Measurement m = goodAquariumWater();  // first reading of the next hour closes the last one
  h.addReading(T0 + (first + hours) * 3600, m);
}

static HourlyHistory hh;

static void testHourlyHistory() {
  hh.clear();
  feedHours(hh, 0, 3, 7.0f);
  check(hh.runHours(PH) == 3 && hh.lastHourEndUtc() == T0 + 3 * 3600, "3 complete hours -> run of 3, end-labelled");
  float w[HourlyHistory::WINDOW];
  check(!hh.window(PH, w), "no 72 h window after 3 hours");

  hh.clear();
  feedHours(hh, 0, 80, 7.0f);
  check(hh.window(TDS, w), "72 h window available after 80 hours");
  check(fabsf(w[71] - (7.0f + 2 + 0.01f * 79)) < 1e-4f && fabsf(w[0] - (7.0f + 2 + 0.01f * 8)) < 1e-4f,
        "window is the last 72 hourly means, oldest first");

  feedHours(hh, 80, 1, 7.0f, 38);  // 1 reading already in hour 80 + 38 more = 39 < 40 required
  check(hh.runHours(PH) == 0, "an hour with too few readings resets the run (no filling)");

  hh.clear();
  feedHours(hh, 0, 10, 7.0f);
  feedHours(hh, 12, 2, 7.0f);  // hours 10 and 11 missing
  check(hh.runHours(PH) == 2, "a missing hour resets the run");

  hh.clear();
  for (int hour = 0; hour < 5; hour++) {
    Measurement m = goodAquariumWater();
    m.values[TDS] = SensorValue();  // TDS sensor broken
    for (int minute = 0; minute < 60; minute++) hh.addReading(T0 + hour * 3600 + minute * 60, m);
  }
  hh.addReading(T0 + 5 * 3600, goodAquariumWater());
  check(hh.runHours(TDS) == 0 && hh.runHours(PH) == 5, "a broken sensor does not stop the other sensors");
  check(hh.runHours(WATER_LEVEL) == 5, "the water level (cm) has its own hourly series");

  uint8_t bytes[HourlyHistory::SERIAL_BYTES];
  hh.serialize(bytes);
  static HourlyHistory copy;
  check(copy.deserialize(bytes, sizeof(bytes)) && copy.runHours(PH) == 5 && copy.lastHourEndUtc() == hh.lastHourEndUtc(),
        "history survives a save / load (reboot)");
  // Reboot in the middle of an hour: 30 readings before, 30 after. The saved file keeps the hour
  // in progress, so the hour still has 60 readings and the run continues.
  hh.clear();
  for (int hour = 0; hour < 5; hour++)
    for (int minute = 0; minute < 60; minute++) hh.addReading(T0 + hour * 3600 + minute * 60, goodAquariumWater());
  for (int minute = 0; minute < 30; minute++) hh.addReading(T0 + 5 * 3600 + minute * 60, goodAquariumWater());
  hh.serialize(bytes);  // saved every 10 minutes
  static HourlyHistory rebooted;
  bool loaded = rebooted.deserialize(bytes, sizeof(bytes));
  for (int minute = 30; minute < 60; minute++) rebooted.addReading(T0 + 5 * 3600 + minute * 60, goodAquariumWater());
  rebooted.addReading(T0 + 6 * 3600, goodAquariumWater());
  check(loaded && rebooted.runHours(PH) == 6 && rebooted.runHours(WATER_LEVEL) == 6,
        "a reboot in the middle of an hour keeps the readings of that hour (run continues)");

  bytes[20] ^= 1;
  check(!copy.deserialize(bytes, sizeof(bytes)), "a corrupted history file is rejected");

  hh.addReading(T0, goodAquariumWater());  // clock moved backwards
  check(hh.runHours(PH) == 0 && hh.lastHourEndUtc() == 0, "clock going backwards clears the history");
}

// ---- Features ------------------------------------------------------------------------------------------

static void testFeatures() {
  float w[FEATURE_WINDOW_HOURS], f[FEATURE_COUNT];
  for (int i = 0; i < FEATURE_WINDOW_HOURS; i++) w[i] = 10.0f + i;  // +1 per hour
  check(computeFeatures(w, f), "features of a complete window");
  check(f[0] == 1 && f[5] == 24 && f[6] == 48, "lag differences of a straight line");
  check(fabsf(f[19] - 1.0f) < 1e-6f, "24 h slope = 1 per hour");
  check(f[7] == -2.5f && f[8] == -5 && f[9] == 0, "6 h mean/min/max relative to the last value");
  w[30] = NAN;
  check(!computeFeatures(w, f), "a missing hour gives no features");
}

// ---- Model files ------------------------------------------------------------------------------------------

static std::vector<uint8_t> readFile(const std::string& path) {
  std::vector<uint8_t> data;
  FILE* f = fopen(path.c_str(), "rb");
  if (!f) return data;
  uint8_t buffer[4096];
  size_t n;
  while ((n = fread(buffer, 1, sizeof(buffer), f)) > 0) data.insert(data.end(), buffer, buffer + n);
  fclose(f);
  return data;
}

// Streaming mode: reads the model from a file in small pieces, like the SD card on the ESP32.
class FileReader : public ByteReader {
 public:
  explicit FileReader(const std::string& path) { file_ = fopen(path.c_str(), "rb"); }
  ~FileReader() override { if (file_) fclose(file_); }
  bool ok() const { return file_ != nullptr; }
  bool read(uint8_t* destination, size_t length) override {
    return file_ && fread(destination, 1, length, file_) == length;
  }

 private:
  FILE* file_ = nullptr;
};

static const char* ENV_DIRS[] = {"natural_freshwater", "aquarium", "aquaculture", "swimming_pool"};
static const char* SENSOR_FILES[] = {"ph", "temperature", "tds", "turbidity", "water_level"};

static std::string modelPath(int env, int sensor) {
  return repo + "/models/sd_card/models/" + ENV_DIRS[env] + "/" + SENSOR_FILES[sensor] + ".bin";
}

static RfWorkspace ws;

// Predicts with a model held in RAM (whole-model mode).
static RfResult predictMemory(const std::vector<uint8_t>& bytes, float* features, float last, int count, float* out) {
  MemoryReader in(bytes.data(), bytes.size());
  RfHeader h;
  RfResult r = rfReadHeader(in, h);
  if (r != RF_OK) return r;
  return rfPredict(in, h, features, last, count, out, ws, nullptr);
}

// Golden vectors written by tools/ml/cli.py: Python (scikit-learn) vs this C++ engine.
static void testParity() {
  int models = 0;
  for (int env = 0; env < 4; env++)
    for (int sensor = 0; sensor < 5; sensor++) {
      std::string golden = repo + "/models/golden/" + ENV_DIRS[env] + "_" + SENSOR_FILES[sensor] + ".csv";
      FILE* g = fopen(golden.c_str(), "r");
      if (!g) continue;
      models++;
      std::vector<uint8_t> bytes = readFile(modelPath(env, sensor));
      int cases = 0, featureMismatch = 0, wholeVsSklearn = 0, streamVsWhole = 0;
      double worst = 0;
      static char line[16384];
      while (fgets(line, sizeof(line), g)) {
        if (line[0] == '#') continue;
        char* p = strchr(line, ',') + 1;  // skip origin time
        int offset = (int)strtol(p, &p, 10);
        double sk = strtod(p + 1, &p), exported = strtod(p + 1, &p);
        float expected[FEATURE_COUNT], window[FEATURE_WINDOW_HOURS], features[FEATURE_COUNT];
        for (int i = 0; i < FEATURE_COUNT; i++) expected[i] = (float)strtod(p + 1, &p);
        for (int i = 0; i < FEATURE_WINDOW_HOURS; i++) window[i] = (float)strtod(p + 1, &p);
        cases++;

        // 1. Features computed in C++ from the raw hourly window.
        computeFeatures(window, features);
        for (int i = 0; i < FEATURE_COUNT - 1; i++)
          if (features[i] != expected[i]) featureMismatch++;

        // 2. Whole-model prediction (all offsets up to `offset`, keep the last one).
        float whole[RF_MAX_OFFSETS], streamed[RF_MAX_OFFSETS];
        float last = window[FEATURE_WINDOW_HOURS - 1];
        predictMemory(bytes, features, last, offset, whole);
        double tol = 1e-5 * fmax(1.0, fabs(exported));
        double diff = fabs(whole[offset - 1] - exported);
        if (diff > worst) worst = diff;
        if (diff > tol || fabs(whole[offset - 1] - sk) > 1e-4 * fmax(1.0, fabs(sk))) wholeVsSklearn++;

        // 3. Tree streaming from the file gives exactly the same numbers.
        FileReader file(modelPath(env, sensor));
        RfHeader h;
        if (rfReadHeader(file, h) != RF_OK || rfPredict(file, h, features, last, offset, streamed, ws, nullptr) != RF_OK ||
            memcmp(whole, streamed, offset * sizeof(float)) != 0)
          streamVsWhole++;
      }
      fclose(g);
      char what[200];
      snprintf(what, sizeof(what), "%s/%s: %d golden cases, C++ features == Python features", ENV_DIRS[env],
               SENSOR_FILES[sensor], cases);
      check(cases > 0 && featureMismatch == 0, what);
      snprintf(what, sizeof(what), "%s/%s: C++ prediction == scikit-learn (worst |diff| %.2g)", ENV_DIRS[env],
               SENSOR_FILES[sensor], worst);
      check(wholeVsSklearn == 0, what);
      snprintf(what, sizeof(what), "%s/%s: tree streaming == whole-model loading", ENV_DIRS[env], SENSOR_FILES[sensor]);
      check(streamVsWhole == 0, what);
    }
  check(models > 0, "golden vectors found (run tools/ml/cli.py train first)");
}

// Corrupted / truncated / wrong files must be refused, never predicted with.
static void testCorruptedModels() {
  std::vector<uint8_t> good = readFile(modelPath(0, TEMPERATURE));
  if (good.empty()) {
    check(false, "temperature model present for corruption tests");
    return;
  }
  float features[FEATURE_COUNT] = {0}, out[RF_MAX_OFFSETS];
  check(predictMemory(good, features, 10, 24, out) == RF_OK, "intact model predicts");

  std::vector<uint8_t> bad = good;
  bad[0] = 'X';
  check(predictMemory(bad, features, 10, 24, out) == RF_BAD_HEADER, "wrong magic is refused");
  bad = good;
  bad[4] = 2;
  check(predictMemory(bad, features, 10, 24, out) == RF_BAD_HEADER, "unsupported format version is refused");
  bad = good;
  bad[30] ^= 0x40;
  check(predictMemory(bad, features, 10, 24, out) == RF_BAD_HEADER, "header CRC error is refused");
  bad = good;
  bad[bad.size() - 10] ^= 0x01;  // inside the last tree's leaf value
  RfResult r = predictMemory(bad, features, 10, 24, out);
  check(r == RF_BAD_CRC || r == RF_BAD_TREE, "corrupted payload is refused (CRC)");
  bad.assign(good.begin(), good.begin() + good.size() / 2);
  check(predictMemory(bad, features, 10, 24, out) == RF_READ_ERROR, "truncated file is refused");

  // A node pointing outside its tree (with a correct CRC, so the node check itself is tested).
  bad = good;
  uint16_t trees = bad[16] | (bad[17] << 8);
  size_t firstNode = 64 + trees * 8;
  bad[firstNode + 2] = 0xFF;  // right child of the root -> 65535
  bad[firstNode + 3] = 0xFF;
  size_t payload = bad.size() - 64 - 4;
  uint32_t crc = crc32Update(0, bad.data() + 64, payload);
  for (int i = 0; i < 4; i++) bad[bad.size() - 4 + i] = (crc >> (8 * i)) & 0xFF;
  check(predictMemory(bad, features, 10, 24, out) == RF_BAD_TREE, "invalid node reference is refused");

  check(predictMemory(good, features, 10, 500, out) == RF_BAD_ARGUMENT, "more offsets than validated is refused");
}

// ---- Forecast job ---------------------------------------------------------------------------------------

// Models from models/sd_card on the PC. Records how many files are open at the same time.
class TestModels : public ModelSource {
 public:
  bool sd = true;
  int missingSensor = -1;  // simulate a deleted file
  int opened = 0, maxOpen = 0, current = 0;
  Manifest m;
  FileReader* file = nullptr;

  TestModels() {
    std::vector<uint8_t> bytes = readFile(repo + "/models/sd_card/models/manifest.bin");
    parseManifest(bytes.data(), (int)bytes.size(), m);
  }
  bool storageAvailable() override { return sd; }
  const Manifest& manifest() override { return m; }
  ByteReader* open(int env, int sensor) override {
    if (sensor == missingSensor) return nullptr;
    file = new FileReader(modelPath(env, sensor));
    if (!file->ok()) { delete file; file = nullptr; return nullptr; }
    opened++;
    current++;
    if (current > maxOpen) maxOpen = current;
    return file;
  }
  void close() override {
    if (file) { delete file; file = nullptr; current--; }
  }
};

static Forecast forecast;
static ForecastJob job;

// Writes a message built by the REAL firmware JSON code (messages.cpp) for validate-wire.mjs.
static void writeWire(const char* name, const String& json) {
  std::string path = repo + "/build/host/wire/" + name + ".json";
  FILE* f = fopen(path.c_str(), "w");
  if (f) {
    fputs(json.c_str(), f);
    fclose(f);
  }
}

static void runJob(TestModels& models, int profile, uint32_t now) {
  job.start(hh, profile, now, forecast);
  int steps = 0;
  while (!job.step(models)) steps++;
}

static void testForecastJob() {
  TestModels models;
  {
    HourlyHistory empty(40);
    ForecastJob startup;
    Forecast initial;
    startup.start(empty, 0, 1796475600UL, initial);
    check(!startup.running() && !strcmp(initial.reason, "not_enough_history"),
          "boot with a valid clock and empty history reports missing history, not missing time");
    startup.start(empty, 0, 0, initial);
    check(!startup.running() && !strcmp(initial.reason, "time_unknown"), "boot without a clock reports missing time");
  }
  check(models.m.loaded, "manifest.bin is valid");
  int availableSlots = 0;
  for (int e = 0; e < 4; e++)
    for (int s = 0; s < 5; s++) availableSlots += models.m.slots[e][s].status != SLOT_NO_MODEL;
  int levelModels = 0;
  for (int e = 0; e < 4; e++) levelModels += models.m.slots[e][WATER_LEVEL].status != SLOT_NO_MODEL;
  check(availableSlots >= 1, "manifest lists the trained slots");
  check(levelModels == 4, "manifest: a water level model in every environment");

  uint8_t bytes[400] = {0};
  Manifest broken;
  check(!parseManifest(bytes, 8 + 20 * 16 + 4, broken), "corrupted manifest is refused");

  // River-like history for natural freshwater: 4 days of plausible hourly values.
  hh.clear();
  for (int hour = 0; hour < 96; hour++) {
    Measurement m = goodAquariumWater();
    m.values[PH].value = 7.9f + 0.05f * sinf(hour / 4.0f);
    m.values[TEMPERATURE].value = 15.0f + 2.0f * sinf(hour / 4.0f);
    m.values[TDS].value = 250.0f + 5.0f * sinf(hour / 6.0f);
    m.values[TURBIDITY].value = 20.0f;
    m.level.cm = 180.0f + 3.0f * sinf(hour / 8.0f);  // river level in cm
    for (int minute = 0; minute < 60; minute++) hh.addReading(T0 + hour * 3600 + minute * 60, m);
  }
  hh.addReading(T0 + 96 * 3600, goodAquariumWater());
  uint32_t now = T0 + 96 * 3600 + 5;

  runJob(models, 0, now);
  check(models.maxOpen == 1, "models run one at a time (never two files open)");
  check(forecast.available && forecast.horizonHours == 24, "4 days of history -> 24 h forecast");
  writeWire("forecast_available", messages::forecast(forecast));
  bool consistent = true;  // a sensor says "no_model" exactly when its manifest slot is empty
  for (int s = 0; s < FORECAST_SENSORS; s++) {
    bool empty = models.m.slots[0][s].status == SLOT_NO_MODEL;
    bool noModel = forecast.sensors[s].status == FC_UNAVAILABLE && !strcmp(forecast.sensors[s].reason, "no_model");
    consistent = consistent && (empty == noModel);
  }
  check(consistent, "each sensor is 'no_model' exactly when the manifest has no model for it");
  check(forecast.sensors[WATER_LEVEL].status != FC_UNAVAILABLE && forecast.sensors[WATER_LEVEL].count == 24,
        "water level (cm) is forecast like the other sensors");
  int withValues = 0;
  for (int s = 0; s < FORECAST_SENSORS; s++) withValues += forecast.sensors[s].status != FC_UNAVAILABLE;
  check(withValues == models.opened, "every opened model produced values");

  models.missingSensor = TEMPERATURE;
  runJob(models, 0, now);
  check(forecast.sensors[TEMPERATURE].status == FC_UNAVAILABLE &&
            !strcmp(forecast.sensors[TEMPERATURE].reason, "model_missing") && forecast.available,
        "a missing model file only removes its own sensor");
  models.missingSensor = -1;

  // An environment without any model: blank the aquarium slots of the manifest for this check.
  ManifestSlot saved[5];
  for (int s = 0; s < 5; s++) {
    saved[s] = models.m.slots[1][s];
    models.m.slots[1][s].status = SLOT_NO_MODEL;
  }
  runJob(models, 1, now);  // aquarium
  check(!forecast.available && !strcmp(forecast.reason, "no_model"), "environment without models -> explicit unavailable");
  writeWire("forecast_aquarium_no_model", messages::forecast(forecast));
  for (int s = 0; s < 5; s++) models.m.slots[1][s] = saved[s];

  models.sd = false;
  runJob(models, 0, now);
  check(!forecast.available && !strcmp(forecast.sensors[PH].reason, "sd_unavailable"), "no SD card -> unavailable");
  models.sd = true;

  runJob(models, 0, 0);
  check(!forecast.available && !strcmp(forecast.reason, "time_unknown"), "unknown time -> unavailable");

  // Out of the training range: a temperature far above anything seen in the river data.
  hh.clear();
  for (int hour = 0; hour < 80; hour++) {
    Measurement m = goodAquariumWater();
    m.values[TEMPERATURE].value = 58.0f;
    for (int minute = 0; minute < 60; minute++) hh.addReading(T0 + hour * 3600 + minute * 60, m);
  }
  hh.addReading(T0 + 80 * 3600, goodAquariumWater());
  runJob(models, 0, T0 + 80 * 3600);
  if (models.m.slots[0][TEMPERATURE].status != SLOT_NO_MODEL)
    check(forecast.sensors[TEMPERATURE].status == FC_EXPERIMENTAL &&
              !strcmp(forecast.sensors[TEMPERATURE].reason, "out_of_training_range"),
          "value outside the training range -> experimental, never a warning");
  writeWire("forecast_out_of_range", messages::forecast(forecast));

  hh.clear();
  runJob(models, 0, now);
  check(!forecast.available && !strcmp(forecast.sensors[PH].reason, "not_enough_history"),
        "after a water replacement (empty history) -> not_enough_history");

  makeUnavailableForecast(forecast, 0, now, "not_enough_history");  // after water replaced
  writeWire("forecast_reset", messages::forecast(forecast));

  // Largest possible message: 5 sensors x 168 hourly values, with an urgent result.
  static Forecast big;
  makeUnavailableForecast(big, 0, now, "not_enough_history");
  big.available = true;
  big.reason = nullptr;
  big.originUtc = now - 5;
  big.historyHours = 400;
  big.horizonHours = FORECAST_MAX_HOURS;
  for (int s = 0; s < FORECAST_SENSORS; s++) {
    big.sensors[s].status = s == PH ? FC_AVAILABLE : FC_EXPERIMENTAL;
    big.sensors[s].reason = nullptr;
    big.sensors[s].modelVersion = 1;
    big.sensors[s].count = FORECAST_MAX_HOURS;
    for (int i = 0; i < FORECAST_MAX_HOURS; i++) big.sensors[s].values[i] = 1234.567f + i;
  }
  big.urgent.present = true;
  big.urgent.hoursAhead = 9;
  big.urgent.value = 8.6f;
  big.urgent.limit = 8.5f;
  String bigJson = messages::forecast(big);
  writeWire("forecast_worst_case_168h", bigJson);
  check(bigJson.length() < 10240, "worst-case 168 h forecast fits the 10 KB MQTT send buffer");
  printf("      worst-case forecast message: %d bytes\n", (int)bigJson.length());

  Reading r;
  r.utc = now;
  r.profileId = "normal_water";
  r.measurement = goodAquariumWater();
  r.assessment = assessMeasurement(profileAt(0), r.measurement);
  writeWire("telemetry_normal", messages::telemetry(r));
  DeviceStatus st = {"normal_water", false, true, true, 12.5f, false, -61, 3600};
  writeWire("status_online", messages::status(st));
  if (!SIMULATE_SENSORS && !SIMULATE_PH && !SIMULATE_TEMPERATURE) {
    check(std::string(messages::telemetry(r).c_str()).find("\"simulated\":false") != std::string::npos,
          "real sensor telemetry stays real while demo forecasting is enabled");
    check(std::string(messages::status(st).c_str()).find("\"simulated\":false") != std::string::npos,
          "device status stays real while demo forecasting is enabled");
  }
  if (FORECAST_TEST_INTERVAL_MS > 0) {
    check(std::string(messages::forecast(big).c_str()).find("\"simulated\":true") != std::string::npos,
          "demo forecast is explicitly marked simulated");
  }

  check(horizonForHistory(71) == 0 && horizonForHistory(72) == 24 && horizonForHistory(168) == 72 &&
            horizonForHistory(336) == 168,
        "horizon tiers 3 d / 7 d / 14 d");
}

int main(int argc, char** argv) {
  if (argc > 1) repo = argv[1];
  testMembership();
  testAssessment();
  testAlarm();
  testBuzzerPatterns();
  testHourlyHistory();
  testFeatures();
  testParity();
  testCorruptedModels();
  testForecastJob();
  printf("\n%s (%d failure(s))\n", failures ? "TESTS FAILED" : "ALL TESTS PASSED", failures);
  return failures ? 1 : 0;
}
