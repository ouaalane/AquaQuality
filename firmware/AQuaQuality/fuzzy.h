// fuzzy.h - Mamdani fuzzy logic that turns 4 measurements into a quality index (0..100).
//
// The three steps:
//   1. Fuzzification:   how much each value is "low", "middle" and "high" (0..1).
//   2. Rule evaluation: 81 rules (3 terms ^ 4 inputs), AND = min, aggregation = max.
//   3. Defuzzification: centroid of the output sets "bad" .. "excellent" on 0..100.
//
// The rule outputs are built from the grades in the profile (see ruleOutput in fuzzy.cpp),
// so we never have to write 81 rules by hand.
#pragma once
#include "profiles.h"

// Membership (0..1) of `value` in the low / middle / high term of an input.
float membershipLow(const FuzzyInput& in, float value);
float membershipMiddle(const FuzzyInput& in, float value);
float membershipHigh(const FuzzyInput& in, float value);

// Returns the quality index 0..100, or NAN if any value is missing.
float fuzzyQualityIndex(const Profile& profile, const float values[PARAMETER_COUNT]);
