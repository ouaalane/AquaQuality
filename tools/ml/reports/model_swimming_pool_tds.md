# Model swimming_pool/tds (generated)

* Source: `synthetic_swimming_pool_tds` · unit: ppm_ec_x0.5 · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` · trees 10, nodes 1270, max depth 11, max nodes/tree 127
* **Status: EXPERIMENTAL** · validated horizon: 0 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 213 .. 459; test origins outside it (24 h): 0

## Test period (from 2025-11-07), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 0.4937 | 0.6601 | 0.990 | 0.0256 | 1.058 | 0.4737 | 1.546 | 0.4781 | 1313 |
| 6 h | 0.7322 | 1.104 | 0.973 | 0.192 | 1.531 | 0.685 | 1.547 | 0.7023 | 1308 |
| 24 h | 1.632 | 2.728 | 0.831 | 0.635 | 3.931 | 1.558 | 1.558 | 1.479 | 1290 |
| 72 h | 4.085 | 6.534 | -0.125 | 2.03 | 7.463 | 3.648 | 3.648 | 3.589 | 1242 |
| 168 h | 7.146 | 11.02 | -5.789 | 4.63 | 25.44 | 6.431 | 6.431 | 6.631 | 1146 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 0.4937 | 0.6601 |
| 2 h | 0.5423 | 0.7113 |
| 3 h | 0.5829 | 0.8015 |
| 6 h | 0.7322 | 1.104 |
| 12 h | 1.006 | 1.666 |
| 24 h | 1.632 | 2.728 |
| 36 h | 2.359 | 3.875 |
| 48 h | 2.988 | 4.88 |
| 72 h | 4.085 | 6.534 |
| 96 h | 4.846 | 7.805 |
| 120 h | 5.726 | 9.088 |
| 144 h | 6.467 | 10.16 |
| 168 h | 7.146 | 11.02 |

## Hyperparameter search (validation 2025-09-13 .. 2025-11-07; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.8783 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.8726 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.8763 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.8749 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 0.9002 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.8759 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.8746 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
