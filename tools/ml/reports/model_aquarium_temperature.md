# Model aquarium/temperature (generated)

* Source: `ts_119734_reef_tank_monitor` · unit: degC · eligibility: READY_FOR_EXPERIMENTAL_TRAINING
* Strategy: horizon-conditioned Random Forest, target = (future - latest hourly mean) / sqrt(offset)
* Chosen configuration: `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` · trees 20, nodes 5100, max depth 20, max nodes/tree 255
* **Status: EXPERIMENTAL** · validated horizon: 0 h (largest tier where RF MAE <= persistence MAE at every evaluated horizon on the test period)
* Training value range: 22.1 .. 28.44; test origins outside it (24 h): 0

## Test period (from 2019-12-05), never used for selection

| Horizon | RF MAE | RF RMSE | RF R² | RF bias | RF p90 | Persistence MAE | Seasonal 24 h MAE | Holt MAE | n |
|---|---|---|---|---|---|---|---|---|---|
| 1 h | 0.06045 | 0.08344 | 0.933 | 0.00137 | 0.1251 | 0.05998 | 0.2175 | 0.05982 | 5005 |
| 6 h | 0.1584 | 0.209 | 0.579 | -0.00607 | 0.343 | 0.1904 | 0.2177 | 0.1973 | 4995 |
| 24 h | 0.1996 | 0.2653 | 0.322 | -0.011 | 0.449 | 0.2173 | 0.2173 | 0.2364 | 4959 |
| 72 h | 0.2271 | 0.3056 | 0.104 | -0.0256 | 0.5261 | 0.2592 | 0.2592 | 0.2785 | 4863 |
| 168 h | 0.2497 | 0.337 | -0.115 | -0.0418 | 0.5854 | 0.2756 | 0.2756 | 0.2935 | 4671 |

## Error progression (RF, test)

| Horizon | MAE | RMSE |
|---|---|---|
| 1 h | 0.06045 | 0.08344 |
| 2 h | 0.08617 | 0.1163 |
| 3 h | 0.1088 | 0.1438 |
| 6 h | 0.1584 | 0.209 |
| 12 h | 0.1962 | 0.2613 |
| 24 h | 0.1996 | 0.2653 |
| 36 h | 0.2255 | 0.3042 |
| 48 h | 0.2227 | 0.2959 |
| 72 h | 0.2271 | 0.3056 |
| 96 h | 0.2327 | 0.3147 |
| 120 h | 0.2349 | 0.3204 |
| 144 h | 0.2448 | 0.3293 |
| 168 h | 0.2497 | 0.337 |

## Hyperparameter search (validation 2019-05-05 .. 2019-12-05; score = mean MAE / persistence MAE)

| Config | Val score | Trees | Nodes | Binary |
|---|---|---|---|---|
| `{'n_trees': 10, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9316 | 10 | 1270 | 10.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 64, 'min_samples_leaf': 50, 'max_features': 0.5}` | 0.9270 | 20 | 2540 | 20.1 KB |
| `{'n_trees': 20, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.9179 | 20 | 5100 | 40.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 0.5}` | 0.9153 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 128, 'min_samples_leaf': 20, 'max_features': 1.0}` | 0.9062 | 30 | 7650 | 60.1 KB |
| `{'n_trees': 30, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.9055 | 30 | 15330 | 120.1 KB |
| `{'n_trees': 50, 'max_leaf_nodes': 256, 'min_samples_leaf': 10, 'max_features': 0.5}` | 0.9060 | 50 | 25550 | 200.1 KB |

Results on public third-party data are **not** evidence of accuracy on AQua Quality devices.
