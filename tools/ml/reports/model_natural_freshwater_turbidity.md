# Model natural_freshwater/turbidity (generated)

* Source: `usgs_07143672_2015_2019` · unit: FNU · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` · trees 10, nodes 1270, max depth 18, max nodes/tree 127
* **Status: EXPERIMENTAL** · validated horizon: 0 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 3.6 .. 1270; test origins outside it (24 h): 0

## Test period (from 2019-07-01), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 2.87 | 10.49 | 0.971 | 0.545 | 5.278 | 2.442 | 16.19 | 2.466 | 3335 |
| 6 h | 7.957 | 24.08 | 0.842 | 1.55 | 14.67 | 7.623 | 15.59 | 7.642 | 3275 |
| 24 h | 16.2 | 35.1 | 0.570 | 6.57 | 36.94 | 13.29 | 13.29 | 13.82 | 3072 |
| 72 h | 31.44 | 44.11 | -0.590 | 23.7 | 61.41 | 17.2 | 17.2 | 18.71 | 2633 |
| 168 h | 44.51 | 55.09 | -4.414 | 35.5 | 83.28 | 18.81 | 18.81 | 19.67 | 1952 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 2.87 | 10.49 |
| 2 h | 4.253 | 14.69 |
| 3 h | 5.276 | 17.13 |
| 6 h | 7.957 | 24.08 |
| 12 h | 11.47 | 29.6 |
| 24 h | 16.2 | 35.1 |
| 36 h | 21.43 | 38.31 |
| 48 h | 25.67 | 40.2 |
| 72 h | 31.44 | 44.11 |
| 96 h | 35.19 | 47.06 |
| 120 h | 38.79 | 49.89 |
| 144 h | 41.64 | 52.41 |
| 168 h | 44.51 | 55.09 |

## Hyperparameter search (validation 2019-01-01 .. 2019-07-01; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9109 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9092 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.9272 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.9230 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 0.9362 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.9367 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.9332 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
