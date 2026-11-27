// storage.h - everything saved on the SD card.
//
//   /data/2026-11-27.csv     one line per minute (raw readings), one file per day
//   /summary/2026-11-01.csv  hourly averages of an old day (created by compaction)
//   /outbox.txt              JSON messages not sent yet because the network was down
//   /history.bin             the forecast history (15-minute averages), kept across reboots
//
// Compaction: when the card is more than 90 % full, the oldest day of raw data (older than
// 14 days) is replaced by its hourly averages. If there is no such day left, the oldest
// summary file is deleted. Files are plain CSV, so you can open them in Excel.
#pragma once
#include <Arduino.h>
#include "forecast.h"
#include "data_types.h"

namespace storage {

bool begin();  // mounts the SD card (never formats it)
bool isMounted();
float usedPercent();

bool saveReading(const Reading& reading);  // appends a line to today's CSV file
void compactIfNeeded(uint32_t nowUtc);     // frees space when the card is almost full

// Outbox: messages waiting for the network.
bool addToOutbox(const String& json);
bool hasOutbox();
// Sends up to `maxLines` waiting messages with `send`; stops at the first failure.
void sendOutbox(bool (*send)(const String& json), int maxLines);

bool saveHistory(const History& history);
bool loadHistory(History& history);

void deleteAllData();  // "water replaced": removes data, summaries, outbox and history

}  // namespace storage
