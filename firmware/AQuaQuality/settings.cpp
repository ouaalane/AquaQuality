// settings.cpp - see settings.h. Uses the ESP32 "Preferences" library.
#include "settings.h"
#include <Preferences.h>
#include "profiles.h"  // PROFILE_COUNT

namespace settings {

int loadProfileIndex() {
  Preferences prefs;
  prefs.begin("aqua", true);  // read-only
  int index = prefs.getInt("profile", 0);
  prefs.end();
  return (index >= 0 && index < PROFILE_COUNT) ? index : 0;  // corrupted value -> first profile
}

void saveProfileIndex(int index) {
  Preferences prefs;
  prefs.begin("aqua", false);
  prefs.putInt("profile", index);
  prefs.end();
}

}  // namespace settings
