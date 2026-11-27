// Copy to secrets.h (git-ignored) and fill in. NEVER commit real credentials.
#pragma once

#define WIFI_SSID      "your-wifi-ssid"
#define WIFI_PASSWORD  "your-wifi-password"

// Mosquitto TLS listener on the VPS (see deploy/mosquitto/aqua-tls.conf).
#define MQTT_HOST      "mqtt.example.org"
#define MQTT_PORT      8883
#define MQTT_USERNAME  "aqua-device-aqua-01"
#define MQTT_PASSWORD  "change-me"

// PEM of the CA that signed the broker certificate (e.g. ISRG Root X1 for Let's Encrypt).
// TLS verification is mandatory: there is no insecure fallback in the firmware.
static const char MQTT_CA_CERT[] = R"PEM(
-----BEGIN CERTIFICATE-----
...paste the CA certificate here...
-----END CERTIFICATE-----
)PEM";
