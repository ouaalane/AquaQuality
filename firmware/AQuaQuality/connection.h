// connection.h - Wi-Fi + MQTT (over WebSocket, ws://<server>/mqtt) connection to the server.
//
// MQTT topics (DEVICE_ID = "aqua-01"):
//   aqua/aqua-01/telemetry  device -> server   one reading per minute
//   aqua/aqua-01/forecast   device -> server   latest forecast (retained)
//   aqua/aqua-01/status     device -> server   device health (retained, also "last will")
//   aqua/aqua-01/command    server -> device   set_profile / water_replaced
#pragma once
#include <Arduino.h>

namespace connection {

typedef void (*CommandHandler)(const String& json);

void begin(CommandHandler onCommand);
void loop();  // keeps Wi-Fi and MQTT connected; call it often
bool isConnected();
int wifiRssi();

// Publishes `json` on aqua/<DEVICE_ID>/<topic>. Returns false if it could not be sent.
bool publish(const char* topic, const String& json, bool retained = false);

}  // namespace connection
