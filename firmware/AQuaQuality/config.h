// =============================================================================
//  config.h - every hardware and behaviour setting of the device, in one place.
// =============================================================================
//  SAFETY (ESP32 facts):
//   * GPIO pins accept 3.3 V maximum. Never connect a 5 V sensor output directly.
//   * Analog sensors must use ADC1 pins (GPIO 32-39): ADC2 stops working with Wi-Fi.
//   * The pH probe needs its amplifier board; never wire the bare probe to a pin.
//   * The turbidity board can output ~4.5 V: put a voltage divider before the ESP32.
//
//  The calibration numbers below are EXAMPLES. Measure your own sensors with
//  known solutions and replace them, otherwise the readings are not accurate.
// =============================================================================
#pragma once

#define FIRMWARE_VERSION "2.1.0"
#define DEVICE_ID        "aqua-01"   // must match DEVICE_IDS in the backend .env

// Sensors: real or simulated. Keep ONE of the two lines below active.

//   0 = read the real sensors (normal use)
//   1 = generate fake sensor values, to test ESP32 -> server -> dashboard without any sensor

//       wired (every message is marked "simulated": true)
#define SIMULATE_SENSORS 0      // real sensors
// #define SIMULATE_SENSORS 1   // <- simulation of ALL sensors: uncomment this line, comment the one above

// pH only: 0 = connected pH probe, 1 = simulated pH for bench testing.
#define SIMULATE_PH      0
// Temperature only: 0 = connected DS18B20, 1 = simulated temperature for bench testing.
#define SIMULATE_TEMPERATURE 0

// ---- Pins (ESP32 Dev Kit V1) --------------------------------------------------
// Wiring of the project board (2026-11-28). Analog sensors are on ADC1 pins (32-39).
#define PIN_PH          32   // pH amplifier PO/AO output (confirmed free ADC1 pin)
#define PIN_TDS         34   // TDS board output (confirmed wiring)
#define PIN_TURBIDITY   35   // turbidity board ANALOG output (through the divider)
#define PIN_WATER_LEVEL 33   // water level strip "S" pin
#define PIN_TEMPERATURE 16  // DS18B20 data pin (4.7 kOhm pull-up to 3.3 V)
#define PIN_LED         26   // alarm LED (with a 220-330 Ohm resistor)
#define PIN_BUZZER      25   // passive buzzer module
// Buzzer type: 0 = ACTIVE buzzer (beeps by itself when powered: on/off only)
//              1 = PASSIVE buzzer (needs a tone: the danger sound then has two pitches)
#define BUZZER_PASSIVE   1
#define BUZZER_STARTUP_TEST 1  // brief sound at boot to check the buzzer independently of sensors
// Six-pin SPI microSD module with onboard regulator: VCC -> 5V/VIN, GND -> GND.
#define PIN_SD_SCK      18
#define PIN_SD_MISO     19
#define PIN_SD_MOSI     23
#define PIN_SD_CS        5

// ---- LCD 1602 with I2C backpack (PCF8574) -------------------------------------------
// Shows the latest values, the verdict and the worst problem (display.cpp).
// Wiring: GND -> GND, VCC -> 5V (VIN), SDA -> GPIO 21, SCL -> GPIO 22.
// CAUTION: the backpack pulls SDA/SCL up to its own VCC. Powered at 5 V, put an I2C level shifter
// (e.g. BSS138 module) between the LCD and the ESP32, or remove the backpack's two pull-up
// resistors, so the ESP32 pins never see 5 V (docs/hardware.md).
#define LCD_ENABLED      1      // 0 = no display connected
#define PIN_LCD_SDA     21      // ESP32 default I2C pins
#define PIN_LCD_SCL     22
#define LCD_I2C_ADDRESS  0      // 0 = scan PCF8574/PCF8574A addresses; or set e.g. 0x27
#define LCD_RETRY_MS 10000UL    // check connection / retry a missing display every 10 seconds
#define LCD_PAGE_MS   4000UL    // each detail page stays 4 s (the main screen 8 s)
#define LCD_ROTATE_PAGES 1      // 0 = show only the main screen ("QUALITY:92% GOOD" / "WARNING IN 3D")

// ---- Sensor calibration (REPLACE with your own measurements) -----------------
// pH: pH = PH_SLOPE * board output volts + PH_OFFSET (calibrate with pH 4 and pH 7 buffers).
// PO -> R1 -> GPIO 32, GPIO 32 -> R2 -> GND, with R1=R2: ADC sees half the board output.
// Current pair: matching nominal 1k resistors; a matching 10k pair also gives this ratio.
#define PH_DIVIDER_RATIO 2.0f
#define PH_SLOPE   -5.70f
// One-point calibration (2026-12-08): probe in tap water (taken as pH 7.0) gave 3.308 V board output.
// shortcut: tap water is only ~pH 7 +/- 0.5; redo with pH 4 and pH 7 buffers when available.
#define PH_OFFSET  25.86f
// TDS:       DFRobot formula, multiplied by TDS_K_FACTOR (calibrate with a reference solution)
#define TDS_K_FACTOR 1.0f
// Turbidity: NTU = A*V^2 + B*V + C   (V = sensor voltage before the divider)
#define TURBIDITY_A -1120.4f
#define TURBIDITY_B  5742.3f
#define TURBIDITY_C -4352.9f
// sensor volts = pin volts * ratio. The 10k/20k divider is 1.5 nominal, but clear tap water gave
// 2265 mV on the pin (2026-12-08), so the ratio is calibrated to map that to 4.2 V = 0 NTU.
#define TURBIDITY_DIVIDER_RATIO 1.86f
// The curve reaches 0 NTU at this sensor voltage: at or above it the water is clear (0 NTU).
#define TURBIDITY_CLEAR_V 4.2f
// Water level: a reading below this voltage means the level is LOW.
#define WATER_LEVEL_LOW_MV 800
// Water level in cm (forecast models): cm = (rawMv - DRY_MV) / MV_PER_CM.
// Calibrate: read rawMv with the strip dry, then at a known depth (e.g. 3 cm).
#define WATER_LEVEL_DRY_MV 0
#define WATER_LEVEL_MV_PER_CM 450.0f
// The "low" line in cm, used to warn when the FORECAST goes below it.
#define WATER_LEVEL_LOW_CM ((WATER_LEVEL_LOW_MV - WATER_LEVEL_DRY_MV) / WATER_LEVEL_MV_PER_CM)

// A pin voltage at or above this value means the ADC is saturated (reading unusable).
#define ADC_MAX_MV 3100

// ---- Timing -----------------------------------------------------------------------
// One measurement every 10 seconds (good for tests and demos). For long runs use 60000UL
// (one per minute): smaller files on the SD card and less data on the server.
#define READING_INTERVAL_MS   10000UL   // one measurement every 10 seconds
// #define READING_INTERVAL_MS 60000UL
// An hour counts for the forecast when at least 2/3 of its readings are good (240 at 10 s, 40 at 1 min).
#define HOUR_MIN_READINGS ((int)(40UL * 60000UL / READING_INTERVAL_MS))
#define STATUS_INTERVAL_MS    60000UL   // status message every minute
#define STORAGE_CHECK_MS     600000UL   // check SD usage every 10 minutes
// The LED + buzzer alarm turns on only for a CRITICAL reading (never for a warning or a fault)
// and turns off after 3 readings in a row that are not critical.
#define ALARM_OFF_AFTER_CALM_READINGS 3

// ---- SD card storage ----------------------------------------------------------------
#define SD_COMPACT_ABOVE_PERCENT 90     // start compaction when the card is 90 % full
#define SD_KEEP_RAW_DAYS         14     // never compact the newest 14 days of minute data

// ---- Forecasting (Random Forest models on the SD card, see docs/forecasting.md) ---------
// Fixed by the trained models (do not change here): hourly means, 72 h input window,
// an hour needs 40 good readings (hourly_history.h), horizon 3 d -> 24 h, 7 d -> 72 h, 14 d -> 168 h.
// A forecast is computed on each completed hour, one sensor model per loop() pass.
// Extra attempts use the SAME real hourly history; 0 disables the extra timer.
#define FORECAST_INTERVAL_MS 120000UL  // fast check: attempt every 2 minutes
//
// TEST MODE (to see the forecasting work without waiting 3 days). When not 0:
//   * the forecast also runs every FORECAST_TEST_INTERVAL_MS,
//   * a separate RAM history is filled with 72 SIMULATED hours (the models need 3 days), so a
//     forecast appears at once; these are labelled demo forecasts, not predictions of your water,
//   * real sensor readings and real hourly history continue to be saved normally on SD.
// Set it back to 0 for normal use (hourly forecast from the real history only), then reflash.
#define FORECAST_TEST_INTERVAL_MS 120000UL  // DEMO forecasts every 2 min; sensor readings stay real
// #define FORECAST_TEST_INTERVAL_MS 0UL     // real-history forecasts only

// ---- Time (NTP) -----------------------------------------------------------------------
#define NTP_SERVER  "pool.ntp.org"     // three NTP servers are tried
#define NTP_SERVER2 "time.google.com"
#define NTP_SERVER3 "time.cloudflare.com"
// If NTP is blocked (e.g. by a campus firewall), the time is read from the "Date:" header of a
// plain HTTP answer of our own server (port 80 is usually allowed).
#define TIME_HTTP_HOST "51.170.132.19"
