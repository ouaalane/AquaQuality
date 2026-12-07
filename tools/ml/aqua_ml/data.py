"""Dataset discovery, cleaning, unit conversion, audit and training eligibility.

Rules (scientific integrity):
  * every source is kept separate; nothing is merged across sources,
  * a "segment" is a run of consecutive observed hours; windows never cross segments,
  * no interpolation, no imputation, no synthetic values,
  * sentinel / physically impossible values are removed (not replaced).
"""
import glob
import os
import numpy as np
import pandas as pd
from .config import (ENVIRONMENTS, SENSORS, PHYSICAL_RANGE, SENTINELS, WINDOW_HOURS,
                     MIN_ORIGINS_24H, MIN_SPAN_DAYS)

# USGS 07143672 TDS is a station regression of specific conductance (SC, uS/cm at 25 degC):
#   TDS = 1.0385 * SC^0.918   (https://nrtwq.usgs.gov/pdfs/07143672/pdfs/p99401_1.pdf)
# The ESP32 DFRobot formula reports EC * 0.5. We invert the regression exactly and apply the
# device definition, so the model learns the quantity the device actually reports.
USGS_TDS_A, USGS_TDS_B = 1.0385, 0.918


def usgs_tds_to_device_ppm(tds_mg_l):
    sc = (np.asarray(tds_mg_l, dtype=float) / USGS_TDS_A) ** (1.0 / USGS_TDS_B)
    return 0.5 * sc


class Series:
    """One cleaned hourly series of one source."""

    def __init__(self, env, sensor, source, unit, times, values, removed, kind):
        self.env, self.sensor, self.source, self.unit, self.kind = env, sensor, source, unit, kind
        self.times = times          # pandas DatetimeIndex (UTC, end-of-hour labels)
        self.values = values        # float64 numpy array
        self.removed = removed      # number of sentinel / impossible rows removed
        hours = (times - times[0]) / pd.Timedelta(hours=1) if len(times) else np.array([])
        gap = np.diff(np.asarray(hours), prepend=-1.0) if len(times) else np.array([])
        self.segment = np.cumsum(gap != 1.0)  # recomputed, the source segment_id is not trusted

    def segments(self):
        """Yields (times, values) of each continuous run of hours."""
        for s in np.unique(self.segment):
            m = self.segment == s
            yield self.times[m], self.values[m]


def discover(root):
    """Lists every (env, sensor, csv path), including empty slots."""
    found = {}
    for env_id, (env, _) in ENVIRONMENTS.items():
        for sensor_id, sensor in SENSORS.items():
            found[(env, sensor)] = sorted(glob.glob(os.path.join(root, env, sensor, "*.csv")))
    return found


def load_series(path, env, sensor):
    df = pd.read_csv(path)
    if "source_id" not in df.columns:  # cleaned files: the source id is the file name
        df["source_id"] = os.path.basename(path)[:-4]
    required = {"unit", "timestamp_utc", "value"}
    if not required.issubset(df.columns):
        raise ValueError(f"{path}: missing columns {required - set(df.columns)}")
    df["t"] = pd.to_datetime(df["timestamp_utc"], utc=True)
    df["v"] = pd.to_numeric(df["value"], errors="coerce")
    df = df.dropna(subset=["t"]).sort_values("t").drop_duplicates("t", keep=False)  # conflicting rows dropped
    n0 = len(df)
    lo, hi = PHYSICAL_RANGE[sensor]
    ok = df["v"].between(lo, hi) & ~df["v"].isin(SENTINELS.get(sensor, []))
    df = df[ok]
    unit = str(df["unit"].iloc[0]) if len(df) else "unknown"
    kind = "source_reported"
    values = df["v"].to_numpy(dtype=float)
    is_usgs = len(df) > 0 and str(df["source_id"].iloc[0]).startswith("usgs_")
    if sensor == "tds" and is_usgs:
        values = usgs_tds_to_device_ppm(values)
        unit, kind = "ppm_ec_x0.5", "converted_from_usgs_conductivity_regression"
    if sensor == "water_level" and unit in ("m", "m_gage_datum"):  # river gage height in metres
        values = values * 100.0
        unit, kind = "cm", "converted_from_metres"
    return Series(env, sensor, os.path.basename(path)[:-4], unit, pd.DatetimeIndex(df["t"]),
                  values, n0 - len(df), kind)


def count_origins(series, horizon):
    """Origins with a complete 72 h window and the target `horizon` h later in the same segment."""
    return int(sum(max(0, len(v) - WINDOW_HOURS - horizon + 1) for _, v in series.segments()))


# ---- Eligibility ------------------------------------------------------------------------------

# Turbidity: FNU (ISO 7027, infrared, USGS) is accepted as equal to NTU (owner decision 2026-11-28).
# The two methods agree closely for most natural waters; the remaining difference is accepted.
COMPATIBLE_UNITS = {"ph": {"pH"}, "temperature": {"degC"}, "tds": {"ppm_ec_x0.5"}, "turbidity": {"NTU", "FNU"},
                    "water_level": {"cm"}}
# Plausible median pH per environment; outside it the probe calibration is suspect
# (e.g. a maintained pool is kept near pH 7.2-7.8, never at 5.3).
PLAUSIBLE_PH = {"natural_freshwater": (6.0, 9.5), "aquarium": (5.5, 9.0),
                "aquaculture": (6.0, 9.5), "swimming_pool": (6.5, 8.5)}


def audit_series(s):
    runs = [len(v) for _, v in s.segments()]
    span = (s.times[-1] - s.times[0]).days if len(s.times) else 0
    row = dict(environment=s.env, sensor=s.sensor, source=s.source, unit=s.unit, kind=s.kind,
               usable_hours=len(s.values), removed_rows=s.removed, segments=len(runs),
               longest_segment_h=max(runs) if runs else 0, span_days=span,
               first=str(s.times[0])[:10] if len(s.times) else "", last=str(s.times[-1])[:10] if len(s.times) else "",
               origins_24h=count_origins(s, 24), origins_168h=count_origins(s, 168))
    if len(s.values):
        x = s.values
        row.update(min=round(float(x.min()), 3), median=round(float(np.median(x)), 3), max=round(float(x.max()), 3),
                   distinct=int(len(np.unique(x))),
                   acf1=round(float(pd.Series(x).autocorr(1)), 3) if len(x) > 3 else np.nan)
    return row


def source_problem(env, sensor, row):
    """(status, explanation) if this source cannot train the device model, else None."""
    if sensor == "turbidity" and row["unit"] not in COMPATIBLE_UNITS["turbidity"]:
        return None  # judged after the data-size check (evaluation only)
    if row["unit"] not in COMPATIBLE_UNITS[sensor]:
        return "INCOMPATIBLE_UNITS", f"Unit '{row['unit']}' of {row['source']} is not the device unit."
    if sensor == "ph" and row.get("median") is not None:
        lo, hi = PLAUSIBLE_PH[env]
        if not (lo <= row["median"] <= hi):
            return ("UNVERIFIED_CALIBRATION", f"{row['source']}: median pH {row['median']} is implausible for "
                    f"this environment (expected {lo}-{hi}); probe calibration suspect.")
    return None


def eligibility(env, sensor, rows):
    """Returns (status, explanation, chosen source row) for one model slot.
    The chosen source is the one with the most supervised origins among the usable sources."""
    if not rows:
        return "MISSING_DATASET", "No dataset file for this slot.", {}
    good = [r for r in rows if source_problem(env, sensor, r) is None]
    if not good:  # report the problem of the largest source
        worst = max(rows, key=lambda r: r["origins_24h"])
        return (*source_problem(env, sensor, worst), worst)
    best = max(good, key=lambda r: r["origins_24h"])
    if best["origins_24h"] < MIN_ORIGINS_24H or best["span_days"] < MIN_SPAN_DAYS:
        return ("INSUFFICIENT_DATA", f"Best source {best['source']}: {best['origins_24h']} supervised origins "
                f"(need {MIN_ORIGINS_24H}) over {best['span_days']} days (need {MIN_SPAN_DAYS}).", best)
    if sensor == "turbidity" and best["unit"] not in COMPATIBLE_UNITS["turbidity"]:
        return ("UNVERIFIED_CALIBRATION", f"Source unit {best['unit']}; the ESP32 turbidity curve is uncalibrated "
                "(NTU-like). No justified conversion: trained for offline evaluation only, not deployed.", best)
    return ("READY_FOR_EXPERIMENTAL_TRAINING", f"Source {best['source']}: {best['usable_hours']} h, "
            f"longest segment {best['longest_segment_h']} h, {best['origins_24h']} origins (24 h).", best)


def audit(root):
    """Audits every file; returns (per-source DataFrame, per-slot eligibility DataFrame, series dict)."""
    rows, series = [], {}
    for (env, sensor), paths in discover(root).items():
        for p in paths:
            s = load_series(p, env, sensor)
            series[(env, sensor, s.source)] = s
            rows.append(audit_series(s))
    src = pd.DataFrame(rows)
    slots = []
    for env_id, (env, _) in ENVIRONMENTS.items():
        for sensor in SENSORS.values():
            r = [x for x in rows if x["environment"] == env and x["sensor"] == sensor and x["usable_hours"] > 0]
            status, why, best = eligibility(env, sensor, r)
            slots.append(dict(environment=env, sensor=sensor, sources=len(r), status=status,
                              best_source=best.get("source", ""), usable_hours=best.get("usable_hours", 0),
                              longest_segment_h=best.get("longest_segment_h", 0), unit=best.get("unit", ""),
                              origins_24h=best.get("origins_24h", 0), origins_168h=best.get("origins_168h", 0),
                              explanation=why))
    return src, pd.DataFrame(slots), series
