// =============================================================================
//  AQua Quality - water quality monitoring on an ESP32 Dev Kit V1
// =============================================================================
//  Every minute:
//    1. read the sensors                       (sensors.cpp)
//    2. judge the water with fuzzy logic       (assessment.cpp, fuzzy.cpp)
//    3. switch the LED + buzzer alarm          (alarm.h)
//    4. save the reading on the SD card        (storage.cpp)
//    5. send it to the server over MQTT        (connection.cpp, messages.cpp)
//    6. show it on the 16x2 LCD                (display.cpp; the forecast too)
//  Every hour:
//    7. add the hourly means to the history and forecast the next hours/days with the
//       Random Forest models stored on the SD card, one sensor per loop() pass
//       (hourly_history.cpp, features.cpp, rf_model.cpp, forecast.cpp)
//
//  Board: "ESP32 Dev Module". Libraries: MQTT (Joel Gaehwiler), ArduinoJson 7, OneWire,
//  LiquidCrystal I2C (Frank de Brabander).
//  Hardware settings are in config.h, Wi-Fi/MQTT passwords in secrets.h.
// =============================================================================
#include "alarm.h"
#include "assessment.h"
#include "buzzer_pattern.h"
#include "config.h"
#include "display.h"
#include "forecast.h"
#include "hourly_history.h"
#include "messages.h"
#include "connection.h"
#include "profiles.h"
#include "sensors.h"
#include "settings.h"
#include "storage.h"
#include "timeutil.h"

// ---- Device state ------------------------------------------------------------------
static int profileIndex = 0;  // active profile (saved in flash)
static Alarm waterAlarm(ALARM_OFF_AFTER_CALM_READINGS);  // on only for CRITICAL water
static HourlyHistory hourly(HOUR_MIN_READINGS);  // hourly means of the last 72 h (~1.2 KB)
static ForecastJob forecastJob;  // runs the sensor models one after the other
static Forecast forecast;        // result being built (~2.8 KB, reused every hour)
static uint32_t forecastStartMs = 0;
static String lastForecastJson;  // latest saved snapshot, re-sent after a reconnection
static String pendingCommand;    // received over MQTT, handled in loop()
static uint32_t alarmStartMs = 0;     // when the alarm turned on (start of the sound pattern)
static uint16_t buzzerHz = 0;         // what the buzzer plays now (0 = silent)
static bool alarmActive = false;      // LED + buzzer alarm on
static bool buzzerReady = false;

// ---- Timers --------------------------------------------------------------------------
static uint32_t lastReadingMs = 0;
static uint32_t lastStatusMs = 0;
static uint32_t lastStorageCheckMs = 0;
static uint32_t lastOutboxMs = 0;
static uint32_t lastTestForecastMs = 0;  // FORECAST_TEST_INTERVAL_MS (config.h, test only)
static bool wasConnected = false;
static bool forecastInitialized = false;

// Returns true (and restarts the timer) when `intervalMs` has passed.
static bool isTimeFor(uint32_t& lastMs, uint32_t intervalMs) {
  if (lastMs != 0 && millis() - lastMs < intervalMs) return false;
  lastMs = millis();
  return true;
}

static const Profile& activeProfile() { return profileAt(profileIndex); }

// ---- Outputs ---------------------------------------------------------------------------

// The alarm is on only for CRITICAL water (alarm.h). The LED stays on during the alarm; the
// buzzer plays beep-beep-beep-BEEEEP (buzzer_pattern.h), driven by updateBuzzer() in loop().
static void setAlarmOutputs(bool on) {
  if (on != alarmActive) Serial.printf("[alarm] %s; LED GPIO %d=%s\n", on ? "ON" : "OFF", PIN_LED, on ? "HIGH" : "LOW");
  if (on && !alarmActive) alarmStartMs = millis();  // alarm just started: pattern from the beginning
  alarmActive = on;
  digitalWrite(PIN_LED, on ? HIGH : LOW);
}

// Called at every loop() pass: switches the buzzer following the pattern (never waits).
static void driveBuzzer(uint16_t hz) {
  if (!buzzerReady) return;
  if (BUZZER_PASSIVE) {
    uint32_t actual = ledcWriteTone(PIN_BUZZER, hz);
    if (hz && actual == 0) Serial.printf("[buzzer] ERROR: PWM tone failed for %u Hz\n", hz);
  } else {
    digitalWrite(PIN_BUZZER, hz ? HIGH : LOW);
  }
  Serial.printf("[buzzer] GPIO %d %s requested=%u Hz mode=%s uptime=%lu ms\n", PIN_BUZZER,
                hz ? "ON" : "OFF", hz, BUZZER_PASSIVE ? "passive PWM" : "active on/off",
                (unsigned long)millis());
}

static void updateBuzzer() {
  uint16_t hz = alarmActive ? buzzerPitch(millis() - alarmStartMs) : 0;
  if (hz == buzzerHz) return;
  buzzerHz = hz;
  driveBuzzer(hz);
}

// Sends a message now, or keeps it in the SD outbox if the network is down.
static void sendOrQueue(const String& json) {
  if (!connection::publish("telemetry", json)) {
    bool queued = storage::addToOutbox(json);
    Serial.printf("[telemetry] MQTT unavailable; SD outbox %s\n", queued ? "queued" : "FAILED (reading not queued)");
  }
}

static bool sendFromOutbox(const String& json) { return connection::publish("telemetry", json); }

static void publishStatus() {
  DeviceStatus s;
  s.profileId = activeProfile().id;
  s.alarmOn = waterAlarm.isOn();
  s.timeSynced = timeutil::nowUtc() != 0;
  s.sdMounted = storage::isMounted();
  s.sdUsedPercent = storage::usedPercent();
  s.outboxPending = storage::hasOutbox();
  s.wifiRssi = connection::wifiRssi();
  s.uptimeSec = (uint32_t)(esp_timer_get_time() / 1000000);  // 64-bit timer: no reset after 49.7 days
  Serial.printf("[status] uptime=%lu s heap=%u B profile=%s clock=%s SD=%s used=%.1f%% outbox=%d RSSI=%d dBm alarm=%d\n",
                (unsigned long)s.uptimeSec, ESP.getFreeHeap(), s.profileId, s.timeSynced ? "synced" : "WAITING",
                s.sdMounted ? "mounted" : "MISSING", s.sdUsedPercent, s.outboxPending, s.wifiRssi, s.alarmOn);
  connection::publish("status", messages::status(s), true);
}

// ---- Test mode (FORECAST_TEST_INTERVAL_MS in config.h) ------------------------------------

static HourlyHistory demoHourly(HOUR_MIN_READINGS);  // never written to the real history file

// TEST ONLY: 72 simulated hours ending now (daily cycles around typical values), fed through the
// normal HourlyHistory::addReading() so the forecast code runs exactly as with real data.
static void fillTestHistory(uint32_t now) {
  demoHourly.clear();
  uint32_t thisHour = now - now % 3600;
  for (int h = HourlyHistory::WINDOW; h >= 0; h--) {  // 72 past hours, then 1 reading now closes the last
    uint32_t start = thisHour - (uint32_t)h * 3600;
    int count = h == 0 ? 1 : demoHourly.minReadings() + 5;
    for (int i = 0; i < count; i++) {
      uint32_t t = start + (uint32_t)i * (3000 / (demoHourly.minReadings() + 5));  // spread over the hour
      float day = (t % 86400UL) / 86400.0f * 2 * PI;  // one cycle per day
      const float values[PARAMETER_COUNT] = {7.1f + 0.15f * sinf(day), 25.0f + 1.2f * sinf(day - 1.0f),
                                             380.0f + 15.0f * sinf(day + 0.5f), 3.5f + 0.6f * sinf(2 * day)};
      Measurement m;
      for (int p = 0; p < PARAMETER_COUNT; p++) {
        m.values[p].value = values[p];
        m.values[p].status = SENSOR_OK;
      }
      m.level.cm = 3.8f - 0.003f * (HourlyHistory::WINDOW - h);  // slowly falling level
      demoHourly.addReading(t, m);
    }
  }
  Serial.printf("[forecast] DEMO: separate RAM history filled with %d generated hours; real history preserved\n", demoHourly.runHours(TDS));
}

// TEST ONLY: runs the forecast again (every FORECAST_TEST_INTERVAL_MS) instead of once per hour.
static void startTestForecast() {
  uint32_t now = timeutil::nowUtc();
  if (now == 0) return;  // no clock yet: the forecast needs the time
  fillTestHistory(now);
  forecastStartMs = millis();
  forecastJob.start(demoHourly, profileIndex, now, forecast);
  if (forecastJob.running()) Serial.println("[forecast] DEMO model run; generated history, live sensor readings unchanged");
  else Serial.println("[forecast] TEST run skipped: no complete hour of readings yet");
}

// ---- Main steps ------------------------------------------------------------------------

// Saves the forecast on the SD card FIRST, then publishes it (retained).
static void publishForecast() {
  lastForecastJson = messages::forecast(forecast);
  display::showForecast(forecast);  // the LCD shows the forecast too (and jumps to a predicted problem)
  if (!storage::saveForecast(lastForecastJson)) Serial.println("[forecast] snapshot NOT saved on the SD card");
  connection::publish("forecast", lastForecastJson, true);
  // Resource figures for the hardware benchmark (docs/forecasting.md).
  Serial.printf("[forecast] %s, horizon %d h, %lu ms, %u B JSON, heap free %u min %u largest %u\n",
                forecast.available ? "available" : forecast.reason, forecast.horizonHours,
                (unsigned long)(millis() - forecastStartMs), lastForecastJson.length(), ESP.getFreeHeap(),
                ESP.getMinFreeHeap(), ESP.getMaxAllocHeap());
}

// Re-run from actual stored hourly means. This timer never creates or fills sensor data.
static void startRealForecast(uint32_t utc, const char* trigger) {
  forecastStartMs = millis();
  if (utc == 0) {
    Serial.printf("[forecast] %s skipped: waiting for synchronized time\n", trigger);
    return;
  }
  Serial.printf("[forecast] %s uptime=%lu ms; real history hours: pH=%d temperature=%d TDS=%d turbidity=%d level=%d; SD=%s\n",
                trigger, (unsigned long)forecastStartMs, hourly.runHours(PH), hourly.runHours(TEMPERATURE),
                hourly.runHours(TDS), hourly.runHours(TURBIDITY), hourly.runHours(WATER_LEVEL),
                storage::isMounted() ? "mounted" : "MISSING");
  if (!storage::isMounted()) makeUnavailableForecast(forecast, profileIndex, utc, "sd_unavailable");
  else forecastJob.start(hourly, profileIndex, utc, forecast);
  if (!forecastJob.running()) publishForecast();
}

// One loop() pass = one sensor model, so readings, MQTT and alarms keep running in between.
static void continueForecast() {
  uint32_t stepStart = millis();
  bool done = forecastJob.step(storage::models());
  Serial.printf("[forecast] sensor step %lu ms\n", (unsigned long)(millis() - stepStart));
  if (done) publishForecast();
}

// New water or new environment: the old history and forecast no longer apply.
static void resetForecasting(const char* why) {
  forecastJob.cancel();
  hourly.clear();
  lastTestForecastMs = 0;  // regenerate the demo for the new profile/water on the next pass
  storage::deleteForecastData();
  makeUnavailableForecast(forecast, profileIndex, timeutil::nowUtc(), "not_enough_history");
  forecastStartMs = millis();
  publishForecast();  // replaces the retained forecast of the previous water/environment
  Serial.printf("[forecast] reset (%s)\n", why);
}

static void takeReading() {
  Serial.printf("\n[reading] begin uptime=%lu ms profile=%s\n", (unsigned long)millis(), activeProfile().id);
  Reading reading;
  reading.utc = timeutil::nowUtc();
  reading.profileId = activeProfile().id;
  reading.measurement = sensors::read();
  static const char* units[] = {"pH", "C", "ppm", "NTU"};
  for (int p = 0; p < PARAMETER_COUNT; p++) {
    const SensorValue& v = reading.measurement.values[p];
    bool simulated = SIMULATE_SENSORS || (p == PH && SIMULATE_PH) || (p == TEMPERATURE && SIMULATE_TEMPERATURE);
    Serial.printf("[sensors] %s=%.2f %s status=%s source=%s\n", parameterName(p), v.value, units[p],
                  sensorStatusName(v.status), simulated ? "SIMULATED" : "hardware");
  }
  reading.assessment = assessMeasurement(activeProfile(), reading.measurement);
  reading.alarmOn = waterAlarm.update(reading.assessment.severity);
  setAlarmOutputs(reading.alarmOn);
  updateBuzzer();  // start the sound before storage/network operations
  display::showReading(reading);  // the LCD works even without the network or the clock

  Serial.printf("[reading] quality=%.1f severity=%s alarm=%d\n", reading.assessment.qualityIndex,
                severityName(reading.assessment.severity), reading.alarmOn);
  for (int i = 0; i < reading.assessment.diagnosticCount; i++) {
    const Diagnostic& d = reading.assessment.diagnostics[i];
    Serial.printf("[assessment] %s %s severity=%s value=%.2f limit=%.2f\n", parameterName(d.parameter),
                  problemName(d.problem), severityName(d.severity), d.value, d.limit);
  }

  if (reading.utc == 0) {
    // Without the time we cannot store, send or average the reading (the alarm still works).
    Serial.println("[reading] clock not set (waiting for NTP/HTTP): SD save, MQTT telemetry and history skipped; alarm/LCD still updated");
    return;
  }
  if (!storage::saveReading(reading)) Serial.println("[storage] reading NOT saved (see SD error above)");
  sendOrQueue(messages::telemetry(reading));

  // Replace retained test/previous-boot forecasts using this boot's real history and SD state.
  // Wait for UTC so the backend can order the new snapshot correctly.
  if (!forecastInitialized && FORECAST_TEST_INTERVAL_MS == 0) {
    forecastInitialized = true;
    startRealForecast(reading.utc, "startup");
  }

  if (hourly.addReading(reading.utc, reading.measurement)) {  // an hour has just been completed
    storage::saveHourlyHistory(hourly, profileIndex);
    if (FORECAST_TEST_INTERVAL_MS == 0) startRealForecast(reading.utc, "completed hour");
  } else if (reading.utc / 60 % 10 == 0) {
    storage::saveHourlyHistory(hourly, profileIndex);  // every 10 min: a reboot keeps the hour in progress
  }
}

static void handleCommand(const String& json) {
  Command cmd = messages::parseCommand(json);
  if (cmd.type == CMD_SET_PROFILE) {
    int index = findProfileIndex(cmd.profileId.c_str());
    if (index < 0) {
      Serial.printf("[command] unknown profile '%s'\n", cmd.profileId.c_str());
      return;
    }
    bool changed = index != profileIndex;
    profileIndex = index;
    settings::saveProfileIndex(index);
    Serial.printf("[command] profile changed to %s\n", activeProfile().id);
    if (changed) resetForecasting("environment changed");  // other environment = other models
  } else if (cmd.type == CMD_WATER_REPLACED) {
    // New water: the old data and trends no longer describe it.
    storage::deleteAllData();  // measurements + forecast data; the trained models are kept
    resetForecasting("water replaced");
    waterAlarm.reset();
    setAlarmOutputs(false);
    Serial.println("[command] water replaced: all stored data deleted");
  } else {
    Serial.println("[command] unknown command ignored");
    return;
  }
  publishStatus();  // tells the server the command was applied
}

// ---- Arduino entry points ------------------------------------------------------------------

void setup() {
  Serial.begin(115200);
  Serial.printf("\nAQua Quality %s (%s)\n", FIRMWARE_VERSION, DEVICE_ID);

  pinMode(PIN_LED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);
  buzzerReady = !BUZZER_PASSIVE || ledcAttach(PIN_BUZZER, 1000, 10);
  Serial.printf("[buzzer] GPIO %d mode=%s init=%s alarm pitches=1500/1000 Hz\n", PIN_BUZZER,
                BUZZER_PASSIVE ? "passive" : "active", buzzerReady ? "OK" : "FAILED");
  if (BUZZER_STARTUP_TEST && buzzerReady) {
    Serial.println("[buzzer] startup sound test (1000 Hz then 1500 Hz)");
    driveBuzzer(1000);
    delay(200);
    driveBuzzer(1500);
    delay(200);
    driveBuzzer(0);
  }
  setAlarmOutputs(false);
  display::begin();

  profileIndex = settings::loadProfileIndex();
  Serial.printf("[boot] profile=%s reading interval=%lu ms simulation: all=%d pH=%d temperature=%d\n",
                activeProfile().id, (unsigned long)READING_INTERVAL_MS, SIMULATE_SENSORS, SIMULATE_PH, SIMULATE_TEMPERATURE);
  Serial.printf("[forecast] real-history retry interval=%lu ms; models require 72 valid hourly samples\n",
                (unsigned long)FORECAST_INTERVAL_MS);
  if (FORECAST_TEST_INTERVAL_MS > 0) Serial.printf("[forecast] DEMO enabled: generated-history forecasts every %lu ms; real sensor/history logging continues\n", (unsigned long)FORECAST_TEST_INTERVAL_MS);
  sensors::begin();

  if (storage::begin()) {
    storage::loadHourlyHistory(hourly, profileIndex);
    // Rebuild the forecast after clock sync; a saved snapshot may belong to simulation mode.
    Serial.printf("[storage] SD card mounted, %.1f %% used, history %d h\n", storage::usedPercent(),
                  hourly.runHours(PH));
  } else {
    Serial.println("[storage] no SD card: readings will not be saved");
  }

  // Commands arrive inside connection::loop(); we only remember them and handle them in loop().
  connection::begin([](const String& json) { pendingCommand = json; });
  timeutil::begin();
}

void loop() {
  updateBuzzer();
  display::loop();
  timeutil::loop();
  connection::loop();

  // Just (re)connected: announce ourselves and re-send the last forecast.
  bool connected = connection::isConnected();
  if (connected && !wasConnected) {
    publishStatus();
    if (lastForecastJson.length() > 0) connection::publish("forecast", lastForecastJson, true);
  }
  wasConnected = connected;

  if (pendingCommand.length() > 0) {
    String json = pendingCommand;
    pendingCommand = "";
    handleCommand(json);
  }

  if (isTimeFor(lastReadingMs, READING_INTERVAL_MS)) takeReading();
  else if (forecastJob.running()) continueForecast();
  else if (FORECAST_TEST_INTERVAL_MS > 0 && timeutil::nowUtc() != 0 &&
           isTimeFor(lastTestForecastMs, FORECAST_TEST_INTERVAL_MS)) startTestForecast();
  else if (FORECAST_TEST_INTERVAL_MS == 0 && FORECAST_INTERVAL_MS > 0 && forecastInitialized &&
           millis() - forecastStartMs >= FORECAST_INTERVAL_MS) startRealForecast(timeutil::nowUtc(), "scheduled retry");
  if (isTimeFor(lastStatusMs, STATUS_INTERVAL_MS)) publishStatus();
  if (isTimeFor(lastStorageCheckMs, STORAGE_CHECK_MS)) storage::compactIfNeeded(timeutil::nowUtc());

  // Send a few messages that were saved while the network was down.
  if (connected && isTimeFor(lastOutboxMs, 2000)) storage::sendOutbox(sendFromOutbox, 10);

  delay(10);
}
