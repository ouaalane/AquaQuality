// =============================================================================
//  AQua Quality - water quality monitoring on an ESP32 Dev Kit V1
// =============================================================================
//  Every minute:
//    1. read the sensors                       (sensors.cpp)
//    2. judge the water with fuzzy logic       (assessment.cpp, fuzzy.cpp)
//    3. switch the LED + buzzer alarm          (alarm.h)
//    4. save the reading on the SD card        (storage.cpp)
//    5. send it to the server over MQTT        (connection.cpp, messages.cpp)
//  Every 15 minutes:
//    6. update the history and forecast the next hours/days (forecast.cpp, holt.cpp)
//
//  Board: "ESP32 Dev Module". Libraries: MQTT (Joel Gaehwiler), ArduinoJson 7, OneWire.
//  Hardware settings are in config.h, Wi-Fi/MQTT passwords in secrets.h.
// =============================================================================
#include "alarm.h"
#include "assessment.h"
#include "config.h"
#include "forecast.h"
#include "messages.h"
#include "connection.h"
#include "profiles.h"
#include "sensors.h"
#include "settings.h"
#include "storage.h"
#include "timeutil.h"

// ---- Device state ------------------------------------------------------------------
static int profileIndex = 0;  // active profile (saved in flash)
static Alarm waterAlarm(ALARM_OFF_AFTER_NORMAL_READINGS);
static BucketAverager bucketAverager;
static History history;          // last 14 days of 15-minute averages (~21 KB)
static String lastForecastJson;  // re-sent after a reconnection
static String pendingCommand;    // received over MQTT, handled in loop()

// ---- Timers --------------------------------------------------------------------------
static uint32_t lastReadingMs = 0;
static uint32_t lastStatusMs = 0;
static uint32_t lastStorageCheckMs = 0;
static uint32_t lastOutboxMs = 0;
static bool wasConnected = false;

// Returns true (and restarts the timer) when `intervalMs` has passed.
static bool isTimeFor(uint32_t& lastMs, uint32_t intervalMs) {
  if (lastMs != 0 && millis() - lastMs < intervalMs) return false;
  lastMs = millis();
  return true;
}

static const Profile& activeProfile() { return profileAt(profileIndex); }

// ---- Outputs ---------------------------------------------------------------------------

static void setAlarmOutputs(bool on) {
  digitalWrite(PIN_LED, on ? HIGH : LOW);
  digitalWrite(PIN_BUZZER, on ? HIGH : LOW);
}

// Sends a message now, or keeps it in the SD outbox if the network is down.
static void sendOrQueue(const String& json) {
  if (!connection::publish("telemetry", json)) storage::addToOutbox(json);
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
  s.uptimeSec = millis() / 1000;
  connection::publish("status", messages::status(s), true);
}

// ---- Main steps ------------------------------------------------------------------------

static void updateForecast(uint32_t nowUtc) {
  history.add(bucketAverager.completedStartUtc, bucketAverager.completedAverages);
  storage::saveHistory(history);

  Forecast forecast = makeForecast(history, activeProfile(), nowUtc);
  lastForecastJson = messages::forecast(forecast, activeProfile().id);
  connection::publish("forecast", lastForecastJson, true);
  Serial.printf("[forecast] history %.1f h, %d points\n", forecast.historyHours, forecast.pointCount);
}

static void takeReading() {
  Reading reading;
  reading.utc = timeutil::nowUtc();
  reading.profileId = activeProfile().id;
  reading.measurement = sensors::read();
  reading.assessment = assessMeasurement(activeProfile(), reading.measurement);
  reading.alarmOn = waterAlarm.update(reading.assessment.severity);
  setAlarmOutputs(reading.alarmOn);

  Serial.printf("[reading] quality=%.1f severity=%s alarm=%d\n", reading.assessment.qualityIndex,
                severityName(reading.assessment.severity), reading.alarmOn);

  if (reading.utc == 0) {
    // Without the time we cannot store, send or average the reading (the alarm still works).
    Serial.println("[reading] clock not set yet (waiting for NTP): reading not saved");
    return;
  }
  storage::saveReading(reading);
  sendOrQueue(messages::telemetry(reading));

  if (bucketAverager.add(reading.utc, reading.measurement)) updateForecast(reading.utc);
}

static void handleCommand(const String& json) {
  Command cmd = messages::parseCommand(json);
  if (cmd.type == CMD_SET_PROFILE) {
    int index = findProfileIndex(cmd.profileId.c_str());
    if (index < 0) {
      Serial.printf("[command] unknown profile '%s'\n", cmd.profileId.c_str());
      return;
    }
    profileIndex = index;
    settings::saveProfileIndex(index);
    Serial.printf("[command] profile changed to %s\n", activeProfile().id);
  } else if (cmd.type == CMD_WATER_REPLACED) {
    // New water: the old data and trends no longer describe it.
    storage::deleteAllData();
    history.clear();
    bucketAverager = BucketAverager();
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
  setAlarmOutputs(false);

  profileIndex = settings::loadProfileIndex();
  sensors::begin();

  if (storage::begin()) {
    storage::loadHistory(history);
    Serial.printf("[storage] SD card mounted, %.1f %% used\n", storage::usedPercent());
  } else {
    Serial.println("[storage] no SD card: readings will not be saved");
  }

  // Commands arrive inside connection::loop(); we only remember them and handle them in loop().
  connection::begin([](const String& json) { pendingCommand = json; });
  timeutil::begin();
}

void loop() {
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
  if (isTimeFor(lastStatusMs, STATUS_INTERVAL_MS)) publishStatus();
  if (isTimeFor(lastStorageCheckMs, STORAGE_CHECK_MS)) storage::compactIfNeeded(timeutil::nowUtc());

  // Send a few messages that were saved while the network was down.
  if (connected && isTimeFor(lastOutboxMs, 2000)) storage::sendOutbox(sendFromOutbox, 10);

  delay(10);
}
