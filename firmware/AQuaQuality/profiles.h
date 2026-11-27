// profiles.h - the four water profiles (normal water, aquarium, aquaculture, pool).
//
// A profile tells the device what "good water" means for one use case:
//   * fuzzy sets for the fuzzy logic (see fuzzy.h)
//   * warning / critical limits for the per-parameter diagnostics (see assessment.h)
//
// Keep the numbers in profiles.cpp identical to contracts/profiles.json
// (the backend and dashboard read that file).
#pragma once
#include "data_types.h"

// How bad a fuzzy term is. Used to build the rule base automatically.
enum Grade { GOOD = 0, MARGINAL = 1, BAD = 2 };

// The three fuzzy terms of one input ("low", "middle", "high") are defined by 4 points:
//
//   1 |‾‾‾‾‾\      /‾‾‾‾‾‾‾‾‾‾\      /‾‾‾‾‾
//     | low  \    /  middle    \    / high
//   0 |_______\__/______________\__/_______
//             p1  p2           p3  p4
//
//   low    = 1 below p1, falls to 0 at p2
//   middle = rises from p1 to p2, 1 between p2 and p3, falls to 0 at p4
//   high   = starts rising at p3, 1 above p4
struct FuzzyInput {
  float p1, p2, p3, p4;
  Grade lowGrade, middleGrade, highGrade;
};

// Diagnostic limits. NAN means "this limit is not used".
struct Limits {
  float warningLow, warningHigh;
  float criticalLow, criticalHigh;
};

struct Profile {
  const char* id;
  const char* label;
  FuzzyInput fuzzy[PARAMETER_COUNT];  // order: pH, temperature, TDS, turbidity
  Limits limits[PARAMETER_COUNT];
};

const int PROFILE_COUNT = 4;

const Profile& profileAt(int index);       // index 0..3
int findProfileIndex(const char* id);      // -1 if unknown
