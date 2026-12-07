// connection.cpp - see connection.h.
//
// MQTT over WebSocket on the normal web port: ws://<server>/mqtt (MQTT_URI in secrets.h).
// Why: the campus firewall blocks MQTT on ports 1883/8883 but lets web traffic (port 80) through.
// Nginx forwards /mqtt to Mosquitto's WebSocket listener (the dashboard uses the same path).
// No TLS (owner decision for the university project); the device still logs in with its
// username/password, so strangers cannot send it commands.
//
// The client is the MQTT client built into the ESP32 core (ESP-IDF "esp-mqtt"). It runs in its
// own task and reconnects by itself; received commands are handed to loop() (main task).
#include "connection.h"
#include <WiFi.h>
#include <mqtt_client.h>
#include "config.h"
#include "messages.h"
#include "secrets.h"

namespace connection {

static esp_mqtt_client_handle_t client = nullptr;
static volatile bool connected = false;
static bool started = false;
static CommandHandler commandHandler = nullptr;
static String willMessage, willTopic, commandTopic;

// Commands received by the MQTT task, waiting to be handled in loop(). A small queue: after a
// reconnection the broker delivers every command sent while offline, one right after the other.
static const int COMMAND_QUEUE = 4;
static const int COMMAND_MAX = 512;  // commands are ~60 bytes
static portMUX_TYPE commandLock = portMUX_INITIALIZER_UNLOCKED;
static char commandQueue[COMMAND_QUEUE][COMMAND_MAX];
static volatile int commandHead = 0, commandCount = 0;

static String fullTopic(const char* topic) {
  return String("aqua/") + DEVICE_ID + "/" + topic;
}

// Runs in the MQTT task: keep it short, no heavy work here.
static void onMqttEvent(void*, esp_event_base_t, int32_t eventId, void* eventData) {
  esp_mqtt_event_handle_t event = (esp_mqtt_event_handle_t)eventData;
  switch ((esp_mqtt_event_id_t)eventId) {
    case MQTT_EVENT_CONNECTED:
      connected = true;
      // Persistent session: the broker keeps commands sent while we were offline.
      esp_mqtt_client_subscribe(client, commandTopic.c_str(), 1);
      Serial.println("[connection] MQTT connected (WebSocket)");
      break;
    case MQTT_EVENT_DISCONNECTED:
      if (connected) Serial.println("[connection] MQTT disconnected, reconnecting...");
      connected = false;
      break;
    case MQTT_EVENT_PUBLISHED:
      Serial.printf("[mqtt] broker acknowledged message_id=%d\n", event->msg_id);
      break;
    case MQTT_EVENT_DATA:
      // Commands are small and arrive in one piece; anything larger is ignored.
      if (event->current_data_offset == 0 && event->data_len == event->total_data_len &&
          event->data_len < COMMAND_MAX) {
        portENTER_CRITICAL(&commandLock);
        if (commandCount < COMMAND_QUEUE) {  // queue full (very unlikely): the command is dropped
          char* slot = commandQueue[(commandHead + commandCount) % COMMAND_QUEUE];
          memcpy(slot, event->data, event->data_len);
          slot[event->data_len] = '\0';
          commandCount = commandCount + 1;
        }
        portEXIT_CRITICAL(&commandLock);
      }
      break;
    case MQTT_EVENT_ERROR:
      Serial.printf("[connection] MQTT connection failed (error type %d)\n",
                    event->error_handle ? (int)event->error_handle->error_type : -1);
      break;
    default:
      break;
  }
}

void begin(CommandHandler onCommand) {
  commandHandler = onCommand;
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.println("[connection] Wi-Fi connection started (2.4 GHz)");

  willTopic = fullTopic("status");
  commandTopic = fullTopic("command");
  willMessage = messages::offlineStatus();

  esp_mqtt_client_config_t cfg = {};
  cfg.broker.address.uri = MQTT_URI;  // e.g. ws://51.170.132.19:80/mqtt
  cfg.credentials.client_id = DEVICE_ID;
  cfg.credentials.username = MQTT_USERNAME;
  cfg.credentials.authentication.password = MQTT_PASSWORD;
  cfg.session.keepalive = 30;
  cfg.session.disable_clean_session = true;  // persistent session
  cfg.session.last_will.topic = willTopic.c_str();
  cfg.session.last_will.msg = willMessage.c_str();
  cfg.session.last_will.qos = 1;
  cfg.session.last_will.retain = 1;
  cfg.buffer.size = 2048;       // receive buffer (commands are small)
  cfg.buffer.out_size = 10240;  // send buffer: the largest forecast (5 sensors x 168 h) is ~8 KB
  cfg.network.reconnect_timeout_ms = 10000;
  cfg.network.timeout_ms = 10000;
  client = esp_mqtt_client_init(&cfg);
  esp_mqtt_client_register_event(client, MQTT_EVENT_ANY, onMqttEvent, nullptr);
}

void loop() {
  static bool wifiWasUp = false;
  bool wifiUp = WiFi.status() == WL_CONNECTED;
  if (wifiUp != wifiWasUp) {
    if (wifiUp) Serial.printf("[connection] Wi-Fi connected, IP %s\n", WiFi.localIP().toString().c_str());
    else Serial.println("[connection] Wi-Fi disconnected");
    wifiWasUp = wifiUp;
  }
  // Start the MQTT client once Wi-Fi is up; afterwards it reconnects by itself.
  if (wifiUp && !started && client) {
    Serial.printf("[connection] connecting to MQTT %s ...\n", MQTT_URI);
    started = esp_mqtt_client_start(client) == ESP_OK;
  }
  // Hand a received command to the main program (outside the MQTT task).
  // One per call: the main program handles it before the next loop() pass delivers the next one.
  if (commandCount > 0 && commandHandler) {
    char json[COMMAND_MAX];
    portENTER_CRITICAL(&commandLock);  // copy only; no memory allocation while interrupts are off
    memcpy(json, commandQueue[commandHead], COMMAND_MAX);
    commandHead = (commandHead + 1) % COMMAND_QUEUE;
    commandCount = commandCount - 1;
    portEXIT_CRITICAL(&commandLock);
    commandHandler(String(json));
  }
}

bool isConnected() { return connected; }

int wifiRssi() { return WiFi.status() == WL_CONNECTED ? WiFi.RSSI() : 0; }

bool publish(const char* topic, const String& json, bool retained) {
  if (!connected) { Serial.printf("[mqtt] %s skipped: disconnected\n", topic); return false; }
  // QoS 1; returns a message id (>= 0) when the message was sent, -1 on failure.
  int id = esp_mqtt_client_publish(client, fullTopic(topic).c_str(), json.c_str(), json.length(), 1, retained);
  Serial.printf("[mqtt] %s bytes=%u retained=%d message_id=%d %s\n", topic, (unsigned)json.length(), retained,
                id, id >= 0 ? "accepted by client (awaiting broker ACK)" : "FAILED");
  return id >= 0;
}

}  // namespace connection
