// messages.cpp - see messages.h. Uses the ArduinoJson library (v7).
#include "messages.h"
#include <ArduinoJson.h>
#include "config.h"
#include "timeutil.h"

namespace messages {

// ---- Helpers ---------------------------------------------------------------------

// JSON has no NAN: a missing number is written as null.
static void setNumber(JsonVariant field, float value) {
  if (isnan(value)) field.set(nullptr);
  else field.set(roundf(value * 100) / 100);  // 2 decimals are enough
}

static void setTime(JsonVariant field, uint32_t utc) {
  char iso[21];
  timeutil::formatIso(utc, iso);
  field.set(iso);  // ArduinoJson copies the text
}

// Fields present in every message sent by the device.
static void addHeader(JsonDocument& doc) {
  doc["deviceId"] = DEVICE_ID;
  doc["simulated"] = SIMULATE_SENSORS == 1;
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

String forecast(const Forecast& f, const char* profileId) {
  JsonDocument doc;
  addHeader(doc);
  setTime(doc["createdAt"], f.createdUtc);
  doc["profileId"] = profileId;
  doc["available"] = f.available;
  if (f.reason) doc["reason"] = f.reason;
  else doc["reason"] = nullptr;
  setNumber(doc["historyHours"], f.historyHours);

  JsonArray points = doc["points"].to<JsonArray>();
  for (int i = 0; i < f.pointCount; i++) {
    const ForecastPoint& fp = f.points[i];
    JsonObject point = points.add<JsonObject>();
    point["hoursAhead"] = fp.hoursAhead;
    setTime(point["time"], fp.utc);
    for (int p = 0; p < PARAMETER_COUNT; p++) setNumber(point["values"][parameterName(p)], fp.values[p]);
    setNumber(point["qualityIndex"], fp.qualityIndex);
    point["severity"] = severityName(fp.severity);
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
