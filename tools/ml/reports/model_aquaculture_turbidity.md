# Model aquaculture/turbidity (generated)

* Source: `synthetic_aquaculture_turbidity` · unit: NTU · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` · trees 20, nodes 5100, max depth 21, max nodes/tree 255
* **Status: EXPERIMENTAL** · validated horizon: 0 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 2.66 .. 184.7; test origins outside it (24 h): 0

## Test period (from 2025-11-07), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 1.705 | 2.996 | 0.982 | -0.119 | 3.053 | 1.65 | 10.82 | 1.631 | 1313 |
| 6 h | 5.59 | 9.383 | 0.824 | 0.457 | 12.14 | 5.443 | 10.84 | 5.526 | 1308 |
| 24 h | 12.17 | 19.13 | 0.278 | 0.441 | 28.82 | 10.95 | 10.95 | 12.15 | 1290 |
| 72 h | 15.57 | 23.97 | -0.092 | 0.637 | 36.46 | 18.85 | 18.85 | 23.18 | 1242 |
| 168 h | 17.34 | 24.96 | -0.267 | 2.29 | 35.77 | 19.37 | 19.37 | 24.48 | 1146 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 1.705 | 2.996 |
| 2 h | 2.486 | 4.532 |
| 3 h | 3.493 | 5.963 |
| 6 h | 5.59 | 9.383 |
| 12 h | 8.382 | 14.41 |
| 24 h | 12.17 | 19.13 |
| 36 h | 14.53 | 22.44 |
| 48 h | 15.54 | 23.22 |
| 72 h | 15.57 | 23.97 |
| 96 h | 15.23 | 23.64 |
| 120 h | 16.79 | 24.85 |
| 144 h | 17.95 | 25.63 |
| 168 h | 17.34 | 24.96 |

## Hyperparameter search (validation 2025-09-13 .. 2025-11-07; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.8960 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.8906 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.8706 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.8709 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 0.8624 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.8741 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.8643 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
