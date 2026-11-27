// fuzzy.cpp - implementation of the Mamdani fuzzy inference (see fuzzy.h).
#include "fuzzy.h"

// ---- Output sets -------------------------------------------------------------------
// Five trapezoids {a, b, c, d} on the quality axis 0..100:
// 0 before a, rising to 1 at b, 1 until c, falling to 0 at d.
enum Output { OUT_BAD, OUT_POOR, OUT_FAIR, OUT_GOOD, OUT_EXCELLENT, OUTPUT_COUNT };

struct Trapezoid {
  float a, b, c, d;
};

static const Trapezoid OUTPUT_SETS[OUTPUT_COUNT] = {
    {0, 0, 10, 25},     // bad
    {15, 30, 30, 45},   // poor
    {35, 50, 50, 65},   // fair
    {55, 70, 70, 85},   // good
    {75, 90, 100, 100}, // excellent
};

static float trapezoid(const Trapezoid& t, float x) {
  if (x < t.a || x > t.d) return 0;
  if (x >= t.b && x <= t.c) return 1;
  if (x < t.b) return (x - t.a) / (t.b - t.a);  // rising edge
  return (t.d - x) / (t.d - t.c);               // falling edge
}

// ---- Step 1: fuzzification (input membership functions) -----------------------------

float membershipLow(const FuzzyInput& in, float x) {
  if (x <= in.p1) return 1;
  if (x >= in.p2) return 0;
  return (in.p2 - x) / (in.p2 - in.p1);
}

float membershipHigh(const FuzzyInput& in, float x) {
  if (x >= in.p4) return 1;
  if (x <= in.p3) return 0;
  return (x - in.p3) / (in.p4 - in.p3);
}

float membershipMiddle(const FuzzyInput& in, float x) {
  // Low + middle + high always add up to 1, so "middle" is what is left.
  return 1 - membershipLow(in, x) - membershipHigh(in, x);
}

// ---- Step 2: rules ------------------------------------------------------------------

// The output of a rule depends on how many of its 4 terms are BAD or MARGINAL.
// Example: "pH optimal AND temp cold AND tds high AND turbidity clear"
//          -> 1 BAD (tds high), 1 MARGINAL (cold) -> output "bad".
static Output ruleOutput(int badCount, int marginalCount) {
  if (badCount >= 2) return OUT_BAD;
  if (badCount == 1) return marginalCount >= 1 ? OUT_BAD : OUT_POOR;
  if (marginalCount >= 3) return OUT_POOR;
  if (marginalCount == 2) return OUT_FAIR;
  if (marginalCount == 1) return OUT_GOOD;
  return OUT_EXCELLENT;
}

static float minOf4(float a, float b, float c, float d) {
  return fminf(fminf(a, b), fminf(c, d));
}

// ---- Step 3: defuzzification (centroid) ----------------------------------------------

static float centroid(const float outputStrength[OUTPUT_COUNT]) {
  float weightedSum = 0, totalWeight = 0;
  for (int x = 0; x <= 100; x++) {
    // Membership of x in the aggregated (clipped) output shape.
    float mu = 0;
    for (int o = 0; o < OUTPUT_COUNT; o++) {
      mu = fmaxf(mu, fminf(outputStrength[o], trapezoid(OUTPUT_SETS[o], x)));
    }
    weightedSum += mu * x;
    totalWeight += mu;
  }
  return totalWeight > 0 ? weightedSum / totalWeight : NAN;
}

// ---- Full inference -------------------------------------------------------------------

float fuzzyQualityIndex(const Profile& profile, const float values[PARAMETER_COUNT]) {
  for (int p = 0; p < PARAMETER_COUNT; p++) {
    if (isnan(values[p])) return NAN;  // we need all four inputs
  }

  // Step 1: membership[parameter][term] and grade[parameter][term] (term 0=low,1=middle,2=high)
  float membership[PARAMETER_COUNT][3];
  Grade grade[PARAMETER_COUNT][3];
  for (int p = 0; p < PARAMETER_COUNT; p++) {
    const FuzzyInput& in = profile.fuzzy[p];
    membership[p][0] = membershipLow(in, values[p]);
    membership[p][1] = membershipMiddle(in, values[p]);
    membership[p][2] = membershipHigh(in, values[p]);
    grade[p][0] = in.lowGrade;
    grade[p][1] = in.middleGrade;
    grade[p][2] = in.highGrade;
  }

  // Step 2: evaluate all 3x3x3x3 = 81 rules.
  float outputStrength[OUTPUT_COUNT] = {0, 0, 0, 0, 0};
  for (int ph = 0; ph < 3; ph++)
    for (int temp = 0; temp < 3; temp++)
      for (int tds = 0; tds < 3; tds++)
        for (int turb = 0; turb < 3; turb++) {
          // AND of the four conditions = minimum membership.
          float strength = minOf4(membership[PH][ph], membership[TEMPERATURE][temp],
                                  membership[TDS][tds], membership[TURBIDITY][turb]);
          if (strength <= 0) continue;  // rule does not fire

          Grade grades[4] = {grade[PH][ph], grade[TEMPERATURE][temp], grade[TDS][tds],
                             grade[TURBIDITY][turb]};
          int badCount = 0, marginalCount = 0;
          for (Grade g : grades) {
            if (g == BAD) badCount++;
            if (g == MARGINAL) marginalCount++;
          }
          Output out = ruleOutput(badCount, marginalCount);
          // Aggregation: keep the strongest rule for each output set.
          outputStrength[out] = fmaxf(outputStrength[out], strength);
        }

  // Step 3: one crisp number.
  return centroid(outputStrength);
}
