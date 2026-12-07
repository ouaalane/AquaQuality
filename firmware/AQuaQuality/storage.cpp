// storage.cpp - see storage.h.
#include "storage.h"
// The connected six-pin microSD module uses SPI, with its own regulator and chip-select.
#include <SD.h>
#include <SPI.h>
#include "config.h"
#include "timeutil.h"

namespace storage {

static const char* DATA_DIR = "/data";
static const char* SUMMARY_DIR = "/summary";
static const char* OUTBOX_FILE = "/outbox.txt";
static const char* OUTBOX_POSITION_FILE = "/outbox.pos";  // how far the outbox has been sent
static const char* OLD_HISTORY_FILE = "/history.bin";  // Holt firmware (removed if still present)
static const size_t OUTBOX_MAX_BYTES = 10UL * 1024 * 1024;  // stop queueing above 10 MB

static const char* FORECAST_DIR = "/forecast";
static fs::SDFS& SD = ::SD;
static bool mounted = false;
static void loadModelManifest();  // defined with the model code below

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

// A mount failure alone cannot tell missing SPI communication from a filesystem problem.
// CMD0 resets the card to SPI idle mode; run this only when no filesystem is mounted.
static void diagnoseSpiResponse() {
  SD.end();
  SPI.beginTransaction(SPISettings(400000, MSBFIRST, SPI_MODE0));
  uint8_t reply = 0xFF;
  for (int attempt = 0; attempt < 2 && reply != 0x01; attempt++) {
    digitalWrite(PIN_SD_CS, HIGH);
    for (int i = 0; i < 10; i++) SPI.transfer(0xFF);  // at least 80 clocks with CS high
    digitalWrite(PIN_SD_CS, LOW);
    SPI.transfer(0xFF);
    const uint8_t command[] = {0x40, 0, 0, 0, 0, 0x95};  // CMD0, argument 0, valid CRC
    for (uint8_t byte : command) SPI.transfer(byte);
    reply = 0xFF;
    for (int i = 0; i < 16; i++) {
      reply = SPI.transfer(0xFF);
      if ((reply & 0x80) == 0) break;
    }
    digitalWrite(PIN_SD_CS, HIGH);
    SPI.transfer(0xFF);
  }
  SPI.endTransaction();
  Serial.printf("[storage] SPI CMD0 response=0x%02X: %s\n", reply,
                reply == 0x01 ? "card responds; check further initialization / FAT filesystem" :
                (reply == 0xFF ? "NO REPLY; check inserted card, module power, CS/SCK/MOSI/MISO and GND" :
                                 "unexpected response; check SPI wiring, power and card"));
}

// A separate temporary file verifies actual writes and reads without touching stored data/models.
static bool checkReadWrite() {
  char path[48];
  bool unused = false;
  for (int n = 0; n < 16; n++) {
    snprintf(path, sizeof path, "/.aqua-check-%lu-%d.tmp", (unsigned long)millis(), n);
    if (!SD.exists(path)) { unused = true; break; }
  }
  if (!unused) { Serial.println("[storage] read/write check skipped: no unused temporary filename"); return false; }
  static const char payload[] = "AQua SD write/read verification\n";
  File output = SD.open(path, FILE_WRITE);
  if (!output) { Serial.println("[storage] read/write check FAILED: cannot create temporary file"); return false; }
  size_t written = output.write((const uint8_t*)payload, sizeof payload - 1);
  output.flush();
  output.close();
  File input = SD.open(path, FILE_READ);
  char buffer[sizeof payload] = {0};
  bool ok = false;
  if (input) {
    size_t read = input.read((uint8_t*)buffer, sizeof payload - 1);
    ok = written == sizeof payload - 1 && read == sizeof payload - 1 && input.available() == 0 &&
         memcmp(buffer, payload, sizeof payload - 1) == 0;
    input.close();
  }
  bool removed = SD.remove(path);
  Serial.printf("[storage] temporary-file write/read verification %s; cleanup=%s\n", ok ? "PASS" : "FAILED",
                removed ? "OK" : path);
  return ok;
}

bool begin() {
  // Explicit SPI pins and conservative clock for breadboard jumper wires; never format the card.
  pinMode(PIN_SD_CS, OUTPUT);
  digitalWrite(PIN_SD_CS, HIGH);
  SPI.begin(PIN_SD_SCK, PIN_SD_MISO, PIN_SD_MOSI, PIN_SD_CS);
  Serial.printf("[storage] mounting SPI SD SCK=%d MISO=%d MOSI=%d CS=%d at 4 MHz\n",
                PIN_SD_SCK, PIN_SD_MISO, PIN_SD_MOSI, PIN_SD_CS);
  mounted = SD.begin(PIN_SD_CS, SPI, 4000000, "/sdcard", 5, false);
  if (!mounted) {
    SD.end();
    Serial.println("[storage] SD mount failed at 4 MHz; retrying SPI at 400 kHz");
    mounted = SD.begin(PIN_SD_CS, SPI, 400000, "/sdcard", 5, false);
  }
  if (mounted) {
    Serial.printf("[storage] card capacity=%llu MiB; filesystem total=%llu MiB used=%llu MiB\n",
                  (unsigned long long)(SD.cardSize() / (1024 * 1024)),
                  (unsigned long long)(SD.totalBytes() / (1024 * 1024)),
                  (unsigned long long)(SD.usedBytes() / (1024 * 1024)));
    checkReadWrite();
    SD.mkdir(DATA_DIR);
    SD.mkdir(SUMMARY_DIR);
    SD.mkdir(FORECAST_DIR);
  } else {
    Serial.println("[storage] mount FAILED at both speeds: check SD module type, pin labels, supply, GND and FAT filesystem");
    diagnoseSpiResponse();
  }
  loadModelManifest();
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
  if (!mounted) { Serial.println("[storage] cannot save reading: SD card not mounted"); return false; }
  if (r.utc == 0) { Serial.println("[storage] cannot save reading: UTC clock not set"); return false; }

  char date[11], time[21], path[32];
  timeutil::formatDate(r.utc, date);
  timeutil::formatIso(r.utc, time);
  snprintf(path, sizeof(path), "%s/%s.csv", DATA_DIR, date);

  bool newFile = !SD.exists(path);
  File f = SD.open(path, FILE_APPEND);
  if (!f) { Serial.printf("[storage] cannot open %s for append\n", path); return false; }
  f.clearWriteError();
  bool ok = !newFile || f.println(READING_HEADER) == strlen(READING_HEADER) + 2;

  const Measurement& m = r.measurement;
  String row;
  row.reserve(256);
  row += time;
  row += ',';
  row += r.profileId;
  for (int p = 0; p < PARAMETER_COUNT; p++) {
    row += ',';
    if (!isnan(m.values[p].value)) row += String(m.values[p].value, 2);
  }
  row += ',';
  row += String(m.level.rawMv);
  row += m.level.isLow ? ",1," : ",0,";
  if (!isnan(r.assessment.qualityIndex)) row += String(r.assessment.qualityIndex, 1);
  row += ',';
  row += severityName(r.assessment.severity);
  row += r.alarmOn ? ",1\n" : ",0\n";
  size_t written = f.print(row);
  f.flush();
  ok = ok && written == row.length() && f.getWriteError() == 0;
  f.close();
  Serial.printf("[storage] reading %s: %s\n", ok ? "written" : "WRITE FAILED", path);
  return ok;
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
  // Read the digits directly: Stream::parseInt() would wait its 1 s timeout at the end of the file.
  char digits[16] = {0};
  f.read((uint8_t*)digits, sizeof(digits) - 1);
  f.close();
  return strtoul(digits, nullptr, 10);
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
  bool failed = false;
  for (int i = 0; i < maxLines && f.available(); i++) {
    String line = f.readStringUntil('\n');
    line.trim();
    if (line.length() > 0 && !send(line)) { failed = true; break; }  // network failed: try again later
    sentUpTo = f.position();
  }
  // A failure on the LAST line also leaves nothing "available": never delete an unsent message.
  bool everythingSent = !failed && !f.available();
  f.close();

  if (everythingSent) {
    // Position first: a power cut between the two removals must not leave a stale position that
    // would skip the start of the next outbox.
    SD.remove(OUTBOX_POSITION_FILE);
    SD.remove(OUTBOX_FILE);
    Serial.println("[storage] outbox fully sent");
  } else {
    writeOutboxPosition(sentUpTo);
  }
}

// ---- Random Forest models (read only) -------------------------------------------------------------

// Reads a model file front to back in small pieces (tree streaming from the SD card).
class SdReader : public ByteReader {
 public:
  File file;
  bool read(uint8_t* destination, size_t length) override {
    return file && file.read(destination, length) == (int)length;
  }
};

class SdModels : public ModelSource {
 public:
  Manifest list;
  SdReader reader;

  void loadManifest() {
    list = Manifest();
    if (!mounted) return;
    File f = SD.open("/models/manifest.bin", FILE_READ);
    if (!f) { Serial.println("[models] /models/manifest.bin missing or unreadable on SD"); return; }
    uint8_t data[8 + 20 * 16 + 4];
    int n = f.read(data, sizeof(data));
    bool exact = n == (int)sizeof(data) && !f.available();
    f.close();
    if (!exact || !parseManifest(data, n, list)) { Serial.println("[models] manifest.bin invalid"); return; }
    int checked = 0, valid = 0;
    for (int env = 0; env < ENVIRONMENT_COUNT; env++) {
      for (int sensor = 0; sensor < FORECAST_SENSORS; sensor++) {
        const ManifestSlot& slot = list.slots[env][sensor];
        if (slot.status == SLOT_NO_MODEL) continue;
        checked++;
        ByteReader* model = open(env, sensor);
        RfHeader header;
        RfResult result = model ? rfReadHeader(*model, header) : RF_READ_ERROR;
        bool ok = result == RF_OK && reader.file.size() == slot.fileSize && header.environment == env &&
                  header.sensor == sensor && header.modelVersion == slot.modelVersion;
        Serial.printf("[models] %s/%s: %s\n", environmentName(env), parameterName(sensor), ok ? "header/size OK" : "MISSING or INVALID");
        close();
        if (ok) valid++;
      }
    }
    Serial.printf("[models] manifest valid; model headers/sizes readable %d/%d (payload CRC checked during inference)\n", valid, checked);
  }
  bool storageAvailable() override { return mounted; }
  const Manifest& manifest() override { return list; }
  ByteReader* open(int env, int sensor) override {
    static const char* SENSOR_FILES[] = {"ph", "temperature", "tds", "turbidity", "water_level"};
    char path[64];
    snprintf(path, sizeof(path), "/models/%s/%s.bin", environmentName(env), SENSOR_FILES[sensor]);
    reader.file = SD.open(path, FILE_READ);
    return reader.file ? &reader : nullptr;
  }
  void close() override {
    if (reader.file) reader.file.close();
  }
};

static SdModels sdModels;

ModelSource& models() { return sdModels; }
static void loadModelManifest() { sdModels.loadManifest(); }

// ---- Forecast history and snapshot -----------------------------------------------------------------

static const char* HOURLY_FILE = "/forecast/hourly.bin";
static const char* HOURLY_TMP_FILE = "/forecast/hourly.tmp";
static const char* SNAPSHOT_FILES[2] = {"/forecast/latest.a", "/forecast/latest.b"};

bool saveHourlyHistory(const HourlyHistory& history, int profileIndex) {
  if (!mounted) return false;
  static uint8_t data[1 + HourlyHistory::SERIAL_BYTES];
  data[0] = (uint8_t)profileIndex;
  history.serialize(data + 1);
  // Write a temporary file first, then swap it in: a power cut never leaves a half-written history.
  File f = SD.open(HOURLY_TMP_FILE, FILE_WRITE);
  if (!f) return false;
  size_t written = f.write(data, sizeof(data));
  f.close();
  if (written != sizeof(data)) return false;
  SD.remove(HOURLY_FILE);
  return SD.rename(HOURLY_TMP_FILE, HOURLY_FILE);
}

bool loadHourlyHistory(HourlyHistory& history, int profileIndex) {
  if (!mounted) return false;
  File f = SD.open(HOURLY_FILE, FILE_READ);
  if (!f) f = SD.open(HOURLY_TMP_FILE, FILE_READ);  // power cut between remove and rename
  if (!f) return false;
  static uint8_t data[1 + HourlyHistory::SERIAL_BYTES];
  int n = f.read(data, sizeof(data));
  f.close();
  // History of another environment is never reused.
  bool ok = n == (int)sizeof(data) && data[0] == profileIndex && history.deserialize(data + 1, n - 1);
  if (!ok) history.clear();
  return ok;
}

// Snapshot file: "AQFS" | seq u32 | length u32 | JSON text | CRC-32 of everything before.
// Reads one slot; returns its sequence number (0 = missing or corrupted) and optionally the text.
static uint32_t readSnapshot(const char* path, String* json) {
  File f = SD.open(path, FILE_READ);
  if (!f) return 0;
  uint8_t head[12];
  uint32_t seq = 0;
  if (f.read(head, 12) == 12 && memcmp(head, "AQFS", 4) == 0) {
    uint32_t s = head[4] | (head[5] << 8) | (head[6] << 16) | ((uint32_t)head[7] << 24);
    uint32_t len = head[8] | (head[9] << 8) | (head[10] << 16) | ((uint32_t)head[11] << 24);
    if (len > 0 && len < 16384 && f.size() == 12 + len + 4) {
      uint32_t crc = crc32Update(0, head, 12);
      String text;
      text.reserve(len);
      uint8_t chunk[256];
      for (uint32_t done = 0; done < len;) {
        int n = f.read(chunk, min((uint32_t)sizeof(chunk), len - done));
        if (n <= 0) break;
        crc = crc32Update(crc, chunk, n);
        for (int i = 0; i < n; i++) text += (char)chunk[i];
        done += n;
      }
      uint8_t stored[4];
      if (text.length() == len && f.read(stored, 4) == 4 &&
          crc == (stored[0] | (stored[1] << 8) | (stored[2] << 16) | ((uint32_t)stored[3] << 24))) {
        seq = s;
        if (json) *json = text;
      }
    }
  }
  f.close();
  return seq;
}

bool saveForecast(const String& json) {
  if (!mounted) return false;
  SD.mkdir(FORECAST_DIR);
  uint32_t seqA = readSnapshot(SNAPSHOT_FILES[0], nullptr), seqB = readSnapshot(SNAPSHOT_FILES[1], nullptr);
  // Overwrite the OLDER copy: if the power fails during the write, the newer copy is still intact.
  int slot = seqA > seqB ? 1 : 0;
  uint32_t seq = (seqA > seqB ? seqA : seqB) + 1;
  uint32_t len = json.length();
  uint8_t head[12] = {'A', 'Q', 'F', 'S'};
  for (int i = 0; i < 4; i++) {
    head[4 + i] = (seq >> (8 * i)) & 0xFF;
    head[8 + i] = (len >> (8 * i)) & 0xFF;
  }
  uint32_t crc = crc32Update(crc32Update(0, head, 12), (const uint8_t*)json.c_str(), len);
  uint8_t tail[4] = {(uint8_t)crc, (uint8_t)(crc >> 8), (uint8_t)(crc >> 16), (uint8_t)(crc >> 24)};

  File f = SD.open(SNAPSHOT_FILES[slot], FILE_WRITE);
  if (!f) return false;
  bool ok = f.write(head, 12) == 12 && f.write((const uint8_t*)json.c_str(), len) == len && f.write(tail, 4) == 4;
  f.close();
  // Read it back: the snapshot only counts as saved if it can be read correctly.
  return ok && readSnapshot(SNAPSHOT_FILES[slot], nullptr) == seq;
}

String loadForecast() {
  if (!mounted) return "";
  String a, b;
  uint32_t seqA = readSnapshot(SNAPSHOT_FILES[0], &a), seqB = readSnapshot(SNAPSHOT_FILES[1], &b);
  if (seqA == 0 && seqB == 0) return "";
  return seqA > seqB ? a : b;
}

void deleteForecastData() {
  if (!mounted) return;
  SD.remove(HOURLY_FILE);
  SD.remove(HOURLY_TMP_FILE);
  SD.remove(SNAPSHOT_FILES[0]);
  SD.remove(SNAPSHOT_FILES[1]);
}

// ---- Water replaced -------------------------------------------------------------------------

void deleteAllData() {
  if (!mounted) return;
  deleteAllFilesIn(DATA_DIR);
  deleteAllFilesIn(SUMMARY_DIR);
  SD.remove(OUTBOX_FILE);
  SD.remove(OUTBOX_POSITION_FILE);
  SD.remove(OLD_HISTORY_FILE);
  deleteForecastData();  // the trained models in /models are kept
}

}  // namespace storage
