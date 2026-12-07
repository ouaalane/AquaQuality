# Model natural_freshwater/ph (generated)

* Source: `usgs_07143672_2015_2019` · unit: pH · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` · trees 10, nodes 1270, max depth 15, max nodes/tree 127
* **Status: EXPERIMENTAL** · validated horizon: 0 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 6.8 .. 8.9; test origins outside it (24 h): 0

## Test period (from 2019-07-01), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 0.02388 | 0.03887 | 0.980 | 0.000248 | 0.08346 | 0.01618 | 0.06772 | 0.01949 | 4098 |
| 6 h | 0.06359 | 0.08662 | 0.898 | 0.0018 | 0.1347 | 0.07785 | 0.06764 | 0.08347 | 4073 |
| 24 h | 0.07837 | 0.1201 | 0.805 | -8.96e-05 | 0.1761 | 0.06797 | 0.06797 | 0.07959 | 3990 |
| 72 h | 0.1306 | 0.2006 | 0.440 | -0.00518 | 0.3004 | 0.1256 | 0.1256 | 0.1359 | 3798 |
| 168 h | 0.1755 | 0.2555 | 0.081 | 0.00423 | 0.4192 | 0.1678 | 0.1678 | 0.1785 | 3414 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 0.02388 | 0.03887 |
| 2 h | 0.03487 | 0.05125 |
| 3 h | 0.04353 | 0.06173 |
| 6 h | 0.06359 | 0.08662 |
| 12 h | 0.07755 | 0.1071 |
| 24 h | 0.07837 | 0.1201 |
| 36 h | 0.1172 | 0.1657 |
| 48 h | 0.1086 | 0.1693 |
| 72 h | 0.1306 | 0.2006 |
| 96 h | 0.1458 | 0.2216 |
| 120 h | 0.1577 | 0.2382 |
| 144 h | 0.1646 | 0.248 |
| 168 h | 0.1755 | 0.2555 |

## Hyperparameter search (validation 2019-01-01 .. 2019-07-01; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 1.0748 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 1.0648 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 1.0697 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 1.0686 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 1.0705 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 1.0765 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 1.0751 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
