# Model aquarium/ph (generated)

* Source: `ts_179762_easy_aqua_tester` · unit: pH · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` · trees 30, nodes 7650, max depth 22, max nodes/tree 255
* **Status: AVAILABLE** · validated horizon: 24 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 3.16 .. 13.45; test origins outside it (24 h): 0

## Test period (from 2019-04-05), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 0.01247 | 0.018 | 0.901 | -5.64e-05 | 0.03158 | 0.0164 | 0.01846 | 0.01314 | 2507 |
| 6 h | 0.01319 | 0.01971 | 0.881 | 0.000856 | 0.03273 | 0.01686 | 0.01854 | 0.01387 | 2487 |
| 24 h | 0.01597 | 0.02638 | 0.787 | 0.00112 | 0.03725 | 0.01871 | 0.01871 | 0.01566 | 2415 |
| 72 h | 0.02352 | 0.04533 | 0.351 | 0.000225 | 0.05105 | 0.02135 | 0.02135 | 0.01884 | 2223 |
| 168 h | 0.03908 | 0.07368 | -0.959 | 0.00198 | 0.1043 | 0.02863 | 0.02863 | 0.02581 | 1915 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 0.01247 | 0.018 |
| 2 h | 0.0126 | 0.01843 |
| 3 h | 0.01276 | 0.01869 |
| 6 h | 0.01319 | 0.01971 |
| 12 h | 0.01399 | 0.02143 |
| 24 h | 0.01597 | 0.02638 |
| 36 h | 0.0175 | 0.02966 |
| 48 h | 0.01947 | 0.03449 |
| 72 h | 0.02352 | 0.04533 |
| 96 h | 0.02772 | 0.05389 |
| 120 h | 0.03168 | 0.0614 |
| 144 h | 0.03569 | 0.06809 |
| 168 h | 0.03908 | 0.07368 |

## Hyperparameter search (validation 2018-12-10 .. 2019-04-05; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.8576 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.8603 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.8690 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.8518 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 0.8147 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.8362 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.8270 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
