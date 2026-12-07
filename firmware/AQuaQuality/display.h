// display.h - 16x2 LCD with an I2C backpack (PCF8574, "LCD 1602 I2C") showing the device state.
//
// Main screen (shown first, twice as long, and at once on an alarm or a predicted problem):
//     QUALITY:92% GOOD
//     WARNING IN 3D          <- by priority: ALARM TURB HIGH > TDS HIGH NOW > WARNING IN 3D
//                               > OK FOR NEXT 24H > NO FORECAST YET / FORECAST PENDING
// Then, every LCD_PAGE_MS (LCD_ROTATE_PAGES 0 keeps only the main screen):
//     values             "PH 7.12 T 25.0°C" / "TDS 380 NTU 4.1"
//     worst problem      "TURB HIGH"        / "765.0 > 25.0"   (only when there is one)
//     predicted values   "IN 24H: PH 7.2"   / "T 25.3 TDS 395" (only when a forecast is available)
// Wiring and settings: config.h (LCD_*), docs/hardware.md.
#pragma once
#include "data_types.h"
#include "forecast.h"

namespace display {

void begin();                             // finds the LCD on the I2C bus and shows a start screen
void showReading(const Reading& r);       // remembers the latest reading and redraws the current page
void showForecast(const Forecast& f);     // remembers a summary of the latest forecast (hourly)
void loop();                              // turns the pages; call it often (cheap when nothing changes)

}  // namespace display
