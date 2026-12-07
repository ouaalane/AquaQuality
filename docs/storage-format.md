# SD card storage (firmware v2)

Implementation: `storage.cpp`. The card is FAT-formatted by the user, and the firmware never
formats it. This document replaces the earlier binary-archive design, which was removed when the
firmware was simplified.

The six-pin card module uses SPI (SCK=18, MISO=19, MOSI=23, CS=5). Mounting tries 4 MHz, then
400 kHz. A successful mount prints capacity and performs a bounded write/read check using an
unused `/.aqua-check-*.tmp` file, which it removes afterward. Existing data and model files are
not used as write-test targets. The manifest and all announced model headers/sizes are then
checked; inference also validates each model's payload CRC.

```
/data/YYYY-MM-DD.csv      one line per minute (raw readings), one file per UTC day
/summary/YYYY-MM-DD.csv   hourly averages of an old day (created by compaction)
/outbox.txt, /outbox.pos  JSON messages not yet sent (network down) and how far they were sent
/forecast/hourly.bin      hourly means of the last 72 h (forecast input)       -> model-format.md
/forecast/latest.a|.b     latest forecast snapshot, two copies                 -> model-format.md
/models/...               trained Random Forest models (read only, copied from a PC) -> model-format.md
```

## Raw readings (`/data`)

* Header: `time,profile,ph,temperature,tds,turbidity,level_mv,level_low,quality,severity,alarm`.
* An empty cell means "no value".
* A reading is written (append, then close) before it is sent. Readings with an unknown time are
  not stored.

## Compaction

1. Every 10 minutes, if the card is ≥ 90 % full, the oldest raw day older than 14 days is
   replaced by its 24 hourly averages in `/summary`.
2. If no such day exists, the oldest summary file is deleted.

Compaction never touches `/forecast` or `/models`.

## Outbox

* Messages that could not be published are appended to `/outbox.txt` (at most 10 MB).
* Once connected, they are sent oldest first, 10 every 2 s. Progress is kept in `/outbox.pos`.

## Water replaced

The firmware deletes `/data`, `/summary`, the outbox and `/forecast` (and the obsolete
`/history.bin` of the Holt firmware). It **keeps `/models`**: the trained models are never deleted
by the device. An environment change deletes only `/forecast`.
