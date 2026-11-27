// alarm.h - decides when the LED + buzzer alarm is on.
//
//   * Turns ON immediately when a reading is not NORMAL.
//   * Turns OFF only after `normalReadingsNeeded` NORMAL readings in a row
//     (this avoids a blinking alarm when a value hovers around a limit).
#pragma once
#include "data_types.h"

class Alarm {
 public:
  explicit Alarm(int normalReadingsNeeded) : normalReadingsNeeded_(normalReadingsNeeded) {}

  // Feed the severity of the latest reading; returns true if the alarm is on.
  bool update(Severity severity) {
    if (severity != NORMAL) {
      on_ = true;
      normalCount_ = 0;
    } else if (on_ && ++normalCount_ >= normalReadingsNeeded_) {
      on_ = false;
      normalCount_ = 0;
    }
    return on_;
  }

  bool isOn() const { return on_; }
  void reset() { on_ = false; normalCount_ = 0; }

 private:
  int normalReadingsNeeded_;
  int normalCount_ = 0;
  bool on_ = false;
};
