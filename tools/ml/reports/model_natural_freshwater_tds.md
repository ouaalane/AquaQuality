# Model natural_freshwater/tds (generated)

* Source: `usgs_07143672_2015_2019` · unit: ppm_ec_x0.5 · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` · trees 20, nodes 5100, max depth 21, max nodes/tree 255
* **Status: AVAILABLE** · validated horizon: 24 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 42 .. 1000; test origins outside it (24 h): 0

## Test period (from 2019-07-01), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 2.146 | 7.595 | 0.996 | -0.135 | 4.302 | 2.204 | 23.07 | 2.091 | 4211 |
| 6 h | 8.212 | 24.3 | 0.964 | -1.13 | 16.3 | 9.823 | 22.9 | 9.508 | 4196 |
| 24 h | 19.9 | 43.84 | 0.881 | -2.51 | 46.98 | 22.54 | 22.54 | 23.22 | 4149 |
| 72 h | 46.95 | 77.05 | 0.625 | -13.9 | 115.5 | 40.64 | 40.64 | 42.81 | 4053 |
| 168 h | 81.2 | 117.1 | 0.149 | -26.9 | 204 | 60.01 | 60.01 | 61.21 | 3861 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 2.146 | 7.595 |
| 2 h | 3.626 | 12.94 |
| 3 h | 4.913 | 16.72 |
| 6 h | 8.212 | 24.3 |
| 12 h | 13.65 | 34.65 |
| 24 h | 19.9 | 43.84 |
| 36 h | 24.75 | 51.09 |
| 48 h | 30.06 | 59.28 |
| 72 h | 46.95 | 77.05 |
| 96 h | 59.72 | 92.24 |
| 120 h | 69.06 | 104.4 |
| 144 h | 74.99 | 110.8 |
| 168 h | 81.2 | 117.1 |

## Hyperparameter search (validation 2019-01-01 .. 2019-07-01; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9518 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9454 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.9289 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.9249 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 0.9247 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.9309 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.9297 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
