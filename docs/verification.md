# Engineering verification record (not a formal test campaign)

Everything below was executed on a Windows 11 development machine on 2026-11-27. **All sensor
inputs were simulated.** No ESP32, sensor, SD card, Mosquitto or MongoDB server, Nginx or VPS was
used. Simulator evidence is not hardware evidence.

## Commands and actual results

| # | Command | Result |
|---|---|---|
| 1 | `node tools/gen-profiles.mjs --check` | profiles_data.h up to date |
| 2 | `bash tests/host/run.sh` (g++ 14.2, MSYS2 ucrt64, `-static`) | **189 checks passed, 0 failed** |
| 3 | same script, wire step: firmware `wire_json.cpp` + ArduinoJson 7.2.1 on host → 12 messages validated with the backend's `ContractValidator` against `contracts/schemas` | **all valid**; largest = 60-day worst-case forecast 17 936 B (limit 32 KiB) |
| 4 | `cd backend && npm test` (tsc strict build; node:test; aedes + mongodb-memory-server, test-only) | **34 tests, 34 pass** (22 unit, 11 end-to-end with the simulated device, 1 firmware-wire ingestion test) |
| 5 | `arduino-cli compile --fqbn esp32:esp32:esp32` (arduino-cli 1.6.0, core esp32:esp32 4.0.0, MQTT 2.5.2, ArduinoJson 7.2.1, OneWire 2.3.8; placeholder `secrets.h` in a build copy) | **success**: 1 222 535 B flash (93 % of default 1.25 MB app partition), 114 204 B static RAM (34 %). Only warnings come from the OneWire library. With `PartitionScheme=min_spiffs` (recommended): 1 222 567 B = **62 %** of 1.97 MB. |
| 6 | `bash -n` on every deploy script (+ ShellCheck 0.11 by the deploy fork) | pass |
| 7 | `node --check` on every dashboard JS file; headless Chrome in demo mode at 1280/390/360 px, dark mode | pass, no horizontal overflow, no JS errors |
| 8 | `node tools/dev-stack.mjs` + `node tools/dashboard-e2e.mjs` (dev only: in-memory MongoDB, aedes TCP+WebSocket `/mqtt`, real backend, simulated device, single-origin static server; headless Chrome via puppeteer-core) | **20/20 checks pass** in LIVE mode: MQTT/WSS connect, measurements with units/validity, SIMULATED badge, online state, live updates, history chart from REST, predicted-warning urgent card from live and REST forecast, environment change pending → applied only after device `config_ack`, Water replaced cancel = no effect / confirm → pending → generation 2 with empty history → new data, 360 px no overflow, no console errors |

## What the host checks exercise (tests/host/test_main.cpp)

* **FIS**: normal/excellent, critical, overlap region (2 rules), far-outside shoulder, exact
  breakpoint, incomplete input, zero activation (profile with a membership gap), consequent
  coverage for all four profiles, every one of the 81 rules reachable, membership edge semantics.
* **Assessment**: critical diagnostic overrides index, all four abnormal parameters reported,
  unconfigured pH → unknown/fault with no score, level low/unknown, range-insufficiency note,
  future assessment without water level.
* **Alarm hysteresis**: immediate activation, margin-aware recovery, counter reset on missing
  input, OFF exactly at the third qualifying cycle, sensor fault activation, level recovery.
* **Holt**: constant series, linear trend + damping bound, damped sum, gap propagation, bounded
  optimiser.
* **Horizon**: every tier boundary (95/96, 287/288, …, 11 519/11 520, > 120 d cap), enabled vs
  candidate gating incl. non-approvable values, checkpoint step conversion, no duplicate +24 h,
  64 checkpoints at 60 d.
* **Records**: raw/summary round trip, CRC corruption detection, count-weighted merge
  (7.667 vs mean-of-means 7.5), min/max preservation, critical severity preserved.
* **Sensor adapters**: linear conversion, saturation, verified-range limit (out_of_range, no
  clipping), uncalibrated raw-only, unconfigured pH conditioning, TDS temperature compensation and
  missing temperature, DS18B20 −127/85 °C/absent, level hysteresis and immersion only when verified.
* **Archive** (simulated 4 MiB card): append, reboot recovery of open chunk and ACK ledger,
  oldest-first pending collection, incomplete tail record (bytes untouched, chunk closed),
  compaction at 95 % → bytes reduced, pressure reported when 20 % is unreachable, newest 14 days
  stay raw, no session mixing, record coverage conserved (summaries + raw = all records),
  interrupted compaction scratch removed, lost manifest rebuilt without deleting files,
  generation switch deletes old generation and keeps new data, duplicate switch harmless,
  in-flight chunk protected from compaction.
* **Forecast**: < 1 day unavailable, unknown time, 1-day tier (3 h, 3 checkpoints), strict gap
  shrinks history, under-covered bucket (11 < 12), session isolation, 14-day rising temperature →
  7 d enabled and earliest predicted TEMP_TOO_HIGH, rolling-origin metrics present, 10-day tier
  needs approval, stale origin, profile change forces refit.
* **Latest-only store**: replacement, stale ACK ignored, exact ACK, new snapshot pending again,
  torn write of the next slot → previous snapshot recovered, ≤ 2 slot files, model round trip,
  reset removes snapshot/scratch/model/delivery state.

## Not verified (outstanding)

* Anything on real hardware: sensor readings, ADC calibration, DS18B20 wiring, SD card
  compatibility and FAT behaviour on power loss, actual Holt fitting time/memory on the ESP32
  (the firmware logs duration and free heap per forecast cycle for this benchmark), Wi-Fi/TLS
  connectivity, buzzer/LED drive.
* Dashboard live mode with failed/rejected config or reset, and the "current issue" urgent card
  with live faults (the simulator never sends faults); pending states were only briefly visible.
* Mosquitto ACLs/TLS, Nginx, MongoDB authentication and `deploy/install.sh` on Ubuntu 24.04
  (scripts only syntax-checked).
* Calibration, field validation and forecast accuracy. The reference paper's accuracy is not ours.
