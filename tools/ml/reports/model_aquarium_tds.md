# Model aquarium/tds (generated)

* Source: `synthetic_aquarium_tds` · unit: ppm_ec_x0.5 · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` · trees 30, nodes 7650, max depth 23, max nodes/tree 255
* **Status: EXPERIMENTAL** · validated horizon: 0 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 207 .. 234; test origins outside it (24 h): 0

## Test period (from 2025-11-07), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 0.5097 | 1.034 | 0.952 | 0.0455 | 0.9384 | 0.5034 | 2.641 | 0.5605 | 1313 |
| 6 h | 0.934 | 2.188 | 0.783 | 0.204 | 1.341 | 0.9388 | 2.644 | 0.9884 | 1308 |
| 24 h | 2.518 | 3.898 | 0.258 | 0.526 | 8.177 | 2.657 | 2.657 | 2.684 | 1290 |
| 72 h | 3.286 | 4.12 | 0.042 | 1.23 | 6.479 | 5.469 | 5.469 | 5.749 | 1242 |
| 168 h | 1.268 | 1.615 | 0.847 | 0.865 | 2.625 | 1.479 | 1.479 | 2.159 | 1146 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 0.5097 | 1.034 |
| 2 h | 0.6046 | 1.353 |
| 3 h | 0.676 | 1.592 |
| 6 h | 0.934 | 2.188 |
| 12 h | 1.528 | 2.981 |
| 24 h | 2.518 | 3.898 |
| 36 h | 3.164 | 4.324 |
| 48 h | 3.611 | 4.523 |
| 72 h | 3.286 | 4.12 |
| 96 h | 2.082 | 2.645 |
| 120 h | 1.528 | 1.954 |
| 144 h | 1.989 | 2.341 |
| 168 h | 1.268 | 1.615 |

## Hyperparameter search (validation 2025-09-13 .. 2025-11-07; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 1.1218 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 1.0949 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 1.0588 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 1.0682 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 0.9753 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 1.0304 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 1.0245 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
