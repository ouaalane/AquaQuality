# SD card model repository and binary formats

* **Writers:** `tools/ml/aqua_ml/export.py` (models, manifest) and the firmware (`hourly_history.cpp`,
  `storage.cpp`).
* **Readers:** `rf_model.cpp` and `forecast.cpp` (firmware), plus `export.ModelFile` (Python
  reference reader).
* **Encoding rules:**
  * Every number is **little-endian** and fixed width, written field by field. Nothing is a C struct
    dump, so compiler padding plays no part.
  * The CRC is CRC-32 (IEEE 802.3, reflected polynomial 0xEDB88320), the same as Python
    `zlib.crc32`.

## Layout on the card

```
/models/manifest.bin                     20 slots: which models exist (copied from a PC)
/models/natural_freshwater/ph.bin        AQRF model files (only for trained slots)
/models/natural_freshwater/temperature.bin
/models/natural_freshwater/tds.bin
/models/<environment>/<sensor>.bin       environment: natural_freshwater | aquarium | aquaculture | swimming_pool
                                         sensor: ph | temperature | tds | turbidity | water_level
/forecast/hourly.bin                     hourly history (forecast input)
/forecast/latest.a, /forecast/latest.b   latest forecast snapshot (two copies)
/data, /summary, /outbox.txt             measurements (unchanged, see storage-format.md)
```

* **The firmware never writes or deletes `/models`.** Water replacement and environment changes
  delete `/data`, `/summary`, the outbox and `/forecast`, but keep the models.
* `models/sd_card/models/` in the repository holds exactly the files to copy to the card's
  `/models/`.

## Model file (AQRF, format version 1)

```
offset size  field
0      4     magic "AQRF"
4      2     format version = 1
6      2     header size = 64
8      1     environment id   (0 natural_freshwater, 1 aquarium, 2 aquaculture, 3 swimming_pool = firmware profile index)
9      1     sensor id        (0 pH, 1 temperature, 2 TDS, 3 turbidity, 4 water level = firmware Parameter enum)
10     2     model version
12     2     feature schema version = 1
14     1     feature count = 21 (the last feature is the forecast offset in hours)
15     1     target kind: 0 absolute, 1 change, 2 change / sqrt(offset) (deployed models)
16     2     tree count (1..64)
18     2     largest tree, in nodes (<= 511)
20     1     max depth
21     1     status: 1 available (validated), 2 experimental
22     2     input window, hours = 72
24     2     step, hours = 1
26     2     max horizon, hours (validated horizon, or 168 for experimental)
28     4     f32 training minimum   (values outside [min, max] -> "out_of_training_range")
32     4     f32 training maximum
36     4     payload size (tree index + nodes)
40     20    reserved (0)
60     4     CRC-32 of bytes 0..59
64     ...   payload: tree index, then the trees
end-4  4     CRC-32 of the payload
```

* **Tree index.** One 8-byte entry per tree: `offset u32` (from the payload start), `node count u16`,
  `reserved u16`. Trees are contiguous and in order, so the reader never seeks backwards.
* **Node, 8 bytes.**
  * Fields: `feature u8` (0xFF = leaf) · `reserved u8` · `right child u16` · `value f32`.
  * The trees are written in **pre-order**, so the left child of node *i* is always *i + 1*.
  * For a split, `value` is the threshold and the rule is "go left when `feature <= threshold`",
    the same rule as scikit-learn. For a leaf, `value` is the tree's prediction.
* **Exact thresholds.** scikit-learn compares float32 inputs with float64 thresholds. The exporter
  stores the largest float32 ≤ threshold. For float32 inputs, `x <= t` is then exactly
  `x <= stored`, which removes threshold rounding as a source of disagreement.
* **Prediction.**
  * `mean = Σ leaf / tree count`, the RandomForestRegressor semantics.
  * For target kind 2, `value = latest hourly mean + sqrt(offset) · mean`.
* **Checks done before any prediction is used:**
  * the magic, version, header size and header CRC;
  * header ranges: tree count, nodes per tree, horizon, step and status;
  * contiguous tree offsets, and their sum = payload size;
  * every node: a valid feature index, children inside the tree and *after* the node (so the
    traversal always ends), finite values;
  * the payload CRC at the end of the stream. Until it is checked, the computed values are thrown
    away.
* **Manifest consistency.** The firmware also checks that the environment, sensor, model version,
  feature schema, feature count and window match the manifest and the firmware, and that the
  payload CRC equals the manifest's CRC.

## Manifest (manifest.bin)

```
"AQMF" · version u16 = 1 · slot count u16 = 20
20 × { environment u8, sensor u8, status u8 (0 no model, 1 available, 2 experimental), reserved u8,
       model version u16, reserved u16, payload CRC-32 u32, file size u32 }
CRC-32 of everything before
```

How the firmware treats each case:

| Case | What the firmware does |
|---|---|
| Slot status 0 | `no_model` (no trained model for this slot) |
| Status 1 or 2 but file absent | `model_missing` |
| File present but corrupt, wrong version or CRC ≠ manifest | `model_invalid` |
| Manifest missing or corrupt | every slot `model_missing` |

So missing, corrupt and incompatible models are told apart, and a half-copied file can never be
used.

## Updating models (no internet needed)

1. On the PC, run `python tools/ml/cli.py train --env … --sensor …`, then
   `python tools/ml/cli.py export`.
2. Run the PC tests: `bash tests/host/run.sh`. They check Python/C++ parity on the new golden
   vectors.
3. With the device powered off, copy `models/sd_card/models/` onto the card as `/models/`,
   **model files first, `manifest.bin` last**.
4. If the copy is interrupted:
   * the old manifest still describes the old files, so new files with a different CRC are
     refused as `model_invalid` and nothing wrong is ever used;
   * a partially copied manifest fails its CRC, so every slot becomes `model_missing`.
5. The manifest is read at boot.

## Hourly history (hourly.bin)

```
profile index u8 · "AQHH" · version u16 = 3 · ring head u16 · last hour end (UTC s) u32 ·
5 × run length u16 · 5 × 72 × f32 hourly means (NAN = invalid hour) ·
hour in progress: start (UTC s) u32 · 5 × sum f32 · 5 × count u16 · CRC-32 (from "AQHH")

The 5 series are pH, temperature, TDS, turbidity and the water level in cm. Version 2 added the
water level, version 3 the hour in progress (saved every 10 minutes, so a reboot in the middle of
an hour keeps its readings). Older files are refused and the history restarts. The file is written
as `/forecast/hourly.tmp`, then renamed, so a power cut never leaves a half-written history.
```

A file from another profile, or one with a bad CRC, is ignored and the history restarts.

## Forecast snapshot (latest.a / latest.b)

```
"AQFS" · sequence u32 · length u32 · forecast JSON (contracts/README.md) · CRC-32 of everything before
```

1. A new snapshot overwrites the copy with the **lower** valid sequence number.
2. The new copy is then read back and verified.
3. The reader takes the valid copy with the highest sequence number.

A power cut during a write therefore leaves the previous snapshot intact. FAT rename atomicity is
not relied upon.
