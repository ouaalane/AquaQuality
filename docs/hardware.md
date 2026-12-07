# Hardware configuration checklist

Status: the component **families** below are confirmed from the owner's photographs. Exact
variants, pin labels, voltages, ranges and conversion coefficients are **not** confirmed. Every
physical setting lives in [`firmware/AQuaQuality/config.h`](../firmware/AQuaQuality/config.h);
values marked `[PROPOSED]` there are unverified defaults. This is a configuration checklist, not
a wiring/power engineering deliverable.

## Verified constraints (do these first — they prevent damage)

| Constraint | Why |
|---|---|
| ESP32 GPIOs accept **≤ 3.3 V**. Never feed 5 V module outputs directly to a pin. | Classic ESP32 is not 5 V tolerant. |
| Analog sensors on **ADC1** pins only (GPIO 32–39). | ADC2 cannot be used while Wi-Fi is active (Espressif ADC docs). |
| GPIO 34–39 are input-only, no internal pull-ups/downs. | Use external resistors where needed. |
| **Never connect the bare pH electrode (BNC) to the ESP32.** A high-impedance pH conditioning module is required. | The glass electrode has very high source impedance and can produce negative voltages. The photographed inventory contains **no** pH interface board. |
| Turbidity interface boards of the SEN0189 type can output up to ~4.5 V. Add a divider (e.g. 10 kΩ/20 kΩ → ×1.5) **before** connecting, and set `dividerRatio`. | Over-voltage on the ADC pin. |
| Use the turbidity board's **analog** output, not its comparator (D0) output. | The firmware measures continuously. |
| Do not power modules from a GPIO unless the current draw is verified to be within the GPIO limit. `PIN_LEVEL_POWER` stays `-1` by default. | GPIO current limits. |
| DS18B20: confirm wire functions (typically red = VDD, black = GND, yellow/white = DQ), external power (3.3 V), and a pull-up (typically 4.7 kΩ DQ→3.3 V). | Parasite power is not used by the firmware. |
| microSD breakout: verify pin labels and whether it has a regulator/level shifter. Do not assume it accepts 5 V or that it shifts levels. | Card and ESP32 are 3.3 V devices. |
| Keep non-waterproof boards, the water-level strip's connector end, and unsealed connectors dry. | Corrosion/short circuits. |
| LED with a current-limiting resistor (e.g. 220–330 Ω at 3.3 V). | GPIO and LED protection. |

## Proposed pin map (`config.h`)

| Function | GPIO | Notes |
|---|---|---|
| pH conditioning module output | 32 (ADC1_CH4) | PO/AO through equal series/shunt resistors (matching nominal 1k pair); `PH_DIVIDER_RATIO=2.0` |
| TDS Meter V1.0 analog out | 34 (ADC1_CH6) | |
| Turbidity board analog out (via divider) | 35 (ADC1_CH7) | |
| Water-level strip `S` | 33 (ADC1_CH5) | strip `+` to 3.3 V, `-` to GND |
| DS18B20 DQ | 16 | external pull-up |
| Buzzer (passive) | 25 | `BUZZER_PASSIVE 1`: tone patterns (danger = 3 high + 1 long low beep) |
| LED | 26 | through resistor |
| Six-pin SPI microSD module: SCK / MISO / MOSI / CS | 18 / 19 / 23 / 5 | Confirmed product has onboard regulator: VCC to 5V/VIN, GND to GND |
| LCD 1602 I2C (PCF8574 backpack): SDA / SCL | 21 / 22 | ESP32 default I2C pins; VCC 5 V (VIN), GND; address found automatically (0x27 or 0x3F) |

The exact Dev Kit V1 variant (30/38 pin) is unconfirmed: check that every listed GPIO is broken out.

## LCD 1602 I2C display

A 16×2 character LCD with a PCF8574 I2C backpack ("LCD 1602 I2C", blue backlight) shows the latest
reading on the device itself, also when the network is down. Pages change every 4 s
(`LCD_PAGE_MS`). The main screen comes first, stays twice as long, and comes back at once on an
alarm, when the water stops being normal, or when a limit crossing is predicted:

```
QUALITY:92% GOOD
WARNING IN 3D
```

The second line shows the most important thing now, by priority: `ALARM TURB HIGH` (alarm on) >
`TDS HIGH NOW` / `PH SENSOR ERR` (problem in the latest reading) > `WARNING IN 3D` /
`CRITICAL IN 47H` (predicted limit crossing) > `OK FOR NEXT 24H` > `NO FORECAST YET` /
`FORECAST PENDING`. The verdict word is GOOD, WARN, CRIT or FAULT.

Detail pages in rotation (`LCD_ROTATE_PAGES 0` keeps only the main screen):

| Page | Example | Shown |
|---|---|---|
| Values | `PH 7.12 T 25.0°C` / `TDS 380 NTU 4.1` | always |
| Problem | `TURB HIGH` / `765.0 > 25.0` | when the latest reading has a problem |
| Predicted values | `IN 24H: PH 7.2` / `T 25.3 TDS 395` | when a forecast is available |

The forecast uses the same rule as the dashboard: only validated sensors can predict a limit
crossing; the predicted-values page also shows experimental sensors. A forecast is not a guarantee.

| LCD pin | ESP32 | Note |
|---|---|---|
| GND | GND | |
| VCC | VIN (5 V) | the LCD needs 5 V for readable contrast |
| SDA | GPIO 21 | through a level shifter, see below |
| SCL | GPIO 22 | through a level shifter, see below |

**5 V on the I2C lines:** the backpack has pull-up resistors from SDA/SCL to its own VCC. Powered at
5 V, those lines idle at 5 V, above the ESP32's 3.3 V limit. Use one of:

* an I2C level shifter (e.g. a BSS138 4-channel module): LV side to 3.3 V and GPIO 21/22, HV side to
  5 V and the LCD, **or**
* remove (or cut) the two pull-up resistors on the backpack so the ESP32's 3.3 V pull-ups set the level.

Adjust the blue potentiometer on the backpack if the screen is lit but shows no characters (contrast).
The firmware finds the address by itself (0x27, or 0x3F for the PCF8574A chip); set
`LCD_I2C_ADDRESS` in `config.h` to force one, or `LCD_ENABLED 0` when no display is connected.
The serial monitor prints `[lcd] LCD 1602 found at I2C address 0x27` (or a wiring hint if none answers).

## What the owner must supply before measurements are trustworthy

For each item, edit `config.h`, rebuild, flash.

1. **pH**: model of the conditioning module, its supply voltage and output range at 3.3 V-safe
   levels. Then perform a two-point (or three-point) buffer calibration (pH 4.0/7.0/9.2) and
   enter `a` (pH per mV, usually negative) and `b`. Set `conditioningVerified = true`,
   `calibrated = true`.
2. **TDS**: confirm the board's supply and that its analog output stays ≤ 3.3 V; confirm the
   verified range (the comparable SEN0244 is rated 0–1000 ppm — **not** confirmed for this board).
   Calibrate the K factor `a` with a reference solution at known temperature. Readings above
   `verifiedMax` are reported `out_of_range` with a null value (never clipped).
3. **Turbidity**: confirm output voltage range, fit the divider, measure the actual divider ratio,
   and fit module-specific coefficients (`CONV_POLY2_VOLTS`, `a,b,c`) from reference samples. Until
   then the channel reports raw mV and `uncalibrated`.
4. **Water-level strip**: record dry and wet readings on the actual strip, choose
   `lowThresholdMv` and `hysteresisMv`. Set `immersionVerified = true` only after measuring the
   dry/wet references; the percentage is **relative probe immersion of the strip**, never a tank
   level or volume.
5. **DS18B20**: confirm wiring and pull-up; reported in °C (factory-calibrated digital sensor;
   plausibility window −5…60 °C configurable).
6. **Buzzer**: determine active vs passive and trigger polarity; set `BUZZER_MODE` and
   `BUZZER_ACTIVE_HIGH`.
7. **microSD**: confirm pin labels, supply voltage and that the card is FAT-formatted. The firmware
   measures actual capacity at runtime (`SD.totalBytes()`) and never formats a card.
8. **Profile thresholds**: review `contracts/profiles.json` for your water (see
   [profiles-and-rules.md](profiles-and-rules.md)).

## Default behaviour without configuration

With the shipped defaults only temperature can produce a physical value. pH reports
`unconfigured`, TDS/turbidity report `unconfigured` (conditioning not confirmed) and the
Mamdani inference reports `incomplete_input` → severity **fault**, shown on the dashboard (the LED and
buzzer stay off: they switch on only for a Critical reading). This is
intentional: the system never fabricates pH, ppm or NTU values.

## Known sensing limitations

* **Dry vs disconnected water-level strip**: with a pull-down on `S`, a dry strip and a
  disconnected strip both read ≈ 0 mV. The hardware cannot distinguish them; a very low reading is
  reported as `LEVEL_LOW`, not as a sensor fault.
* **TDS at 0 mV** is a legitimate reading in very pure water, so TDS has no "implausibly low"
  check; a disconnected TDS board cannot be detected from the voltage alone.
* **Turbidity** optical probes are sensitive to ambient light, bubbles and fouling; they cannot
  resolve the < 0.5–1 NTU range relevant for treated drinking or pool water
  (`SENSOR_RANGE_INSUFFICIENT` is reported for such profiles).
* ADC readings use the ESP32 eFuse calibration (`analogReadMilliVolts`, 11 dB attenuation,
  roughly 0.15–2.45 V is the most linear region per Espressif). Each reading is a trimmed mean of
  32 samples.

## Calibration needed by the forecast models

The Random Forest models (docs/forecasting.md) expect each sensor in the unit it was trained on.
A wrong calibration silently shifts every prediction, and values outside the training range are
downgraded to *experimental*.

| Sensor | Unit expected by the models | What to calibrate |
|---|---|---|
| pH | pH units | two-point calibration (pH 4 and 7 buffers) -> `PH_SLOPE`, `PH_OFFSET` |
| Temperature | °C | DS18B20 is factory calibrated; check against a reference thermometer |
| TDS | ppm = 0.5 × conductivity at 25 °C (µS/cm), the DFRobot definition | `TDS_K_FACTOR` with a reference conductivity/TDS solution |
| Turbidity | NTU (the river model was trained on FNU, accepted as equal to NTU) | fit `TURBIDITY_A/B/C` against NTU standards |
| Water level | cm: `cm = (rawMv - WATER_LEVEL_DRY_MV) / WATER_LEVEL_MV_PER_CM` | read `rawMv` with the strip dry, then at a known depth (e.g. 3 cm), and set the two constants in `config.h` |

The strip only covers about 4 cm, so on the device the water-level forecast describes changes
near the strip. The models predict level **changes** in cm, so a sensor with a larger range (e.g. an
ultrasonic JSN-SR04T giving cm) can replace the strip by changing only the conversion in `sensors.cpp`.

## Reference notes

* Shop4makers TDS Meter V1.0 listing — https://shop4makers.com/produit/capteur-tds-analogique-tds-meter-v1-0/
* DFRobot SEN0244 (comparable TDS module) — https://wiki.dfrobot.com/sen0244
* DFRobot SEN0189 (comparable turbidity module) — https://wiki.dfrobot.com/sen0189
* Espressif ESP32 ADC (ADC2 / Wi-Fi limitation) — https://docs.espressif.com/projects/esp-idf/en/v4.2/esp32/api-reference/peripherals/adc.html

Comparable-module specifications are examples, not confirmation of the pictured revisions.
