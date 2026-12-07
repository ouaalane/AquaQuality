// display.cpp - see display.h. Library: "LiquidCrystal I2C" (Frank de Brabander) 1.1.2.
#include "display.h"

#include <Arduino.h>
#include <LiquidCrystal_I2C.h>
#include <Wire.h>

#include "config.h"

namespace display {

// What the forecast needs on screen (a small copy: the full Forecast is ~2.8 KB).
struct ForecastSummary {
  bool known = false;      // false until the first forecast of this boot
  bool available = false;
  bool demo = false;
  int horizonHours = 0;
  UrgentForecast urgent;
  float endValues[FORECAST_SENSORS];  // predicted value at the end of the horizon (NAN if none)
};

enum Page { PAGE_MAIN, PAGE_VALUES, PAGE_PROBLEM, PAGE_FORECAST_VALUES };

static LiquidCrystal_I2C* lcd = nullptr;  // created once the I2C address is known
static Reading last;                      // latest reading shown on the screen
static bool hasReading = false;
static ForecastSummary fc;
static int pageIndex = 0;                 // position in the list of pages shown now
static uint32_t pageStartMs = 0;
static uint32_t lastProbeMs = 0;
static uint8_t lcdAddress = 0;
static bool busStarted = false;

// Short upper-case names so every line fits the 16 columns.
static const char* PARAM_SHORT[] = {"PH", "TEMP", "TDS", "TURB", "LEVEL"};
static const char* PROBLEM_WORDS[] = {"LOW", "HIGH", "SENSOR", "LOW"};

// Returns true if a device answers at `address` on the I2C bus.
static bool answers(uint8_t address) {
  Wire.beginTransmission(address);
  return Wire.endTransmission() == 0;
}

// Writes one full row (padded with spaces, so old characters never stay on screen).
static void printRow(int row, const char* text) {
  char line[17];
  snprintf(line, sizeof line, "%-16.16s", text);
  lcd->setCursor(0, row);
  lcd->print(line);
  Serial.printf("[lcd] row %d: |%s|\n", row + 1, line);
}

// "7.12" or "--" when there is no valid value.
static void formatNumber(float v, int decimals, char* out, size_t size) {
  if (isnan(v)) snprintf(out, size, "--");
  else snprintf(out, size, "%.*f", decimals, v);
}

// "3D" for 48 hours and more, otherwise "47H" (like the dashboard: hours below 2 days).
static void formatHorizon(int hours, char* out, size_t size) {
  if (hours >= 48) snprintf(out, size, "%dD", (hours + 12) / 24);
  else snprintf(out, size, "%dH", hours);
}

// The most severe problem of the latest reading, or nullptr if there is none.
static const Diagnostic* worstProblem() {
  const Assessment& a = last.assessment;
  const Diagnostic* worst = nullptr;
  for (int i = 0; i < a.diagnosticCount; i++) {
    if (!worst || a.diagnostics[i].severity > worst->severity) worst = &a.diagnostics[i];
  }
  return worst;
}

// The first CRITICAL problem (what switched the alarm on), or nullptr.
static const Diagnostic* criticalProblem() {
  const Assessment& a = last.assessment;
  for (int i = 0; i < a.diagnosticCount; i++) {
    if (a.diagnostics[i].severity == CRITICAL) return &a.diagnostics[i];
  }
  return nullptr;
}

// ---- Pages ---------------------------------------------------------------------------------

// Main screen:  "QUALITY:92% GOOD"
//               "WARNING IN 3D"      <- the most important thing right now (see below)
static void drawMain() {
  static const char* verdict[] = {"GOOD", "WARN", "CRIT", "FAULT"};  // NORMAL, WARNING, CRITICAL, FAULT
  const Assessment& a = last.assessment;
  char row[24], pct[6];
  if (isnan(a.qualityIndex)) snprintf(pct, sizeof pct, "--");
  else snprintf(pct, sizeof pct, "%.0f", a.qualityIndex);
  snprintf(row, sizeof row, "QUALITY:%s%% %s", pct, verdict[a.severity]);
  if (strlen(row) > 16) snprintf(row, sizeof row, "QUAL:%s%% %s", pct, verdict[a.severity]);  // "100% GOOD"
  printRow(0, row);

  // Second line, by priority: alarm > a problem now > a predicted problem > the forecast state.
  const Diagnostic* now = worstProblem();
  const Diagnostic* critical = criticalProblem();
  char when[8];
  if (last.alarmOn && critical) {
    snprintf(row, sizeof row, "ALARM %s %s", PARAM_SHORT[critical->parameter], PROBLEM_WORDS[critical->problem]);
  } else if (now && now->problem == SENSOR_FAILED) {
    snprintf(row, sizeof row, "%s SENSOR ERR", PARAM_SHORT[now->parameter]);
  } else if (now) {
    snprintf(row, sizeof row, "%s %s NOW", PARAM_SHORT[now->parameter], PROBLEM_WORDS[now->problem]);
  } else if (!fc.known) {
    snprintf(row, sizeof row, "FORECAST PENDING");
  } else if (!fc.available) {
    snprintf(row, sizeof row, "NO FORECAST YET");
  } else if (fc.demo) {
    snprintf(row, sizeof row, "DEMO FORECAST");
  } else if (fc.urgent.present) {
    formatHorizon(fc.urgent.hoursAhead, when, sizeof when);
    snprintf(row, sizeof row, "%s IN %s", fc.urgent.severity == CRITICAL ? "CRITICAL" : "WARNING", when);
  } else {
    formatHorizon(fc.horizonHours, when, sizeof when);
    snprintf(row, sizeof row, "OK FOR NEXT %s", when);
  }
  printRow(1, row);
}

// Values: the four measurements.
static void drawValues() {
  const Measurement& m = last.measurement;
  char ph[8], temp[8], tds[8], ntu[8], row[24];
  formatNumber(m.values[PH].isOk() ? m.values[PH].value : NAN, 2, ph, sizeof ph);
  formatNumber(m.values[TEMPERATURE].isOk() ? m.values[TEMPERATURE].value : NAN, 1, temp, sizeof temp);
  formatNumber(m.values[TDS].isOk() ? m.values[TDS].value : NAN, 0, tds, sizeof tds);
  formatNumber(m.values[TURBIDITY].isOk() ? m.values[TURBIDITY].value : NAN, 1, ntu, sizeof ntu);
  snprintf(row, sizeof row, "PH %s T %s%cC", ph, temp, (char)223);  // 223 = degree sign in the LCD font
  printRow(0, row);
  snprintf(row, sizeof row, "TDS %s NTU %s", tds, ntu);
  printRow(1, row);
}

// Problem detail: the worst problem, then its value against the limit.
static void drawProblem(const Diagnostic& d) {
  char row[24];
  snprintf(row, sizeof row, "%s %s", PARAM_SHORT[d.parameter], d.problem == SENSOR_FAILED ? "SENSOR ERROR" : PROBLEM_WORDS[d.problem]);
  printRow(0, row);
  if (!isnan(d.value) && !isnan(d.limit)) {
    snprintf(row, sizeof row, "%.1f %c %.1f", d.value, (d.problem == TOO_LOW || d.problem == LEVEL_LOW) ? '<' : '>', d.limit);
  } else {
    snprintf(row, sizeof row, "CHECK THE SENSOR");
  }
  printRow(1, row);
}

// Predicted values at the end of the horizon (experimental sensors included, as on the dashboard).
static void drawForecastValues() {
  char ph[8], temp[8], tds[8], when[8], row[24];
  formatNumber(fc.endValues[PH], 1, ph, sizeof ph);
  formatNumber(fc.endValues[TEMPERATURE], 1, temp, sizeof temp);
  formatNumber(fc.endValues[TDS], 0, tds, sizeof tds);
  formatHorizon(fc.horizonHours, when, sizeof when);
  snprintf(row, sizeof row, fc.demo ? "DEMO %s PH %s" : "IN %s: PH %s", when, ph);
  printRow(0, row);
  snprintf(row, sizeof row, "T %s TDS %s", temp, tds);
  printRow(1, row);
}

// The pages to show now (LCD_ROTATE_PAGES 0 keeps only the main screen).
static int buildPages(Page pages[4]) {
  int n = 0;
  pages[n++] = PAGE_MAIN;
  if (!LCD_ROTATE_PAGES) return n;
  pages[n++] = PAGE_VALUES;
  if (worstProblem()) pages[n++] = PAGE_PROBLEM;
  if (fc.known && fc.available) pages[n++] = PAGE_FORECAST_VALUES;
  return n;
}

// Draws the current page.
static void draw() {
  if (!lcd || !hasReading) return;
  Page pages[4];
  int count = buildPages(pages);
  if (pageIndex >= count) pageIndex = 0;
  switch (pages[pageIndex]) {
    case PAGE_MAIN: drawMain(); break;
    case PAGE_VALUES: drawValues(); break;
    case PAGE_PROBLEM: drawProblem(*worstProblem()); break;
    case PAGE_FORECAST_VALUES: drawForecastValues(); break;
  }
}

// Back to the main screen now (alarm, new problem, predicted problem).
static void showMainNow() {
  pageIndex = 0;
  pageStartMs = millis();
}

// ---- Public functions ---------------------------------------------------------------------

void begin() {
  if (!LCD_ENABLED) { Serial.println("[lcd] disabled in config.h"); return; }
  if (lcd) return;
  lastProbeMs = millis();
  if (!busStarted) {
    busStarted = Wire.begin(PIN_LCD_SDA, PIN_LCD_SCL);
    Wire.setClock(100000);
    Wire.setTimeOut(25);
  }
  if (!busStarted) { Serial.println("[lcd] ERROR: I2C bus initialization failed; will retry"); return; }
  Serial.printf("[lcd] scanning I2C SDA=%d SCL=%d at 100 kHz\n", PIN_LCD_SDA, PIN_LCD_SCL);
  uint8_t address = LCD_I2C_ADDRESS;
  uint8_t candidate = 0;
  int candidates = 0;
  bool found27 = false, found3f = false;
  for (uint8_t a = 1; a < 127; a++) {
    if (!answers(a)) continue;
    Serial.printf("[lcd] I2C device ACK at 0x%02X\n", a);
    if ((a >= 0x20 && a <= 0x27) || (a >= 0x38 && a <= 0x3F)) {
      candidate = a;
      candidates++;
    }
    if (a == 0x27) found27 = true;
    if (a == 0x3F) found3f = true;
  }
  if (address == 0) {
    if (found27) address = 0x27;
    else if (found3f) address = 0x3F;
    else if (candidates == 1) address = candidate;
    else if (candidates > 1) Serial.println("[lcd] multiple backpack candidates: set LCD_I2C_ADDRESS in config.h");
  }
  if (address == 0 || !answers(address)) {
    Serial.println("[lcd] no LCD selected/answering: check power, common GND, SDA/SCL and address; retry in 10 s");
    return;
  }
  lcdAddress = address;
  lcd = new LiquidCrystal_I2C(address, 16, 2);
  lcd->init();
  lcd->backlight();
  lcd->display();
  lcd->clear();
  printRow(0, "AQUA QUALITY");
  char row[24];
  snprintf(row, sizeof row, "STARTING V%s", FIRMWARE_VERSION);
  printRow(1, row);
  Serial.printf("[lcd] initialized backpack at 0x%02X, display/backlight ON; if blank, turn the contrast screw slowly\n", address);
  showMainNow();
  draw();  // if attached after boot, show the latest reading immediately
}

void showReading(const Reading& r) {
  bool wasCalm = !hasReading || last.assessment.severity == NORMAL;
  bool alarmJustStarted = r.alarmOn && (!hasReading || !last.alarmOn);
  last = r;
  hasReading = true;
  // The alarm, or water that just stopped being normal: show the main screen at once.
  if (alarmJustStarted || (wasCalm && last.assessment.severity != NORMAL)) showMainNow();
  draw();
}

void showForecast(const Forecast& f) {
  fc.known = true;
  fc.available = f.available;
  fc.demo = FORECAST_TEST_INTERVAL_MS > 0;
  fc.horizonHours = f.horizonHours;
  fc.urgent = f.urgent;
  for (int s = 0; s < FORECAST_SENSORS; s++) {
    const SensorForecast& sf = f.sensors[s];
    bool has = sf.status != FC_UNAVAILABLE && f.horizonHours > 0 && sf.count >= f.horizonHours;
    fc.endValues[s] = has ? sf.values[f.horizonHours - 1] : NAN;
  }
  if (fc.urgent.present) showMainNow();  // a predicted problem: show it now
  draw();
}

void loop() {
  if (!LCD_ENABLED) return;
  if (millis() - lastProbeMs >= LCD_RETRY_MS) {
    lastProbeMs = millis();
    if (lcd && !answers(lcdAddress)) {
      Serial.printf("[lcd] backpack 0x%02X stopped answering; reconnecting\n", lcdAddress);
      delete lcd;
      lcd = nullptr;
    }
    if (!lcd) begin();
  }
  if (!lcd) return;
  // The main screen stays twice as long as the detail pages.
  uint32_t stay = pageIndex == 0 ? 2 * LCD_PAGE_MS : LCD_PAGE_MS;
  if (millis() - pageStartMs >= stay) {
    pageStartMs = millis();
    pageIndex++;
    draw();
  }
}

}  // namespace display
