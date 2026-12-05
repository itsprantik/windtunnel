// Wind Tunnel firmware (USB): servo + HX711 load cell, talks to the dashboard over the USB cable.
// Servo 1 (D18) = wing angle. Servo 2 (D19) = inlet shutter flap.
// Libraries: ESP32Servo, HX711 (Rob Tillaart). No WiFi needed.
// Close the Arduino Serial Monitor before connecting the dashboard (only one program can use the port).

#include <ESP32Servo.h>
#include "HX711.h"

// ---------- Settings ----------
const int SERVO_PIN = 18;
const int SHUTTER_PIN = 19;
const int SHUTTER_CLOSED = 20;         // servo angle with the flap closed. TUNE to your flap
const int SHUTTER_OPEN = 110;          // servo angle with the flap fully open. TUNE to your flap
const int HX_DT = 16;                  // RX2
const int HX_SCK = 17;                 // TX2
const int SERVO_CENTER = 90;           // servo angle when the wing is flat (0 deg)
const int SERVO_DIRECTION = -1;       // -1 = reversed, 1 = normal. Flip this if the wing moves the wrong way
const int MAX_WING = 50;               // wing limit either side -> servo 40..140
const float CAL_FACTOR = 1.0;          // counts per Newton. NOT calibrated yet (calibration is the last step)
const bool CALIBRATED = false;
const unsigned long SEND_MS = 200;     // telemetry every 0.2 s

HX711 scale;
Servo servo;
Servo shutter;

float offset = 0;                      // zero point
float raw = 0;                         // smoothed raw reading
bool haveRaw = false;
int wingAngle = 0;                     // commanded angle (no feedback sensor)
unsigned long lastSend = 0;
char line[96];
int len = 0;

void setWing(int a) {
  wingAngle = constrain(a, -MAX_WING, MAX_WING);
  int target = SERVO_CENTER + SERVO_DIRECTION * wingAngle;
  servo.write(target);
  Serial.printf("# wing %d -> servo %d\n", wingAngle, target);  // '#' lines are ignored by the dashboard
}

void setShutter(int pct) {
  pct = constrain(pct, 0, 100);
  shutter.write(map(pct, 0, 100, SHUTTER_CLOSED, SHUTTER_OPEN));
}

// Handles set_angle, set_shutter and tare commands from the dashboard.
void handleLine(const char* msg) {
  if (strstr(msg, "tare")) {
    if (haveRaw) offset = raw;         // zero the force at the current reading
    return;
  }
  bool isAngle = strstr(msg, "set_angle");
  bool isShutter = strstr(msg, "set_shutter");
  if (!isAngle && !isShutter) return;
  const char* p = strstr(msg, isAngle ? "angle_deg" : "open_pct");
  if (!p) return;
  p = strchr(p, ':');
  if (!p) return;
  int v = (int)lroundf(atof(p + 1));
  if (isAngle) setWing(v); else setShutter(v);
}

void readUsb() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n') { line[len] = 0; handleLine(line); len = 0; }
    else if (len < (int)sizeof(line) - 1) line[len++] = c;
  }
}

void readLoadCell() {
  if (!scale.is_ready()) return;
  float r = scale.read();
  if (r == 0) return;                  // 0 means the read timed out
  raw = haveRaw ? raw * 0.7f + r * 0.3f : r;
  haveRaw = true;
}

void setup() {
  Serial.begin(115200);

  ESP32PWM::allocateTimer(0);          // needed when using more than one servo
  ESP32PWM::allocateTimer(1);
  servo.setPeriodHertz(50);
  servo.attach(SERVO_PIN, 500, 2400);
  setWing(0);
  shutter.setPeriodHertz(50);
  shutter.attach(SHUTTER_PIN, 500, 2400);
  setShutter(100);                     // start fully open

  if (!scale.begin(HX_DT, HX_SCK)) Serial.println("# HX711 not responding - check wiring");
  offset = scale.read_average(10);     // keep the wing unloaded and the fan OFF at start-up
  Serial.println("# ready");           // lines not starting with '{' are ignored by the dashboard
}

void loop() {
  readUsb();
  readLoadCell();

  if (haveRaw && millis() - lastSend >= SEND_MS) {
    lastSend = millis();
    // fan_on is not sent: the ESP32 cannot sense the fan, so it will not guess.
    char buf[128];
    snprintf(buf, sizeof(buf),
             "{\"type\":\"telemetry\",\"force_N\":%.3f,\"angle_deg\":%d,\"calibrated\":%s}",
             (raw - offset) / CAL_FACTOR, wingAngle, CALIBRATED ? "true" : "false");
    Serial.println(buf);
  }
}