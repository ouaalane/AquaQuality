// settings.cpp - see settings.h. Uses the ESP32 "Preferences" library.
#include "settings.h"
#include <Preferences.h>

namespace settings {

int loadProfileIndex() {
  Preferences prefs;
  prefs.begin("aqua", true);  // read-only
  int index = prefs.getInt("profile", 0);
  prefs.end();
  return index;
}

void saveProfileIndex(int index) {
  Preferences prefs;
  prefs.begin("aqua", false);
  prefs.putInt("profile", index);
  prefs.end();
}

}  // namespace settings
