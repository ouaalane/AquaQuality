// rf_model.cpp - see rf_model.h.
#include "rf_model.h"
#include <math.h>
#include <string.h>

// ---- Little-endian decoding (never cast bytes to a struct: no padding / alignment issues) ---

static uint16_t u16(const uint8_t* p) { return (uint16_t)(p[0] | (p[1] << 8)); }
static uint32_t u32(const uint8_t* p) {
  return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}
static float f32(const uint8_t* p) {
  uint32_t bits = u32(p);
  float value;
  memcpy(&value, &bits, sizeof(value));
  return value;
}

uint32_t crc32Update(uint32_t crc, const uint8_t* data, size_t length) {
  crc = ~crc;
  for (size_t i = 0; i < length; i++) {
    crc ^= data[i];
    for (int bit = 0; bit < 8; bit++) crc = (crc >> 1) ^ (0xEDB88320u & (0u - (crc & 1u)));
  }
  return ~crc;
}

bool MemoryReader::read(uint8_t* destination, size_t length) {
  if (length > size_ - position_) return false;
  memcpy(destination, data_ + position_, length);
  position_ += length;
  return true;
}

const char* rfResultName(RfResult r) {
  static const char* names[] = {"ok", "read_error", "bad_header", "bad_tree", "bad_crc", "bad_argument"};
  return names[r];
}

// ---- Header ------------------------------------------------------------------------------------

RfResult rfReadHeader(ByteReader& in, RfHeader& h) {
  uint8_t b[RF_HEADER_BYTES];
  if (!in.read(b, sizeof(b))) return RF_READ_ERROR;
  if (memcmp(b, "AQRF", 4) != 0 || u16(b + 4) != 1 || u16(b + 6) != RF_HEADER_BYTES) return RF_BAD_HEADER;
  if (crc32Update(0, b, 60) != u32(b + 60)) return RF_BAD_HEADER;

  h.formatVersion = u16(b + 4);
  h.environment = b[8];
  h.sensor = b[9];
  h.modelVersion = u16(b + 10);
  h.featureSchema = u16(b + 12);
  h.featureCount = b[14];
  h.targetKind = b[15];
  h.treeCount = u16(b + 16);
  h.maxNodesPerTree = u16(b + 18);
  h.maxDepth = b[20];
  h.status = b[21];
  h.windowHours = u16(b + 22);
  h.stepHours = u16(b + 24);
  h.maxHorizonHours = u16(b + 26);
  h.trainMin = f32(b + 28);
  h.trainMax = f32(b + 32);
  h.payloadSize = u32(b + 36);

  bool sane = h.treeCount >= 1 && h.treeCount <= RF_MAX_TREES && h.featureCount >= 1 &&
              h.maxNodesPerTree >= 1 && h.maxNodesPerTree <= RF_MAX_NODES_PER_TREE &&
              h.maxHorizonHours >= 1 && h.maxHorizonHours <= RF_MAX_OFFSETS && h.stepHours == 1 &&
              (h.status == RF_STATUS_AVAILABLE || h.status == RF_STATUS_EXPERIMENTAL);
  return sane ? RF_OK : RF_BAD_HEADER;
}

// ---- Trees -------------------------------------------------------------------------------------

// Node layout (8 B): feature u8 (0xFF = leaf) | reserved u8 | right child u16 | value f32.
// The left child of node i is always i + 1 (pre-order), and both children are after i:
// this is checked once per tree, so the traversal below always ends.
static bool treeIsValid(const uint8_t* nodes, int count, int featureCount) {
  for (int i = 0; i < count; i++) {
    const uint8_t* n = nodes + i * RF_NODE_BYTES;
    if (!isfinite(f32(n + 4))) return false;
    if (n[0] == 0xFF) continue;  // leaf
    int right = u16(n + 2);
    if (n[0] >= featureCount || i + 1 >= count || right <= i + 1 || right >= count) return false;
  }
  return true;
}

static float evaluateTree(const uint8_t* nodes, const float* features) {
  int i = 0;
  while (nodes[i * RF_NODE_BYTES] != 0xFF) {
    const uint8_t* n = nodes + i * RF_NODE_BYTES;
    // Same test as scikit-learn: go left when feature <= threshold.
    i = (features[n[0]] <= f32(n + 4)) ? i + 1 : u16(n + 2);
  }
  return f32(nodes + i * RF_NODE_BYTES + 4);
}

RfResult rfPredict(ByteReader& in, const RfHeader& h, float* features, float lastValue, int count, float* out,
                   RfWorkspace& ws, uint32_t* payloadCrc) {
  if (count < 1 || count > RF_MAX_OFFSETS || count > h.maxHorizonHours) return RF_BAD_ARGUMENT;
  uint32_t crc = 0;

  // 1. Tree index: (offset u32, node count u16, reserved u16) per tree. Trees must follow each
  //    other without holes, so the file can be read strictly in order.
  uint32_t expectedOffset = (uint32_t)h.treeCount * 8;
  for (int t = 0; t < h.treeCount; t++) {
    uint8_t entry[8];
    if (!in.read(entry, sizeof(entry))) return RF_READ_ERROR;
    crc = crc32Update(crc, entry, sizeof(entry));
    uint16_t nodes = u16(entry + 4);
    if (u32(entry) != expectedOffset || nodes < 1 || nodes > RF_MAX_NODES_PER_TREE) return RF_BAD_TREE;
    ws.nodeCount[t] = nodes;
    expectedOffset += (uint32_t)nodes * RF_NODE_BYTES;
  }
  if (expectedOffset != h.payloadSize) return RF_BAD_TREE;

  // 2. Stream the trees: load one, evaluate it for every offset, add, reuse the buffer.
  for (int k = 0; k < count; k++) ws.sums[k] = 0;
  const int offsetFeature = h.featureCount - 1;
  for (int t = 0; t < h.treeCount; t++) {
    size_t bytes = (size_t)ws.nodeCount[t] * RF_NODE_BYTES;
    if (!in.read(ws.tree, bytes)) return RF_READ_ERROR;
    crc = crc32Update(crc, ws.tree, bytes);
    if (!treeIsValid(ws.tree, ws.nodeCount[t], h.featureCount)) return RF_BAD_TREE;
    for (int k = 0; k < count; k++) {
      features[offsetFeature] = (float)(k + 1);  // forecast offset in hours
      ws.sums[k] += evaluateTree(ws.tree, features);
    }
  }

  // 3. CRC of the whole payload: only now do we know the file was intact.
  uint8_t stored[4];
  if (!in.read(stored, sizeof(stored))) return RF_READ_ERROR;
  if (payloadCrc) *payloadCrc = crc;
  if (crc != u32(stored)) return RF_BAD_CRC;

  // 4. Average of the trees (scikit-learn RandomForestRegressor semantics).
  for (int k = 0; k < count; k++) {
    double mean = ws.sums[k] / h.treeCount;
    if (h.targetKind == RF_TARGET_DELTA_SQRT) mean = (double)lastValue + sqrt((double)(k + 1)) * mean;
    else if (h.targetKind == RF_TARGET_DELTA) mean += (double)lastValue;
    out[k] = (float)mean;
  }
  return RF_OK;
}
