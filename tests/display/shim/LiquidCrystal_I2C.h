#pragma once
#include <string>
#include <stdint.h>
inline bool displayTestSawForecast = false;
inline bool displayTestSawDemo = false;
class LiquidCrystal_I2C {
  int row = 0;
public:
  LiquidCrystal_I2C(uint8_t, int, int) {}
  void init() {}
  void backlight() {}
  void display() {}
  void clear() {}
  void setCursor(int, int value) { row = value; }
  void print(const char* value) {
    if (row != 0) return;
    std::string text(value);
    if (text.rfind("DEMO ", 0) == 0) displayTestSawDemo = true;
    if (text.rfind("DEMO ", 0) == 0 || text.rfind("IN ", 0) == 0) displayTestSawForecast = true;
  }
};
