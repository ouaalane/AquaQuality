# Model aquaculture/temperature (generated)

* Source: `ts_3068471_smart_aquaculture_platform` · unit: degC · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` · trees 10, nodes 1270, max depth 16, max nodes/tree 127
* **Status: AVAILABLE** · validated horizon: 24 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 26.35 .. 41.17; test origins outside it (24 h): 0

## Test period (from 2026-10-19), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 0.05794 | 0.08498 | 0.949 | 0.008 | 0.1282 | 0.06105 | 0.3542 | 0.06161 | 303 |
| 6 h | 0.2276 | 0.3234 | 0.256 | 0.00601 | 0.5509 | 0.2431 | 0.359 | 0.2564 | 293 |
| 24 h | 0.3704 | 0.4554 | -0.362 | -0.0567 | 0.7418 | 0.3741 | 0.3741 | 0.4132 | 257 |
| 72 h | 0.5555 | 0.6684 | -1.338 | -0.219 | 1.098 | 0.5546 | 0.5546 | 0.5949 | 188 |
| 168 h | 0.5271 | 0.6215 | -2.647 | -0.379 | 0.9428 | 0.5565 | 0.5565 | 0.5676 | 92 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 0.05794 | 0.08498 |
| 2 h | 0.09977 | 0.1482 |
| 3 h | 0.1375 | 0.2 |
| 6 h | 0.2276 | 0.3234 |
| 12 h | 0.3171 | 0.4166 |
| 24 h | 0.3704 | 0.4554 |
| 36 h | 0.4016 | 0.5279 |
| 48 h | 0.4805 | 0.5966 |
| 72 h | 0.5555 | 0.6684 |
| 96 h | 0.4597 | 0.5898 |
| 120 h | 0.4853 | 0.592 |
| 144 h | 0.4598 | 0.5543 |
| 168 h | 0.5271 | 0.6215 |

## Hyperparameter search (validation 2026-09-11 .. 2026-10-19; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9863 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9681 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.9774 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.9705 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 0.9786 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.9855 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.9787 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
