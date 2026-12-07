# AQua Quality

Single-device edge-IoT water-quality monitoring and forecasting prototype:

* **ESP32 Dev Kit V1 firmware** (Arduino, C++): 60-second acquisition of pH, temperature (DS18B20),
  TDS, turbidity and an analog water-level strip; embedded **Mamdani fuzzy inference** (complete
  81-rule base per profile) with per-parameter diagnostics; hysteresis-controlled LED + buzzer;
  CSV storage on the SD card with an outbox and compaction at >= 90 %; **Random Forest
  forecasting executed on the ESP32** (models trained offline, stored on the SD card, one sensor
  model at a time, tree streaming), latest forecast snapshot saved on the SD card.
* **Offline training** (`tools/ml`, Python + scikit-learn): dataset audit, eligibility of the
  20 environment/sensor slots, strategy benchmark, chronological evaluation, binary export.
* **Backend** (Node.js + TypeScript, Fastify, MQTT.js, MongoDB): validation against JSON Schemas,
  deduplicated journaled storage, latest-only forecast with stale rejection, REST history,
  profile change and water-replacement reset. It never computes forecasts.
* **Dashboard** (HTML/CSS/vanilla JS, MQTT.js over WSS + REST).
* **Native Ubuntu deployment** (Mosquitto, MongoDB, Nginx, systemd; no Docker).

> Prototype status: built and tested in software (host unit tests incl. Python/C++ model parity,
> firmware compile, backend tests with a simulated device). **Not** validated on real hardware,
> not calibrated, no forecast accuracy demonstrated on AQua devices (models evaluated on public
> data and on weather-driven simulated data), not deployed to a VPS, not production-ready. It never claims water is
> potable or safe.

## Forecast availability (Random Forest, see [docs/forecasting.md](docs/forecasting.md))

All **20 slots** (4 environments × pH, temperature, TDS, turbidity, water level in cm) have a
trained model: 6 are `available` (validated, may raise forecast warnings), 14 are `experimental`
(shown, never used for warnings). Training data: USGS river (real), public ThingSpeak tanks/pools/
farms (real), and weather-driven simulation for the 10 slots without enough public data. Install
guide for the device: [docs/esp32-install.md](docs/esp32-install.md).

## Repository layout

| Path | Content |
|---|---|
| `firmware/AQuaQuality/` | Arduino sketch. `config.h` = all hardware settings; `secrets.example.h` -> `secrets.h` |
| `tools/ml/` | offline Random Forest training pipeline, reports, tests |
| `models/` | `sd_card/models/` (copy to the SD card as `/models/`), `registry.json`, golden test vectors |
| `backend/` | TypeScript service (`src/`), tests (`test/`), lockfile, `.env.example` |
| `dashboard/` | Static web app (`config.js` runtime settings, vendored `mqtt.min.js`) |
| `contracts/` | Wire/API contract (`README.md`), JSON Schemas, `profiles.json` (the four profiles) |
| `deploy/` | `install.sh`, Mosquitto/Nginx/systemd configs, scripts |
| `docs/` | hardware, profiles & rules, forecasting, model format, storage, reset, deployment, verification, ADRs |
| `tools/` | rule doc generator, simulated device, dev stack, dashboard e2e |
| `tests/host/` | PC build of the pure firmware modules (fuzzy, assessment, history, features, RF engine) |

## Architecture

```
ESP32 (all intelligence, works offline)                      Ubuntu VPS
 sensors -> Mamdani + limits -> alarm (LED/buzzer)
        -> SD /data CSV (+ outbox) -> MQTT/TLS QoS1 ---------> Mosquitto :8883 ---> Node backend
 hourly means -> Random Forest models (/models on SD, one       validate -> MongoDB (journaled)
   sensor at a time) -> snapshot on SD -> retained forecast ---^   (stores, never predicts)
        <-------------------- command (set_profile / water_replaced) -----------  |
 Browser  <---- MQTT over WSS (/mqtt via Nginx, read-only identity): telemetry, forecast, status
          <---- REST /api (history, latest, forecast, status, profiles, profile, water-replaced)
```

## Build and test (developer machine)

```bash
# 1. Profiles: keep firmware/AQuaQuality/profiles.cpp identical to contracts/profiles.json by hand,
#    then regenerate the rule documentation
node tools/gen-rule-docs.mjs

# 2. Backend
cd backend && npm ci && npm run build && npm test && cd ..

# 3. Models (offline) and host checks of the firmware logic (g++ >= 9)
python -m pip install -r tools/ml/requirements.txt
python tools/ml/cli.py all --data <AQua_Training_Data>   # optional: models/ is committed
python -m pytest tools/ml/tests -q
bash tests/host/run.sh

# 4. Firmware compile (Arduino CLI, core esp32:esp32, libraries below)
arduino-cli lib install "MQTT@2.5.2" "ArduinoJson@7.2.1" "OneWire@2.3.8" "LiquidCrystal I2C@1.1.2"
cp firmware/AQuaQuality/secrets.example.h firmware/AQuaQuality/secrets.h   # then edit
arduino-cli compile --fqbn esp32:esp32:esp32:PartitionScheme=min_spiffs firmware/AQuaQuality
```

Arduino IDE: board **ESP32 Dev Module**, Partition Scheme **Minimal SPIFFS (1.9 MB APP with OTA)**
(the default 1.2 MB app partition is ~93 % full), libraries *MQTT* by Joel Gaehwiler 2.5.x,
*ArduinoJson* 7.x, *OneWire* 2.3.x, *LiquidCrystal I2C* by Frank de Brabander 1.1.x (LCD 1602 display).

## End-to-end runbook (ESP32 flashing → dashboard)

1. **Hardware** — work through [docs/hardware.md](docs/hardware.md): voltage limits, the missing pH
   conditioning board, the turbidity divider, DS18B20 pull-up, SD pin labels. Edit
   `firmware/AQuaQuality/config.h` (pins, conversions, `*Verified/calibrated` flags only with
   evidence).
2. **VPS** — on Ubuntu 24.04 follow [docs/deployment.md](docs/deployment.md):
   `sudo AQUA_DOMAIN=… AQUA_CERT_EMAIL=… AQUA_ADMIN_ALLOW=… AQUA_DEVICE_IDS=aqua-01 ./deploy/install.sh`.
   It installs Node.js, Mosquitto, MongoDB, Nginx, creates the `aqua` service user, TLS
   certificates, MQTT identities (device / backend / read-only dashboard), the systemd service and
   firewall rules. Note the generated device MQTT password.
3. **Firmware secrets** — `secrets.h`: Wi-Fi SSID/password, `MQTT_HOST` (= domain), port 8883,
   device username/password, and the CA certificate that signed the broker certificate
   (ISRG Root X1 for Let's Encrypt). TLS verification is mandatory.
4. **Flash** — Arduino IDE (board/partition above) or
   `arduino-cli upload -p <PORT> --fqbn esp32:esp32:esp32:PartitionScheme=min_spiffs firmware/AQuaQuality`.
   Insert a FAT-formatted microSD card first (it is never formatted by the firmware) and copy
   `models/sd_card/models/` onto it as `/models/` (model files first, `manifest.bin` last).
5. **Check the device** — serial monitor at 115200 baud: SD mount and measured capacity, one
   `seq=… sev=… alarm=…` line per minute, `MQTT connected`.
6. **Check the VPS** — `sudo deploy/scripts/healthcheck.sh`, `journalctl -u aqua-backend -f`,
   `curl -s https://<domain>/api/status`.
7. **Dashboard** — open `https://<domain>/`, enter the dashboard MQTT password if prompted. Select
   the environment (from the trusted network, no token); it shows *pending* until the
   ESP32 confirms. History builds up immediately. With the natural freshwater profile, forecasts
   appear after 3 days of uninterrupted hourly data (24 h horizon); other profiles show an explicit
   "no model" state. The serial monitor prints per-forecast time and heap figures: record them.
8. **Water replaced** — dashboard button → explicit confirmation → pending → applied when both the
   SD card and MongoDB are cleaned ([docs/reset-workflow.md](docs/reset-workflow.md)).

## Owner actions still required

Exact GPIOs/board variant; pH conditioning module (presence, model); sensor revisions, voltage
ranges, verified measurement ranges and calibration coefficients; buzzer type/polarity; microSD
pin labels/voltage; profile thresholds review; VPS hostname, certificates and credentials; an
ESP32 heap/latency measurements of the forecast (serial log); sensor calibration in the units the
models expect (docs/forecasting.md); real AQua data to train the aquarium, pool and aquaculture
slots; field validation of forecast accuracy.

See [docs/verification.md](docs/verification.md) for exactly what was executed and verified.
