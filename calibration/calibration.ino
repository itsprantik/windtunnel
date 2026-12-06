// Load cell calibration helper. Run this INSTEAD of WindTunnelUSB.ino (same wiring).
// Serial Monitor: 115200 baud, line ending "Newline".
//   z         -> nothing on the cell: remember the zero point
//   w <grams> -> a known weight is on the cell: prints counts per Newton, e.g.  w 100
// Do each weight 2-3 times, take the average, and paste it into CAL_FACTOR in WindTunnelUSB.ino.

#include "HX711.h"

HX711 scale;
float zero = 0;

void setup() {
  Serial.begin(115200);
  scale.begin(16, 17);                 // DT = GPIO16 (RX2), SCK = GPIO17 (TX2)
  Serial.println("Commands:  z   (nothing on the cell)   |   w 100   (100 g weight on the cell)");
}

void loop() {
  if (!Serial.available()) return;
  String cmd = Serial.readStringUntil('\n');
  cmd.trim();

  float reading = scale.read_average(20);     // about 2 seconds
  if (reading == 0) { Serial.println("read timed out - check wiring"); return; }

  if (cmd == "z") {
    zero = reading;
    Serial.print("Zero set to ");
    Serial.println(zero);
  } else if (cmd.startsWith("w ")) {
    float grams = cmd.substring(2).toFloat();
    if (grams <= 0) { Serial.println("Type w and the weight in grams, e.g. w 100"); return; }
    float newtons = grams / 1000.0 * 9.80665;
    float counts = reading - zero;
    Serial.print(grams, 0);
    Serial.print(" g = ");
    Serial.print(newtons, 3);
    Serial.print(" N, counts = ");
    Serial.print(counts, 0);
    Serial.print("  ->  CAL_FACTOR = ");
    Serial.println(counts / newtons, 1);    // negative is fine: it flips the direction
  } else {
    Serial.println("Unknown command. Use z or w <grams>");
  }
}