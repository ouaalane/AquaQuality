"""Supervised windows, chronological splits, baselines and Random Forest strategies.

Leakage rules:
  * features only use the 72 hours ending at the origin (past data),
  * a (origin, offset) row belongs to a partition only if BOTH the origin and the target hour
    are inside it: train targets < VAL_START, validation targets < TEST_START, so the complete
    forecast target interval respects the split boundaries (rows crossing a boundary are dropped),
  * windows and targets never leave their continuous segment (no gap is bridged),
  * the test period is never used for model or hyperparameter selection.
"""
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from .config import (WINDOW_HOURS, MAX_HORIZON, TRAIN_OFFSETS, EVAL_HORIZONS, VAL_START, TEST_START,
                     ORIGIN_STRIDE_HOURS, OFFSET_FEATURE, N_FEATURES, SEED)
from .features import compute_features

VAL_T = pd.Timestamp(VAL_START)
TEST_T = pd.Timestamp(TEST_START)


def split_times(series):
    """(validation start, test start) for one series.
    Natural freshwater keeps the fixed 2019 dates. The other sources cover other years, so they are
    split by their own valid hours: first 70 % train, next 15 % validation, last 15 % test."""
    if series.env == "natural_freshwater":
        return VAL_T, TEST_T
    t = series.times
    return t[int(0.70 * len(t))].floor("h"), t[int(0.85 * len(t))].floor("h")


class Windows:
    """Every origin of a series: window, features, future values (NaN beyond the segment)."""

    def __init__(self, series):
        self.val_t, self.test_t = split_times(series)
        W, F, Y, T = [], [], [], []
        for times, values in series.segments():
            for i in range(WINDOW_HOURS - 1, len(values) - 1):
                window = values[i - WINDOW_HOURS + 1:i + 1]
                future = np.full(MAX_HORIZON, np.nan)
                n = min(MAX_HORIZON, len(values) - 1 - i)
                future[:n] = values[i + 1:i + 1 + n]
                W.append(window)
                F.append(compute_features(window))
                Y.append(future)
                T.append(times[i])
        self.window = np.asarray(W, dtype=np.float32)
        self.features = np.asarray(F, dtype=np.float32)
        self.future = np.asarray(Y, dtype=np.float64)
        self.origin = pd.DatetimeIndex(T)
        self.last = self.window[:, -1].astype(np.float64)

    def __len__(self):
        return len(self.origin)

    def mask(self, part, offset):
        """Origins whose (origin, origin + offset) pair lies inside `part` and whose target exists."""
        target = self.origin + pd.Timedelta(hours=offset)
        has = ~np.isnan(self.future[:, offset - 1])
        if part == "train":
            m = target < self.val_t
        elif part == "val":
            m = (self.origin >= self.val_t) & (target < self.test_t)
        elif part == "trainval":
            m = target < self.test_t
        elif part == "test":
            m = self.origin >= self.test_t
        else:
            raise ValueError(part)
        return np.asarray(m) & has


def rows(win, part, offsets=TRAIN_OFFSETS, stride=ORIGIN_STRIDE_HOURS, target="delta_sqrt"):
    """Horizon-conditioned training rows: features + offset -> target."""
    hours = (win.origin - win.origin[0]) / pd.Timedelta(hours=1)
    keep_stride = (np.asarray(hours).astype(int) % stride) == 0
    X, y = [], []
    for h in offsets:
        m = win.mask(part, h) & keep_stride
        f = win.features[m].copy()
        f[:, OFFSET_FEATURE] = h
        X.append(f)
        yt = win.future[m, h - 1]
        y.append(scale_target(yt, win.last[m], h, target))
    return np.concatenate(X), np.concatenate(y)


def scale_target(future, last, h, target):
    """delta_sqrt (deployed): (future - last) / sqrt(h) gives every horizon a similar scale, so the
    trees do not spend all their splits on the large long-horizon changes."""
    if target == "delta_sqrt":
        return (future - last) / np.sqrt(h)
    if target == "delta":
        return future - last
    return future


def unscale(pred, last, h, target):
    if target == "delta_sqrt":
        return last + np.sqrt(h) * pred
    if target == "delta":
        return last + pred
    return pred


# ---- Baselines --------------------------------------------------------------------------------

def persistence(win, idx, h):
    return win.last[idx]


def seasonal_persistence(win, idx, h):
    """Same hour of the most recent observed day: x[t + h - 24 * ceil(h / 24)]."""
    back = 24 * int(np.ceil(h / 24)) - h
    return win.window[idx, WINDOW_HOURS - 1 - back].astype(np.float64)


HOLT_ALPHAS = (0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9)  # same grid as the former firmware
HOLT_BETAS = (0.01, 0.05, 0.1, 0.2)
HOLT_PHIS = (0.80, 0.90, 0.95, 0.98)


def holt_damped(win, idx, h):
    """Former operational model (offline benchmark only): grid-fitted on the 72 h window."""
    y = win.window[idx].astype(np.float64)
    best_sse = np.full(len(idx), np.inf)
    best_pred = np.zeros(len(idx))
    for a in HOLT_ALPHAS:
        for b in HOLT_BETAS:
            for phi in HOLT_PHIS:
                level, trend, sse = y[:, 0].copy(), y[:, 1] - y[:, 0], np.zeros(len(idx))
                for t in range(1, y.shape[1]):
                    pred = level + phi * trend
                    sse += (y[:, t] - pred) ** 2
                    prev = level
                    level = a * y[:, t] + (1 - a) * pred
                    trend = b * (level - prev) + (1 - b) * phi * trend
                damped = sum(phi ** i for i in range(1, h + 1))
                fc = level + trend * damped
                better = sse < best_sse
                best_sse[better], best_pred[better] = sse[better], fc[better]
    return best_pred


# ---- Random Forest ------------------------------------------------------------------------------

def make_rf(n_trees=30, max_leaf_nodes=128, min_samples_leaf=20, max_features=0.5, max_samples=0.5):
    return RandomForestRegressor(n_estimators=n_trees, max_leaf_nodes=max_leaf_nodes,
                                 min_samples_leaf=min_samples_leaf, max_features=max_features,
                                 max_samples=max_samples, bootstrap=True, random_state=SEED, n_jobs=-1)


def rf_predict(model, win, idx, h, target="delta_sqrt"):
    f = win.features[idx].copy()
    f[:, OFFSET_FEATURE] = h
    return unscale(model.predict(f), win.last[idx], h, target)


def recursive_predict(model, win, idx, h):
    """One-step delta model rolled forward; predictions are fed back into the window."""
    windows = win.window[idx].astype(np.float64).copy()
    for _ in range(h):
        f = np.asarray([compute_features(w, 1) for w in windows])
        nxt = windows[:, -1] + model.predict(f)
        windows = np.concatenate([windows[:, 1:], nxt[:, None]], axis=1)
    return windows[:, -1]


# ---- Metrics ----------------------------------------------------------------------------------------

def metrics(y, p):
    e = p - y
    ss_tot = float(((y - y.mean()) ** 2).sum())
    return dict(n=int(len(y)), mae=float(np.abs(e).mean()), rmse=float(np.sqrt((e ** 2).mean())),
                r2=float(1 - (e ** 2).sum() / ss_tot) if ss_tot > 0 else float("nan"),
                bias=float(e.mean()), p90_abs=float(np.percentile(np.abs(e), 90)))


def evaluate(win, part, predictor, horizons=EVAL_HORIZONS, stride=1, max_origins=None):
    """{h: metrics} for a predictor(win, idx, h) on the origins of `part`."""
    out = {}
    for h in horizons:
        idx = np.flatnonzero(win.mask(part, h))[::stride]
        if max_origins:
            idx = idx[:: max(1, len(idx) // max_origins)]
        if len(idx) == 0:
            continue
        out[h] = metrics(win.future[idx, h - 1], predictor(win, idx, h))
    return out


def tree_stats(model):
    nodes = [e.tree_.node_count for e in model.estimators_]
    depth = [e.tree_.max_depth for e in model.estimators_]
    return dict(trees=len(nodes), total_nodes=int(sum(nodes)), max_nodes_per_tree=int(max(nodes)),
                leaves=int(sum(e.tree_.n_leaves for e in model.estimators_)), max_depth=int(max(depth)),
                features=N_FEATURES)
