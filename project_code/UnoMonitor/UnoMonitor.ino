#include <Arduino.h>
#include <Servo.h>
#include <DHT11.h>
#include <BitBang_LiquidCrystal_I2C.h>
#include <stdio.h>

constexpr uint8_t FIRE_PIN = A0;
constexpr uint8_t BUZZER_PIN = 9;
constexpr uint8_t LED_PIN = 10;
constexpr uint8_t DHT_PIN = 8;

constexpr uint8_t KEY_A_PIN = 2;  // 下
constexpr uint8_t KEY_B_PIN = 3;  // 左
constexpr uint8_t KEY_C_PIN = 4;  // 上
constexpr uint8_t KEY_D_PIN = 5;  // 右
constexpr uint8_t TILT_PIN = 12;
constexpr uint8_t PAN_PIN = 13;

constexpr unsigned long FIRE_INTERVAL_MS = 500;
constexpr unsigned long DHT_INTERVAL_MS = 2500;
constexpr unsigned long SERVO_INTERVAL_MS = 20;
constexpr uint8_t FIRE_CONFIRM_COUNT = 5;
constexpr int MIN_ANGLE = 60;
constexpr int MAX_ANGLE = 120;

DHT11 dht(DHT_PIN);
BitBang_LiquidCrystal_I2C lcd(0x27, 16, 2, A4, A5);
Servo tiltServo;
Servo panServo;

unsigned long lastFireMs = 0;
unsigned long lastDhtMs = 0;
unsigned long lastServoMs = 0;

uint8_t fireCount = 0;
bool alarmOn = false;
bool flameActive = false;
bool dhtOk = false;
int temperature = 0;
int humidity = 0;
int tiltAngle = 90;
int panAngle = 90;

void writeLine(uint8_t row, const char *text) {
  char padded[17];
  snprintf(padded, sizeof(padded), "%-16.16s", text);
  lcd.setCursor(0, row);
  lcd.print(padded);
}

void showStatus() {
  char line[17];
  const char *alarmText = alarmOn ? "FIRE" : "";

  if (dhtOk) {
    snprintf(line, sizeof(line), "Tep: %3d C %s", temperature, alarmText);
  } else {
    snprintf(line, sizeof(line), "Tep:  -- C %s", alarmText);
  }
  writeLine(0, line);

  if (dhtOk) {
    snprintf(line, sizeof(line), "Hum: %d.00%%", humidity);
  } else {
    snprintf(line, sizeof(line), "Hum: --");
  }
  writeLine(1, line);
}

bool updateFireAlarm() {
  const int flameLevel = digitalRead(FIRE_PIN);
  flameActive = (flameLevel == LOW);

  if (flameLevel == HIGH) {
    fireCount = 0;
  } else if (fireCount < FIRE_CONFIRM_COUNT) {
    ++fireCount;
  }

  const bool nextAlarm = fireCount >= FIRE_CONFIRM_COUNT;
  if (nextAlarm == alarmOn) return false;

  alarmOn = nextAlarm;
  digitalWrite(BUZZER_PIN, alarmOn ? LOW : HIGH);
  digitalWrite(LED_PIN, alarmOn ? HIGH : LOW);
  return true;
}

void updateClimate() {
  dhtOk = (dht.readTemperatureHumidity(temperature, humidity) == 0);
}

void sendTelemetry(unsigned long uptime, bool climateSampled) {
  Serial.print(F("T1,"));
  Serial.print(uptime);
  Serial.print(',');
  if (dhtOk) Serial.print(temperature);
  Serial.print(',');
  if (dhtOk) Serial.print(humidity);
  Serial.print(',');
  Serial.print(flameActive ? 1 : 0);
  Serial.print(',');
  Serial.print(alarmOn ? 1 : 0);
  Serial.print(',');
  Serial.print(tiltAngle);
  Serial.print(',');
  Serial.print(panAngle);
  Serial.print(',');
  Serial.println(climateSampled ? 1 : 0);
}

void moveAxis(Servo &servo, int &angle, int step) {
  const int nextAngle = constrain(angle + step, MIN_ANGLE, MAX_ANGLE);
  if (nextAngle != angle) {
    angle = nextAngle;
    servo.write(angle);
  }
}

void updateServos() {
  const int tiltStep = (digitalRead(KEY_C_PIN) == LOW)
                     - (digitalRead(KEY_A_PIN) == LOW);
  const int panStep  = (digitalRead(KEY_D_PIN) == LOW)
                     - (digitalRead(KEY_B_PIN) == LOW);

  moveAxis(tiltServo, tiltAngle, tiltStep);
  moveAxis(panServo, panAngle, panStep);
}

void setup() {
  pinMode(FIRE_PIN, INPUT);
  digitalWrite(BUZZER_PIN, HIGH);  // 低电平触发，先设为安静
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);

  pinMode(KEY_A_PIN, INPUT_PULLUP);
  pinMode(KEY_B_PIN, INPUT_PULLUP);
  pinMode(KEY_C_PIN, INPUT_PULLUP);
  pinMode(KEY_D_PIN, INPUT_PULLUP);

  Serial.begin(115200);

  tiltServo.attach(TILT_PIN);
  panServo.attach(PAN_PIN);
  tiltServo.write(tiltAngle);
  panServo.write(panAngle);

  dht.setDelay(0);
  lcd.init();
  lcd.backlight();
  showStatus();

  lastFireMs = lastDhtMs = lastServoMs = millis();
}

void loop() {
  const unsigned long now = millis();
  bool refreshDisplay = false;
  const bool fireSampled = now - lastFireMs >= FIRE_INTERVAL_MS;
  const bool climateSampled = now - lastDhtMs >= DHT_INTERVAL_MS;

  if (fireSampled) {
    lastFireMs = now;
    refreshDisplay = updateFireAlarm();
  }

  if (now - lastServoMs >= SERVO_INTERVAL_MS) {
    lastServoMs = now;
    updateServos();
  }

  if (climateSampled) {
    lastDhtMs = now;
    updateClimate();
    refreshDisplay = true;
  }

  if (refreshDisplay) showStatus();
  if (fireSampled || climateSampled) sendTelemetry(millis(), climateSampled);
}
