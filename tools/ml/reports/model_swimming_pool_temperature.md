# Model swimming_pool/temperature (generated)

* Source: `ts_693430_es_pool_spain` · unit: degC · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` · trees 20, nodes 2540, max depth 16, max nodes/tree 127
* **Status: EXPERIMENTAL** · validated horizon: 0 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 12.12 .. 35.98; test origins outside it (24 h): 385

## Test period (from 2022-02-22), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 0.8332 | 1.487 | 0.908 | 0.0354 | 1.876 | 0.8264 | 2.266 | 0.8343 | 586 |
| 6 h | 2.945 | 3.991 | 0.303 | 0.141 | 6.126 | 3.26 | 2.299 | 3.443 | 566 |
| 24 h | 2.86 | 3.657 | 0.355 | 0.33 | 5.943 | 2.384 | 2.384 | 2.595 | 512 |
| 72 h | 4.446 | 5.498 | -0.624 | 0.552 | 8.747 | 3.957 | 3.957 | 4.069 | 439 |
| 168 h | 5.279 | 6.824 | -1.903 | 2.59 | 11.24 | 4.313 | 4.313 | 4.394 | 343 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 0.8332 | 1.487 |
| 2 h | 1.436 | 2.498 |
| 3 h | 1.919 | 3.149 |
| 6 h | 2.945 | 3.991 |
| 12 h | 3.937 | 4.85 |
| 24 h | 2.86 | 3.657 |
| 36 h | 4.129 | 5.042 |
| 48 h | 3.768 | 4.698 |
| 72 h | 4.446 | 5.498 |
| 96 h | 5.061 | 6.188 |
| 120 h | 5.262 | 6.406 |
| 144 h | 5.195 | 6.576 |
| 168 h | 5.279 | 6.824 |

## Hyperparameter search (validation 2021-12-05 .. 2022-02-22; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 1.0791 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 1.0582 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 1.0651 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 1.0540 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 1.0622 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 1.1128 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 1.0652 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
