# Model aquaculture/ph (generated)

* Source: `ts_3068471_smart_aquaculture_platform` · unit: pH · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` · trees 20, nodes 5100, max depth 20, max nodes/tree 255
* **Status: EXPERIMENTAL** · validated horizon: 0 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 7.378 .. 9.265; test origins outside it (24 h): 0

## Test period (from 2026-10-24), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 0.00926 | 0.01296 | 0.941 | -0.000977 | 0.01976 | 0.01274 | 0.03391 | 0.01164 | 252 |
| 6 h | 0.0361 | 0.04616 | 0.263 | 0.00153 | 0.0737 | 0.05782 | 0.0333 | 0.05825 | 247 |
| 24 h | 0.03812 | 0.04768 | 0.179 | 0.00722 | 0.0819 | 0.03082 | 0.03082 | 0.03866 | 229 |
| 72 h | 0.04971 | 0.0611 | -0.274 | 0.0146 | 0.1031 | 0.03508 | 0.03508 | 0.04114 | 181 |
| 168 h | 0.06407 | 0.08019 | -2.318 | 0.0432 | 0.1438 | 0.02557 | 0.02557 | 0.02957 | 85 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 0.00926 | 0.01296 |
| 2 h | 0.01579 | 0.02103 |
| 3 h | 0.02158 | 0.02862 |
| 6 h | 0.0361 | 0.04616 |
| 12 h | 0.04948 | 0.05909 |
| 24 h | 0.03812 | 0.04768 |
| 36 h | 0.05683 | 0.07105 |
| 48 h | 0.04559 | 0.056 |
| 72 h | 0.04971 | 0.0611 |
| 96 h | 0.05441 | 0.06597 |
| 120 h | 0.0658 | 0.08247 |
| 144 h | 0.0593 | 0.07387 |
| 168 h | 0.06407 | 0.08019 |

## Hyperparameter search (validation 2026-09-22 .. 2026-10-24; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 1.3270 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 1.3475 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 1.2602 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 1.2617 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 1.2657 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 1.2851 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 1.2575 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
