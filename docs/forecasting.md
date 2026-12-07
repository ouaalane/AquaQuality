# Edge forecasting with Random Forest models

Holt's damped trend method is **superseded** for operational forecasting (see
[adr/0001-random-forest-edge-forecasting.md](adr/0001-random-forest-edge-forecasting.md)). It
remains only as an offline benchmark in `tools/ml`.

* Training: offline, on a development computer (`tools/ml`, Python + scikit-learn).
* Inference: **only on the ESP32**, without internet, with one shared C++ engine
  (`rf_model.cpp`) reading compact model files from the SD card.
* The VPS and the dashboard never compute, correct or replace a forecast.
* `FORECAST_INTERVAL_MS=120000` adds a real-history forecast attempt every two minutes for
  hardware testing, as well as the normal completed-hour run. It does not shorten the hourly
  sampling window or generate history. Missing SD/models/history produce an explicit unavailable
  result. Set this interval to `0` to keep only the normal hourly runs.
* For the explicitly enabled demo, `FORECAST_TEST_INTERVAL_MS=120000` runs the SD-card models
  against a separate generated 72-hour history in RAM. Forecast JSON is marked `simulated:true`,
  and the LCD/dashboard label it as demo. Sensor telemetry and device status remain real, and
  real hourly history continues to be collected and saved. Set the demo interval to `0` to
  return to forecasts based only on real history.
* Forecasts are **predicted numerical values**. Water-quality categories still come from the
  Mamdani fuzzy logic and the profile limits, which are separate subsystems.

> No forecast accuracy is demonstrated on AQua Quality devices. The models were evaluated on public
> data (USGS river, community ThingSpeak channels) and on weather-driven simulated data, and the
> device sensors are not calibrated yet.

## Environments and the 20 model slots

All 20 slots have a model (status on the 2nd half of each source's data, see below):

| Environment (profile id) | pH | Temperature | TDS | Turbidity | Water level (cm) |
|---|---|---|---|---|---|
| Natural freshwater (`normal_water`) | experimental | experimental | **available ≤ 24 h** | experimental | experimental |
| Aquarium (`aquarium`) | **available ≤ 24 h** | experimental | experimental | **available ≤ 168 h** | **available ≤ 168 h** |
| Aquaculture (`aquaculture`) | experimental | **available ≤ 24 h** | **available ≤ 24 h** | experimental | experimental |
| Swimming pool (`swimming_pool`) | experimental | experimental | experimental | experimental | experimental |

Where the training data comes from (details: `AQua_Training_Data_v2/SOURCES.md`):

| Environment | Real measured data | Simulated data (`tools/ml/synthetic_data.py`) |
|---|---|---|
| Natural freshwater | all 5 sensors: USGS 07143672 river, 2015-2019 (water level = gage height, m -> cm) | - |
| Aquarium | pH, temperature (public ThingSpeak tanks, 2.5-4 years) | TDS, turbidity, water level |
| Aquaculture | pH, temperature (ThingSpeak fish farm, 14 months) | TDS, turbidity, water level |
| Swimming pool | temperature (ThingSpeak pool, Spain, 5 years) | pH, TDS, turbidity, water level |

* **Simulated data** is driven by the real hourly weather of 2025 (Open-Meteo archive, Seville):
  heat balance -> water temperature -> evaporation, rain, algae, swimmers, feeding, water changes,
  acid dosing, top-ups -> each sensor (+ sensor noise). It was added because no public dataset is
  long enough for these slots (owner decision). Results on simulated data show that the pipeline
  works; they are not evidence of accuracy on a real tank or pool.
* **Turbidity:** the river data is in FNU and is accepted as equal to NTU (owner decision).
* **Water level:** the strip gives `rawMv`; the firmware converts it to cm (`config.h`
  calibration). The models predict level **changes**, so cm learned from a river, a pool or a tank
  apply to the strip. A predicted level below the "low" line gives an urgent warning.
* No model trained for one environment is ever used for another one.

## Data and features

* **Device history.** `hourly_history.cpp` turns minute readings into one mean per sensor and per
  hour.
  * An hour is valid with ≥ 40 of 60 good readings. Hours are labelled by their end, like the
    training data.
  * A missing or invalid hour resets that sensor's run of consecutive hours. Nothing is filled in:
    the former firmware repeated values over gaps ≤ 1 h, and this was removed.
  * The 72 h window is saved in `/forecast/hourly.bin` and survives reboots. It is cleared on water
    replacement and on environment change.
* **Training data.** USGS 07143672 (Little Arkansas River near Halstead, KS), 2017-01 → 2019-12,
  hourly, provisional data.
  * Windows never cross a gap or a source.
  * Failure codes and impossible values are removed, never replaced.
* **TDS.** The USGS series is a station regression of specific conductance,
  `TDS = 1.0385·SC^0.918`. It is inverted exactly and converted to `0.5·SC`, which is the quantity
  the ESP32 DFRobot formula reports.
* **Feature schema v1.** 21 values, all relative to the latest hourly mean, computed identically in
  `features.py` and `features.cpp`:
  * lag differences at 1, 2, 3, 6, 12, 24 and 48 h;
  * mean, min and max relative to the latest value, plus standard deviation, over 6 h, 24 h and 72 h;
  * the 24 h least-squares slope;
  * the forecast offset in hours.
* **No absolute level, time-of-day or season features.** An absolute level learned on 2017–18
  river data degraded the 2019 validation. The river station is in UTC−6 while the device is
  elsewhere, and lag-24 already captures the daily cycle.

## Strategy (benchmark: [tools/ml/reports/benchmark.md](../tools/ml/reports/benchmark.md))

All strategies were compared on the 2019-H1 validation period, on the same origins:

| Strategy | Artifacts per slot | Size | Verdict |
|---|---|---|---|
| Recursive (1-step, fed back) | 1 | 60 KB | best at 1 h, error grows fast; needs the whole model 168× → rejected for the ESP32 |
| Direct (one model per horizon) | 5 (168 for hourly output) | 300 KB | good, but far too many artifacts |
| Multi-output (168 values per leaf) | 1 | 0.6–1.4 MB | each leaf is 672 B → does not fit the tree buffer |
| **Horizon-conditioned, target = change / √offset** | **1** | 10–41 KB | **chosen**: one compact model predicts any offset 1…168 h |

Scaling the target by √offset gives every horizon a similar scale. Without it, the trees spent their
splits on the large long-horizon changes, and the 1 h error was twice that of persistence.

## Evaluation and status

* **Splits are chronological:**
  * training targets end before 2019-01-01;
  * validation is 2019-01 → 2019-06, used for the hyperparameter search;
  * test is 2019-07 → 2019-12, never used for selection.
* A row belongs to a partition only if both its origin and its target hour are inside it.
* **Search:** 7 configurations were tried. The smallest one within 2 % of the best validation
  score is kept, then refitted on train + validation.
* **Status rule** (owner decision D6): a model is `AVAILABLE` up to the largest tier
  (24 / 72 / 168 h) where its test MAE ≤ persistence MAE at **every** evaluated horizon up to that
  tier. Otherwise it is `EXPERIMENTAL`: shown on the dashboard but **never used for warnings**.
* **Caveat:** the status uses the test period. This is an acceptance check, not tuning, but it
  means the test period is no longer fully "unseen" for that decision.

Test results, MAE of the Random Forest / persistence ("no change") (full tables in
`tools/ml/reports/model_*.md`):

| Model | 1 h | 24 h | 168 h | Status |
|---|---|---|---|---|
| River pH | 0.024 / 0.016 | 0.078 / 0.068 | 0.175 / 0.168 | experimental |
| River temperature (°C) | 0.101 / 0.169 | 0.927 / 0.904 | 2.22 / 2.09 | experimental |
| River TDS (ppm) | 2.15 / 2.20 | 19.9 / 22.5 | 81.2 / 60.0 | available 24 h |
| River turbidity (FNU) | 2.87 / 2.44 | 16.2 / 13.3 | 44.5 / 18.8 | experimental |
| River water level (cm) | 0.60 / 0.54 | 8.27 / 9.57 | 26.1 / 15.5 | experimental |
| Aquarium pH | 0.0125 / 0.0164 | 0.016 / 0.019 | 0.039 / 0.029 | available 24 h |
| Aquarium temperature (°C) | 0.060 / 0.060 | 0.200 / 0.217 | 0.250 / 0.276 | experimental |
| Aquarium TDS (ppm, sim.) | 0.51 / 0.50 | 2.52 / 2.66 | 1.27 / 1.48 | experimental |
| Aquarium turbidity (NTU, sim.) | 0.159 / 0.222 | 0.258 / 0.292 | 0.611 / 0.636 | available 168 h |
| Aquarium water level (cm, sim.) | 0.088 / 0.108 | 0.170 / 0.482 | 0.136 / 0.424 | available 168 h |
| Aquaculture pH | 0.009 / 0.013 | 0.038 / 0.031 | 0.064 / 0.026 | experimental |
| Aquaculture temperature (°C) | 0.058 / 0.061 | 0.370 / 0.374 | 0.527 / 0.556 | available 24 h |
| Aquaculture TDS (ppm, sim.) | 3.68 / 4.63 | 5.65 / 6.25 | 18.5 / 16.7 | available 24 h |
| Aquaculture turbidity (NTU, sim.) | 1.71 / 1.65 | 12.2 / 11.0 | 17.3 / 19.4 | experimental |
| Aquaculture water level (cm, sim.) | 0.131 / 0.127 | 0.58 / 0.54 | 1.99 / 1.94 | experimental |
| Pool pH (sim.) | 0.0123 / 0.0121 | 0.048 / 0.043 | 0.111 / 0.115 | experimental |
| Pool temperature (°C) | 0.83 / 0.83 | 2.86 / 2.38 | 5.28 / 4.31 | experimental |
| Pool TDS (ppm, sim.) | 0.49 / 0.47 | 1.63 / 1.56 | 7.15 / 6.43 | experimental |
| Pool turbidity (NTU, sim.) | 0.032 / 0.034 | 0.077 / 0.076 | 0.100 / 0.105 | experimental |
| Pool water level (cm, sim.) | 0.056 / 0.061 | 0.200 / 0.197 | 0.769 / 0.730 | experimental |

* Splits: natural freshwater uses 2019-H1 validation / 2019-H2 test; every other source is split by
  its own time (70 % train, 15 % validation, 15 % test).
* Holt (offline) was never better than persistence beyond 1–6 h.
* pH persistence is very strong because USGS pH has 0.1 resolution.
* **Extrapolation:** a Random Forest cannot predict outside the values it was trained on. The
  training range is stored in each model. If the latest value is outside it, the sensor is
  downgraded to `experimental` with reason `out_of_training_range`, and never used for warnings.

## On the ESP32

1. When an hour closes, `ForecastJob::start()` runs. Each following `loop()` pass runs **one
   sensor model** (`step()`), so readings, MQTT and alarms continue in between.
2. For each sensor:
   1. Check the manifest slot.
   2. Check the history run (≥ 72 h).
   3. Compute the features.
   4. Open `/models/<environment>/<sensor>.bin`.
   5. Check the header: environment, sensor, versions and feature count must match the manifest.
   6. **Stream the trees**: one tree in a 4 KB buffer, evaluated for all offsets 1…H, then the next
      tree.
   7. Verify the payload CRC against the file and against the manifest.
   8. Any failure marks only this sensor `unavailable` (`model_missing`, `model_invalid`, …).
3. **Horizon.**
   * Each sensor's history run sets a target: 3 d → 24 h, 7 d → 72 h, 14 d → 168 h.
   * Each model's header caps it further: the validated horizon if available, 168 h if
     experimental.
   * The forecast uses the shortest horizon among the sensors that produced values. The old
     "1 day → 3 h" tier no longer exists, because the features need 72 h.
4. **Urgent result:** the earliest predicted crossing of a profile warning/critical limit, using
   the same limit checks as live readings, from **available** sensors only.
5. **Persistence and publication.**
   1. The JSON snapshot is written to `/forecast/latest.a|b`: the older of the two copies is
      overwritten, then read back and verified.
   2. Only then is it published (retained) on `aqua/<dev>/forecast`.
   3. After a reboot, the newest valid copy is re-published once connected.
   4. A water replacement or environment change publishes an explicit unavailable forecast that
      replaces the retained one.

### Why tree streaming is the only production path

Each model byte is read exactly once, sequentially, whether the model is streamed or loaded whole.
Loading the whole model would therefore save no SD reads, while costing 10–41 KB of heap instead of
4 KB. The PC tests run both modes and check that they give identical numbers.

### Resource figures

| Item | Value | Source |
|---|---|---|
| Firmware flash | 1 189 330 B (60 % of `min_spiffs` app) | arduino-cli compile, 2026-11-28 |
| Static RAM (globals) | 66 156 B (Holt build: ~74 KB) | same |
| Hourly history (5 series × 72 h) | 1 440 B + counters | code |
| Forecast result (5 × 168 floats) | ~3.4 KB | code |
| RF workspace (tree buffer + 168 sums) | 4 088 + 1 344 + 128 B | code |
| SD read per forecast | the 5 model files of the environment: 111-285 KB (all 20 files: 745 KB) | models/ |
| MQTT send buffer | 10 KB (receive 1 KB); largest forecast message 7 625 B | connection.cpp, host tests |
| Free / minimum / largest heap, latency per sensor and per forecast | **not measured** | needs the board |

To measure the last row, open the serial monitor. Every forecast prints
`[forecast] sensor step N ms`, then a summary line with the total time and
`ESP.getFreeHeap()`, `getMinFreeHeap()` and `getMaxAllocHeap()`. Record these figures before
calling the memory budget verified.

## Retraining

See [tools/ml/README.md](../tools/ml/README.md). Each slot can be retrained alone, for example
`--env aquarium --sensor ph` once real AQua device data exists. The device never trains.
