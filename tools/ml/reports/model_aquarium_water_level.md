# Model aquarium/water_level (generated)

* Source: `synthetic_aquarium_water_level` · unit: cm · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` · trees 30, nodes 7650, max depth 20, max nodes/tree 255
* **Status: AVAILABLE** · validated horizon: 168 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 33.91 .. 40.06; test origins outside it (24 h): 1

## Test period (from 2025-11-07), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 0.0883 | 0.4159 | 0.340 | 0.00985 | 0.09488 | 0.108 | 0.4783 | 0.1539 | 1313 |
| 6 h | 0.1677 | 0.4661 | 0.174 | -0.00174 | 0.3536 | 0.1947 | 0.4791 | 0.247 | 1308 |
| 24 h | 0.1699 | 0.4358 | 0.284 | -0.0242 | 0.2955 | 0.4818 | 0.4818 | 0.5381 | 1290 |
| 72 h | 0.1242 | 0.3982 | 0.370 | -0.00779 | 0.205 | 0.4768 | 0.4768 | 0.5498 | 1242 |
| 168 h | 0.1356 | 0.2844 | 0.693 | 0.0792 | 0.2132 | 0.4244 | 0.4244 | 0.5078 | 1146 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 0.0883 | 0.4159 |
| 2 h | 0.1024 | 0.4276 |
| 3 h | 0.1217 | 0.4318 |
| 6 h | 0.1677 | 0.4661 |
| 12 h | 0.2212 | 0.495 |
| 24 h | 0.1699 | 0.4358 |
| 36 h | 0.1469 | 0.4439 |
| 48 h | 0.1194 | 0.4097 |
| 72 h | 0.1242 | 0.3982 |
| 96 h | 0.1721 | 0.412 |
| 120 h | 0.2762 | 0.4699 |
| 144 h | 0.2052 | 0.4358 |
| 168 h | 0.1356 | 0.2844 |

## Hyperparameter search (validation 2025-09-13 .. 2025-11-07; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.7131 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.7171 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.6644 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.6643 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 0.5351 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.6229 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.6050 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
