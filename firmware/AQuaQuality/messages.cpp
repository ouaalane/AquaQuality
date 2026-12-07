// messages.cpp - see messages.h. Uses the ArduinoJson library (v7).
#include "messages.h"
#include <ArduinoJson.h>
#include "config.h"
#include "profiles.h"
#include "timeutil.h"

namespace messages {

// ---- Helpers ---------------------------------------------------------------------

// The helpers take doc["key"] itself (a template, not JsonVariant): converting doc["key"] to a
// JsonVariant before the key exists gives an empty variant, and set() would silently do nothing.

// JSON has no NAN: a missing number is written as null.
template <typename Field>
static void setNumber(Field field, float value) {
  if (isnan(value)) field.set(nullptr);
  else field.set(roundf(value * 100) / 100);  // 2 decimals are enough
}

template <typename Field>
static void setTime(Field field, uint32_t utc) {
  char iso[21];
  timeutil::formatIso(utc, iso);
  field.set(iso);  // ArduinoJson copies the text
}

// Fields present in every message sent by the device.
static void addHeader(JsonDocument& doc) {
  doc["deviceId"] = DEVICE_ID;
  doc["simulated"] = SIMULATE_SENSORS == 1 || SIMULATE_PH == 1 || SIMULATE_TEMPERATURE == 1;  // any simulated value
}

static String toText(const JsonDocument& doc) {
  String text;
  serializeJson(doc, text);
  return text;
}

// ---- Device -> backend --------------------------------------------------------------

String telemetry(const Reading& r) {
  JsonDocument doc;
  addHeader(doc);
  setTime(doc["time"], r.utc);
  doc["profileId"] = r.profileId;

  for (int p = 0; p < PARAMETER_COUNT; p++) {
    setNumber(doc["values"][parameterName(p)], r.measurement.values[p].value);
    doc["sensorStatus"][parameterName(p)] = sensorStatusName(r.measurement.values[p].status);
  }
  doc["waterLevel"]["state"] = r.measurement.level.isLow ? "low" : "normal";
  doc["waterLevel"]["rawMv"] = r.measurement.level.rawMv;
  setNumber(doc["waterLevel"]["cm"], r.measurement.level.cm);

  setNumber(doc["qualityIndex"], r.assessment.qualityIndex);
  doc["severity"] = severityName(r.assessment.severity);
  doc["alarm"] = r.alarmOn;

  JsonArray list = doc["diagnostics"].to<JsonArray>();
  for (int i = 0; i < r.assessment.diagnosticCount; i++) {
    const Diagnostic& d = r.assessment.diagnostics[i];
    JsonObject item = list.add<JsonObject>();
    item["parameter"] = parameterName(d.parameter);
    item["problem"] = problemName(d.problem);
    item["severity"] = severityName(d.severity);
    setNumber(item["value"], d.value);
    setNumber(item["limit"], d.limit);
  }
  return toText(doc);
}

// Random Forest forecast (format: contracts/README.md). Unavailable sensors get an empty array.
String forecast(const Forecast& f) {
  static const char* MODEL_SENSOR[] = {"ph", "temperature", "tds", "turbidity", "water_level"};
  JsonDocument doc;
  addHeader(doc);
  if (FORECAST_TEST_INTERVAL_MS > 0) doc["simulated"] = true;  // forecast only: telemetry/status stay real
  setTime(doc["createdAt"], f.createdUtc);
  doc["profileId"] = profileAt(f.profileIndex).id;
  doc["environment"] = environmentName(f.profileIndex);
  doc["available"] = f.available;
  if (f.reason) doc["reason"] = f.reason;
  else doc["reason"] = nullptr;
  doc["historyHours"] = f.historyHours;
  if (f.originUtc) setTime(doc["originTime"], f.originUtc);
  else doc["originTime"] = nullptr;
  doc["stepHours"] = 1;
  doc["horizonHours"] = f.horizonHours;

  JsonObject sensors = doc["sensors"].to<JsonObject>();
  for (int p = 0; p < FORECAST_SENSORS; p++) {
    const SensorForecast& sf = f.sensors[p];
    JsonObject s = sensors[parameterName(p)].to<JsonObject>();
    s["status"] = sensorForecastStatusName(sf.status);
    if (sf.reason) s["reason"] = sf.reason;
    else s["reason"] = nullptr;
    JsonArray values = s["values"].to<JsonArray>();
    if (sf.status == FC_UNAVAILABLE) {
      s["model"] = nullptr;
      continue;
    }
    char model[48];
    snprintf(model, sizeof(model), "%s/%s@%u", environmentName(f.profileIndex), MODEL_SENSOR[p], sf.modelVersion);
    s["model"] = model;  // ArduinoJson copies the text
    for (int i = 0; i < f.horizonHours; i++) values.add(roundf(sf.values[i] * 100) / 100);
  }
  if (f.urgent.present) {
    JsonObject u = doc["urgent"].to<JsonObject>();
    u["hoursAhead"] = f.urgent.hoursAhead;
    setTime(u["time"], f.originUtc + f.urgent.hoursAhead * 3600UL);
    u["parameter"] = parameterName(f.urgent.parameter);
    u["problem"] = problemName(f.urgent.problem);
    u["severity"] = severityName(f.urgent.severity);
    setNumber(u["value"], f.urgent.value);
    setNumber(u["limit"], f.urgent.limit);
  } else {
    doc["urgent"] = nullptr;
  }
  return toText(doc);
}

String status(const DeviceStatus& s) {
  JsonDocument doc;
  addHeader(doc);
  doc["online"] = true;
  doc["firmware"] = FIRMWARE_VERSION;
  doc["profileId"] = s.profileId;
  doc["alarm"] = s.alarmOn;
  doc["timeSynced"] = s.timeSynced;
  doc["wifiRssi"] = s.wifiRssi;
  doc["uptimeSec"] = s.uptimeSec;
  doc["sd"]["mounted"] = s.sdMounted;
  setNumber(doc["sd"]["usedPercent"], s.sdUsedPercent);
  doc["sd"]["outboxPending"] = s.outboxPending;
  return toText(doc);
}

String offlineStatus() {
  JsonDocument doc;
  doc["deviceId"] = DEVICE_ID;
  doc["online"] = false;
  return toText(doc);
}

// ---- Backend -> device ------------------------------------------------------------------

// {"command":"set_profile","profileId":"aquarium"}  or  {"command":"water_replaced"}
Command parseCommand(const String& json) {
  Command cmd;
  JsonDocument doc;
  if (deserializeJson(doc, json)) return cmd;  // invalid JSON -> CMD_UNKNOWN

  String name = doc["command"] | "";
  if (name == "set_profile") {
    cmd.type = CMD_SET_PROFILE;
    cmd.profileId = doc["profileId"] | "";
  } else if (name == "water_replaced") {
    cmd.type = CMD_WATER_REPLACED;
  }
  return cmd;
}

}  // namespace messages
