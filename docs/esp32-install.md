# Installing the firmware on the ESP32 Dev Kit (step by step)

This guide takes you from an empty ESP32 Dev Kit V1 to a device that sends data to the dashboard.
Do the steps in order. Expected time: about 1 hour.

What you need:

* ESP32 Dev Kit V1 + a **data** USB cable (some cables only charge).
* microSD card (≤ 32 GB) + the SD card module, the sensors and their boards (see `docs/hardware.md`).
* A Windows PC with this project folder (`iot-project`).
* The VPS address and the device password (given after the server deployment, see step 5).

---

## 1. Install the Arduino IDE

1. Download **Arduino IDE 2.x** from https://www.arduino.cc/en/software and install it.
2. Start it once, then close it.

## 2. Install the ESP32 board package

1. Arduino IDE → **File → Preferences** → *Additional boards manager URLs*, paste:
   ```
   https://espressif.github.io/arduino-esp32/package_esp32_index.json
   ```
   then **OK**.
2. **Tools → Board → Boards Manager…**, search **esp32**, install **"esp32 by Espressif Systems"**,
   version **4.0.0** (the version the project was compiled with).

## 3. Install the 4 libraries

**Sketch → Include Library → Manage Libraries…**, search and install exactly:

| Search for | Library (author) | Version |
|---|---|---|
| `ArduinoJson` | ArduinoJson (Benoit Blanchon) | **7.2.1** |
| `MQTT` | MQTT (**Joel Gaehwiler**, "256dpi") | **2.5.2** |
| `OneWire` | OneWire (Paul Stoffregen) | **2.3.8** |
| `LiquidCrystal I2C` | LiquidCrystal I2C (**Frank de Brabander**) | **1.1.2** |

Be careful with `MQTT`: there are many MQTT libraries; choose the one by **Joel Gaehwiler**.
`LiquidCrystal I2C` (for the LCD 1602 display) prints a warning that it "claims to run on avr": it works
on the ESP32, the warning can be ignored.
The other includes (`WiFi`, `SD`, `SPI`, `Preferences`, `WiFiClientSecure`) come with the ESP32 package.

## 4. Open the project

1. **File → Open…** → `iot-project\firmware\AQuaQuality\AQuaQuality.ino`.
   The IDE opens all the `.cpp` / `.h` files of the folder in tabs. Do not move or rename files:
   the folder name must stay `AQuaQuality`.

## 5. Create `secrets.h` (Wi-Fi + server)

1. **Already done for the deployed VPS:** `firmware\AQuaQuality\secrets.h` exists with the server
   name (`51-170-132-19.sslip.io`), the device password and the certificate. Only replace the two
   Wi-Fi lines and skip to step 6. (On another server: copy `secrets.example.h` to `secrets.h`.)
2. Edit `secrets.h`:

   ```cpp
   #define WIFI_SSID      "name of your Wi-Fi"        // 2.4 GHz only: the ESP32 has no 5 GHz
   #define WIFI_PASSWORD  "your Wi-Fi password"

   #define MQTT_HOST      "<VPS-NAME>"                // e.g. 203-0-113-7.sslip.io (NOT the bare IP)
   #define MQTT_PORT      8883
   #define MQTT_USERNAME  "aqua-device-aqua-01"
   #define MQTT_PASSWORD  "<device password>"         // from the server deployment
   ```

3. Replace the certificate block with the **root certificate of the server's Let's Encrypt chain**.
   The generated `secrets.h` already contains it (it is read from the deployed server). To do it by
   hand: usually **ISRG Root X1**, https://letsencrypt.org/certs/isrgrootx1.pem; copy everything
   from `-----BEGIN CERTIFICATE-----` to `-----END CERTIFICATE-----` and paste it between `R"PEM(`
   and `)PEM"`.

`secrets.h` is git-ignored: never send it to anyone or commit it.

## 6. Check `config.h`

Open the `config.h` tab:

* `DEVICE_ID` must be `"aqua-01"` (the server knows this id).
* `SIMULATE_SENSORS`: put **1** for a first test **without sensors** (fake values), **0** with
  the real sensors.
* The pins (`PIN_...`) must match your wiring (`docs/hardware.md`). Analog sensors must be on
  GPIO 32–39.

## 7. Prepare the SD card

1. Format the card as **FAT32** (Windows: right-click → Format → FAT32).
2. Copy the folder `iot-project\models\sd_card\models` to the **root** of the card, so the card has:
   ```
   /models/manifest.bin
   /models/natural_freshwater/ph.bin, temperature.bin, tds.bin, turbidity.bin, water_level.bin
   /models/aquarium/...        (5 files)
   /models/aquaculture/...     (5 files)
   /models/swimming_pool/...   (5 files)
   ```
   (20 `.bin` files + `manifest.bin`, 745 KB.) Do not rename anything.
3. Put the card in the SD module **with the ESP32 unplugged**.

Six-pin **SPI microSD module** with onboard regulator (the current project module):

| Module pin | ESP32 |
|---|---|
| GND | GND |
| VCC | 5V / VIN |
| SCK | GPIO 18 |
| MISO | GPIO 19 |
| MOSI | GPIO 23 |
| CS | GPIO 5 |

Sensors and outputs (`config.h`): TDS → GPIO 34, turbidity → GPIO 35 (through the divider), water
level strip → GPIO 33, DS18B20 → GPIO 16, LED → GPIO 26, passive buzzer → GPIO 25, pH → GPIO 32.

pH divider: PO/AO → R1 → GPIO 32, with R2 from GPIO 32 to common GND. R1 and R2 must
have the same resistance (the current pair is nominally 1 kΩ each; two 10 kΩ also give 2:1).
`PH_DIVIDER_RATIO=2.0` restores the estimated amplifier output voltage before applying
`PH_SLOPE` and `PH_OFFSET`. Those calibration coefficients still require known pH buffers.

## 8. Board settings

**Tools** menu:

| Setting | Value |
|---|---|
| Board | **ESP32 Dev Module** |
| Partition Scheme | **Minimal SPIFFS (1.9MB APP with OTA/190KB SPIFFS)** ← required, the program is 1.19 MB |
| Upload Speed | 921600 (use 115200 if the upload fails) |
| Port | the COM port that appears when you plug in the ESP32 |

No COM port? Install the USB driver of your board: **CP210x** (Silicon Labs) or **CH340** (WCH),
written on the small chip next to the USB connector. Then re-plug the cable.

## 9. Compile and upload

1. Click **✓ Verify**. It must end with "Sketch uses 1189xxx bytes (60%)".
   * `secrets.h: No such file` → step 5 not done.
   * `MQTT.h: No such file` → wrong MQTT library (step 3).
   * "Sketch too big" → wrong partition scheme (step 8).
2. Click **→ Upload**. If it stays on `Connecting.....`, **hold the BOOT button** of the ESP32
   until the upload starts.
   * The SPI module uses CS=5, SCK=18, MISO=19 and MOSI=23; check that its wires match these
     settings and are not connected to the BOOT pin.

## 10. Check the serial monitor

**Tools → Serial Monitor**, speed **115200 baud**. Press the **EN** (reset) button. You should see:

```
AQua Quality 2.0.0 (aqua-01)
[storage] SD card mounted, 0.1 % used, history 0 h
[connection] connecting to MQTT...
[connection] MQTT connected
[reading] quality=84.2 severity=normal alarm=0        <- every minute
```

| Message | Meaning / fix |
|---|---|
| `[storage] no SD card` | card not FAT32, bad wiring, or card inserted while powered |
| `[models] manifest.bin missing or invalid` | `/models` folder not at the root of the card (step 7) |
| `MQTT connection failed (error -...)` | wrong `MQTT_HOST` / password / certificate, or Wi-Fi is 5 GHz |
| `clock not set yet (waiting for NTP)` | normal for a few seconds after Wi-Fi connects |

## 11. Check the dashboard

For the buzzer/LCD check after uploading, keep Serial Monitor at **115200 baud** and press **EN**:

* The buzzer on GPIO 25 plays a short **1000 Hz then 1500 Hz** startup test. The critical alarm
  repeats three 1500 Hz beeps and one longer 1000 Hz beep. `[buzzer]` reports PWM initialization,
  tone changes and failures. `BUZZER_PASSIVE=1` is for a passive buzzer; set it to `0` for an active
  module. `BUZZER_STARTUP_TEST=0` disables only the startup sound.
* `[lcd]` lists I2C addresses and the two rows sent to the screen. The firmware prefers 0x27/0x3F,
  otherwise selects a single PCF8574/PCF8574A candidate. Set `LCD_I2C_ADDRESS` explicitly if needed.
  A missing display is retried every 10 seconds. An I2C ACK confirms the backpack answers;
  it cannot confirm visible characters. If it answers but the screen is blank, slowly adjust
  the backpack contrast screw. Check SDA=21, SCL=22, common ground and power as described in
  [hardware.md](hardware.md), including the level shifting for a 5 V backpack.
* Every reading prints converted sensor values, units, sensor status and `SIMULATED`/`hardware`,
  followed by the assessment and crossed limits. Raw ADC voltages remain available for calibration.
* `[time]` reports clock synchronization. Before synchronization, the LCD and alarm work but dated
  storage, telemetry and history are skipped. `[storage]` distinguishes a missing SD card, file-open
  failure and write failure. `[mqtt]` distinguishes client acceptance from broker acknowledgement;
  failed telemetry publishes report whether the SD outbox accepted the reading.
* `[status]` reports uptime, free heap, profile, clock, SD usage, pending outbox, RSSI and alarm state.

Open `https://<VPS-NAME>/` in a browser. Within 1–2 minutes the live tiles show your values
and the device is "online".

Forecasts appear after **72 hours** of uninterrupted readings (3 days → 24 h forecast, 7 days →
72 h, 14 days → 168 h). Every hour the serial monitor prints a line like:
`[forecast] available, horizon 24 h, 850 ms, 3120 B JSON, heap free ... min ... largest ...`
→ write these numbers down: they are the real memory and speed measurements of the project.

## 12. Choose the environment

On the dashboard, choose the environment of the water (Natural freshwater, Aquarium, Aquaculture,
Swimming pool). The ESP32 then uses the 5 models of that environment. Changing the environment
(or pressing *Water replaced*) restarts the 72-hour history.

## 13. Calibrate the sensors (before trusting the values)

The numbers in `config.h` are examples. Measure and replace them, then upload again:

| Sensor | How | `config.h` |
|---|---|---|
| pH | dip in pH 7 then pH 4 buffer, note the voltages, compute slope and offset | `PH_SLOPE`, `PH_OFFSET` |
| TDS | dip in a known solution (e.g. 342 ppm), adjust the factor until it reads the right value | `TDS_K_FACTOR` |
| Turbidity | clear water (~0 NTU) and a reference sample | `TURBIDITY_A/B/C` |
| Water level | serial `rawMv` with the strip dry, then at 3 cm depth: `MV_PER_CM = (wet - dry) / 3` | `WATER_LEVEL_DRY_MV`, `WATER_LEVEL_MV_PER_CM` |
| Temperature | nothing (DS18B20 is factory calibrated); check against a thermometer | - |
