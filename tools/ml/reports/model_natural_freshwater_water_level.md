# Model natural_freshwater/water_level (generated)

* Source: `usgs_07143672_2015_2019` · unit: cm · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` · trees 30, nodes 7650, max depth 19, max nodes/tree 255
* **Status: EXPERIMENTAL** · validated horizon: 0 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 168.6 .. 825.8; test origins outside it (24 h): 0

## Test period (from 2019-07-01), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 0.6036 | 1.778 | 0.998 | 0.219 | 1.124 | 0.5372 | 9.681 | 0.3255 | 4422 |
| 6 h | 1.881 | 6.053 | 0.976 | 0.481 | 3.008 | 3.007 | 9.653 | 2.126 | 4417 |
| 24 h | 8.269 | 23.38 | 0.638 | 0.868 | 19.66 | 9.569 | 9.569 | 9.08 | 4399 |
| 72 h | 22.48 | 42.43 | -0.192 | 8.1 | 45.86 | 16.65 | 16.65 | 21.67 | 4351 |
| 168 h | 26.1 | 44.23 | -0.469 | 13.3 | 44.24 | 15.47 | 15.47 | 22.13 | 4255 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 0.6036 | 1.778 |
| 2 h | 0.7428 | 2.145 |
| 3 h | 0.9352 | 2.8 |
| 6 h | 1.881 | 6.053 |
| 12 h | 4.202 | 12.96 |
| 24 h | 8.269 | 23.38 |
| 36 h | 12.34 | 30.31 |
| 48 h | 18.16 | 37 |
| 72 h | 22.48 | 42.43 |
| 96 h | 24.26 | 43.83 |
| 120 h | 24.67 | 43.7 |
| 144 h | 24.82 | 43.86 |
| 168 h | 26.1 | 44.23 |

## Hyperparameter search (validation 2019-01-01 .. 2019-07-01; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9196 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9027 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.9012 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.8986 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 0.8822 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.8774 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.8777 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
