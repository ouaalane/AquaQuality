// Copy to secrets.h (git-ignored) and fill in. NEVER commit real credentials.
#pragma once

#define WIFI_SSID      "your-wifi-ssid"      // 2.4 GHz network (the ESP32 has no 5 GHz)
#define WIFI_PASSWORD  "your-wifi-password"

// MQTT over WebSocket through Nginx (http://<VPS IP>/mqtt -> Mosquitto), no TLS.
#define MQTT_URI       "ws://203.0.113.7:80/mqtt"   // the VPS IP address
#define MQTT_USERNAME  "aqua-device-aqua-01"
#define MQTT_PASSWORD  "change-me"           // /etc/aqua/credentials/aqua-device-aqua-01.pw on the VPS
