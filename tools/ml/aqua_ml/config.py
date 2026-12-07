"""Shared constants of the offline training pipeline.

Identifiers MUST stay identical to the firmware:
  * environment ids = firmware profile index (profiles.cpp order)
  * sensor ids      = firmware `Parameter` enum (data_types.h)
"""

# Environment id -> (dataset folder / SD folder name, firmware profile id)
ENVIRONMENTS = {
    0: ("natural_freshwater", "normal_water"),
    1: ("aquarium", "aquarium"),
    2: ("aquaculture", "aquaculture"),
    3: ("swimming_pool", "swimming_pool"),
}
# Sensor id -> dataset folder / SD file name (firmware order: PH, TEMPERATURE, TDS, TURBIDITY, WATER_LEVEL)
SENSORS = {0: "ph", 1: "temperature", 2: "tds", 3: "turbidity", 4: "water_level"}

ENV_ID = {name: i for i, (name, _) in ENVIRONMENTS.items()}
SENSOR_ID = {name: i for i, name in SENSORS.items()}

# Physically possible values (same as firmware sensors.cpp plausibility, TDS widened for rivers).
PHYSICAL_RANGE = {
    "ph": (0.0, 14.0),
    "temperature": (-5.0, 60.0),
    "tds": (0.0, 20000.0),
    "turbidity": (0.0, 4000.0),
    "water_level": (-1e9, 1e9),
}
# Values that sensors/loggers emit when they fail (DS18B20 -127 / 85 °C, common "no data" codes).
SENTINELS = {"ph": [0.0], "temperature": [-127.0, 85.0], "tds": [9990.0], "turbidity": [4000.0]}

# Units the ESP32 firmware produces for each sensor.
DEVICE_UNIT = {"ph": "pH", "temperature": "degC", "tds": "ppm_ec_x0.5", "turbidity": "NTU_uncalibrated",
               "water_level": "cm"}  # level strip rawMv converted to cm (config.h)

# ---- Feature schema v1 (must match firmware/AQuaQuality/features.cpp exactly) --------------
FEATURE_SCHEMA_VERSION = 1
WINDOW_HOURS = 72                       # hourly means used as input, oldest first
LAGS = (1, 2, 3, 6, 12, 24, 48)         # last - x[t-k]
ROLLING = (6, 24, 72)                   # mean/min/max relative to last, and std
SLOPE_HOURS = 24
FEATURE_NAMES = (
    [f"d_lag{k}" for k in LAGS]
    + [f"{s}{n}" for n in ROLLING for s in ("mean_rel", "min_rel", "max_rel", "std")]
    + [f"slope{SLOPE_HOURS}", "offset_h"]
)
N_FEATURES = len(FEATURE_NAMES)          # 21 (no absolute level: see reports/benchmark.md)
OFFSET_FEATURE = N_FEATURES - 1

# ---- Forecast horizons -----------------------------------------------------------------------
STEP_HOURS = 1
MAX_HORIZON = 168
# Offsets used to build training rows (the model can then predict any offset 1..168).
TRAIN_OFFSETS = (1, 2, 3, 4, 6, 8, 12, 16, 20, 24, 30, 36, 48, 60, 72, 96, 120, 144, 168)
EVAL_HORIZONS = (1, 6, 24, 72, 168)
HORIZON_TIERS = (24, 72, 168)            # device tiers: 3 d -> 24 h, 7 d -> 72 h, 14 d -> 168 h

# ---- Chronological split (natural freshwater 2017-01 .. 2019-12) ------------------------------
VAL_START = "2019-01-01T00:00:00Z"
TEST_START = "2019-07-01T00:00:00Z"
ORIGIN_STRIDE_HOURS = 3                  # training origins every 3 h (rows overlap anyway)

# ---- Eligibility rules (explicit, see reports/eligibility.md) --------------------------------
MIN_ORIGINS_24H = 2000                   # supervised origins with 72 h input + 24 h target in one segment
MIN_SPAN_DAYS = 180                      # needed for a meaningful chronological test period

# ---- Embedded limits ---------------------------------------------------------------------------
MAX_NODES_PER_TREE = 511                 # firmware tree buffer = 511 * 8 B = 4088 B
SEED = 20261127
