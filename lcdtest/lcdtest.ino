#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);  // address 0x27, 16 columns, 2 rows
int counter = 0;

void setup() {
  Serial.begin(115200);
  Serial.println("Booted");
  delay(500);
  Wire.begin(21, 22);  // SDA = D21, SCL = D22
  lcd.init();
  lcd.backlight();
  Serial.println("LCD init done");
}

void loop() {
  counter++;
  lcd.noBacklight();   // backlight OFF
  delay(700);
  lcd.backlight();     // backlight ON
  lcd.setCursor(0, 0);
  lcd.print("Hello ESP32     ");
  lcd.setCursor(0, 1);
  lcd.print("Count: ");
  lcd.print(counter);
  lcd.print("     ");
  Serial.print("Loop ");
  Serial.println(counter);
  delay(700);
}