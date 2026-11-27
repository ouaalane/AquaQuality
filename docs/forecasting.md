# Edge forecasting (Holt damped trend) and adaptive horizon

Implementation: `holt.cpp`, `horizon.cpp`, `forecast.cpp`, `buckets.cpp`, `forecast_store.cpp`.
Fitting and inference both run on the ESP32 (worker task, core 0, low priority). The VPS never
predicts. **Forecasts are provisional/experimental**: no accuracy has been demonstrated.

## History

* Minute records with **known UTC time** of the active generation/session/profile version are
  aggregated into aligned 15-minute buckets (count-weighted means, min/max, valid/invalid counts,
  anomaly bitmask, worst severity). Unknown-time records are excluded from time-aligned fitting.
* Buckets are stored in fixed slots of per-day files (`/aq/g<gen>/bk/s<session>/d<day>.bkt`), so a
  missing bucket is an empty slot and is never treated as a consecutive observation.
* **Coverage policy** [PROPOSED]: a bucket is eligible for a channel when it has ≥ 12 valid
  minute readings (`FORECAST_MIN_VALID_PER_BUCKET`). A bucket is eligible for forecasting when all
  four channels are eligible (the future Mamdani assessment needs all four).
* **Contiguity** [PROPOSED]: the history is the newest run of consecutive eligible buckets ending
  at the last closed bucket, capped at 11 520 buckets (120 days). `FORECAST_MAX_GAP_BUCKETS = 0`
  (strict): any ineligible bucket ends the run. If set > 0, tolerated gaps are bridged by
  propagating the Holt state without an update (no value is invented, no loss is added).
* The coverage policy is separate from the approved horizon schedule below.
* After a reboot the current partial bucket is rebuilt from the archive's open chunk.

## Model

For each of pH, temperature, TDS and turbidity separately (no water-level forecast):

```
l[t] = α·y[t] + (1−α)·(l[t−1] + φ·b[t−1])
b[t] = β·(l[t] − l[t−1]) + (1−β)·φ·b[t−1]
ŷ[t+h] = l[t] + b[t]·Σ_{i=1..h} φ^i      Σ = φ(1−φ^h)/(1−φ)
```

* `h` counts 15-minute steps (4 per hour, 96 per day).
* Initialisation: the first 5 observations are buffered; `l0 = y0`, `b0 = (y4 − y0)/4`, then the
  buffered values are replayed; warm-up errors are excluded from the loss.
* Bounds [PROPOSED]: α ∈ [0.01, 0.99], β ∈ [0, 0.5], φ ∈ [0.80, 0.98] (0 < φ < 1).
* **Fitting loss**: mean squared one-step-ahead error over the eligible run (after warm-up).
* **Daily optimisation** (bounded search): a 3×3×3 coarse grid over the bounds, then 4 local
  3×3×3 refinement passes with halving step. Each pass streams the bucket history once from SD
  and evaluates all 27 candidates for all four parameters simultaneously (≈ 5 passes; RAM is
  bounded, the archive is never loaded into memory). The worker yields every 96 buckets.
* Re-optimisation triggers: no model, session/profile/generation change, model older than 24 h,
  clock moved backwards, or history doubled during the first 14 days.
* **Every 15 minutes** (at each bucket close) the current window is replayed with the fixed
  parameters to obtain the current level/trend (equivalent to the spec's "replay the bounded
  window"). A forecast cycle also runs every 15 min when no bucket closes (e.g. time unknown) so
  an explicit unavailable snapshot replaces the previous one.
* Fitting RMSE is reported as `fitRmse` — it is **not** out-of-sample accuracy.

## Adaptive horizon (approved policy)

| Eligible history | Candidate horizon |
|---|---|
| < 96 buckets (< 1 d) | unavailable |
| 96 (1 d) | 3 h |
| 288 (3 d) | 1 d |
| 672 (7 d) | 3 d |
| 1 344 (14 d) | 7 d |
| 2 016 (21 d) | 10 d |
| 2 880 (30 d) | 15 d |
| 3 840 (40 d) | 20 d |
| 5 760 (60 d) | 30 d |
| 11 520 (120 d) | 60 d |

**Enabled horizon** = min(candidate, max(7 d, owner-approved days)). The owner approval gate is
`approvedHorizonDays` (7, 10, 15, 20, 30 or 60), set through `POST /api/config` → device
`config` message → persisted in NVS (default 7 = no extended tier). The candidate horizon is never
displayed as enabled. The horizon shrinks automatically when the eligible history shrinks
(e.g. after a gap) and restarts from zero after a session/profile change or a water reset.

Checkpoints: +1 h, +2 h, +3 h, +15 h, +1 d … +7 d (no duplicate +24 h), then every whole day
+8 d … enabled horizon. Each checkpoint's four predicted values are assessed with the same profile
Mamdani rules (water level excluded). Predictions outside the physical domain
(pH 0–14, −5–60 °C, TDS 0–20 000 ppm, turbidity 0–4 000 NTU) are reported as
`rejected_impossible` and **not clipped**. The urgent result is the earliest Warning/Critical
checkpoint; `evaluatedHorizonHours` is the contiguous successfully evaluated horizon. Current
anomalies (telemetry) take priority in the dashboard. A stable damped prediction is not evidence of
safe water.

## Validation evidence and the approval procedure

Every daily optimisation also runs an **out-of-sample rolling-origin evaluation** on the device:
the last third of the run (≤ 30 days) is held out; parameters are fitted on the training prefix
only; one origin per day inside the hold-out window predicts each tier horizon that fits
(3 h, 1 d, 3 d, 7 d, 10 d, 15 d, 20 d, 30 d, 60 d); MAE and RMSE are computed per parameter for
Holt **and** for the persistence baseline (last observed value). Results are published in
`forecast.validation.metrics` (`origins` = number of scored origins).

No accuracy tolerance has been approved. Before enabling a tier > 7 days the owner must:

1. document an acceptance criterion (e.g. "Holt RMSE ≤ persistence RMSE for every parameter at
   the intended horizon over ≥ N origins") and record its identifier;
2. collect enough history for that tier and inspect the published metrics for the intended
   horizon and parameters (time-ordered, out-of-sample; fitted error is not validation);
3. only then set `approvedHorizonDays` via `POST /api/config`.

Formal field validation remains outstanding.

## Latest-only persistence

One logical snapshot under `/aq/g<gen>/fc/latest.{a,b}` (dual slot, verified before commit, see
[storage-format.md](storage-format.md)); delivery state under `fc/sync.{a,b}` keyed by exact
`(forecastSeq, sessionId)`; Holt parameters/state metadata under `fc/model.{a,b}`. The snapshot is
committed before MQTT publication; offline cycles keep replacing it; on reconnect only the newest
committed snapshot is sent; a late ACK never marks a different snapshot synchronised. Predicted
values never enter the measurement archive or compaction inputs.
