// storage.cpp - see storage.h.
#include "storage.h"
#include <SD.h>
#include <SPI.h>
#include "config.h"
#include "timeutil.h"

namespace storage {

static const char* DATA_DIR = "/data";
static const char* SUMMARY_DIR = "/summary";
static const char* OUTBOX_FILE = "/outbox.txt";
static const char* OUTBOX_POSITION_FILE = "/outbox.pos";  // how far the outbox has been sent
static const char* HISTORY_FILE = "/history.bin";
static const size_t OUTBOX_MAX_BYTES = 10UL * 1024 * 1024;  // stop queueing above 10 MB

static SPIClass spi(VSPI);
static bool mounted = false;

// ---- Small helpers --------------------------------------------------------------------

// Writes a float to a CSV line, or nothing if it is NAN (empty cell).
static void printValue(File& f, float v, int decimals) {
  if (!isnan(v)) f.print(v, decimals);
}

// Splits a CSV line in place. Returns the number of fields found.
static int splitCsv(char* line, char* fields[], int maxFields) {
  int count = 0;
  fields[count++] = line;
  for (char* c = line; *c && count < maxFields; c++) {
    if (*c == ',') {
      *c = '\0';
      fields[count++] = c + 1;
    }
  }
  return count;
}

static Severity severityFromName(const char* name) {
  for (int s = NORMAL; s <= FAULT; s++) {
    if (strcmp(name, severityName((Severity)s)) == 0) return (Severity)s;
  }
  return FAULT;
}

// Name (without folder) of the alphabetically first file in `dir`. Because files are named
// YYYY-MM-DD.csv, alphabetical order is also date order. Returns "" if the folder is empty.
static String oldestFileIn(const char* dir) {
  String oldest = "";
  File folder = SD.open(dir);
  if (!folder) return oldest;
  for (File f = folder.openNextFile(); f; f = folder.openNextFile()) {
    String name = f.name();
    if (!f.isDirectory() && (oldest == "" || name < oldest)) oldest = name;
    f.close();
  }
  folder.close();
  return oldest;
}

static void deleteAllFilesIn(const char* dir) {
  File folder = SD.open(dir);
  if (!folder) return;
  for (File f = folder.openNextFile(); f; f = folder.openNextFile()) {
    String path = f.path();
    f.close();
    SD.remove(path);
  }
  folder.close();
}

// ---- Mounting -----------------------------------------------------------------------------

bool begin() {
  spi.begin(PIN_SD_SCK, PIN_SD_MISO, PIN_SD_MOSI, PIN_SD_CS);
  mounted = SD.begin(PIN_SD_CS, spi);  // the card is never formatted automatically
  if (mounted) {
    SD.mkdir(DATA_DIR);
    SD.mkdir(SUMMARY_DIR);
  }
  return mounted;
}

bool isMounted() { return mounted; }

float usedPercent() {
  if (!mounted || SD.totalBytes() == 0) return 0;
  return 100.0f * SD.usedBytes() / SD.totalBytes();
}

// ---- Raw readings --------------------------------------------------------------------------

static const char* READING_HEADER = "time,profile,ph,temperature,tds,turbidity,level_mv,level_low,quality,severity,alarm";

bool saveReading(const Reading& r) {
  if (!mounted || r.utc == 0) return false;  // without a valid time we cannot name the file

  char date[11], time[21], path[32];
  timeutil::formatDate(r.utc, date);
  timeutil::formatIso(r.utc, time);
  snprintf(path, sizeof(path), "%s/%s.csv", DATA_DIR, date);

  bool newFile = !SD.exists(path);
  File f = SD.open(path, FILE_APPEND);
  if (!f) return false;
  if (newFile) f.println(READING_HEADER);

  const Measurement& m = r.measurement;
  f.print(time);
  f.print(',');
  f.print(r.profileId);
  for (int p = 0; p < PARAMETER_COUNT; p++) {
    f.print(',');
    printValue(f, m.values[p].value, 2);
  }
  f.printf(",%d,%d,", m.level.rawMv, m.level.isLow ? 1 : 0);
  printValue(f, r.assessment.qualityIndex, 1);
  f.printf(",%s,%d\n", severityName(r.assessment.severity), r.alarmOn ? 1 : 0);
  f.close();  // closing flushes the data to the card
  return true;
}

// ---- Compaction --------------------------------------------------------------------------

// Hourly totals used while summarising one day.
struct HourTotals {
  int readings = 0;
  float sum[PARAMETER_COUNT] = {0, 0, 0, 0};
  int count[PARAMETER_COUNT] = {0, 0, 0, 0};
  float qualitySum = 0;
  int qualityCount = 0;
  Severity worst = NORMAL;
};

// Reads one raw day file and writes its 24 hourly averages to the summary folder.
static bool summariseDay(const String& fileName) {
  File in = SD.open(String(DATA_DIR) + "/" + fileName, FILE_READ);
  if (!in) return false;

  HourTotals hours[24];
  in.readStringUntil('\n');  // skip the header line
  while (in.available()) {
    String line = in.readStringUntil('\n');
    char buffer[160];
    line.toCharArray(buffer, sizeof(buffer));
    char* field[11];
    if (splitCsv(buffer, field, 11) < 11) continue;  // incomplete line

    // field: 0=time 1=profile 2..5=values 6=level_mv 7=level_low 8=quality 9=severity 10=alarm
    int hour = atoi(field[0] + 11);  // "2026-11-27T10:15:00Z" -> 10
    if (hour < 0 || hour > 23) continue;
    HourTotals& h = hours[hour];
    h.readings++;
    for (int p = 0; p < PARAMETER_COUNT; p++) {
      if (*field[2 + p]) {  // empty cell = no value
        h.sum[p] += atof(field[2 + p]);
        h.count[p]++;
      }
    }
    if (*field[8]) {
      h.qualitySum += atof(field[8]);
      h.qualityCount++;
    }
    Severity s = severityFromName(field[9]);
    if (s > h.worst) h.worst = s;
  }
  in.close();

  File out = SD.open(String(SUMMARY_DIR) + "/" + fileName, FILE_WRITE);
  if (!out) return false;
  out.println("hour,readings,ph,temperature,tds,turbidity,quality,worst_severity");
  String day = fileName.substring(0, 10);  // "2026-11-27"
  for (int hour = 0; hour < 24; hour++) {
    const HourTotals& h = hours[hour];
    if (h.readings == 0) continue;
    out.printf("%sT%02d:00:00Z,%d", day.c_str(), hour, h.readings);
    for (int p = 0; p < PARAMETER_COUNT; p++) {
      out.print(',');
      if (h.count[p] > 0) out.print(h.sum[p] / h.count[p], 2);
    }
    out.print(',');
    if (h.qualityCount > 0) out.print(h.qualitySum / h.qualityCount, 1);
    out.printf(",%s\n", severityName(h.worst));
  }
  out.close();
  return true;
}

void compactIfNeeded(uint32_t nowUtc) {
  if (!mounted || nowUtc == 0 || usedPercent() < SD_COMPACT_ABOVE_PERCENT) return;

  // Raw files from the last SD_KEEP_RAW_DAYS days are protected.
  char cutoff[11];
  timeutil::formatDate(nowUtc - SD_KEEP_RAW_DAYS * 86400UL, cutoff);

  // 1. Replace the oldest unprotected raw day by its hourly summary.
  String oldestRaw = oldestFileIn(DATA_DIR);
  if (oldestRaw != "" && oldestRaw < String(cutoff)) {
    if (summariseDay(oldestRaw)) {
      SD.remove(String(DATA_DIR) + "/" + oldestRaw);
      Serial.printf("[storage] compacted %s into hourly averages\n", oldestRaw.c_str());
    }
    return;
  }

  // 2. Nothing left to compact: delete the oldest summary.
  String oldestSummary = oldestFileIn(SUMMARY_DIR);
  if (oldestSummary != "") {
    SD.remove(String(SUMMARY_DIR) + "/" + oldestSummary);
    Serial.printf("[storage] card full: deleted summary %s\n", oldestSummary.c_str());
    return;
  }
  Serial.println("[storage] card full but only recent data left");
}

// ---- Outbox (messages waiting for the network) --------------------------------------------

bool addToOutbox(const String& json) {
  if (!mounted) return false;
  File f = SD.open(OUTBOX_FILE, FILE_APPEND);
  if (!f) return false;
  bool ok = f.size() < OUTBOX_MAX_BYTES && f.println(json) > 0;
  f.close();
  return ok;
}

bool hasOutbox() { return mounted && SD.exists(OUTBOX_FILE); }

static uint32_t readOutboxPosition() {
  File f = SD.open(OUTBOX_POSITION_FILE, FILE_READ);
  if (!f) return 0;
  uint32_t position = f.parseInt();
  f.close();
  return position;
}

static void writeOutboxPosition(uint32_t position) {
  File f = SD.open(OUTBOX_POSITION_FILE, FILE_WRITE);
  if (!f) return;
  f.print(position);
  f.close();
}

void sendOutbox(bool (*send)(const String& json), int maxLines) {
  if (!hasOutbox()) return;
  File f = SD.open(OUTBOX_FILE, FILE_READ);
  if (!f) return;

  uint32_t sentUpTo = readOutboxPosition();
  f.seek(sentUpTo);
  for (int i = 0; i < maxLines && f.available(); i++) {
    String line = f.readStringUntil('\n');
    line.trim();
    if (line.length() > 0 && !send(line)) break;  // network failed: try again later
    sentUpTo = f.position();
  }
  bool everythingSent = !f.available();
  f.close();

  if (everythingSent) {
    SD.remove(OUTBOX_FILE);
    SD.remove(OUTBOX_POSITION_FILE);
    Serial.println("[storage] outbox fully sent");
  } else {
    writeOutboxPosition(sentUpTo);
  }
}

// ---- Forecast history ------------------------------------------------------------------------

bool saveHistory(const History& history) {
  if (!mounted) return false;
  File f = SD.open(HISTORY_FILE, FILE_WRITE);
  if (!f) return false;
  size_t written = f.write((const uint8_t*)&history, sizeof(History));
  f.close();
  return written == sizeof(History);
}

bool loadHistory(History& history) {
  if (!mounted) return false;
  File f = SD.open(HISTORY_FILE, FILE_READ);
  if (!f) return false;
  bool ok = f.size() == sizeof(History) && f.read((uint8_t*)&history, sizeof(History)) == sizeof(History);
  f.close();
  if (!ok) history.clear();  // file from another firmware version: start again
  return ok;
}

// ---- Water replaced -------------------------------------------------------------------------

void deleteAllData() {
  if (!mounted) return;
  deleteAllFilesIn(DATA_DIR);
  deleteAllFilesIn(SUMMARY_DIR);
  SD.remove(OUTBOX_FILE);
  SD.remove(OUTBOX_POSITION_FILE);
  SD.remove(HISTORY_FILE);
}

}  // namespace storage
