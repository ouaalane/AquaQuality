# Water replacement and environment change

Simplified protocol v2 (`contracts/README.md`): plain MQTT commands, no application-level ACK and
no generations. The device confirms a command through its next `status` message.

## Water replaced

1. **Dashboard.** The user presses *Water replaced* and confirms explicitly. The dashboard calls
   `POST /api/water-replaced` with `{ "confirm": "WATER_REPLACED" }` (no token).
2. **Backend.**
   1. Records `resetAt` for the device.
   2. Deletes the device's telemetry and latest forecast in MongoDB.
   3. Publishes `{"command":"water_replaced"}` on `aqua/<dev>/command` (QoS 1). The device uses a
      persistent session, so a command sent while it is offline is delivered at reconnection.
   4. From then on, telemetry with `time < resetAt` and forecasts with `createdAt < resetAt` are
      ignored, so delayed MQTT messages cannot restore deleted data. MQTT messages and the deletes
      are processed one at a time in a single queue.
3. **ESP32.**
   1. Deletes `/data`, `/summary`, the outbox and `/forecast` (hourly history and forecast
      snapshot).
   2. Clears the hourly history in RAM and cancels any running forecast.
   3. Resets the alarm.
   4. Publishes an **unavailable forecast** (`not_enough_history`) that replaces the retained one,
      then a `status`.
   5. **`/models` (the trained Random Forest models and their manifest) is never deleted.**
4. **Afterwards.** Mamdani assessment and alarms resume with the next reading. Forecasts come back
   once a sensor has 72 uninterrupted valid hours (3 days → 24 h horizon). Nothing is retrained.

## Environment (profile) change

1. `POST /api/profile` with `{ "profileId": … }`. The backend deletes the stored forecast and
   publishes `set_profile`. From then on it ignores forecasts with another `profileId` or created
   before the change.
2. The ESP32:
   1. Saves the profile (NVS).
   2. Clears the hourly history and `/forecast`, because history from another environment is never
      fed to the new models.
   3. Publishes an unavailable forecast, then a `status` with the new `profileId`.
   4. Its next forecast uses only the models of the new environment, and there is never a fallback
      to another environment's models.
3. Measurements in `/data` are kept: the water itself did not change.

## Limits (by design of the simplified protocol)

* There is no application-level ACK. If the device stays offline, the backend has already deleted
  its own data while the device has not yet received the command. The persistent MQTT session
  delivers it later.
* If the device clock is not set when the command arrives, its unavailable forecast carries
  `createdAt` 1970.
  * The backend ignores it.
  * It still replaces the retained message on the broker, so the dashboard no longer shows the old
    forecast.
