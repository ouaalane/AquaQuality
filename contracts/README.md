# AQua Quality — message formats

This file describes every message exchanged between the **ESP32**, the **backend** and the
**dashboard**. If you change a message, update this file and the three parts together.

* All MQTT payloads are JSON.
* Times are UTC ISO strings: `"2026-11-27T10:15:00Z"`.
* A value that could not be measured is `null`.
* The four water parameters are always named `ph`, `temperature`, `tds`, `turbidity`.
* `contracts/profiles.json` describes the four profiles (the firmware has the same numbers in
  `firmware/AQuaQuality/profiles.cpp`).

## MQTT topics

`<dev>` is the device id (default `aqua-01`).

| Topic | From → to | Retained | Content |
|---|---|---|---|
| `aqua/<dev>/telemetry` | device → backend | no | one reading per minute |
| `aqua/<dev>/forecast` | device → backend, dashboard | yes | latest forecast (every hour) |
| `aqua/<dev>/status` | device → backend, dashboard | yes | device health (every minute) |
| `aqua/<dev>/command` | backend → device | no | change profile / water replaced |

The dashboard listens to `telemetry`, `forecast` and `status` directly (read-only MQTT user).

Messages sent while the network is down are kept in an outbox on the SD card and sent later,
so the backend may receive old readings. It ignores a reading it already has (same device + time).

## `telemetry` (device → backend)

```json
{
  "deviceId": "aqua-01",
  "simulated": false,
  "time": "2026-11-27T10:15:00Z",
  "profileId": "aquarium",
  "values":       { "ph": 7.12, "temperature": 25.4, "tds": null, "turbidity": 3.1 },
  "sensorStatus": { "ph": "ok", "temperature": "ok", "tds": "error", "turbidity": "ok" },
  "waterLevel":   { "state": "normal", "rawMv": 1710, "cm": 3.8 },
  "qualityIndex": 82.4,
  "severity": "normal",
  "alarm": false,
  "diagnostics": [
    { "parameter": "tds", "problem": "sensor_error", "severity": "fault", "value": null, "limit": null }
  ]
}
```

* `sensorStatus`: `ok`, `error` (value impossible or ADC saturated), `missing` (sensor not found).
* `waterLevel.state`: `low` or `normal`. `waterLevel.cm` (optional): the strip reading converted to cm
  (firmware calibration), the input of the water level forecast.
* `qualityIndex`: 0–100 from the fuzzy logic, `null` if a sensor value is missing.
* `severity` (also used in diagnostics and forecasts): `normal`, `warning`, `critical`,
  `fault` (a sensor is broken, the water cannot be judged).
* diagnostic `parameter`: `ph`, `temperature`, `tds`, `turbidity`, `waterLevel`.
* diagnostic `problem`: `too_low`, `too_high`, `sensor_error`, `level_low`.

## `forecast` (device → backend, retained)

Computed **only on the ESP32** with one Random Forest model per (environment, sensor), read from
the SD card (see `docs/forecasting.md`). Published once per hour, after the snapshot was saved
on the SD card. The server never computes or corrects a forecast.

```json
{
  "deviceId": "aqua-01",
  "simulated": false,
  "createdAt": "2026-11-27T10:00:04Z",
  "profileId": "normal_water",
  "environment": "natural_freshwater",
  "available": true,
  "reason": null,
  "historyHours": 80,
  "originTime": "2026-11-27T10:00:00Z",
  "stepHours": 1,
  "horizonHours": 24,
  "sensors": {
    "ph":          { "status": "available",    "reason": null, "model": "natural_freshwater/ph@1",
                     "values": [7.81, 7.82, 7.82] },
    "temperature": { "status": "experimental", "reason": null, "model": "natural_freshwater/temperature@1",
                     "values": [14.2, 14.0, 13.9] },
    "tds":         { "status": "unavailable",  "reason": "not_enough_history", "model": null, "values": [] },
    "turbidity":   { "status": "experimental", "reason": "out_of_training_range", "model": "natural_freshwater/turbidity@1",
                     "values": [24.1, 24.3, 24.6] },
    "waterLevel":  { "status": "experimental", "reason": null, "model": "natural_freshwater/water_level@1",
                     "values": [182.4, 182.6, 182.9] }
  },
  "urgent": { "hoursAhead": 9, "time": "2026-11-27T19:00:00Z", "parameter": "ph",
              "problem": "too_high", "severity": "warning", "value": 8.53, "limit": 8.5 }
}
```

* `values[i]` is the predicted hourly mean at `originTime + (i + 1) × stepHours` hours. Each array
  has exactly `horizonHours / stepHours` numbers. A value is never invented: an unavailable sensor
  has an empty array.
* `originTime`: end of the last complete hour of measurements used as input; `null` only when
  `available` is `false` (the backend then orders forecasts by `createdAt`).
* `createdAt` is `"1970-01-01T00:00:00Z"` if the device clock was not yet set (no NTP); such a
  forecast is always unavailable and older than any server action, so the backend ignores it.
* After `water_replaced` or a profile change the device immediately publishes an unavailable
  forecast (`not_enough_history`), which replaces the retained one on the broker.
* `status` per sensor:
  * `available`: the model passed the offline validation (better than "no change" forecasting).
  * `experimental`: the model exists but did not pass validation (`reason` null), or the latest
    measurement is outside the range seen during training (`reason` `out_of_training_range`:
    a Random Forest cannot extrapolate). **Shown, never used for warnings.**
  * `unavailable`: no prediction. `reason` is one of `not_enough_history`, `time_unknown`,
    `no_model` (no trained model for this environment/sensor), `model_missing` (file not on the SD
    card), `model_invalid` (corrupted or wrong version), `sd_unavailable`, `invalid_input`.
* `available` is `true` when at least one sensor has values. Otherwise `reason` gives the main
  reason and every array is empty.
* `horizonHours` grows with the history of the current water: 3 days → 24 h, 7 days → 72 h,
  14 days → 168 h, also limited per model by its validated horizon.
* `urgent`: earliest predicted crossing of a profile warning/critical limit, computed with the
  profile limits (not by the Random Forest), **only from `available` sensors**. `null` if none.
* `model`: `<environment>/<sensor>@<modelVersion>`.

## `status` (device → backend, retained)

```json
{
  "deviceId": "aqua-01",
  "simulated": false,
  "online": true,
  "firmware": "2.0.0",
  "profileId": "aquarium",
  "alarm": false,
  "timeSynced": true,
  "wifiRssi": -61,
  "uptimeSec": 3600,
  "sd": { "mounted": true, "usedPercent": 12.5, "outboxPending": false }
}
```

If the device disconnects, the broker publishes its "last will": `{"deviceId":"aqua-01","online":false}`.

## `command` (backend → device)

```json
{ "command": "set_profile", "profileId": "aquaculture" }
{ "command": "water_replaced" }
```

* `set_profile`: the device switches profile and saves it. It then publishes a `status` whose
  `profileId` confirms the change.
* `water_replaced`: the device deletes its SD data and forecast history (the old data does not
  describe the new water). The backend deletes its stored readings and forecast too.

The device connects with a persistent MQTT session, so the broker keeps commands sent while it
was offline.

## REST API (backend, under `/api`)

| Method & path | Answer |
|---|---|
| `GET /api/health` | `{ ok, mqtt, mongo }` |
| `GET /api/profiles` | content of `contracts/profiles.json` |
| `GET /api/latest` | `{ reading }` — latest telemetry message, or `null` |
| `GET /api/history?from&to&interval` | `{ interval, points: [{ time, ph, temperature, tds, turbidity, qualityIndex }] }` — `interval` is `raw`, `15m`, `1h` or `1d` (averages) |
| `GET /api/forecast` | `{ forecast }` — latest forecast message, or `null` |
| `GET /api/status` | `{ online, lastSeenAt, status }` — `status` is the latest status message |
| `POST /api/profile` | body `{ profileId }` → sends `set_profile` |
| `POST /api/water-replaced` | body `{ confirm: "WATER_REPLACED" }` → deletes data, sends `water_replaced` |

* Every route accepts `?deviceId=` (default: the first device in `DEVICE_IDS`).
* `GET /api/history` default `interval`: `raw` up to 12 h, `15m` up to 7 days, `1h` up to 60 days,
  otherwise `1d`. POST routes answer `202 { ok: true, command }` once the command is published.
* `lastSeenAt`: reception time of the last message of any kind from the device. The last will
  only sets `online: false` (the previous status details are kept).
* POST routes need no token; access is limited only by the Nginx allow-list (`AQUA_ADMIN_ALLOW`).
* Errors: HTTP 4xx/5xx with `{ "error": "<message>" }`.
* The device counts as online if its last status said `online: true` and was received less than
  3 minutes ago.
