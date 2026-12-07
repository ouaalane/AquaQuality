# Research attribution

The Mamdani decision engine follows the methodology of:

> Samanta, S., Panja, B., Kole, A., and Chakraborty, S. (2026). *An intelligent IoT-based
> multi-parameter water quality assessment and classification system using fuzzy logic for
> real-time applications.* Journal of Electrical Systems and Information Technology, 13:87.
> DOI: [10.1186/s43067-026-00396-0](https://doi.org/10.1186/s43067-026-00396-0).
> Open access under CC BY 4.0.

Used from the paper: the choice of four physicochemical inputs (pH, turbidity, TDS, temperature),
three overlapping triangular/trapezoidal terms per input, Mamdani min/max inference with centroid
defuzzification on an ESP32, sample averaging (eq. 1), and the aquarium criteria of Table 4 as a
starting point for the Aquarium profile.

Changed or not used (see [profiles-and-rules.md](profiles-and-rules.md)): normalisation (eq. 2)
is not applied; the five usability classes and the 30-rule table (which contains conflicting
duplicate antecedents) are replaced by four monitoring profiles with complete generated 81-rule
bases; the output is a 0–100 index with Normal/Warning/Critical severity.

**The paper's experimental results (e.g. 96.4 % accuracy, sensor errors, power figures) are not
results of this project and are not claimed.** This prototype has not been field-validated,
calibrated on the actual hardware, or benchmarked for forecast accuracy.

Forecasting: Random Forest regression (Breiman, L. (2001), *Random Forests*, Machine Learning
45(1)), trained with scikit-learn 1.5.2 (Pedregosa et al. (2011), JMLR 12). Training data:
USGS National Water Information System, station 07143672 (Little Arkansas River at Highway 50
near Halstead, KS), instantaneous values 2015–2019, provisional data, public domain (U.S.
Geological Survey). TDS uses the station regression from https://nrtwq.usgs.gov/pdfs/07143672/pdfs/p99401_1.pdf.
The public ThingSpeak channels in the dataset were audited but not used for training (see
`tools/ml/reports/eligibility.md`); their licences were not verified.

Holt's damped-trend method (former operational model, now only an offline benchmark): Gardner,
E. S. & McKenzie, E. (1985), *Forecasting trends in time series*, Management Science 31(10);
formulation as in Hyndman & Athanasopoulos, *Forecasting: Principles and Practice*.

Guidance cited in `contracts/profiles.json`: WHO Guidelines for Drinking-water Quality (4th ed.,
incorporating the 1st and 2nd addenda), WHO turbidity technical brief (2017), US EPA National
Secondary Drinking Water Regulations, US EPA National Recommended Water Quality Criteria –
Aquatic Life, WHO Guidelines for Safe Recreational Water Environments Vol. 2 (2006), FAO
aquaculture extension material. Thresholds derived from them are labelled as published limits or
provisional design choices; verify against the current editions before relying on them.
