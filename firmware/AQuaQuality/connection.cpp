// connection.cpp - see connection.h. Uses the "MQTT" library by Joel Gaehwiler.
#include "connection.h"
#include <MQTT.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include "config.h"
#include "messages.h"
#include "secrets.h"

namespace connection {

static const uint32_t RECONNECT_EVERY_MS = 10000;

static WiFiClientSecure tlsClient;
static MQTTClient mqtt(4096);  // 4 KB buffer: enough for the largest message (forecast)
static CommandHandler commandHandler = nullptr;
static uint32_t lastConnectAttemptMs = 0;
static String willMessage;  // must stay alive while connected

static String fullTopic(const char* topic) {
  return String("aqua/") + DEVICE_ID + "/" + topic;
}

static void onMessage(String& topic, String& payload) {
  if (commandHandler) commandHandler(payload);
}

static void connectMqtt() {
  Serial.println("[connection] connecting to MQTT...");
  // Fixed client id + persistent session: the broker keeps commands sent while we were offline.
  if (!mqtt.connect(DEVICE_ID, MQTT_USERNAME, MQTT_PASSWORD)) {
    Serial.printf("[connection] MQTT connection failed (error %d)\n", mqtt.lastError());
    return;
  }
  mqtt.subscribe(fullTopic("command"), 1);
  Serial.println("[connection] MQTT connected");
}

void begin(CommandHandler onCommand) {
  commandHandler = onCommand;
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  tlsClient.setCACert(MQTT_CA_CERT);  // only trust our broker's certificate
  mqtt.begin(MQTT_HOST, MQTT_PORT, tlsClient);
  mqtt.setOptions(30 /* keep-alive s */, false /* clean session */, 5000 /* timeout ms */);
  mqtt.onMessage(onMessage);
  willMessage = messages::offlineStatus();
  mqtt.setWill(fullTopic("status").c_str(), willMessage.c_str(), true, 1);
}

void loop() {
  if (mqtt.connected()) {
    mqtt.loop();  // receives commands, keeps the connection alive
    return;
  }
  bool timeToRetry = millis() - lastConnectAttemptMs > RECONNECT_EVERY_MS || lastConnectAttemptMs == 0;
  if (WiFi.status() == WL_CONNECTED && timeToRetry) {
    lastConnectAttemptMs = millis();
    connectMqtt();
  }
}

bool isConnected() { return mqtt.connected(); }

int wifiRssi() { return WiFi.status() == WL_CONNECTED ? WiFi.RSSI() : 0; }

bool publish(const char* topic, const String& json, bool retained) {
  if (!mqtt.connected()) return false;
  // QoS 1: returns true only after the broker confirmed it received the message.
  return mqtt.publish(fullTopic(topic), json, retained, 1);
}

}  // namespace connection
