# Model natural_freshwater/temperature (generated)

* Source: `usgs_07143672_2015_2019` · unit: degC · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` · trees 20, nodes 5100, max depth 15, max nodes/tree 255
* **Status: EXPERIMENTAL** · validated horizon: 0 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: -0.2 .. 33.3; test origins outside it (24 h): 0

## Test period (from 2019-07-01), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 0.1009 | 0.1341 | 1.000 | -0.00378 | 0.2056 | 0.1695 | 0.907 | 0.1553 | 4244 |
| 6 h | 0.5985 | 0.7618 | 0.993 | 0.0832 | 1.239 | 0.8506 | 0.9068 | 0.8701 | 4229 |
| 24 h | 0.9265 | 1.264 | 0.979 | 0.245 | 2.106 | 0.9044 | 0.9044 | 1.009 | 4182 |
| 72 h | 1.564 | 1.974 | 0.950 | 0.571 | 3.23 | 1.522 | 1.522 | 1.631 | 4086 |
| 168 h | 2.216 | 2.879 | 0.893 | 1.22 | 4.763 | 2.094 | 2.094 | 2.167 | 3894 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 0.1009 | 0.1341 |
| 2 h | 0.1782 | 0.2394 |
| 3 h | 0.2903 | 0.3811 |
| 6 h | 0.5985 | 0.7618 |
| 12 h | 0.8277 | 1.044 |
| 24 h | 0.9265 | 1.264 |
| 36 h | 1.416 | 1.779 |
| 48 h | 1.384 | 1.769 |
| 72 h | 1.564 | 1.974 |
| 96 h | 1.737 | 2.188 |
| 120 h | 1.913 | 2.426 |
| 144 h | 2.058 | 2.662 |
| 168 h | 2.216 | 2.879 |

## Hyperparameter search (validation 2019-01-01 .. 2019-07-01; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.8696 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.8636 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.8534 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.8539 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 0.8580 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.8478 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.8459 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
