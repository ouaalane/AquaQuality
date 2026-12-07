// alarm.h - decides when the LED + buzzer alarm is on.
//
//   * Turns ON immediately when a reading is CRITICAL (danger).
//     WARNING and FAULT readings are only reported (serial monitor, dashboard): no LED, no buzzer.
//   * Turns OFF only after `calmReadingsNeeded` readings in a row that are not CRITICAL
//     (this avoids a blinking alarm when a value hovers around a critical limit).
#pragma once
#include "data_types.h"

class Alarm {
 public:
  explicit Alarm(int calmReadingsNeeded) : calmReadingsNeeded_(calmReadingsNeeded) {}

  // Feed the severity of the latest reading; returns true if the alarm is on.
  bool update(Severity severity) {
    if (severity == CRITICAL) {
      on_ = true;
      calmCount_ = 0;
    } else if (on_ && ++calmCount_ >= calmReadingsNeeded_) {
      on_ = false;
      calmCount_ = 0;
    }
    return on_;
  }

  bool isOn() const { return on_; }
  void reset() { on_ = false; calmCount_ = 0; }

 private:
  int calmReadingsNeeded_;
  int calmCount_ = 0;
  bool on_ = false;
};
