"""Builds the training dataset folder from the public sources downloaded on 2026-11-28.

    python prepare_datasets.py --raw ../../../IOT/TP1/new_datasets/raw \
                               --old ../../../IOT/TP1/AQua_Training_Data \
                               --out ../../../IOT/TP1/AQua_Training_Data_v2

Output: <out>/<environment>/<sensor>/<source>.csv with the columns the training pipeline reads
(source_id, unit, timestamp_utc, value, sample_count, segment_id), one row per valid hour.

Cleaning rules (same spirit as aqua_ml/data.py: nothing is invented):
  * readings outside the physical range or equal to a known failure code are removed,
  * one hourly mean per hour, labelled by the END of the hour (like the firmware),
  * an hour is kept only if it has at least half of the readings expected from the source's
    usual sampling interval (at least 1),
  * a sensor stuck on exactly the same hourly value for 24 h or more is removed (disconnected
    probe), no interpolation, no gap filling,
  * every source stays a separate file; sources are never merged.
"""
import argparse
import glob
import json
import os
import shutil
import numpy as np
import pandas as pd

RANGE = {"ph": (0.0, 14.0), "temperature": (-5.0, 60.0), "tds": (0.0, 20000.0), "turbidity": (0.0, 4000.0)}
FAILURE_CODES = {"ph": [0.0], "temperature": [-127.0, 85.0, 0.0], "tds": [9990.0, 0.0], "turbidity": [4000.0]}
STUCK_HOURS = 24

# ThingSpeak channels: (channel, field, environment, sensor, unit, name)
# Units: "pH"; "degC"; "ppm_ec_x0.5" = DFRobot TDS formula (EC/2), the quantity the ESP32 reports.
THINGSPEAK = [
    # aquarium
    (109378, "field1", "aquarium", "temperature", "degC", "aquario_planted_100l"),
    (109378, "field2", "aquarium", "ph", "pH", "aquario_planted_100l"),
    (179762, "field3", "aquarium", "temperature", "degC", "easy_aqua_tester"),
    (179762, "field1", "aquarium", "ph", "pH", "easy_aqua_tester"),
    (531447, "field2", "aquarium", "temperature", "degC", "amazone_biotope"),
    (531447, "field3", "aquarium", "ph", "pH", "amazone_biotope"),
    (119734, "field1", "aquarium", "temperature", "degF", "reef_tank_monitor"),  # logged in degF
    (396520, "field2", "aquarium", "temperature", "degC", "acuamattic"),
    # swimming pool
    (170424, "field2", "swimming_pool", "ph", "pH", "pooldata_arduino"),
    (170424, "field3", "swimming_pool", "temperature", "degC", "pooldata_arduino"),
    (1806811, "field1", "swimming_pool", "ph", "pH", "atlas_pool"),
    (1806811, "field3", "swimming_pool", "temperature", "degC", "atlas_pool"),
    (693430, "field1", "swimming_pool", "temperature", "degC", "es_pool_spain"),
    (3001171, "field1", "swimming_pool", "temperature", "degC", "pool35"),
    (3001171, "field2", "swimming_pool", "ph", "pH", "pool35"),
    (3001171, "field5", "swimming_pool", "tds", "ppm_ec_x0.5", "pool35"),
    # aquaculture (fish pond)
    (931782, "field1", "aquaculture", "temperature", "degC", "lora_fish_pond"),
    (931782, "field3", "aquaculture", "tds", "ppm_ec_x0.5", "lora_fish_pond"),
    (931782, "field4", "aquaculture", "ph", "pH", "lora_fish_pond"),
    (931782, "field2", "aquaculture", "turbidity", "unknown", "lora_fish_pond"),
    (3068471, "field4", "aquaculture", "temperature", "degC", "smart_aquaculture_platform"),
    (3068471, "field5", "aquaculture", "ph", "pH", "smart_aquaculture_platform"),
    (3068471, "field7", "aquaculture", "turbidity", "unknown", "smart_aquaculture_platform"),
    (307223, "field1", "aquaculture", "temperature", "degC", "aquaponics_nl"),
    (307223, "field4", "aquaculture", "ph", "pH", "aquaponics_nl"),
    (2785655, "field4", "aquarium", "temperature", "degC", "fish_tds_tank"),
    (2785655, "field1", "aquarium", "tds", "ppm_ec_x0.5", "fish_tds_tank"),
]


def read_thingspeak(raw, channel, field):
    """All readings of one field of a channel as a (time UTC, value) DataFrame."""
    rows = []
    for p in sorted(glob.glob(os.path.join(raw, f"thingspeak_{channel}", "page_*.json"))):
        for f in json.load(open(p)).get("feeds", []):
            rows.append((f["created_at"], f.get(field)))
    df = pd.DataFrame(rows, columns=["t", "v"])
    df["t"] = pd.to_datetime(df["t"], utc=True)
    df["v"] = pd.to_numeric(df["v"], errors="coerce")
    return df.dropna().drop_duplicates("t").sort_values("t")


def read_pond_iot(raw):
    """Mendeley yd36bx6f8f v2: aquaponic catfish pond, ESP8266, PH-4502C, DFRobot TDS, DS18B20.
    The file has local times with no stated time zone; they are kept as-is (the features use no
    time of day, so a constant offset changes nothing)."""
    df = pd.read_csv(os.path.join(raw, "mendeley_yd36bx6f8f_v2", "pond_iot_2023_raw.csv"), encoding="utf-8-sig")
    t = pd.to_datetime(df["created_date"], format="%m/%d/%Y %H:%M").dt.tz_localize("UTC")
    return {s: pd.DataFrame({"t": t, "v": pd.to_numeric(df[c], errors="coerce")}).dropna().sort_values("t")
            for s, c in [("ph", "water_pH"), ("tds", "TDS"), ("temperature", "water_temp")]}


def to_hourly(df, sensor):
    """Cleaned readings -> valid hourly means (end-labelled). Returns (hourly DataFrame, stats)."""
    lo, hi = RANGE[sensor]
    n0 = len(df)
    df = df[df["v"].between(lo, hi) & ~df["v"].isin(FAILURE_CODES[sensor])]
    if df.empty:
        return pd.DataFrame(), dict(readings=n0, removed=n0)
    gaps = df["t"].diff().dt.total_seconds()
    step = gaps[gaps > 0].median()                      # usual sampling interval
    need = max(1, int(0.5 * 3600 / max(step, 1)))       # half of the expected readings per hour
    hour = df["t"].dt.ceil("h")                         # end-of-hour label
    g = df.groupby(hour)["v"].agg(["mean", "count"])
    g = g[g["count"] >= need]
    # Remove stuck-sensor runs (identical hourly mean for >= STUCK_HOURS consecutive hours).
    same = (g["mean"].diff() == 0) & (g.index.to_series().diff() == pd.Timedelta(hours=1))
    run_id = (~same).cumsum()
    run_len = run_id.map(run_id.value_counts())
    stuck = run_len >= STUCK_HOURS
    g = g[~stuck]
    return g, dict(readings=n0, removed=n0 - len(df), interval_s=step, min_per_hour=need,
                   hours=len(g), stuck_hours=int(stuck.sum()))


def write(out, env, sensor, source, unit, g):
    d = os.path.join(out, env, sensor)
    os.makedirs(d, exist_ok=True)
    hours = (g.index - g.index[0]) / pd.Timedelta(hours=1)
    seg = np.cumsum(np.diff(np.asarray(hours), prepend=-1.0) != 1.0)
    pd.DataFrame({"source_id": source, "unit": unit,
                  "timestamp_utc": g.index.strftime("%Y-%m-%dT%H:%M:%SZ"),
                  "value": g["mean"].round(4).to_numpy(), "sample_count": g["count"].to_numpy(),
                  "segment_id": [f"{source}:{s}" for s in seg]}).to_csv(os.path.join(d, source + ".csv"), index=False)
    return int(seg.max()) if len(seg) else 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", required=True)
    ap.add_argument("--old", required=True, help="previous dataset folder (natural freshwater is copied)")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    # Natural freshwater (USGS) is unchanged; the old ThingSpeak files are kept for comparison.
    for env in ["natural_freshwater", "aquarium", "aquaculture", "swimming_pool"]:
        src = os.path.join(a.old, env)
        if os.path.isdir(src):
            shutil.copytree(src, os.path.join(a.out, env), dirs_exist_ok=True)

    log = []
    jobs = [(f"ts_{ch}_{name}", env, sensor, unit, lambda ch=ch, fld=fld: read_thingspeak(a.raw, ch, fld))
            for ch, fld, env, sensor, unit, name in THINGSPEAK
            if os.path.isdir(os.path.join(a.raw, f"thingspeak_{ch}"))]
    if os.path.isdir(os.path.join(a.raw, "mendeley_yd36bx6f8f_v2")):
        pond = read_pond_iot(a.raw)
        jobs += [("mendeley_yd36bx6f8f_pond_iot", "aquaculture", s, u, lambda s=s: pond[s])
                 for s, u in [("ph", "pH"), ("tds", "ppm_ec_x0.5"), ("temperature", "degC")]]
    for source, env, sensor, unit, load in jobs:
        df = load()
        if unit == "degF":  # converted before the range checks
            df = df.assign(v=(df["v"] - 32) / 1.8)
            unit = "degC"
        g, st = to_hourly(df, sensor)
        row = dict(source=source, environment=env, sensor=sensor, unit=unit, **st)
        if len(g):
            row.update(segments=write(a.out, env, sensor, source, unit, g),
                       first=str(g.index[0])[:10], last=str(g.index[-1])[:10],
                       median=round(float(g["mean"].median()), 3))
        log.append(row)
        print(row)
    pd.DataFrame(log).to_csv(os.path.join(a.out, "prepare_log.csv"), index=False)


if __name__ == "__main__":
    main()
