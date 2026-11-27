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
| `aqua/<dev>/forecast` | device → backend, dashboard | yes | latest forecast (every 15 min) |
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
  "waterLevel":   { "state": "normal", "rawMv": 1710 },
  "qualityIndex": 82.4,
  "severity": "normal",
  "alarm": false,
  "diagnostics": [
    { "parameter": "tds", "problem": "sensor_error", "severity": "fault", "value": null, "limit": null }
  ]
}
```

* `sensorStatus`: `ok`, `error` (value impossible or ADC saturated), `missing` (sensor not found).
* `waterLevel.state`: `low` or `normal`.
* `qualityIndex`: 0–100 from the fuzzy logic, `null` if a sensor value is missing.
* `severity` (also used in diagnostics and forecasts): `normal`, `warning`, `critical`,
  `fault` (a sensor is broken, the water cannot be judged).
* diagnostic `parameter`: `ph`, `temperature`, `tds`, `turbidity`, `waterLevel`.
* diagnostic `problem`: `too_low`, `too_high`, `sensor_error`, `level_low`.

## `forecast` (device → backend, retained)

```json
{
  "deviceId": "aqua-01",
  "simulated": false,
  "createdAt": "2026-11-27T10:15:04Z",
  "profileId": "aquarium",
  "available": true,
  "reason": null,
  "historyHours": 80.5,
  "points": [
    { "hoursAhead": 1, "time": "2026-11-27T11:15:00Z",
      "values": { "ph": 7.11, "temperature": 25.3, "tds": 310.2, "turbidity": 3.3 },
      "qualityIndex": 80.1, "severity": "normal" }
  ]
}
```

* When `available` is `false`, `reason` is `"not_enough_history"` and `points` is empty.
* Points are at +1h, +3h, +6h, +12h, +24h, +2d, +3d, +5d, +7d, limited by the history:
  1 day of history → up to 3 h, 3 days → 24 h, 7 days → 3 days, 14 days → 7 days.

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
| `POST /api/profile` | body `{ profileId }` → sends `set_profile` (admin token required) |
| `POST /api/water-replaced` | body `{ confirm: "WATER_REPLACED" }` → deletes data, sends `water_replaced` (admin token required) |

* Every route accepts `?deviceId=` (default: the first device in `DEVICE_IDS`).
* POST routes need the header `X-Aqua-Admin-Token: <ADMIN_TOKEN from .env>`.
* Errors: HTTP 4xx/5xx with `{ "error": "<message>" }`.
* The device counts as online if its last status said `online: true` and was received less than
  3 minutes ago.
