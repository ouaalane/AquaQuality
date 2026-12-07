# Offline Random Forest training (tools/ml)

This pipeline runs **only on a development computer**. The ESP32 and the VPS never train models.

```bash
python -m pip install -r tools/ml/requirements.txt       # Python 3.10
DATA="../IOT/TP1/AQua_Training_Data_v2"                   # built by prepare_datasets.py (below)

python tools/ml/cli.py audit     --data "$DATA"           # data quality + eligibility of the 20 slots
python tools/ml/cli.py benchmark --data "$DATA"           # strategy comparison (validation period)
python tools/ml/cli.py train     --data "$DATA"           # all eligible slots: search, fit, test, export
python tools/ml/cli.py train     --data "$DATA" --env natural_freshwater            # one environment
python tools/ml/cli.py train     --data "$DATA" --env natural_freshwater --sensor tds  # one slot
python tools/ml/cli.py export    --data "$DATA"           # rebuild models/ from the trained models
python tools/ml/cli.py all       --data "$DATA"           # everything above

python -m pytest tools/ml/tests -q                        # pipeline unit tests
bash tests/host/run.sh                                    # C++ engine + Python/C++ parity
```

### Building the dataset (public sources, downloaded 2026-11-28)

`prepare_datasets.py` turns the raw downloads (ThingSpeak JSON pages, Mendeley CSV) into one hourly
CSV per source, in the format above. The source list, links and reasons for rejection are in
`AQua_Training_Data_v2/SOURCES.md`, and per-source cleaning numbers in `prepare_log.csv`.

```bash
python tools/ml/prepare_datasets.py --raw ../IOT/TP1/new_datasets/raw \
       --old ../IOT/TP1/AQua_Training_Data --out ../IOT/TP1/AQua_Training_Data_v2
```

### Simulated data for the slots without enough real data

`synthetic_data.py` simulates one year (hourly) for aquarium TDS/turbidity, aquaculture
TDS/turbidity and pool pH/TDS/turbidity, driven by real 2025 hourly weather (Open-Meteo archive)
and simple cause -> effect rules (heat balance, evaporation, rain, feeding, algae, swimmers, water
changes, acid dosing). The files are named `synthetic_*` and `realism_check.csv` compares them with
the real sources. Change the weather location by downloading another Open-Meteo year.

```bash
python tools/ml/synthetic_data.py \
       --weather ../IOT/TP1/new_datasets/raw/open_meteo_seville_2025/weather_2025.json \
       --out ../IOT/TP1/AQua_Training_Data_v2
```

Run `audit` before `benchmark` or `train`, because they read `reports/eligibility.csv`. The full
`all` run takes about 15 minutes.

## Outputs

| Path | Content | In git |
|---|---|---|
| `tools/ml/reports/eligibility.md/.csv`, `source_audit.csv` | dataset audit and eligibility matrix | yes |
| `tools/ml/reports/benchmark.md/.json` | strategy comparison | yes |
| `tools/ml/reports/model_<env>_<sensor>.md/.json` | search, test metrics, error progression | yes |
| `tools/ml/out/*.joblib` | scikit-learn models (offline only, never deployed) | no |
| `models/sd_card/models/` | **copy this folder to the SD card as `/models/`** | yes |
| `models/registry.json` | full registry of the 20 slots (provenance, metrics, CRC, SHA-256) | yes |
| `models/golden/*.csv` | golden test vectors for the C++ parity tests | yes |

## Pipeline rules

* **Sources stay separate.**
  * A segment is a run of consecutive observed hours.
  * Windows and targets never cross a segment.
  * No interpolation, no imputation.
  * Failure codes (−127, 85, 9990, pH 0 …) and impossible values are removed.
* **Splits are chronological** (`models.split_times`). Natural freshwater: train targets before
  2019-01-01, validation 2019-H1, test 2019-H2. Other sources cover other years, so each is split
  by its own valid hours: first 70 % train, next 15 % validation, last 15 % test.
  Hyperparameters are chosen on validation only.
* **Eligibility** (`data.eligibility`):
  * ≥ 2000 supervised origins (72 h input + 24 h target in one segment) and ≥ 180 days of span;
  * a unit compatible with the ESP32;
  * plausible values (median pH per environment, e.g. a pool must be within 6.5–8.5);
  * the slot uses the usable source with the most supervised origins;
  * water level is trained in cm (the firmware converts the strip `rawMv` to cm; river gage height
    m -> cm).
* **Status:** `AVAILABLE` only up to the largest tier (24/72/168 h) where the RF beats persistence
  at every evaluated horizon on the test period. Otherwise `EXPERIMENTAL`.

## Retraining with real AQua Quality data (future)

1. **Export the device data.** The `/data/*.csv` minute files carry the time, profile and the four
   values.
2. **Keep the context with each export:** device, environment, water session (between two "water
   replaced" events), calibration date/coefficients and units, plus any water volume, filtration,
   feeding or refilling notes.
   * Only context that the device also knows at inference time may become a feature.
3. **Convert to the training layout.** Aggregate to end-labelled hourly means (≥ 40 readings per
   hour) and write `AQua_Training_Data/<environment>/<sensor>/<source>.csv` with the columns
   `source_id, unit, timestamp_utc, value, sample_count, segment_id`.
   * One source per device and water session, so that sessions are never joined.
4. **Train the slot alone:** `python tools/ml/cli.py audit` and then
   `train --env aquarium --sensor ph`. Other slots are untouched.
   * If the data does not cover 2019, adjust `VAL_START` and `TEST_START` in `config.py`.
   * Raise `MODEL_VERSION` in `cli.py` when replacing a deployed model.
5. **Verify and deploy.** Run `bash tests/host/run.sh`, then copy `models/sd_card/models/` to the
   card: model files first, `manifest.bin` last (see `docs/model-format.md`).

No automatic or on-device retraining exists, by design.
