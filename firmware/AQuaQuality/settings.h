// settings.h - values that must survive a reboot, stored in the ESP32 flash (NVS).
#pragma once

namespace settings {

int loadProfileIndex();            // 0 (normal water) the first time
void saveProfileIndex(int index);

}  // namespace settings
