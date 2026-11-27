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

#define FIRMWARE_VERSION "2.0.0"
#define DEVICE_ID        "aqua-01"   // must match DEVICE_IDS in the backend .env

// Set to 1 to generate fake sensor values (to test without hardware).
#define SIMULATE_SENSORS 0

// ---- Pins (ESP32 Dev Kit V1) --------------------------------------------------
#define PIN_PH          36   // pH amplifier board output
#define PIN_TDS         39   // TDS board output
#define PIN_TURBIDITY   34   // turbidity board ANALOG output (through the divider)
#define PIN_WATER_LEVEL 35   // water level strip "S" pin
#define PIN_TEMPERATURE  4   // DS18B20 data pin (4.7 kOhm pull-up to 3.3 V)
#define PIN_LED         26   // alarm LED (with a 220-330 Ohm resistor)
#define PIN_BUZZER      25   // active buzzer module
#define PIN_SD_CS        5   // SD card module (SPI)
#define PIN_SD_SCK      18
#define PIN_SD_MISO     19
#define PIN_SD_MOSI     23

// ---- Sensor calibration (REPLACE with your own measurements) -----------------
// pH:        pH = PH_SLOPE * volts + PH_OFFSET   (two-point calibration with pH 4 and pH 7 buffers)
#define PH_SLOPE   -5.70f
#define PH_OFFSET  21.34f
// TDS:       DFRobot formula, multiplied by TDS_K_FACTOR (calibrate with a reference solution)
#define TDS_K_FACTOR 1.0f
// Turbidity: NTU = A*V^2 + B*V + C   (V = sensor voltage before the divider)
#define TURBIDITY_A -1120.4f
#define TURBIDITY_B  5742.3f
#define TURBIDITY_C -4352.9f
#define TURBIDITY_DIVIDER_RATIO 1.5f  // sensor volts = pin volts * ratio (10k/20k divider)
// Water level: a reading below this voltage means the level is LOW.
#define WATER_LEVEL_LOW_MV 800

// A pin voltage at or above this value means the ADC is saturated (reading unusable).
#define ADC_MAX_MV 3100

// ---- Timing -----------------------------------------------------------------------
#define READING_INTERVAL_MS   60000UL   // one measurement per minute
#define STATUS_INTERVAL_MS    60000UL   // status message every minute
#define STORAGE_CHECK_MS     600000UL   // check SD usage every 10 minutes
#define ALARM_OFF_AFTER_NORMAL_READINGS 3  // alarm turns off after 3 normal readings in a row

// ---- SD card storage ----------------------------------------------------------------
#define SD_COMPACT_ABOVE_PERCENT 90     // start compaction when the card is 90 % full
#define SD_KEEP_RAW_DAYS         14     // never compact the newest 14 days of minute data

// ---- Forecasting ----------------------------------------------------------------------
#define FORECAST_MIN_HISTORY_HOURS 24   // no forecast before 1 day of history
#define BUCKET_MIN_READINGS        10   // a 15-minute average needs at least 10 good readings

// ---- Time (NTP) -----------------------------------------------------------------------
#define NTP_SERVER "pool.ntp.org"
