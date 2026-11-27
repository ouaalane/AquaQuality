# SD archive: layout, binary formats, durability and compaction

Implementation: `records.cpp`, `archive.cpp`, `dual_slot.cpp`, `buckets.cpp`,
`forecast_store.cpp` (all pure C++ over `IStorage`; host-tested with simulated capacity).
Decoder/export: `node tools/aqua-decode.mjs <dir|file> [--csv] [--buckets]`.

## Layout on the card

```
/aq/meta/manifest.a|.b          dual-slot manifest (archive index)
/aq/g<gen>/r<id:8hex>.bin       raw minute-record chunk (append-only)
/aq/g<gen>/r<id>.ack            ACK ledger bitmap (bit = seq − firstSeq)
/aq/g<gen>/s<id>.bin|.ack       summary chunk (compaction output) + ledger (bit = summarySeq − first)
/aq/g<gen>/bk/s<session>/d<day>.bkt   15-min forecasting buckets, 96 fixed slots per UTC day
/aq/g<gen>/fc/latest.a|.b       latest forecast snapshot (dual slot)
/aq/g<gen>/fc/sync.a|.b         delivery state of that snapshot
/aq/g<gen>/fc/model.a|.b        fitted Holt parameters + validation metrics
```

`<gen>` is the reset generation. Everything of a generation lives under one directory, so the
water-replacement reset is "start new directory, then delete the others".

## Common record encoding (little-endian, fixed-width; never a compiler struct dump)

Header (8 B): `0x41 0x51` ("AQ") · formatVersion `u8 = 1` · kind `u8` · totalLength `u16` ·
reserved `u16`. Trailer: CRC-32 (IEEE 802.3, reflected 0xEDB88320) over header+body.
Kinds: 1 raw, 2 summary, 3 bucket. Identity block (11 B): generation `u32`, sessionId `u32`,
profileIndex `u8` (0 normal_water, 1 aquarium, 2 aquaculture, 3 swimming_pool), profileVersion `u16`.

### Raw record (kind 1, ≤ 229 B)

| Field | Type |
|---|---|
| seq | u32 (device-global, never reused) |
| identity | 11 B |
| bootId | u32 |
| uptimeMs | u64 |
| utc | u32 seconds (0 = unknown) |
| flags | u8: bit0 time unknown, bit1 simulated, bit2 alarm active |
| 4 × channel (pH, temp, TDS, turbidity) | value f32 (NaN unless status ok) · rawMv i16 (−1 n/a) · status u8 |
| level | rawMv i16 · immersion i16 (×10, −1 none) · state u8 · status u8 |
| qualityIndex | u16 (×100, 0xFFFF null) |
| severity, fisStatus, alarmRecovery | u8 ×3 |
| diagnostics | count u8 + n × (code u8, param u8, severity u8, value f32, boundary f32) |
| rules | count u8 + n × (ruleIndex u8, strength u8 ×255) |

### Summary record (kind 2)

summarySeq u32 · identity · fromUtc, toUtc, intervalSec, recordCount, firstSeq, lastSeq (u32) ·
flags u8 (bit0 = all source coverage already acknowledged) · 4 × {mean f32, min f32, max f32,
validCount u32, invalidCount u32} · missingCount u32 · worstSeverity u8 · levelLowCount u32 ·
anomalyCount u8 + n × (code u8, count u32), max 8.

### Bucket slot (76 B)

`41 51 01 03` · startUtc u32 · 4 × {mean f32, min f32, max f32, valid u8, invalid u8} ·
worstSeverity u8 · anomalyMask u32 · pad to 72 · CRC-32 over bytes 0–71. An all-zero slot is empty.

### Dual-slot file

`magic u32 "AQDS"` · seq u32 · len u32 · payload · CRC-32. Written to the slot that does not hold
the newest committed copy, flushed, closed, re-read and compared; the reader takes the highest
valid seq and deletes a corrupt non-latest slot (scratch of an interrupted write). FAT rename
atomicity is not relied upon.

### Manifest payload (version 1)

generation u32 · nextChunkId u32 · nextSummarySeq u32 · lastRawSeq u32 · chunkCount u16 ·
chunks × {id u32, kind u8, state u8 (0 open/1 closed), firstKey, lastKey, fromUtc, toUtc,
itemCount, validBytes, maxInterval (u32 each), hasUnknownTime u8} · pendingDeleteCount u8 ·
pendingDeletes × {id u32, kind u8}. Max 256 chunks.

## Durability rules

* Append → `flush` → `close` **before** the record is queued for MQTT; a record is never
  reported saved unless the write succeeded. On SD failure sensing and alarms continue and the
  persistence fault is reported (`status.storage.fault`, `STORAGE_FAULT` info diagnostic).
* A new chunk is referenced by a committed manifest before any byte is written to it. Chunk size
  is derived from measured card capacity (`total/200`, 16 KiB–8 MiB).
* **Boot recovery**: the open chunk is rescanned record by record (header + CRC). An incomplete
  or corrupted tail is excluded via `validBytes`, the chunk is closed and new records go to a new
  chunk; damaged bytes are never overwritten or truncated. A lost manifest is rebuilt read-only
  from the chunk files. Unreferenced files with id ≥ `nextChunkId` (uncommitted compaction output)
  are removed; other unreferenced files are kept and reported. The card is never formatted.
* **ACK ledger**: a backend ACK (`persisted`/`duplicate`/`obsolete`) sets the record's bit;
  ACKs mark coverage synchronised and **never delete** local history. Backfill streams
  unacknowledged items oldest-first (≤ 6 per sync message, every 2 s, live data first); in-flight
  items are retried after 60 s, rejected ones after 1 h.

## Compaction (threshold-based, transactional)

* Triggered when **actual** utilisation (`SD.usedBytes()/SD.totalBytes()`, all files) is ≥ 90 %;
  continues toward ≤ 20 %. No earlier routine aggregation.
* Protected: raw chunks containing any record newer than 14 days or of unknown time only,
  the open chunk, in-flight items, the forecasting bucket store (separate files, never touched),
  forecast/model files and the manifest. Oldest eligible closed chunk first.
* Aggregation ladder (proposal): 5 min → 15 min → 1 h → 1 d → 1 week. The interval is chosen
  from the actual encoded size of the source chunk and the reduction needed; summary chunks can be
  re-aggregated to the next coarser level. Groups never mix generation, session or profile
  version. Means are merged count-weighted (`Σ meanᵢ·countᵢ / Σ countᵢ`); min/max, valid/invalid
  counts, worst severity (a critical excursion is never averaged away), anomaly counts and time
  bounds are kept. Records with unknown time are copied verbatim into a residual raw chunk.
* Transaction per source chunk: write outputs → re-read/verify (every source item covered
  exactly once) → commit manifest (outputs in, source out, source in `pendingDeletes`) → delete
  source files. A crash before the commit leaves only scratch (removed at boot); after the commit
  the deletes are replayed. Resume never double counts.
* Summaries of coverage that was not acknowledged are uploaded (`sync.summaries`); the backend
  reconciles overlap with raw records it may already hold (ACK-loss case).
* If the target cannot be reached (protected/pending/irreducible data), compaction stops and
  `status.storage.pressure = true` with an explanatory `note`. Measurement history is never
  silently discarded or overwritten; only the confirmed water-replacement reset deletes it.

## Example sizes

A raw record is ~110–230 B (depends on diagnostics). One record per minute ≈ 160–330 KB/day, so a
~2 GB card reaches 90 % only after many years of raw data; compaction is exercised in tests with
simulated capacity. 300 one-minute records → 20 fifteen-minute summaries reduces the record count
by 93.3 %, not necessarily the bytes; going from 90 % to 20 % requires a 77.8 % used-space
reduction, measured after each step.
