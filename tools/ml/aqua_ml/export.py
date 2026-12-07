"""AQRF v1 binary model format (writer + reference reader) and the SD manifest.

Specification: docs/model-format.md. All integers/floats little-endian, fixed width; written with
`struct` field by field (never a C struct dump).

File = header (64 B) + payload + CRC-32(payload) (4 B)
payload = tree index (n_trees x 8 B) + nodes (8 B each, pre-order per tree)
node    = u8 feature (0xFF = leaf) | u8 reserved | u16 right child | f32 threshold or leaf value
          left child of a split node at index i is always i + 1 (pre-order).
"""
import struct
import zlib
import numpy as np
from .config import N_FEATURES, FEATURE_SCHEMA_VERSION, WINDOW_HOURS, STEP_HOURS, MAX_NODES_PER_TREE

MAGIC = b"AQRF"
FORMAT_VERSION = 1
HEADER_SIZE = 64
LEAF = 0xFF
TARGET_ABSOLUTE, TARGET_DELTA, TARGET_DELTA_SQRT = 0, 1, 2  # deployed models use TARGET_DELTA_SQRT
STATUS_AVAILABLE, STATUS_EXPERIMENTAL = 1, 2
HEADER_FMT = "<4sHHBBHHBBHHBBHHHffI20s"  # 60 bytes, then u32 CRC


def crc32(data):
    return zlib.crc32(data) & 0xFFFFFFFF


def float32_floor(t):
    """Largest float32 <= t. With float32 inputs, `x <= t` is then exactly `x <= float32_floor(t)`."""
    f = np.float32(t)
    if float(f) > t:
        f = np.nextafter(f, np.float32(-np.inf), dtype=np.float32)
    return f


def tree_to_nodes(tree):
    """sklearn tree -> list of (feature, right, value) in pre-order."""
    t = tree.tree_
    nodes = []

    def visit(i):
        pos = len(nodes)
        if t.children_left[i] == -1:  # leaf
            nodes.append([LEAF, 0, np.float32(t.value[i][0][0])])
            return pos
        nodes.append([int(t.feature[i]), 0, float32_floor(t.threshold[i])])
        visit(t.children_left[i])          # left subtree right after its parent
        nodes[pos][1] = visit(t.children_right[i])
        return pos

    visit(0)
    if len(nodes) > MAX_NODES_PER_TREE:
        raise ValueError(f"tree has {len(nodes)} nodes, firmware limit is {MAX_NODES_PER_TREE}")
    return nodes


def write_model(path, model, env_id, sensor_id, model_version, target_kind, status, max_horizon,
                train_min, train_max):
    trees = [tree_to_nodes(e) for e in model.estimators_]
    index, body, offset = b"", b"", len(trees) * 8
    for nodes in trees:
        index += struct.pack("<IHH", offset, len(nodes), 0)
        for feature, right, value in nodes:
            body += struct.pack("<BBHf", feature, 0, right, value)
        offset += len(nodes) * 8
    payload = index + body
    max_depth = max(e.tree_.max_depth for e in model.estimators_)
    header = struct.pack(HEADER_FMT, MAGIC, FORMAT_VERSION, HEADER_SIZE, env_id, sensor_id, model_version,
                         FEATURE_SCHEMA_VERSION, N_FEATURES, target_kind, len(trees),
                         max(len(n) for n in trees), max_depth, status, WINDOW_HOURS, STEP_HOURS, max_horizon,
                         float(train_min), float(train_max), len(payload), b"\0" * 20)
    data = header + struct.pack("<I", crc32(header)) + payload + struct.pack("<I", crc32(payload))
    with open(path, "wb") as f:
        f.write(data)
    return data


class ModelFile:
    """Reference reader + predictor (same algorithm as firmware rf_model.cpp)."""

    def __init__(self, data):
        if len(data) < HEADER_SIZE + 4:
            raise ValueError("truncated")
        (magic, self.format_version, hsize, self.env_id, self.sensor_id, self.model_version, self.feature_schema,
         self.n_features, self.target_kind, self.n_trees, self.max_nodes, self.max_depth, self.status,
         self.window, self.step, self.max_horizon, self.train_min, self.train_max, payload_size,
         _) = struct.unpack(HEADER_FMT, data[:60])
        if magic != MAGIC or self.format_version != FORMAT_VERSION or hsize != HEADER_SIZE:
            raise ValueError("bad magic/version")
        if struct.unpack("<I", data[60:64])[0] != crc32(data[:60]):
            raise ValueError("bad header crc")
        payload = data[64:64 + payload_size]
        if len(data) != 64 + payload_size + 4 or struct.unpack("<I", data[-4:])[0] != crc32(payload):
            raise ValueError("bad payload crc / size")
        self.trees = []
        for k in range(self.n_trees):
            off, count, _ = struct.unpack_from("<IHH", payload, k * 8)
            self.trees.append([struct.unpack_from("<BBHf", payload, off + 8 * j) for j in range(count)])

    def predict(self, features, last):
        total = 0.0
        for nodes in self.trees:
            i = 0
            while nodes[i][0] != LEAF:
                feature, _, right, threshold = nodes[i]
                i = i + 1 if np.float32(features[feature]) <= np.float32(threshold) else right
            total += float(np.float32(nodes[i][3]))
        p = total / self.n_trees
        if self.target_kind == TARGET_DELTA_SQRT:  # (future - last) / sqrt(offset)
            return float(np.float32(last)) + float(np.sqrt(float(features[-1]))) * p
        if self.target_kind == TARGET_DELTA:
            return float(np.float32(last)) + p
        return p


# ---- Manifest (/models/manifest.bin) ---------------------------------------------------------------

MANIFEST_MAGIC = b"AQMF"
SLOT_NONE, SLOT_AVAILABLE, SLOT_EXPERIMENTAL = 0, 1, 2  # SLOT_NONE = no model trained for this slot


def write_manifest(path, slots):
    """slots: list of 20 dicts {env_id, sensor_id, status, model_version, payload_crc, file_size}."""
    body = b""
    for s in slots:
        body += struct.pack("<BBBBHHII", s["env_id"], s["sensor_id"], s["status"], 0,
                            s.get("model_version", 0), 0, s.get("payload_crc", 0), s.get("file_size", 0))
    data = MANIFEST_MAGIC + struct.pack("<HH", 1, len(slots)) + body
    data += struct.pack("<I", crc32(data))
    with open(path, "wb") as f:
        f.write(data)
    return data
