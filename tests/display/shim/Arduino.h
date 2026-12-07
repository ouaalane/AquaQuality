#pragma once
#include "../../host/shim/Arduino.h"
#include <stdio.h>
#include <string.h>
inline uint32_t displayTestMs = 0;
inline uint32_t millis() { return displayTestMs; }
struct DisplayTestSerial {
  template <typename... Args> int printf(const char*, Args...) { return 0; }
  void println(const char*) {}
};
inline DisplayTestSerial Serial;
