# Chervin Flame and Environmental Monitor

This project combines Arduino Uno firmware with serial data acquisition, live plots, moving averages, and time-window statistics in a single English-language web dashboard. The Uno handles local alarms and controls two servos. The dashboard first attempts to load video directly from the ESP32-CAM. If that fails, it tries the Flask proxy at `/camera/stream`.

**Project introduction page:** [https://chervin-l.github.io/flame-environment-monitor/](https://chervin-l.github.io/flame-environment-monitor/)

## Demo videos

### Hardware overview

The prototype, sensors, alarm outputs, and camera mount.

https://github.com/user-attachments/assets/bc08e81c-4287-4837-857f-0b43ffe3332a

### Firmware walkthrough

The Uno Monitor sketch, pin assignments, and alarm logic.

https://github.com/user-attachments/assets/0c0941f7-d975-4ed2-b03a-e01ffe32682f

### Starting the dashboard

How to start the Flask dashboard and connect the camera stream.

https://github.com/user-attachments/assets/13cdca32-d67f-451b-a695-28218b7847d2

### Hardware result

Flame detection, the local alarm light, and camera pan/tilt.

https://github.com/user-attachments/assets/2e03fc9f-d49c-4940-b79d-df35017e4c43

### Web dashboard result

Live flame status, alarm events, servo targets, and climate plots.

https://github.com/user-attachments/assets/ef1aa28b-b5c4-4ea0-9625-f1ea45f38750

## Repository layout

- `project_code/UnoMonitor/UnoMonitor.ino` — Uno telemetry, alarm, and servo firmware
- `project_code/Python/` — Flask dashboard, serial reader, and camera relay
- `media/` — compressed demo videos used on this page
- `English_Narration/` — English subtitles for the demo videos
- `Flame and Environment Monitor - Updated.pptx` — project slides

## 1. Upload the UNO Telemetry Firmware

Open `project_code/UnoMonitor/UnoMonitor.ino` in the Arduino IDE. Select **Arduino Uno** and the UNO's serial port. Ensure that the `Servo`, `DHT11` (the version with the `readTemperatureHumidity` method), and `BitBang_LiquidCrystal_I2C` libraries are available. Upload the sketch, then close the Serial Monitor.

- Flame sensor `DO` → `A0`; DHT11 `DATA` → `D8`; buzzer → `D9` (active-low); LED → `D10`; LCD → `A4/A5` (I2C address `0x27`).
- Controller buttons A/B/C/D → `D2/D3/D4/D5`. Use jumper wires to connect these four signals, 5V, and GND. Stacking the entire controller shield directly onto the UNO would also connect joystick X and K to `A0` and `D8`, causing pin conflicts.
- Tilt servo → `D12` (A: down; C: up); pan servo → `D13` (B: left; D: right). Power the servos from an external supply rated for them, and connect its ground to the UNO ground.

The UNO transmits `T1,uptime_ms,temperature_c,humidity_pct,flame,alarm,tilt_deg,pan_deg,climate_sampled` at 115200 baud, normally reporting its status every 500 ms. Temperature and humidity are sampled every 2.5 seconds. Only valid readings with `climate_sampled=1` contribute to the temperature and humidity statistics. The displayed servo angles are the target angles set by the firmware.

## 2. Set Up the ESP32-CAM Video Stream

In the Arduino IDE, open the **CameraWebServer** example included with Espressif's Arduino-ESP32 package. Select the correct board and camera pin configuration based on the markings on your hardware. Enable `CAMERA_MODEL_AI_THINKER` only if you have confirmed that the board is an AI Thinker model. The camera model macro is in `board_config.h` in the example version used for this setup; older versions may define it in the `.ino` file. Enter your own 2.4 GHz Wi-Fi network name and password, then upload using the ESP32-CAM serial port. If the module already runs compatible streaming firmware, use its existing stream URL instead.

For the documented local setup, the camera stream is available at `http://192.168.1.4/stream`, which is configured as the default URL. After changing the firmware or IP address, test the new stream URL in a browser, then enter it exactly as tested, including its port and path. The ESP32-CAM serial port is used to upload firmware and view logs; video is transmitted over Wi-Fi.

[Espressif CameraWebServer source code](https://github.com/espressif/arduino-esp32/tree/master/libraries/ESP32/examples/Camera/CameraWebServer)

## 3. Start the Web Dashboard

Install the Python dependencies, then start the dashboard from the Python folder. Adjust the serial-port assignment and camera URL for your hardware.

```powershell
Set-Location '.\project_code\Python'
python -m pip install -r requirements.txt
python -B -m serial.tools.list_ports -v

$env:ARDUINO_PORT = Read-Host 'Enter the UNO COM port, for example COM7'
$cameraUrl = Read-Host 'Enter the full video stream URL, or press Enter to use the URL in config.ini'
if ($cameraUrl) {
    $env:CAMERA_URL = $cameraUrl.Trim()
} else {
    Remove-Item Env:CAMERA_URL -ErrorAction SilentlyContinue
}
python -B app.py
```

Open the [local dashboard](http://127.0.0.1:5501/). After changing the camera URL, restart Flask and refresh the page. To access the dashboard from a phone on the same local network, set `$env:HOST = '0.0.0.0'` before starting `app.py`, then open `http://<computer-LAN-IP>:5501/` on the phone, replacing `<computer-LAN-IP>` with the computer's local IP address. If the page does not load, check whether Windows Firewall allows access to this port on your trusted private network.

After startup, press the controller buttons and check that the displayed target angles change. Confirm that new samples appear on the temperature and humidity plots, then trigger the flame sensor and verify that the dashboard alarm agrees with the local buzzer and LED indications. The dashboard's alarm count is the number of alarm onsets observed within the selected time window; one continuous alarm is counted only once. History is stored in memory within the Flask process, so restarting the server clears the history buffer. The sensor dashboard can still operate without a configured camera URL.
