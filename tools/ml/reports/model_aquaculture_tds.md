# Model aquaculture/tds (generated)

* Source: `synthetic_aquaculture_tds` · unit: ppm_ec_x0.5 · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` · trees 10, nodes 1270, max depth 11, max nodes/tree 127
* **Status: AVAILABLE** · validated horizon: 24 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 278 .. 607; test origins outside it (24 h): 0

## Test period (from 2025-11-07), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 3.683 | 4.645 | 0.972 | 0.353 | 7.468 | 4.627 | 6.241 | 3.776 | 1313 |
| 6 h | 3.982 | 5.234 | 0.964 | 0.796 | 8.112 | 4.96 | 6.234 | 4.225 | 1308 |
| 24 h | 5.648 | 7.896 | 0.916 | 2.31 | 13.11 | 6.246 | 6.246 | 5.676 | 1290 |
| 72 h | 10.19 | 14.41 | 0.678 | 7.17 | 22.34 | 9.957 | 9.957 | 9.62 | 1242 |
| 168 h | 18.46 | 23.83 | -0.563 | 16.2 | 43.9 | 16.7 | 16.7 | 16.42 | 1146 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 3.683 | 4.645 |
| 2 h | 3.723 | 4.747 |
| 3 h | 3.783 | 4.833 |
| 6 h | 3.982 | 5.234 |
| 12 h | 4.595 | 6.308 |
| 24 h | 5.648 | 7.896 |
| 36 h | 6.876 | 9.784 |
| 48 h | 8.041 | 11.45 |
| 72 h | 10.19 | 14.41 |
| 96 h | 12.3 | 16.98 |
| 120 h | 14.43 | 19.33 |
| 144 h | 16.4 | 21.59 |
| 168 h | 18.46 | 23.83 |

## Hyperparameter search (validation 2025-09-13 .. 2025-11-07; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9017 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.8970 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.8980 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.8972 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 0.9010 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.8980 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.8967 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
