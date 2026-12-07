#include "HX711.h"

HX711 scale;

void setup() {
  Serial.begin(115200);
  scale.begin(16, 17);   // DT = GPIO16, SCK = GPIO17
}

void loop() {
  if (scale.is_ready()) {
    Serial.println(scale.read());   // one raw reading
  } else {
    Serial.println("HX711 not ready - check wiring");
  }
  delay(300);
}