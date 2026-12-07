# ADR 0001 — Random Forest edge forecasting replaces Holt's damped trend

* Status: **accepted** (2026-11-27). Supersedes the Holt damped-trend design for operational
  forecasting. Holt is kept only as an offline benchmark.
* Decided by: the project owner. The D1–D7 recommendations of the migration assessment were
  approved as written.

## Context

Until now, the ESP32 fitted Holt's damped trend on the 15-minute history of every sensor. The
project wants environment- and sensor-specific Random Forest regressors, trained offline on
historical datasets and executed only on the ESP32, without internet.

## Decisions

1. **Algorithm.**
   * One horizon-conditioned `RandomForestRegressor` per (environment, sensor), 20 logical slots.
   * The target is (future hourly mean − latest hourly mean) / √offset.
   * The 21 univariate features are relative to the latest value (feature schema v1).
2. **Training.** Offline only (`tools/ml`), reproducible: pinned versions, a fixed seed, and
   chronological splits that respect source and segment boundaries.
3. **Deployment.**
   * Compact AQRF binary files plus a manifest on the existing SD card (`docs/model-format.md`).
   * One shared C++ engine; tree streaming with a 4 KB buffer.
   * Sensors run sequentially, one per `loop()` pass. No PSRAM, no new hardware.
4. **Eligibility (D2).**
   * Only natural freshwater pH, temperature and TDS are trained and deployed.
   * Natural-freshwater turbidity is evaluated but not deployed (FNU vs an uncalibrated NTU-like
     curve).
   * The 16 other slots are explicit `no_model`.
   * There is never a fallback to another environment's model, to Holt, or to the server.
5. **TDS units (D3).** The USGS TDS regression is inverted to specific conductance, then 0.5·SC,
   which is the quantity the device reports.
6. **History and horizon (D4).**
   * The input is hourly means over a 72 h window.
   * Tiers: 3 d → 24 h, 7 d → 72 h, 14 d → 168 h, also capped by each model's validated horizon.
   * The forecast refreshes hourly (was every 15 min). The "1 day → 3 h" tier is removed.
7. **Streaming only (D5).** Whole-model loading saves no I/O and costs more heap. It exists only in
   the PC tests, as a parity check.
8. **Acceptance (D6).**
   * `available` up to the largest tier where the RF beats persistence (MAE) at every evaluated
     horizon on the test period.
   * Otherwise `experimental`: displayed, never used for warnings.
   * Out-of-training-range inputs are downgraded to experimental.
9. **Protocol (D1, D7).**
   * The simplified v2 protocol is canonical (`contracts/README.md`): plain JSON, retained
     latest-only forecast, no application-level ACK, no generations or sessions.
   * The forecast carries hourly arrays per sensor. The MQTT send buffer goes from 4 KB to 8 KB.
   * The snapshot is persisted on the SD card before it is published.

## Consequences

* Aquarium, aquaculture and swimming-pool profiles have **no forecast** until compatible data
  exists. Holt produced (unvalidated) forecasts everywhere.
* Water level is never forecast: the device only measures low/normal.
* Static RAM drops from about 74 KB to 64.6 KB, because the 21.5 KB 15-minute history is gone.
* The application-level ACK and session guarantees of the earlier design are **not** provided:
  delivery relies on MQTT QoS 1 plus the retained latest forecast. That was an explicit owner
  choice (D1).
* Heap headroom, latency and SD timing on real hardware are still to be measured.

## Amendment (2026-11-28, owner decisions)

The eligibility decision (D2) and the water-level consequence above were replaced:

* **More data:** public ThingSpeak aquarium / pool / fish-farm channels and a Mendeley pond dataset
  were added (`tools/ml/prepare_datasets.py`).
* **Simulated data** (`tools/ml/synthetic_data.py`, driven by real 2025 hourly weather) fills the
  10 slots that still had too little data. Owner choice for the university project; the files are
  named `synthetic_*`.
* **Turbidity:** FNU is accepted as equal to NTU, so river turbidity is deployed (experimental).
* **Water level** is forecast in cm: the firmware converts the strip `rawMv` to cm
  (`config.h` calibration), the hourly history has a 5th series (format version 2), and a predicted
  level below the "low" line gives an urgent warning. The MQTT send buffer goes to 10 KB.
* Result: **20/20 slots** have a model (6 available, 14 experimental). Static RAM 66.2 KB.
* Non-river sources are split by their own time (70 / 15 / 15 %) instead of the 2019 dates.

