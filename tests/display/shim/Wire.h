#pragma once
#include <stdint.h>
struct DisplayTestWire {
  uint8_t address = 0;
  bool begin(int = -1, int = -1) { return true; }
  void setClock(uint32_t) {}
  void setTimeOut(uint16_t) {}
  void beginTransmission(uint8_t value) { address = value; }
  int endTransmission() { return address == 0x27 ? 0 : 2; }
};
inline DisplayTestWire Wire;
