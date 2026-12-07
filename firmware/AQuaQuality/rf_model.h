// rf_model.h - the one Random Forest inference engine used for every model (AQRF v1 files).
//
// A model file is read ONCE, front to back, in small pieces ("tree streaming"):
//
//   header (64 B) -> tree index -> tree 1 -> tree 2 -> ... -> CRC-32
//
// Only one tree is in RAM at a time (in RfWorkspace::tree, 4 KB). Each loaded tree is evaluated
// for every requested forecast offset (1..count hours) before the next tree is read, so the file
// is never read twice. The same code also works on a model already in RAM (MemoryReader):
// that is the "whole-model" mode used by the PC tests.
//
// Format specification: docs/model-format.md. Plain C++ (no Arduino code): tested on a PC.
#pragma once
#include <stddef.h>
#include <stdint.h>

// Something the model can be read from, front to back.
class ByteReader {
 public:
  virtual ~ByteReader() {}
  virtual bool read(uint8_t* destination, size_t length) = 0;  // false = read error / end of file
};

// Reads from a buffer in RAM (whole-model mode, tests).
class MemoryReader : public ByteReader {
 public:
  MemoryReader(const uint8_t* data, size_t size) : data_(data), size_(size) {}
  bool read(uint8_t* destination, size_t length) override;

 private:
  const uint8_t* data_;
  size_t size_;
  size_t position_ = 0;
};

const int RF_HEADER_BYTES = 64;
const int RF_MAX_TREES = 64;
const int RF_MAX_NODES_PER_TREE = 511;  // the exporter refuses bigger trees
const int RF_NODE_BYTES = 8;
const int RF_MAX_OFFSETS = 168;         // 7 days of hourly predictions
const uint8_t RF_TARGET_DELTA = 1;       // the model predicts (future - latest value)
const uint8_t RF_TARGET_DELTA_SQRT = 2;  // ... divided by sqrt(offset hours) (deployed models)
const uint8_t RF_STATUS_AVAILABLE = 1;  // passed the offline validation
const uint8_t RF_STATUS_EXPERIMENTAL = 2;

struct RfHeader {
  uint16_t formatVersion;
  uint8_t environment, sensor;
  uint16_t modelVersion, featureSchema;
  uint8_t featureCount, targetKind;
  uint16_t treeCount, maxNodesPerTree;
  uint8_t maxDepth, status;
  uint16_t windowHours, stepHours, maxHorizonHours;
  float trainMin, trainMax;  // range of the values seen during training
  uint32_t payloadSize;
};

enum RfResult {
  RF_OK = 0,
  RF_READ_ERROR,     // file shorter than announced / SD error
  RF_BAD_HEADER,     // wrong magic, version, size or header CRC
  RF_BAD_TREE,       // a node points outside its tree, unknown feature, tree too big ...
  RF_BAD_CRC,        // payload CRC wrong: the results must be thrown away
  RF_BAD_ARGUMENT,   // count out of range
};
const char* rfResultName(RfResult r);

// Memory reused for every model and every sensor (one static instance in the firmware).
struct RfWorkspace {
  uint8_t tree[RF_MAX_NODES_PER_TREE * RF_NODE_BYTES];  // 4088 B: the tree being evaluated
  uint16_t nodeCount[RF_MAX_TREES];                     // from the tree index
  double sums[RF_MAX_OFFSETS];                          // per-offset sum of tree outputs
};

// Reads and checks the 64-byte header.
RfResult rfReadHeader(ByteReader& in, RfHeader& header);

// Reads the rest of the file and predicts offsets 1..count hours.
//   features  : header.featureCount values; the LAST one (forecast offset) is overwritten.
//   lastValue : latest hourly mean (added back: the models predict a change).
//   out[i]    : prediction for offset i + 1.
//   payloadCrc: CRC-32 of the payload (to compare with the manifest).
// The outputs are only valid when RF_OK is returned (the CRC is checked at the end).
RfResult rfPredict(ByteReader& in, const RfHeader& header, float* features, float lastValue, int count,
                   float* out, RfWorkspace& ws, uint32_t* payloadCrc);

// CRC-32 (IEEE 802.3), the same as Python zlib.crc32. Start with crc = 0.
uint32_t crc32Update(uint32_t crc, const uint8_t* data, size_t length);
