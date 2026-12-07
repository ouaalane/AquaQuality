# Model aquarium/turbidity (generated)

* Source: `synthetic_aquarium_turbidity` · unit: NTU · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` · trees 30, nodes 7650, max depth 18, max nodes/tree 255
* **Status: AVAILABLE** · validated horizon: 168 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 0.76 .. 10.23; test origins outside it (24 h): 0

## Test period (from 2025-11-07), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 0.1586 | 0.3497 | 0.736 | -0.032 | 0.2982 | 0.2216 | 0.2889 | 0.2248 | 1313 |
| 6 h | 0.2606 | 0.4409 | 0.581 | 0.0146 | 0.5272 | 0.4654 | 0.2897 | 0.4764 | 1308 |
| 24 h | 0.2582 | 0.5022 | 0.461 | -0.0177 | 0.5532 | 0.2924 | 0.2924 | 0.3017 | 1290 |
| 72 h | 0.3327 | 0.6158 | 0.168 | 0.00847 | 1.233 | 0.4284 | 0.4284 | 0.4381 | 1242 |
| 168 h | 0.6105 | 0.8177 | -0.457 | 0.0878 | 1.359 | 0.6361 | 0.6361 | 0.6394 | 1146 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 0.1586 | 0.3497 |
| 2 h | 0.2106 | 0.4078 |
| 3 h | 0.2305 | 0.4171 |
| 6 h | 0.2606 | 0.4409 |
| 12 h | 0.2717 | 0.4686 |
| 24 h | 0.2582 | 0.5022 |
| 36 h | 0.3694 | 0.6004 |
| 48 h | 0.2918 | 0.5782 |
| 72 h | 0.3327 | 0.6158 |
| 96 h | 0.4006 | 0.6759 |
| 120 h | 0.4747 | 0.7383 |
| 144 h | 0.5483 | 0.7884 |
| 168 h | 0.6105 | 0.8177 |

## Hyperparameter search (validation 2025-09-13 .. 2025-11-07; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.8433 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.8339 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.7964 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.7923 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 0.7684 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.7723 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.7660 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
