# Model swimming_pool/ph (generated)

* Source: `synthetic_swimming_pool_ph` · unit: pH · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` · trees 10, nodes 1270, max depth 16, max nodes/tree 127
* **Status: EXPERIMENTAL** · validated horizon: 0 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 7.12 .. 7.79; test origins outside it (24 h): 0

## Test period (from 2025-11-07), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 0.01225 | 0.0193 | 0.948 | 0.000308 | 0.02359 | 0.01206 | 0.04299 | 0.01119 | 1313 |
| 6 h | 0.01962 | 0.03579 | 0.819 | 0.000175 | 0.03442 | 0.01785 | 0.04303 | 0.01782 | 1308 |
| 24 h | 0.04806 | 0.06815 | 0.311 | 0.00313 | 0.09287 | 0.04319 | 0.04319 | 0.04304 | 1290 |
| 72 h | 0.08247 | 0.1006 | -0.471 | 0.00485 | 0.1621 | 0.084 | 0.084 | 0.08632 | 1242 |
| 168 h | 0.1109 | 0.1334 | -1.460 | 0.00136 | 0.2157 | 0.1154 | 0.1154 | 0.1218 | 1146 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 0.01225 | 0.0193 |
| 2 h | 0.01321 | 0.02322 |
| 3 h | 0.01472 | 0.02675 |
| 6 h | 0.01962 | 0.03579 |
| 12 h | 0.03056 | 0.04932 |
| 24 h | 0.04806 | 0.06815 |
| 36 h | 0.06054 | 0.07953 |
| 48 h | 0.06963 | 0.0881 |
| 72 h | 0.08247 | 0.1006 |
| 96 h | 0.09184 | 0.1088 |
| 120 h | 0.1032 | 0.1189 |
| 144 h | 0.1097 | 0.1269 |
| 168 h | 0.1109 | 0.1334 |

## Hyperparameter search (validation 2025-09-13 .. 2025-11-07; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 1.0263 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 1.0129 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 1.0312 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 1.0268 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 1.0248 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 1.0230 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 1.0139 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
