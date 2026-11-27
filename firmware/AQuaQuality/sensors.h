// sensors.h - reads the 5 sensors and converts voltages into physical values.
//
//   pH          analog  -> pH        (linear calibration)
//   temperature DS18B20 -> °C        (digital, OneWire)
//   TDS         analog  -> ppm       (DFRobot formula, temperature compensated)
//   turbidity   analog  -> NTU       (2nd-degree polynomial)
//   water level analog  -> low / normal
//
// A value outside its plausible range is marked SENSOR_ERROR (never silently clipped).
#pragma once
#include "data_types.h"

namespace sensors {

void begin();
Measurement read();  // takes about 1 second (temperature conversion)

}  // namespace sensors
