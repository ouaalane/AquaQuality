#!/usr/bin/env bash
# Compiles the hardware-independent firmware files on the PC and runs the tests.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
fw="$here/../../firmware/AQuaQuality"
out="$here/../../build/host"
mkdir -p "$out"

g++ -std=c++17 -Wall -Wextra -I"$fw" \
  "$here/test_main.cpp" \
  "$fw/profiles.cpp" "$fw/fuzzy.cpp" "$fw/assessment.cpp" "$fw/holt.cpp" "$fw/forecast.cpp" \
  -o "$out/firmware_tests"

"$out/firmware_tests"
