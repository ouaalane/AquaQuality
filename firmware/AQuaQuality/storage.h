// storage.h - everything saved on the SD card.
//
//   /data/2026-11-27.csv     one line per minute (raw readings), one file per day
//   /summary/2026-11-01.csv  hourly averages of an old day (created by compaction)
//   /outbox.txt              JSON messages not sent yet because the network was down
//   /forecast/hourly.bin     hourly means of the last 72 h (forecast input), kept across reboots
//   /forecast/latest.a|.b    latest forecast snapshot, two copies (the newest valid one is used)
//   /models/manifest.bin     trained Random Forest models, copied from a PC (tools/ml).
//   /models/<env>/<sensor>.bin   The firmware only READS /models: it is never deleted, not even
//                                when the water is replaced.
//
// Compaction: when the card is more than 90 % full, the oldest day of raw data (older than
// 14 days) is replaced by its hourly averages. If there is no such day left, the oldest
// summary file is deleted. Files are plain CSV, so you can open them in Excel.
#pragma once
#include <Arduino.h>
#include "data_types.h"
#include "forecast.h"
#include "hourly_history.h"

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

// Forecasting.
ModelSource& models();  // the Random Forest model files on the card (manifest read at begin())
bool saveHourlyHistory(const HourlyHistory& history, int profileIndex);
bool loadHourlyHistory(HourlyHistory& history, int profileIndex);  // false if absent/other profile
bool saveForecast(const String& json);  // written and verified BEFORE it is published
String loadForecast();                  // newest valid snapshot, "" if none
void deleteForecastData();              // hourly history + snapshot (never the models)

void deleteAllData();  // "water replaced": removes data, summaries, outbox and forecast data

}  // namespace storage
