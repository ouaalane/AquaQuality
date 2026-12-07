// buzzer_pattern.h - the sound of the alarm (the alarm is on only for CRITICAL water):
//
//   beep-beep-beep-BEEEEP ... pause ... (repeats every 1.9 s)
//
// The pattern is a list of steps (duration, pitch). buzzerPitch() says, for a given time since
// the alarm started, what the buzzer must play. Nothing waits (no delay()), so the readings,
// MQTT and the forecast keep running while the buzzer plays.
//
// Plain C++ (no Arduino code): tested on a PC.
#pragma once
#include <stdint.h>

struct BuzzerStep {
  uint16_t ms;  // duration of the step
  uint16_t hz;  // pitch for a passive buzzer, 0 = silent (an active buzzer only uses on/off)
};

static const BuzzerStep DANGER_PATTERN[] = {
    {100, 1500}, {80, 0}, {100, 1500}, {80, 0}, {100, 1500}, {80, 0},  // beep-beep-beep
    {700, 1000},                                                       // BEEEEP (lower)
    {660, 0},                                                          // pause
};

// Returns the pitch (Hz) the buzzer must play `elapsedMs` after the alarm started, 0 = silent.
inline uint16_t buzzerPitch(uint32_t elapsedMs) {
  const int count = sizeof(DANGER_PATTERN) / sizeof(BuzzerStep);
  uint32_t cycle = 0;
  for (int i = 0; i < count; i++) cycle += DANGER_PATTERN[i].ms;
  uint32_t t = elapsedMs % cycle;  // the pattern repeats
  for (int i = 0; i < count; i++) {
    if (t < DANGER_PATTERN[i].ms) return DANGER_PATTERN[i].hz;
    t -= DANGER_PATTERN[i].ms;
  }
  return 0;
}

inline bool buzzerOn(uint32_t elapsedMs) { return buzzerPitch(elapsedMs) != 0; }
