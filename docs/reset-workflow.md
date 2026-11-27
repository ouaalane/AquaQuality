# Water replacement: coordinated complete historical reset

The only approved complete deletion of monitoring history. It never runs automatically (not from
a forecast, an alert or a top-up).

## Sequence

```
Dashboard            Backend (Node)                    Broker             ESP32
 | confirm dialog       |                                 |                  |
 |-- POST /api/reset -->| persist resetId, state=pending  |                  |
 |   {confirm:"WATER_REPLACED"}  (existing pending -> same resetId)          |
 |<-- 202 {resetId} ----|-- reset {resetId, expectedGeneration} (QoS1, not retained) -->|
 |                      |   re-sent on reconnect / every AQUA_COMMAND_RETRY_SEC         |
 |                      |                                 |  1. NVS: pendingResetId, gen+1,
 |                      |                                 |     new session, phase=1 (BEFORE deleting)
 |                      |                                 |  2. archive: new generation dir
 |                      |<-- reset_ack in_progress -------|     (new writes can't mix)
 |                      |                                 |  3. worker: delete /aq/g<old>…,
 |                      |                                 |     verify none left
 |                      |<-- reset_ack applied {previousGeneration, generation} ------|
 |                      | delete Mongo telemetry/summaries/forecasts of all generations < new
 |                      | (idempotent, resumable), invalidate retained live state,
 |                      | publish empty live_telemetry/live_forecast, live_reset=applied
 |<== live_reset (MQTT/WSS) ==                             |                  |
```

* Sensing, Mamdani assessment and the physical alarm continue throughout. The alarm state is not
  cleared by the reset; it reflects actual readings.
* Duplicate `reset` with an already applied `resetId` → the same `applied` ack, nothing deleted.
  A repeated in-progress `resetId` → `in_progress`. A different reset while one is pending →
  `rejected (reset_in_progress)`; a stale `expectedGeneration` → `rejected (generation_mismatch)`.
* Device reboot during cleanup: `resetPhase = 1` in NVS → cleanup resumes at boot before the
  `applied` ack is sent. Backend restart: reset state is persisted in MongoDB and resumed.
* Offline device: the backend reports `pending` and never claims deletion; the same `resetId` is
  retried on reconnect.
* Late messages of a deleted generation are answered `obsolete` and never resurrect old history.
  The device itself drops queued pre-reset telemetry and never back-fills an older generation.

## Deletion scope

Deleted: every pre-reset generation directory on the SD card (raw and summary chunks, ACK
ledgers, pending deliveries, forecasting buckets, latest forecast snapshot and scratch slots,
fitted model state, forecast delivery state) and, in MongoDB, all telemetry/summaries/forecasts
of the device with generation lower than the new one, plus cached live state.

Retained: NVS configuration (profile selection, approved horizon, Wi-Fi/MQTT settings are
compiled in), profile definitions, sensor/GPIO conversion settings, device identity, firmware,
the device-global record sequence and the minimal reset metadata (`lastResetId`, generation)
needed for idempotence. The SD card is not formatted; NVS is not erased. Logical deletion only:
no forensic secure erase, no deletion of external backups.

## After the reset

Mamdani assessment resumes immediately. Holt starts with no history: forecasts are unavailable
until the first tier (1 day of eligible buckets) and every horizon must be earned again under the
same validation gate. The dashboard shows the new session with empty charts until data arrives.
