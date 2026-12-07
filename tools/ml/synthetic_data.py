"""Simulates one year of hourly sensor data for the slots that have too little real data.

    python synthetic_data.py --weather ../../../IOT/TP1/new_datasets/raw/open_meteo_seville_2025/weather_2025.json \
                             --out ../../../IOT/TP1/AQua_Training_Data_v2

The values are not random curves: they come from a small cause -> effect simulation driven by
REAL hourly weather of 2025 (Open-Meteo archive, Seville, Spain: air temperature, humidity, rain,
sunshine, wind). For each water body, every hour:

    weather -> water temperature (heat balance: sun in, air contact + evaporation out)
            -> evaporation (concentrates TDS, lowers the water level)
            -> rain (dilutes TDS, brings mud, lowers pool pH)
            -> life and people (fish feeding, algae growing with sun and heat, swimmers on hot
               weekend afternoons, owners doing water changes / acid / top-ups)
            -> the sensor (noise + resolution of the ESP32 sensors)

Simulated slots: aquarium TDS + turbidity + water level, aquaculture (fish pond) TDS + turbidity +
water level, swimming pool pH + TDS + turbidity + water level. (River water level is real: USGS.) Output: <out>/<env>/<sensor>/synthetic_<env>_<sensor>.csv
(timestamp_utc, value, unit). realism_check.csv compares the result with the real sources.
Fixed random seed: the same files every run.
"""
import argparse
import json
import os
import numpy as np
import pandas as pd

SEED = 20261128
TAP_TDS = 180.0      # ppm (EC x 0.5), typical treated tap water
RAIN_TDS = 8.0       # ppm, rain water is almost pure
LOCAL_TZ = "Europe/Madrid"


# ---- Weather ----------------------------------------------------------------------------------

def load_weather(path):
    h = json.load(open(path, encoding="utf-8"))["hourly"]
    w = pd.DataFrame({"air": h["temperature_2m"], "rh": h["relative_humidity_2m"], "rain": h["precipitation"],
                      "sun": h["shortwave_radiation"], "wind": np.asarray(h["wind_speed_10m"], float) / 3.6},
                     index=pd.to_datetime(h["time"]).tz_localize("UTC") + pd.Timedelta(hours=1))  # end-of-hour
    w = w.interpolate(limit=3).fillna(0.0)                    # weather input only, not sensor data
    local = w.index.tz_convert(LOCAL_TZ)
    w["hour"] = local.hour
    w["weekday"] = local.dayofweek
    w["month"] = local.month
    w["day"] = (w.index - w.index[0]).days
    w["air_day"] = w["air"].rolling(24, min_periods=1).mean()  # mean of the last 24 h
    return w


def vapour_hpa(t):
    """Saturation vapour pressure (hPa) at temperature t (degC), Magnus formula."""
    return 6.112 * np.exp(17.62 * t / (243.12 + t))


def evaporation_mm(water_t, air_t, rh, wind, k=0.005):
    """Evaporation of an open water surface in mm per hour (Dalton mass-transfer law)."""
    return max(0.0, k * (1 + 0.5 * wind) * (vapour_hpa(water_t) - rh / 100 * vapour_hpa(air_t)))


def outdoor_water_temp(tw, w, depth, absorb):
    """One hour of heat balance (W/m2) for an outdoor water body; returns the new temperature."""
    sun_in = absorb * w.sun
    contact = (8 + 3 * w.wind) * (tw - w.air)               # convection + long-wave radiation
    evap = 680 * evaporation_mm(tw, w.air, w.rh, w.wind)    # latent heat, 1 mm/h = 680 W/m2
    return tw + (sun_in - contact - evap) * 3600 / (4.18e6 * depth)


def sensor(rng, x, sd, step):
    """What the ESP32 would report: true value + noise of an HOURLY MEAN (the firmware averages
    ~60 readings per hour, so the noise is small), rounded to the sensor resolution."""
    return np.round((np.asarray(x) + rng.normal(0, 1, len(x)) * sd) / step) * step


# ---- Swimming pool (outdoor, 1.4 m deep, sand filter, owner adds acid by hand) ----------------

def simulate_pool(w, rng):
    n = len(w)
    out = {k: np.zeros(n) for k in ("temp", "ph", "tds", "turbidity", "bathers", "level")}
    tw, level, tds, ph, dirt = 11.0, 1.40, 230.0, 7.4, 0.1
    for i, r in enumerate(w.itertuples()):
        summer = r.month in (6, 7, 8, 9)
        pump = (8 <= r.hour < 22) if r.air_day > 20 else (10 <= r.hour < 16)
        tw = outdoor_water_temp(tw, r, depth=1.40, absorb=0.6)
        # Swimmers: only on warm afternoons, many more at weekends and in the holidays.
        bathers = 0
        if 11 <= r.hour <= 20 and tw > 22 and r.air > 24 and r.rain < 0.2:
            busy = 3.0 if (r.weekday >= 5 or r.month in (7, 8)) else 1.0
            bathers = rng.poisson(busy * min(1.0, r.sun / 500 + 0.3))
        # Water level: evaporation out, rain in, overflow, automatic fill valve with tap water.
        evap = evaporation_mm(tw, r.air, r.rh, r.wind) / 1000 + 0.0002 * bathers  # splashing
        mass = tds * level - 0.0002 * bathers * tds
        level -= evap
        level += r.rain / 1000
        mass += RAIN_TDS * r.rain / 1000
        if level > 1.42:                                     # skimmer overflow
            mass -= tds * (level - 1.42)
            level = 1.42
        if level < 1.38:                                     # fill valve
            mass += TAP_TDS * (1.40 - level)
            level = 1.40
        # Chlorine (sodium hypochlorite) is dosed at 10:00: more when sunny, hot and busy.
        if r.hour == 10:
            dose = 0.3 + 0.001 * w.sun.iloc[max(0, i - 24):i].mean() + 0.03 * max(0, tw - 20)
            mass += dose * level
            ph += 0.01 * dose                                # hypochlorite is alkaline
        tds = mass / level
        # pH: CO2 escapes (faster when warm, windy, busy, pump splashing) -> pH climbs to ~8.2.
        k = 0.0012 * (1 + 0.05 * (tw - 20)) * (1 + 0.15 * r.wind) * (1 + 0.3 * bathers) * (1.5 if pump else 1)
        ph += k * (8.25 - ph) - 0.004 * min(r.rain, 10)      # rain (pH ~5.6) lowers it a little:
                                                             # the pool alkalinity buffers it
        # Owner tests the water on Saturday (and Wednesday in summer) at 10:00 and adds acid.
        if r.hour == 10 and (r.weekday == 5 or (summer and r.weekday == 2)) and ph > 7.5:
            acid = ph - rng.uniform(7.25, 7.4)
            ph -= acid
            tds += 3.0 * acid                                # acid also adds dissolved salts
        # Turbidity: swimmers, rain, wind dust and spring pollen; the filter clears it when on.
        pollen = 3.0 if r.month in (3, 4, 5) else 1.0
        dirt += 0.05 * bathers + 0.02 * r.rain + 0.0015 * r.wind * pollen + 0.001
        dirt *= np.exp(-1 / 4) if pump else np.exp(-1 / 40)
        for k_, v in (("temp", tw), ("ph", ph), ("tds", tds), ("turbidity", 0.15 + dirt), ("bathers", bathers),
                      ("level", level * 100)):  # level in cm
            out[k_][i] = v
    return out


# ---- Aquarium (indoor 120 L freshwater tank, heater 25 degC, lights 09-21, weekly water change)

def simulate_aquarium(w, rng):
    n = len(w)
    out = {k: np.zeros(n) for k in ("temp", "tds", "turbidity", "level")}
    tw, level, tds, clog, food, stir = 25.0, 1.0, 210.0, 0.0, 0.0, 0.0
    depth_cm = 40.0                                           # water height of a 120 L tank
    drained = False
    change_day = 6                                            # Sunday
    for i, r in enumerate(w.itertuples()):
        lights = 9 <= r.hour < 21
        room = float(np.clip(21 + 0.35 * (r.air_day - 16), 18, 30))
        target = room + (0.6 if lights else 0.0)
        tw += (target - tw) / 10                              # the tank follows the room slowly
        if tw < 24.8:
            tw = min(25.2, tw + 0.4)                          # heater
        # Evaporation (room air ~50 % RH) is topped up with tap water every few days.
        level -= 1.6e-5 * max(0.0, vapour_hpa(tw) - 0.5 * vapour_hpa(room))
        if level < 0.975 and r.hour == 20:
            tds = (tds * level + TAP_TDS * (1 - level)) / 1.0
            level = 1.0
        conc = tds * level
        # Fish waste (more when warm) adds salts; plants take some up under the lights.
        conc += (0.05 * 1.07 ** (tw - 25) - (0.02 if lights else 0.0)) * level
        if r.hour in (8, 19):                                 # feeding
            conc += 0.4 * level
            food += rng.uniform(0.8, 2.0)
        tds = conc / level
        # Weekly 25 % water change on Sunday morning (stirs the gravel).
        drained = r.weekday == change_day and r.hour == 11
        if drained:
            tds = 0.75 * tds + 0.25 * TAP_TDS
            stir += rng.uniform(3, 6)
        if r.weekday == 0 and r.hour == 0:                    # the owner skips ~1 week in 12
            change_day = -1 if rng.random() < 0.08 else 6
        # Filter clogs slowly and is cleaned every 4 weeks (big short cloud of debris).
        clog += 1 / (28 * 24)
        if clog >= 1.0 and r.hour == 12:
            clog, stir = 0.0, stir + rng.uniform(6, 10)
        food *= np.exp(-1 / 1.5)
        stir *= np.exp(-1 / 3)
        activity = 0.3 if lights else 0.0                     # fish stir the water in the day
        out["temp"][i], out["tds"][i] = tw, tds
        out["turbidity"][i] = 1.0 + 1.5 * clog + food + stir + activity
        # Water level (cm). During the water change hour, 25 % is drained for ~30 min then refilled.
        out["level"][i] = depth_cm * (level - (0.125 if drained else 0.0))
    return out


# ---- Aquaculture (outdoor 1.2 m earth pond with tilapia, night aerator, well water top-up) -----

def simulate_pond(w, rng):
    n = len(w)
    out = {k: np.zeros(n) for k in ("temp", "tds", "turbidity", "level")}
    tw, level, tds, algae, mud, stir = 11.0, 1.20, 380.0, 0.2, 5.0, 0.0
    well_tds, last_exchange = 340.0, 0
    for i, r in enumerate(w.itertuples()):
        tw = outdoor_water_temp(tw, r, depth=1.2, absorb=0.85)
        appetite = max(0.0, min(1.5, (tw - 15) / 10))         # tilapia barely eat below 15 degC
        mass = tds * level
        # Evaporation and seepage out; rain + muddy runoff from the banks in.
        level -= evaporation_mm(tw, r.air, r.rh, r.wind) / 1000 + 0.002 / 24
        level += 1.5 * r.rain / 1000
        mass += (RAIN_TDS * r.rain + 60 * 0.5 * r.rain) / 1000
        if r.hour in (8, 17):                                 # feeding: food and waste -> salts
            mass += 0.25 * appetite * level
        if level > 1.25:                                      # overflow pipe
            mass -= tds * (level - 1.25)
            level = 1.25
        if level < 1.15:                                      # top up from the well
            mass += well_tds * (1.20 - level)
            level = 1.20
        if i - last_exchange >= 14 * 24 and r.hour == 9:      # 15 % water exchange
            mass = 0.85 * mass + 0.15 * well_tds * level
            last_exchange = i
        tds = mass / level
        # Algae grow with sun and warmth (feeding adds nutrients); rain and exchange dilute them.
        light = min(1.0, r.sun / 600)
        growth = 0.025 * light * 1.07 ** (tw - 20) * (0.5 + 0.5 * appetite)
        algae += growth * algae * (1 - algae) - 0.004 * algae - 0.01 * min(r.rain, 10) * algae
        algae = max(algae, 0.02)
        # Mud washed in by rain settles in about a day; feeding fish and the night aerator
        # stir up the bottom for a few hours.
        aerator = r.hour >= 22 or r.hour < 6
        mud = mud * np.exp(-1 / 18) + 4.0 * min(r.rain, 15)
        stir = stir * np.exp(-1 / 2.5) + (1.8 if aerator else 0.0) + (8.0 * appetite if r.hour in (8, 17) else 0.0)
        out["temp"][i], out["tds"][i] = tw, tds
        out["turbidity"][i] = 4 + 45 * algae + mud + stir
        out["level"][i] = level * 100                         # cm
    return out


# ---- Realism check against the real sources -----------------------------------------------------

def stats(times, v):
    s = pd.Series(np.asarray(v, float), index=pd.DatetimeIndex(times))
    s = s.asfreq("h")
    daily_range = (s.resample("D").max() - s.resample("D").min()).median()
    return dict(median=s.median(), hourly_change_sd=s.diff().std(), lag1_autocorr=s.autocorr(1),
                lag24_autocorr=s.autocorr(24), daily_range=daily_range)


def realism_check(data_dir, w, sims, final):
    """Compares the simulated sensor values (`final`) with real sources of the same slot."""
    rows = []

    def real(env, sensor, source):
        p = os.path.join(data_dir, env, sensor, source + ".csv")
        if not os.path.exists(p):
            return None
        d = pd.read_csv(p)
        return pd.to_datetime(d["timestamp_utc"], utc=True), d["value"].to_numpy()

    pairs = [("swimming_pool", "ph", "ts_1806811_atlas_pool"), ("swimming_pool", "ph", "ts_3001171_pool35"),
             ("swimming_pool", "tds", "ts_3001171_pool35"), ("aquarium", "tds", "ts_2785655_fish_tds_tank"),
             ("aquaculture", "tds", "mendeley_yd36bx6f8f_pond_iot"),
             ("swimming_pool", "temperature", "ts_693430_es_pool_spain")]
    for env, sensor, source in pairs:
        r = real(env, sensor, source)
        if r is None:
            continue
        sim = sims[env]["temp"] if sensor == "temperature" else final[(env, sensor)]
        rows.append(dict(slot=f"{env}/{sensor}", series="simulated", **stats(w.index, sim)))
        rows.append(dict(slot=f"{env}/{sensor}", series="real: " + source, **stats(*r)))
    # Water temperature physics vs a real Spanish pool (2021-22): same calendar month means.
    r = real("swimming_pool", "temperature", "ts_693430_es_pool_spain")
    if r is not None:
        real_m = pd.Series(r[1]).groupby(r[0].dt.month.to_numpy()).mean()
        sim_m = pd.Series(sims["swimming_pool"]["temp"]).groupby(w["month"].to_numpy()).mean()
        both = pd.concat([sim_m, real_m], axis=1, keys=["sim", "real"]).dropna()
        rows.append(dict(slot="pool water temperature, monthly means vs real ES Pool",
                         series=" ".join(f"m{m}:{a:.1f}/{b:.1f}" for m, (a, b) in both.iterrows())
                                + f" | correlation {both.sim.corr(both.real):.2f}"))
    return pd.DataFrame(rows)


# ---- Main ---------------------------------------------------------------------------------------

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weather", required=True, help="Open-Meteo archive JSON (hourly, one year)")
    ap.add_argument("--out", required=True, nargs="+", help="dataset folder(s) to write into")
    a = ap.parse_args()
    w = load_weather(a.weather)
    rng = np.random.default_rng(SEED)
    sims = {"swimming_pool": simulate_pool(w, rng), "aquarium": simulate_aquarium(w, rng),
            "aquaculture": simulate_pond(w, rng)}
    # (environment, sensor, simulated key, unit, sensor noise sd, sensor resolution)
    outputs = [("aquarium", "tds", "tds", "ppm_ec_x0.5", 0.4, 1.0),
               ("aquarium", "turbidity", "turbidity", "NTU", 0.08, 0.01),
               ("aquaculture", "tds", "tds", "ppm_ec_x0.5", 4.0, 1.0),
               ("aquaculture", "turbidity", "turbidity", "NTU", 0.8, 0.01),
               ("swimming_pool", "ph", "ph", "pH", 0.01, 0.01),
               ("swimming_pool", "tds", "tds", "ppm_ec_x0.5", 0.4, 1.0),
               ("swimming_pool", "turbidity", "turbidity", "NTU", 0.03, 0.01),
               # water level in cm (strip converted to cm in the firmware)
               ("aquarium", "water_level", "level", "cm", 0.03, 0.01),
               ("aquaculture", "water_level", "level", "cm", 0.1, 0.01),
               ("swimming_pool", "water_level", "level", "cm", 0.05, 0.01)]
    stamps = w.index.strftime("%Y-%m-%dT%H:%M:%SZ")
    final = {}
    for env, sensor_name, key, unit, sd, step in outputs:
        v = sensor(rng, sims[env][key], sd, step)
        final[(env, sensor_name)] = v
        df = pd.DataFrame({"timestamp_utc": stamps, "value": np.round(v, 3), "unit": unit})
        for out in a.out:
            d = os.path.join(out, env, sensor_name)
            os.makedirs(d, exist_ok=True)
            df.to_csv(os.path.join(d, f"synthetic_{env}_{sensor_name}.csv"), index=False)
        print(f"{env}/{sensor_name}: {len(df)} h, {unit}, min {v.min():.3g} median {np.median(v):.3g} max {v.max():.3g}")
    check = realism_check(a.out[0], w, sims, final)
    for out in a.out:
        check.round(4).to_csv(os.path.join(out, "realism_check.csv"), index=False)
    print(check.round(3).to_string(index=False))


if __name__ == "__main__":
    main()
