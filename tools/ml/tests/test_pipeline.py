"""Unit tests of the offline pipeline. Run: python -m pytest tools/ml/tests -q"""
import os
import sys
import numpy as np
import pandas as pd
import pytest
from sklearn.ensemble import RandomForestRegressor

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from aqua_ml import config as C, data, export as X, models as M  # noqa: E402
from aqua_ml.features import compute_features  # noqa: E402


def make_series(hours, gap_after=None, start="2018-06-01T00:00:00Z", sensor="temperature"):
    t = pd.date_range(start, periods=hours, freq="h", tz="UTC")
    if gap_after is not None:  # remove 5 hours -> two segments
        t = t.delete(range(gap_after, gap_after + 5))
    v = 15 + np.sin(np.arange(len(t)) / 5.0)
    return data.Series("natural_freshwater", sensor, "test", "degC", pd.DatetimeIndex(t), v, 0, "test")


# ---- features ------------------------------------------------------------------------------------

def test_features_of_a_straight_line():
    f = compute_features(np.arange(72, dtype=float) + 10, offset_h=6)
    names = dict(zip(C.FEATURE_NAMES, f))
    assert len(f) == C.N_FEATURES == 21
    assert names["d_lag1"] == 1 and names["d_lag48"] == 48
    assert abs(names["slope24"] - 1) < 1e-6 and names["offset_h"] == 6
    assert names["mean_rel6"] == -2.5 and names["max_rel72"] == 0


def test_missing_hour_gives_no_features():
    w = np.arange(72, dtype=float)
    w[10] = np.nan
    assert compute_features(w) is None


# ---- segments and splits -----------------------------------------------------------------------------

def test_windows_never_cross_a_gap():
    s = make_series(200, gap_after=100)
    assert len(list(s.segments())) == 2
    win = M.Windows(s)
    # Each segment of ~100 h gives (len - 72) origins; a window across the gap would add more.
    lengths = [len(v) for _, v in s.segments()]
    assert len(win) == sum(n - 72 for n in lengths)
    # The future of an origin near the end of the first segment is NaN after the gap (never filled).
    first_end = lengths[0] - 72 - 1
    assert np.isnan(win.future[first_end, 1:]).all()


def test_chronological_split_respects_target_interval():
    s = make_series(24 * 400, start="2018-06-01T00:00:00Z")
    win = M.Windows(s)
    for h in (1, 24, 168):
        tr = win.mask("train", h)
        assert (win.origin[tr] + pd.Timedelta(hours=h) < M.VAL_T).all()
        va = win.mask("val", h)
        assert (win.origin[va] >= M.VAL_T).all() and (win.origin[va] + pd.Timedelta(hours=h) < M.TEST_T).all()
        te = win.mask("test", h)
        assert (win.origin[te] >= M.TEST_T).all()
        assert not (tr & te).any() and not (tr & va).any()


def test_training_rows_only_use_training_targets():
    win = M.Windows(make_series(24 * 400))
    X_, y = M.rows(win, "train")
    assert len(X_) == len(y) > 0
    assert set(np.unique(X_[:, C.OFFSET_FEATURE])) <= set(C.TRAIN_OFFSETS)


def test_target_scaling_round_trip():
    last, future = np.array([7.0, 8.0]), np.array([7.4, 7.2])
    for target in ("delta_sqrt", "delta", "absolute"):
        y = M.scale_target(future, last, 16, target)
        assert np.allclose(M.unscale(y, last, 16, target), future)


# ---- eligibility and units --------------------------------------------------------------------------

def test_water_level_and_missing_slots():
    level = dict(source="x", origins_24h=5000, span_days=400, unit="cm", usable_hours=6000, longest_segment_h=900)
    assert data.eligibility("natural_freshwater", "water_level", [level])[0] == "READY_FOR_EXPERIMENTAL_TRAINING"
    assert data.eligibility("aquarium", "water_level", [dict(level, unit="unknown")])[0] == "INCOMPATIBLE_UNITS"
    assert data.eligibility("aquarium", "tds", [])[0] == "MISSING_DATASET"


def test_insufficient_and_unit_rules():
    row = dict(source="x", origins_24h=500, span_days=90, unit="degC", usable_hours=600, longest_segment_h=200)
    assert data.eligibility("swimming_pool", "temperature", [row])[0] == "INSUFFICIENT_DATA"
    big = dict(row, origins_24h=5000, span_days=400)
    assert data.eligibility("swimming_pool", "temperature", [big])[0] == "READY_FOR_EXPERIMENTAL_TRAINING"
    assert data.eligibility("swimming_pool", "tds", [dict(big, unit="unknown")])[0] == "INCOMPATIBLE_UNITS"
    assert data.eligibility("x", "turbidity", [big])[0] == "UNVERIFIED_CALIBRATION"
    assert data.eligibility("aquarium", "ph", [dict(big, unit="pH", median=10.5)])[0] == "UNVERIFIED_CALIBRATION"
    # pH 5.3 is plausible in a planted aquarium but not in a maintained pool
    assert data.eligibility("aquarium", "ph", [dict(big, unit="pH", median=6.0)])[0] == "READY_FOR_EXPERIMENTAL_TRAINING"
    assert data.eligibility("swimming_pool", "ph", [dict(big, unit="pH", median=5.3)])[0] == "UNVERIFIED_CALIBRATION"


def test_best_usable_source_is_chosen():
    big = dict(source="bad", origins_24h=9000, span_days=400, unit="pH", median=5.3, usable_hours=9000,
               longest_segment_h=900)
    ok = dict(big, source="good", origins_24h=3000, median=7.6)
    status, _, best = data.eligibility("swimming_pool", "ph", [big, ok])
    assert status == "READY_FOR_EXPERIMENTAL_TRAINING" and best["source"] == "good"


def test_usgs_tds_conversion_is_the_exact_inverse():
    sc = np.array([100.0, 900.0, 2000.0])
    tds = data.USGS_TDS_A * sc ** data.USGS_TDS_B
    assert np.allclose(data.usgs_tds_to_device_ppm(tds), 0.5 * sc)


# ---- binary export ------------------------------------------------------------------------------------

@pytest.fixture(scope="module")
def tiny_model(tmp_path_factory):
    rng = np.random.default_rng(0)
    Xtr = rng.normal(size=(3000, C.N_FEATURES)).astype(np.float32)
    Xtr[:, C.OFFSET_FEATURE] = rng.integers(1, 169, size=3000)
    y = Xtr[:, 0] * 2 + np.sin(Xtr[:, 3]) + 0.01 * Xtr[:, C.OFFSET_FEATURE]
    rf = RandomForestRegressor(n_estimators=8, max_leaf_nodes=64, random_state=0).fit(Xtr, y)
    path = tmp_path_factory.mktemp("m") / "m.bin"
    blob = X.write_model(path, rf, 0, 1, 3, X.TARGET_DELTA_SQRT, X.STATUS_EXPERIMENTAL, 168, -1.0, 40.0)
    return rf, blob, rng


def test_export_round_trip_matches_sklearn(tiny_model):
    rf, blob, rng = tiny_model
    mf = X.ModelFile(blob)
    assert (mf.env_id, mf.sensor_id, mf.model_version, mf.n_trees, mf.n_features) == (0, 1, 3, 8, C.N_FEATURES)
    for _ in range(200):
        f = rng.normal(size=C.N_FEATURES).astype(np.float32)
        f[C.OFFSET_FEATURE] = rng.integers(1, 169)
        expected = 5.0 + np.sqrt(f[C.OFFSET_FEATURE]) * rf.predict(f[None, :])[0]
        assert abs(mf.predict(f, 5.0) - expected) < 1e-5 * max(1, abs(expected))


def test_threshold_floor_is_exact():
    for t in (0.1, 7.35, -2.2, 1e-8, 123.456789):
        f = X.float32_floor(t)
        assert float(f) <= t and float(np.nextafter(f, np.float32(np.inf), dtype=np.float32)) > t


def test_corrupted_files_are_refused(tiny_model):
    _, blob, _ = tiny_model
    for broken in (blob[:100], b"XQRF" + blob[4:], blob[:-1] + bytes([blob[-1] ^ 1]),
                   blob[:200] + bytes([blob[200] ^ 0xFF]) + blob[201:]):
        with pytest.raises(ValueError):
            X.ModelFile(broken)


def test_manifest_layout(tmp_path):
    slots = [dict(env_id=e, sensor_id=s, status=0) for e in range(4) for s in range(5)]
    data_ = X.write_manifest(tmp_path / "manifest.bin", slots)
    assert len(data_) == 8 + 20 * 16 + 4 and data_[:4] == b"AQMF"
