# AQua Quality

Single-device edge-IoT water-quality monitoring and forecasting prototype:

* **ESP32 Dev Kit V1 firmware** (Arduino, C++): 60-second acquisition of pH, temperature (DS18B20),
  TDS, turbidity and an analog water-level strip; embedded **Mamdani fuzzy inference** (complete
  81-rule base per profile) with per-parameter diagnostics; **Holt damped-trend forecasting fitted
  and evaluated on the ESP32** with an adaptive horizon (3 h … 7 d, up to 60 d only after owner
  approval); hysteresis-controlled LED + buzzer; durable **binary SD archive** with ACK ledger,
  crash recovery and transactional compaction at ≥ 90 % utilisation; latest-only forecast snapshot.
* **Backend** (Node.js + TypeScript, Fastify, MQTT.js, MongoDB): validation against JSON Schemas,
  idempotent durable persistence with application-level ACKs, REST history, configuration flow,
  coordinated water-replacement reset, retained live state for the browser.
* **Dashboard** (HTML/CSS/vanilla JS, MQTT.js over WSS + REST).
* **Native Ubuntu deployment** (Mosquitto, MongoDB, Nginx, systemd; no Docker).

> Prototype status: built and tested in software (host unit tests, firmware compile, backend
> end-to-end tests with a simulated device). **Not** validated on real hardware, not calibrated,
> no forecast accuracy demonstrated, not deployed to a VPS, not production-ready. It never claims
> water is potable or safe.

## Repository layout

| Path | Content |
|---|---|
| `firmware/AQuaQuality/` | Arduino sketch. `config.h` = all hardware settings; `secrets.example.h` → `secrets.h` |
| `backend/` | TypeScript service (`src/`), tests (`test/`), lockfile, `.env.example` |
| `dashboard/` | Static web app (`config.js` runtime settings, vendored `mqtt.min.js`) |
| `contracts/` | Wire/API contract (`README.md`), JSON Schemas, `profiles.json` (single source of the four profiles) |
| `deploy/` | `install.sh`, Mosquitto/Nginx/systemd configs, scripts |
| `docs/` | hardware checklist, profiles & rules, forecasting, storage format, reset workflow, deployment, verification, attribution |
| `tools/` | profile/rule generators, archive decoder, simulated device, dev stack |
| `tests/host/` | host build of the pure firmware modules + wire-format conformance |

## Architecture

```
ESP32 (all intelligence)                         Ubuntu VPS
 sensors -> Mamdani + level -> alarm (LED/buzzer)
        -> SD archive (append+flush) -> MQTT/TLS QoS1 ---> Mosquitto :8883 ---> Node backend
 15-min buckets -> Holt (fit+forecast) -> latest snapshot (SD) ---^         validate -> MongoDB (journaled)
        <---------------- application ACK / config / reset -------------------  |
                                                                    retained live/* topics
 Browser  <---- MQTT over WSS (/mqtt via Nginx, read-only identity) -----------  |
          <---- REST /api (history, latest, forecast, status, profiles, config, reset)
```

## Build and test (developer machine)

```bash
# 1. Profiles: regenerate firmware header + rule documentation after editing contracts/profiles.json
node tools/gen-profiles.mjs && node tools/gen-rule-docs.mjs

# 2. Backend
cd backend && npm ci && npm run build && npm test && cd ..

# 3. Host checks of the firmware logic (g++ >= 9; ArduinoJson for the wire check)
bash tests/host/run.sh

# 4. Firmware compile (Arduino CLI, core esp32:esp32, libraries below)
arduino-cli lib install "MQTT@2.5.2" "ArduinoJson@7.2.1" "OneWire@2.3.8"
cp firmware/AQuaQuality/secrets.example.h firmware/AQuaQuality/secrets.h   # then edit
arduino-cli compile --fqbn esp32:esp32:esp32:PartitionScheme=min_spiffs firmware/AQuaQuality
```

Arduino IDE: board **ESP32 Dev Module**, Partition Scheme **Minimal SPIFFS (1.9 MB APP with OTA)**
(the default 1.2 MB app partition is ~93 % full), libraries *MQTT* by Joel Gaehwiler 2.5.x,
*ArduinoJson* 7.x, *OneWire* 2.3.x.

## End-to-end runbook (ESP32 flashing → dashboard)

1. **Hardware** — work through [docs/hardware.md](docs/hardware.md): voltage limits, the missing pH
   conditioning board, the turbidity divider, DS18B20 pull-up, SD pin labels. Edit
   `firmware/AQuaQuality/config.h` (pins, conversions, `*Verified/calibrated` flags only with
   evidence).
2. **VPS** — on Ubuntu 24.04 follow [docs/deployment.md](docs/deployment.md):
   `sudo AQUA_DOMAIN=… AQUA_CERT_EMAIL=… AQUA_ADMIN_ALLOW=… AQUA_DEVICE_IDS=aqua-01 ./deploy/install.sh`.
   It installs Node.js, Mosquitto, MongoDB, Nginx, creates the `aqua` service user, TLS
   certificates, MQTT identities (device / backend / read-only dashboard), the systemd service and
   firewall rules. Note the generated device MQTT password and admin token.
3. **Firmware secrets** — `secrets.h`: Wi-Fi SSID/password, `MQTT_HOST` (= domain), port 8883,
   device username/password, and the CA certificate that signed the broker certificate
   (ISRG Root X1 for Let's Encrypt). TLS verification is mandatory.
4. **Flash** — Arduino IDE (board/partition above) or
   `arduino-cli upload -p <PORT> --fqbn esp32:esp32:esp32:PartitionScheme=min_spiffs firmware/AQuaQuality`.
   Insert a FAT-formatted microSD card first (it is never formatted by the firmware).
5. **Check the device** — serial monitor at 115200 baud: SD mount and measured capacity, one
   `seq=… sev=… alarm=…` line per minute, `MQTT connected`.
6. **Check the VPS** — `sudo deploy/scripts/healthcheck.sh`, `journalctl -u aqua-backend -f`,
   `curl -s https://<domain>/api/status`.
7. **Dashboard** — open `https://<domain>/`, enter the dashboard MQTT password if prompted. Select
   the environment (requires the admin token, from the trusted network); it shows *pending* until the
   ESP32 confirms. History builds up immediately; forecasts appear after 1 day of eligible data
   (3 h horizon) and grow to 7 days after 14 days.
8. **Water replaced** — dashboard button → explicit confirmation → pending → applied when both the
   SD card and MongoDB are cleaned ([docs/reset-workflow.md](docs/reset-workflow.md)).

## Owner actions still required

Exact GPIOs/board variant; pH conditioning module (presence, model); sensor revisions, voltage
ranges, verified measurement ranges and calibration coefficients; buzzer type/polarity; microSD
pin labels/voltage; profile thresholds review; VPS hostname, certificates and credentials; an
acceptance criterion before approving forecast tiers beyond 7 days; field validation.

See [docs/verification.md](docs/verification.md) for exactly what was executed and verified.
