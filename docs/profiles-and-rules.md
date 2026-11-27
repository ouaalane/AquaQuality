# Mamdani decision engine, profiles and rule base

Source of truth: [`contracts/profiles.json`](../contracts/profiles.json) → `tools/gen-profiles.mjs`
→ `firmware/AQuaQuality/profiles_data.h`. The complete generated rule bases are listed in
[rules-generated.md](rules-generated.md). Implementation: `fis.cpp`, `assessment.cpp`.

## Methodology taken from the reference paper

Samanta et al. (2026), pp. 7–11, Tables 2–4, equations (1)–(4): four physicochemical inputs
(pH, turbidity, TDS, temperature), three linguistic terms each, triangular/trapezoidal
memberships with overlap, Mamdani inference and centroid defuzzification, executed on an ESP32.
Equation (1) (sample averaging) is applied as a trimmed mean of 32 ADC samples.

## Deliberate deviations (and why)

| Paper | This implementation | Reason |
|---|---|---|
| Inputs min–max normalised (eq. 2) but Table 2 membership ranges are in physical units. | **No normalisation**: values and breakpoints are both in physical units. | Comparing normalised readings with un-normalised breakpoints would be inconsistent (spec requirement). |
| Five usability classes (drinkable … non-usable). | 0–100 quality index + Normal/Warning/Critical per user-selected profile. | Approved design: four monitoring profiles, no usability classes as modes. |
| 30 representative rules of 81. | Complete, deterministic 81-rule base per profile. | Full coverage; no silent gaps. |
| Experimental accuracy 96.4 % (500 samples). | **Not claimed.** | Different hardware, profiles and rules; no field validation has been performed. |

## Audit of the paper's Table 3

Rules with identical antecedents but different or repeated consequents:

| Antecedent (pH, turbidity, TDS, temperature) | Rules | Consequents |
|---|---|---|
| Neutral, Low, Pure, Normal | R1, R11, R15 | Drinkable, Aquarium, Aquarium (R15 duplicates R11) |
| Neutral, Low, Moderate, Normal | R2, R12 | Drinkable, Aquarium |
| Neutral, Medium, Pure, Normal | R5, R13 | Washable, Aquarium |
| Neutral, Medium, Moderate, Normal | R6, R14 | Washable, Aquarium |

In Mamdani inference such pairs fire with identical strength and their consequents are both
aggregated, so the output depends on the (arbitrary) relative placement of the class sets. The
last two pairs are additional conflicts beyond those named in the specification. Because the
paper's classes are not used here, these rules are not carried over; they motivate the
conflict-free generated rule base below.

## Inference

* Membership: trapezoid `[a,b,c,d]` (triangle when `b = c`). Shoulders are open-ended
  (`null` breakpoints): a left shoulder is 1 for every `x ≤ c`, a right shoulder 1 for every
  `x ≥ b`, so every finite reading activates at least one term per input. Vertical edges
  (`a = b` or `c = d`) assign the boundary point to the plateau.
* AND = `min`, implication = `min` (clipping), aggregation = `max`, centroid over `[0, 100]`
  with step 1 (101 points).
* Output sets: bad `[0,0,10,25]`, poor `[15,30,30,45]`, fair `[35,50,50,65]`,
  good `[55,70,70,85]`, excellent `[75,90,100,100]`.
* Severity from index: Normal ≥ 60, Warning ≥ 35, Critical < 35.

### Generated consequents (`grade-count-v1`)

Each term of each input carries a profile-specific grade: 0 acceptable, 1 marginal, 2 bad.
For a rule, `c2` = number of inputs in a grade-2 term, `c1` = number in a grade-1 term:

| Condition | Output |
|---|---|
| `c2 ≥ 2`, or `c2 = 1` and `c1 ≥ 1` | bad |
| `c2 = 1` (others acceptable), or `c1 ≥ 3` | poor |
| `c1 = 2` | fair |
| `c1 = 1` | good |
| otherwise | excellent |

This is a conservative engineering choice (an input fully inside a "bad" term alone already
yields `poor` ≈ 30 → Critical). It is **not** validated by the paper.

## Diagnostics and precedence

Per-parameter, direction-aware thresholds (`warnLow/warnHigh/critLow/critHigh`) produce stable
codes (`PH_TOO_LOW`, `TDS_TOO_HIGH`, …) with value, unit, severity, boundary and a short message.
**All** abnormalities are reported. Sensor states produce `SENSOR_*` faults; the water level
(evaluated outside the rule base) produces `LEVEL_LOW` (warning) / `LEVEL_UNKNOWN` (fault).

Final severity:

1. any critical diagnostic or a Critical fuzzy index → **Critical** (a critical diagnostic
   overrides a favourable index);
2. else any fault, incomplete input or zero rule activation → **Unknown** (never a favourable
   score; the quality index is `null`);
3. else any warning diagnostic or a Warning index → **Warning**;
4. else **Normal**.

`SENSOR_RANGE_INSUFFICIENT` (info) flags profiles whose thresholds the installed sensor cannot
resolve (e.g. pool turbidity < 0.5 NTU, pool TDS above a 0–1000 ppm probe).

## Profiles (all values PROPOSED, editable)

| Profile | Basis | Limitations |
|---|---|---|
| Normal Water | WHO GDWQ 4th ed. (+2022 addenda) palatability/operational guidance; US EPA secondary standards (pH 6.5–8.5, TDS 500 mg/L). Temperature limits are design choices. | General physicochemical monitoring only. No microbiology, chlorine or contaminants: never indicates potable or safe water. |
| Aquarium | Starting point: paper Table 4 aquarium criteria (pH 6.0–8.0, ≤ 10 NTU, 100–400 ppm, 24–28 °C). Representative tropical freshwater community tank. | Species/salinity dependent; no ammonia/nitrite/nitrate/DO. Not for marine tanks. |
| Aquaculture | US EPA aquatic-life pH criterion 6.5–9.0; representative warm-water freshwater pond (tilapia/carp-type) ranges as design choices. | No DO/ammonia/alkalinity; species dependent. |
| Swimming Pool | WHO Guidelines for Safe Recreational Water Environments Vol. 2 (2006): pH 7.2–7.8 for chlorine; low turbidity; TDS increase limited relative to fill water. | No disinfectant (free/combined chlorine) measurement: cannot assess disinfection or safety. |

Published limits are distinguished from provisional design choices in each profile's `sources`
field. Recovery margins (`margin`) define the alarm hysteresis boundaries and are design choices.
Changing a profile: edit `profiles.json`, **bump its `version`**, run
`node tools/gen-profiles.mjs` and `node tools/gen-rule-docs.mjs`, rebuild firmware, restart the backend.

## Alarm hysteresis (approved policy, `alarm.cpp`)

* ON immediately for any current Warning/Critical, any fault (invalid/unknown required input,
  zero activation) or low/unknown water level.
* OFF only after **3 consecutive** valid cycles with severity Normal, no warning/critical/fault
  diagnostic, level Normal, and every channel affected during the episode inside its recovery band
  (`warnLow + margin … warnHigh − margin`). Any other cycle resets the counter.
* Forecasts never drive the physical alarm. After reboot the first cycle re-evaluates actual
  readings; a water reset does not clear the physical alarm state.
