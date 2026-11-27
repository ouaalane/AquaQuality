// messages.h - builds the JSON messages sent over MQTT and reads incoming commands.
// The exact format of every message is documented in contracts/README.md.
#pragma once
#include <Arduino.h>
#include "forecast.h"
#include "data_types.h"

struct DeviceStatus {
  const char* profileId;
  bool alarmOn;
  bool timeSynced;
  bool sdMounted;
  float sdUsedPercent;
  bool outboxPending;
  int wifiRssi;
  uint32_t uptimeSec;
};

enum CommandType { CMD_UNKNOWN, CMD_SET_PROFILE, CMD_WATER_REPLACED };

struct Command {
  CommandType type = CMD_UNKNOWN;
  String profileId;  // only for CMD_SET_PROFILE
};

namespace messages {

String telemetry(const Reading& reading);
String forecast(const Forecast& forecast, const char* profileId);
String status(const DeviceStatus& status);
String offlineStatus();  // "last will": published by the broker if the device disappears

Command parseCommand(const String& json);

}  // namespace messages
