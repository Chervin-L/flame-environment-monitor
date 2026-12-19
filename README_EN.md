# Chervin Flame and Environmental Monitor

This project combines the UNO firmware from `stage1` with the serial data acquisition, live plots, moving averages, and time-window statistics from `Example4` in a single English-language web dashboard. The UNO handles local alarms and controls two servos. The DHT11 is a combined temperature and humidity sensor: it contains both a temperature sensor and a humidity sensor. The dashboard first attempts to load video directly from the ESP32-CAM. If that fails, it tries the Flask proxy at `/camera/stream`.

## 1. Upload the UNO Telemetry Firmware

Open `UnoMonitor/UnoMonitor.ino` in the Arduino IDE. Select **Arduino Uno** and the UNO's serial port. Ensure that the `Servo`, `DHT11` (the version with the `readTemperatureHumidity` method), and `BitBang_LiquidCrystal_I2C` libraries are available. Upload the sketch, then close the Serial Monitor.

- Flame sensor `DO` → `A0`; DHT11 temperature and humidity sensor `DATA` → `D8`; buzzer → `D9` (active-low); LED → `D10`; LCD → `A4/A5` (I2C address `0x27`).
- Controller buttons A/B/C/D → `D2/D3/D4/D5`. Use jumper wires to connect these four signals, 5V, and GND. Stacking the entire controller shield directly onto the UNO would also connect joystick X and K to `A0` and `D8`, causing pin conflicts.
- Tilt servo → `D12` (A: down; C: up); pan servo → `D13` (B: left; D: right). Power the servos from an external supply rated for them, and connect its ground to the UNO ground.

The UNO transmits `T1,uptime_ms,temperature_c,humidity_pct,flame,alarm,tilt_deg,pan_deg,climate_sampled` at 115200 baud, normally reporting its status every 500 ms. The DHT11 is a combined temperature and humidity sensor, and it is sampled every 2.5 seconds. Only valid readings with `climate_sampled=1` contribute to the temperature and humidity statistics. The displayed servo angles are the target angles set by the firmware.

## 2. Set Up the ESP32-CAM Video Stream

In the Arduino IDE, open the **CameraWebServer** example included with Espressif's Arduino-ESP32 package. Select the correct board and camera pin configuration based on the markings on your hardware. Enable `CAMERA_MODEL_AI_THINKER` only if you have confirmed that the board is an AI Thinker model. The camera model macro is in `board_config.h` in the example version used for this setup; older versions may define it in the `.ino` file. Enter your own 2.4 GHz Wi-Fi network name and password, then upload using **COM6**. If the module already runs compatible streaming firmware, use its existing stream URL instead.

For the documented local setup, the camera stream is available at `http://192.168.1.4/stream`, which is configured as the default URL. After changing the firmware or IP address, test the new stream URL in a browser, then enter it exactly as tested, including its port and path. COM6 is used to upload firmware and view ESP32-CAM logs; video is transmitted over Wi-Fi.

[Espressif CameraWebServer source code](https://github.com/espressif/arduino-esp32/tree/master/libraries/ESP32/examples/Camera/CameraWebServer)

## 3. Start the Web Dashboard

The following PowerShell commands use the existing local `phy5504` environment, which contains Flask and pyserial. Adjust the paths and serial-port assignments if you are using a different computer or hardware setup.

```powershell
Set-Location 'C:\Users\17738\Desktop\grade\assignments_record\DATA\arduino\Suppl_material_export\ChervinMonitor\Python'
$monitorPython = 'D:\Users\17738\.conda\envs\phy5504\python.exe'
& $monitorPython -B -m serial.tools.list_ports -v

$env:ARDUINO_PORT = Read-Host 'Enter the UNO COM port, for example COM7'
if ($env:ARDUINO_PORT -eq 'COM6') { throw 'COM6 is assigned to the ESP32-CAM in this setup. Enter the UNO serial port instead.' }
$cameraUrl = Read-Host 'Enter the full video stream URL, or press Enter to use the URL in config.ini'
if ($cameraUrl) {
    $env:CAMERA_URL = $cameraUrl.Trim()
} else {
    Remove-Item Env:CAMERA_URL -ErrorAction SilentlyContinue
}
& $monitorPython -B app.py
```

Open the [local dashboard](http://127.0.0.1:5501/). After changing the camera URL, restart Flask and refresh the page. To access the dashboard from a phone on the same local network, set `$env:HOST = '0.0.0.0'` before starting `app.py`, then open `http://<computer-LAN-IP>:5501/` on the phone, replacing `<computer-LAN-IP>` with the computer's local IP address. If the page does not load, check whether Windows Firewall allows access to this port on your trusted private network.

After startup, press the controller buttons and check that the displayed target angles change. Confirm that new samples appear on the temperature and humidity plots, then trigger the flame sensor and verify that the dashboard alarm agrees with the local buzzer and LED indications. The dashboard's alarm count is the number of alarm onsets observed within the selected time window; one continuous alarm is counted only once. History is stored in memory within the Flask process, so restarting the server clears the history buffer. The sensor dashboard can still operate without a configured camera URL.
