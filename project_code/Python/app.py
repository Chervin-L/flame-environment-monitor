"""Example4 serial reader and Flask dashboard adapted for the UNO and camera."""

import configparser
import os
import threading
import time
from collections import deque
from http.client import HTTPException
from pathlib import Path
from statistics import fmean
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, build_opener

import serial
from flask import Flask, Response, jsonify, request

BASE = Path(__file__).resolve().parent
cfg = configparser.ConfigParser(interpolation=None)
cfg.read([BASE / 'config.ini', BASE / 'config.local.ini'], encoding='utf-8-sig')


def setting(section, key, env, cast=str):
    return cast(os.environ.get(env, cfg.get(section, key)))


SERIAL_PORT = setting('serial', 'port', 'ARDUINO_PORT').strip()
BAUD = setting('serial', 'baud', 'BAUD', int)
TIMEOUT = setting('serial', 'timeout', 'TIMEOUT', float)
BOOT_WAIT = setting('serial', 'boot_wait', 'BOOT_WAIT', float)
HOST = setting('server', 'host', 'HOST')
PORT = setting('server', 'port', 'PORT', int)
MAX_SAMPLES = setting('buffer', 'max_samples', 'MAX_SAMPLES', int)
CAMERA_URL = setting('camera', 'url', 'CAMERA_URL').strip()
if CAMERA_URL:
    camera = urlsplit(CAMERA_URL)
    if camera.scheme not in ('http', 'https') or not camera.hostname or camera.username is not None:
        raise ValueError('CAMERA_URL must be an HTTP(S) stream URL without credentials')

OFFLINE_MS = 4000
samples = deque(maxlen=MAX_SAMPLES)
lock = threading.Lock()
stop = threading.Event()
app = Flask(__name__, static_url_path='/static')


def parse_sample(line):
    fields = line.strip().split(',')
    if len(fields) != 9 or fields[0] != 'T1':
        return None
    _, uptime, temperature, humidity, flame, alarm, tilt, pan, climate = fields
    if any(flag not in ('0', '1') for flag in (flame, alarm, climate)):
        return None
    if bool(temperature) != bool(humidity) or (alarm == '1' and flame == '0'):
        return None
    try:
        uptime, tilt, pan = int(uptime), int(tilt), int(pan)
        temperature = int(temperature) if temperature else None
        humidity = int(humidity) if humidity else None
    except ValueError:
        return None
    if not (0 <= uptime <= 0xFFFFFFFF and 0 <= tilt <= 180 and 0 <= pan <= 180):
        return None
    if temperature is not None and not (-20 <= temperature <= 60 and 0 <= humidity <= 100):
        temperature = humidity = None
    return {
        'uptime_ms': uptime,
        'temperature_c': temperature,
        'humidity_pct': humidity,
        'flame': flame == '1',
        'alarm': alarm == '1',
        'tilt_deg': tilt,
        'pan_deg': pan,
        'climate_sampled': climate == '1',
    }


def record(sample, now_ms, *, new_connection=False):
    with lock:
        previous = samples[-1] if samples else None
        same_run = (
            previous is not None and not new_connection
            and sample['uptime_ms'] >= previous['uptime_ms']
            and 0 <= now_ms - previous['t_ms'] < OFFLINE_MS
        )
        samples.append({
            **sample,
            't_ms': now_ms,
            'alarm_started': bool(same_run and not previous['alarm'] and sample['alarm']),
        })


def reader():
    while not stop.is_set():
        try:
            print(f'[Serial] Opening {SERIAL_PORT} @ {BAUD}', flush=True)
            with serial.Serial(SERIAL_PORT, BAUD, timeout=TIMEOUT) as stream:
                if stop.wait(BOOT_WAIT):
                    return
                stream.reset_input_buffer()
                new_connection = True
                while not stop.is_set():
                    raw = stream.read_until(size=128)
                    if not raw.endswith(b'\n'):
                        continue
                    sample = parse_sample(raw.decode('ascii', errors='replace'))
                    if sample is not None:
                        record(sample, time.time_ns() // 1_000_000, new_connection=new_connection)
                        new_connection = False
        except (serial.SerialException, OSError) as exc:
            print(f'[Serial] {exc}; retry in 2s', flush=True)
            stop.wait(2)


def summary(window, key):
    values = [s[key] for s in window if s['climate_sampled'] and s[key] is not None]
    if not values:
        return {'count': 0, 'min': None, 'mean': None, 'max': None}
    return {'count': len(values), 'min': min(values), 'mean': fmean(values), 'max': max(values)}


@app.get('/api/data')
def api_data():
    window_s = max(5, min(600, request.args.get('window_s', default=60, type=int)))
    now_ms = time.time_ns() // 1_000_000
    with lock:
        latest = samples[-1] if samples else None
        window = [s for s in samples if s['t_ms'] >= now_ms - window_s * 1000]
    return jsonify(
        now_ms=now_ms,
        window_s=window_s,
        serial_port=SERIAL_PORT or None,
        connected=latest is not None and 0 <= now_ms - latest['t_ms'] < OFFLINE_MS,
        latest=latest,
        climate_samples=[s for s in window if s['climate_sampled']],
        temperature=summary(window, 'temperature_c'),
        humidity=summary(window, 'humidity_pct'),
        alarm_starts=sum(s['alarm_started'] for s in window),
        camera_url=CAMERA_URL or None,
    )


@app.get('/')
def index():
    return app.send_static_file('index.html')


@app.get('/camera/stream')
def camera_stream():
    if not CAMERA_URL:
        return 'No camera stream configured.', 503
    try:
        upstream = build_opener(ProxyHandler({})).open(CAMERA_URL, timeout=5)
    except (OSError, HTTPException) as exc:
        app.logger.warning('Camera connection failed: %s', exc)
        return 'Camera stream unavailable.', 502

    content_type = upstream.headers.get('Content-Type', '')
    if upstream.headers.get_content_type() != 'multipart/x-mixed-replace' or not upstream.headers.get_param('boundary'):
        upstream.close()
        return 'Camera did not return an MJPEG stream.', 502

    def chunks():
        try:
            while chunk := upstream.read1(8192):
                yield chunk
        except (OSError, HTTPException) as exc:
            app.logger.info('Camera stream ended: %s', exc)
        finally:
            upstream.close()

    response = Response(chunks(), content_type=content_type, headers={'Cache-Control': 'no-store'})
    response.call_on_close(upstream.close)
    return response


if __name__ == '__main__':
    thread = None
    if SERIAL_PORT:
        thread = threading.Thread(target=reader, daemon=True)
        thread.start()
    else:
        print('[Serial] Set ARDUINO_PORT to the UNO port to start telemetry.', flush=True)
    try:
        app.run(host=HOST, port=PORT, debug=False)
    finally:
        stop.set()
        if thread is not None:
            thread.join(timeout=2)
