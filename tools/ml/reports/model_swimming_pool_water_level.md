# Model swimming_pool/water_level (generated)

* Source: `synthetic_swimming_pool_water_level` · unit: cm · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` · trees 30, nodes 7650, max depth 18, max nodes/tree 255
* **Status: EXPERIMENTAL** · validated horizon: 0 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 137.9 .. 142.2; test origins outside it (24 h): 0

## Test period (from 2025-11-07), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 0.05598 | 0.07223 | 0.990 | -0.00394 | 0.1112 | 0.06074 | 0.197 | 0.0536 | 1313 |
| 6 h | 0.07667 | 0.1379 | 0.965 | -0.0148 | 0.1385 | 0.08511 | 0.197 | 0.08293 | 1308 |
| 24 h | 0.2001 | 0.3672 | 0.756 | -0.0463 | 0.4452 | 0.1973 | 0.1973 | 0.2106 | 1290 |
| 72 h | 0.4866 | 0.701 | 0.123 | -0.0873 | 1.259 | 0.4359 | 0.4359 | 0.4733 | 1242 |
| 168 h | 0.7686 | 0.9428 | -0.698 | -0.209 | 1.661 | 0.7304 | 0.7304 | 0.8013 | 1146 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 0.05598 | 0.07223 |
| 2 h | 0.05785 | 0.08252 |
| 3 h | 0.06236 | 0.09537 |
| 6 h | 0.07667 | 0.1379 |
| 12 h | 0.1134 | 0.2235 |
| 24 h | 0.2001 | 0.3672 |
| 36 h | 0.2787 | 0.471 |
| 48 h | 0.356 | 0.5617 |
| 72 h | 0.4866 | 0.701 |
| 96 h | 0.5885 | 0.8045 |
| 120 h | 0.6734 | 0.8763 |
| 144 h | 0.7183 | 0.8981 |
| 168 h | 0.7686 | 0.9428 |

## Hyperparameter search (validation 2025-09-13 .. 2025-11-07; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9493 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9474 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.9323 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.9324 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 0.9067 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.9103 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.9132 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
