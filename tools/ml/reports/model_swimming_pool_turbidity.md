# Model swimming_pool/turbidity (generated)

* Source: `synthetic_swimming_pool_turbidity` · unit: NTU · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` · trees 10, nodes 1270, max depth 12, max nodes/tree 127
* **Status: EXPERIMENTAL** · validated horizon: 0 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 0.1 .. 1.14; test origins outside it (24 h): 0

## Test period (from 2025-11-07), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 0.0324 | 0.04149 | 0.876 | 0.00354 | 0.06823 | 0.0342 | 0.07486 | 0.03169 | 1313 |
| 6 h | 0.05135 | 0.07549 | 0.592 | 0.0087 | 0.1142 | 0.05467 | 0.07497 | 0.05547 | 1308 |
| 24 h | 0.07734 | 0.1124 | 0.105 | 0.0187 | 0.1491 | 0.07548 | 0.07548 | 0.07886 | 1290 |
| 72 h | 0.0984 | 0.1429 | -0.407 | 0.0259 | 0.2286 | 0.1109 | 0.1109 | 0.121 | 1242 |
| 168 h | 0.09995 | 0.1327 | -0.344 | 0.0422 | 0.1973 | 0.1048 | 0.1048 | 0.1169 | 1146 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 0.0324 | 0.04149 |
| 2 h | 0.03615 | 0.04881 |
| 3 h | 0.04018 | 0.05637 |
| 6 h | 0.05135 | 0.07549 |
| 12 h | 0.06823 | 0.1002 |
| 24 h | 0.07734 | 0.1124 |
| 36 h | 0.09002 | 0.1285 |
| 48 h | 0.09284 | 0.1327 |
| 72 h | 0.0984 | 0.1429 |
| 96 h | 0.09692 | 0.1398 |
| 120 h | 0.0984 | 0.138 |
| 144 h | 0.1003 | 0.1376 |
| 168 h | 0.09995 | 0.1327 |

## Hyperparameter search (validation 2025-09-13 .. 2025-11-07; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9386 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9362 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.9313 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.9353 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 0.9312 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.9300 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.9294 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
