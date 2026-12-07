// profiles.cpp - the profile data. Values are proposed defaults, not official limits.
#include "profiles.h"
#include <string.h>

static const Profile PROFILES[PROFILE_COUNT] = {
    {"normal_water", "Natural Freshwater",
     {
         //  p1     p2     p3      p4     low       middle    high
         {6.0f, 6.8f, 8.2f, 9.0f, BAD, GOOD, BAD},                // pH
         {2.0f, 6.0f, 25.0f, 30.0f, MARGINAL, GOOD, MARGINAL},    // temperature (°C)
         {300.0f, 600.0f, 900.0f, 1200.0f, GOOD, MARGINAL, BAD},  // TDS (ppm)
         {2.0f, 5.0f, 15.0f, 25.0f, GOOD, MARGINAL, BAD},         // turbidity (NTU)
     },
     {
         // warnLow  warnHigh  critLow  critHigh
         {6.5f, 8.5f, 6.0f, 9.0f},     // pH
         {2.0f, 25.0f, NAN, 35.0f},    // temperature
         {NAN, 600.0f, NAN, 1000.0f},  // TDS
         {NAN, 5.0f, NAN, 25.0f},      // turbidity
     }},

    {"aquarium", "Aquarium",
     {
         {6.0f, 6.5f, 7.8f, 8.3f, BAD, GOOD, BAD},
         {21.0f, 24.0f, 28.0f, 31.0f, BAD, GOOD, BAD},
         {50.0f, 100.0f, 400.0f, 600.0f, MARGINAL, GOOD, BAD},
         {3.0f, 10.0f, 15.0f, 25.0f, GOOD, MARGINAL, BAD},
     },
     {
         {6.5f, 7.8f, 6.0f, 8.3f},
         {24.0f, 28.0f, 21.0f, 31.0f},
         {100.0f, 400.0f, NAN, 600.0f},
         {NAN, 10.0f, NAN, 25.0f},
     }},

    {"aquaculture", "Aquaculture",
     {
         {6.0f, 6.5f, 8.5f, 9.0f, BAD, GOOD, BAD},
         {15.0f, 20.0f, 30.0f, 34.0f, MARGINAL, GOOD, BAD},
         {30.0f, 60.0f, 800.0f, 1000.0f, MARGINAL, GOOD, BAD},
         {20.0f, 50.0f, 60.0f, 100.0f, GOOD, MARGINAL, BAD},
     },
     {
         {6.5f, 8.5f, 6.0f, 9.0f},
         {20.0f, 30.0f, 15.0f, 34.0f},
         {60.0f, 800.0f, NAN, 1000.0f},
         {NAN, 50.0f, NAN, 100.0f},
     }},

    {"swimming_pool", "Swimming Pool",
     {
         {7.0f, 7.2f, 7.8f, 8.0f, BAD, GOOD, BAD},
         {20.0f, 24.0f, 30.0f, 35.0f, MARGINAL, GOOD, BAD},
         {1000.0f, 1500.0f, 2000.0f, 3000.0f, GOOD, MARGINAL, BAD},
         {0.5f, 1.5f, 2.0f, 3.0f, GOOD, MARGINAL, BAD},
     },
     {
         {7.2f, 7.8f, 7.0f, 8.0f},
         {20.0f, 30.0f, NAN, 35.0f},
         {NAN, 1500.0f, NAN, 3000.0f},
         {NAN, 0.5f, NAN, 3.0f},
     }},
};

const Profile& profileAt(int index) {
  if (index < 0 || index >= PROFILE_COUNT) index = 0;
  return PROFILES[index];
}

int findProfileIndex(const char* id) {
  for (int i = 0; i < PROFILE_COUNT; i++) {
    if (strcmp(PROFILES[i].id, id) == 0) return i;
  }
  return -1;
}
