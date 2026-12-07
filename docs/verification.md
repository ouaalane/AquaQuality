# Engineering verification record (not a formal test campaign)

* **Date and machine:** executed on a Windows 11 development machine on 2026-11-27, after the
  Random Forest migration; re-run on 2026-11-28 with the 20 models (new public and simulated data,
  water level forecast).
* **What was used:** sensor inputs were simulated, and the models were evaluated on public USGS
  river data. No ESP32, sensor, SD card, Mosquitto, MongoDB server, Nginx or VPS was used.
  Simulator and PC evidence are not hardware evidence.

## Commands and actual results

| # | Command | Result |
|---|---|---|
| 1 | `python tools/ml/cli.py audit` + `train` on `AQua_Training_Data_v2` (Python 3.10, scikit-learn 1.5.2, numpy 2.1.1, pandas 2.2.3) | 63 sources audited, **20/20 slots READY**; 20 models trained and exported (10-61 KB each, 745 KB in total): 6 AVAILABLE, 14 EXPERIMENTAL |
| 2 | `python -m pytest tools/ml/tests -q` | **14 passed** |
| 3 | `bash tests/host/run.sh` (g++ 14.2 MSYS2 ucrt64, ArduinoJson 7.2.1 headers) | **121 checks passed, 0 failed** (parity on all 20 models), then the wire check: **7/7 firmware messages valid**; largest forecast message 7 625 B |
| 4 | `cd backend && npm run build && npm test` (node:test, aedes, mongodb-memory-server) | **14 tests, 14 pass** |
| 5 | `node --check` on dashboard JS, `tools/*.mjs`, `tools/device-sim/*.mjs` | pass |
| 6 | `node tools/dashboard-e2e.mjs` (dev stack + headless Chrome; run by the porting sub-task) | 25/25 checks reported passing; not re-run for this record |
| 7 | `arduino-cli compile --fqbn esp32:esp32:esp32:PartitionScheme=min_spiffs` (arduino-cli 1.6.0, esp32 core 4.0.0, MQTT 2.5.2, ArduinoJson 7.2.1, OneWire 2.3.8; placeholder `secrets.h`) | **success**. 1 189 330 B flash (60 %). Static RAM 66 156 B (with the water level series). Before the migration: 1 180 608 B flash and ~74 KB static RAM |

## What the host checks exercise

* **Unchanged subsystems:** fuzzy memberships, assessment (critical, fault, low level), alarm
  hysteresis.
* **Hourly history:**
  * end-labelled hours;
  * the 72 h window, oldest first;
  * an hour with < 40 readings resets the run (no filling);
  * a missing hour resets the run;
  * a broken sensor does not stop the others;
  * save/load round trip, a corrupted file rejected, the clock going backwards.
* **Features:** a straight line (lags, slope, rolling statistics); a missing hour gives no features.
* **Parity (golden vectors from scikit-learn), per deployed model:**
  * C++ features are **bit-identical** to Python's;
  * C++ predictions equal scikit-learn's, worst absolute difference: pH 4.7e-7, temperature
    9.5e-7, TDS 2.8e-5 (on values around 500 ppm);
  * tree streaming from a file equals whole-model loading from RAM, byte for byte.
* **Corrupted models refused:** wrong magic, unsupported version, header CRC, payload CRC,
  truncated file, invalid node reference (with a valid CRC), more offsets than validated.
* **Forecast job:**
  * a valid manifest with only trained slots;
  * a corrupted manifest refused;
  * **one model file open at a time**;
  * 4 days of history give 24 h;
  * a deployed-but-missing file removes only its own sensor;
  * the aquarium is explicitly "no model";
  * no SD card; unknown time;
  * a value outside the training range gives experimental with reason `out_of_training_range`;
  * an empty history after a reset gives `not_enough_history`;
  * horizon tiers.
* **Wire check:** forecast, telemetry and status messages built by the real `messages.cpp` are
  validated with the backend's own schemas and the extra forecast rules. The worst-case
  5 × 168 h forecast is 7 625 B, under the 10 KB MQTT send buffer.

## Defect found and fixed during this verification

The wire check showed that the firmware's JSON helpers silently dropped every field they set:

* telemetry `time`, `values`, `qualityIndex` and diagnostic `value`/`limit`;
* status `sd.usedPercent`;
* the forecast times and numbers.

**Cause.** In ArduinoJson 7, converting `doc["key"]` to a `JsonVariant` before the key exists
gives an unbound variant, so `set()` does nothing. The helpers now take the proxy as a template
parameter. This defect pre-dated the migration (it is present in the baseline commit). It was never
noticed because no test checked the real firmware's output.

## Not verified (outstanding)

* **Anything on real hardware:**
  * free heap, minimum heap, largest block and per-sensor/total forecast latency (the firmware
    prints them on the serial monitor);
  * SD read timing; FAT behaviour on power loss during a snapshot write;
  * sensor readings and calibration; Wi-Fi/TLS; LED/buzzer.
* Mosquitto ACLs/TLS, Nginx, MongoDB authentication and `deploy/install.sh` on Ubuntu 24.04. The
  `deploy/` ACL was updated for the v2 topics but not run.
* **Forecast accuracy on AQua Quality devices.** The metrics in `tools/ml/reports` come from one
  US river station, community ThingSpeak channels and weather-driven simulated data (10 slots are
  trained on simulated data), and do not transfer automatically. The status rule uses each
  source's test period (2019-H2 for the river, the last 15 % of the other sources).
