# Model aquaculture/water_level (generated)

* Source: `synthetic_aquaculture_water_level` · unit: cm · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` · trees 10, nodes 1270, max depth 16, max nodes/tree 127
* **Status: EXPERIMENTAL** · validated horizon: 0 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 114.8 .. 125.3; test origins outside it (24 h): 0

## Test period (from 2025-11-07), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 0.1306 | 0.1677 | 0.992 | -0.00545 | 0.2675 | 0.1274 | 0.5345 | 0.1137 | 1313 |
| 6 h | 0.2091 | 0.3444 | 0.966 | -0.0114 | 0.4659 | 0.2031 | 0.5352 | 0.195 | 1308 |
| 24 h | 0.5801 | 0.9508 | 0.745 | 0.00143 | 1.433 | 0.537 | 0.537 | 0.5746 | 1290 |
| 72 h | 1.303 | 1.685 | 0.225 | -0.101 | 2.602 | 1.19 | 1.19 | 1.321 | 1242 |
| 168 h | 1.993 | 2.399 | -0.558 | -0.368 | 4.14 | 1.943 | 1.943 | 2.116 | 1146 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 0.1306 | 0.1677 |
| 2 h | 0.1431 | 0.1964 |
| 3 h | 0.1568 | 0.2289 |
| 6 h | 0.2091 | 0.3444 |
| 12 h | 0.3284 | 0.573 |
| 24 h | 0.5801 | 0.9508 |
| 36 h | 0.809 | 1.21 |
| 48 h | 1.023 | 1.422 |
| 72 h | 1.303 | 1.685 |
| 96 h | 1.451 | 1.834 |
| 120 h | 1.646 | 2.039 |
| 144 h | 1.808 | 2.236 |
| 168 h | 1.993 | 2.399 |

## Hyperparameter search (validation 2025-09-13 .. 2025-11-07; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9634 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9625 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.9654 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.9665 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 0.9934 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.9671 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.9581 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
