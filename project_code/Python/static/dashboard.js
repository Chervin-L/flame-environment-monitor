'use strict';

const byId = id => document.getElementById(id);
const chartSpecs = [
  { id: 'temperature', key: 'temperature_c', unit: '°C', color: '#ffbd7a' },
  { id: 'humidity', key: 'humidity_pct', unit: '%RH', color: '#78d5e9' },
];
const CAMERA_STATUS = {
  unconfigured: 'No camera stream URL configured.',
  connecting: 'Connecting to the camera…',
  relaying: 'Trying the dashboard camera relay…',
  error: 'Camera stream unavailable. Check the direct link and the server log, then reconnect.',
};
let snapshot = null;
let cameraUrl = null;
let cameraConfigured = false;
let cameraUsingRelay = false;

function boundedInput(id, fallback, min, max) {
  const value = Number.parseInt(byId(id).value, 10);
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

function figure(canvas, points, now, historyMs, color, smoothing) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const left = 42, right = w - 12, top = 15, bottom = h - 27;
  const values = points.map(p => p.value).filter(Number.isFinite);
  const low = values.length ? Math.min(...values) : 0;
  const high = values.length ? Math.max(...values) : 10;
  const pad = Math.max(1, (high - low) * 0.12);
  const yMin = low - pad, yMax = high + pad;
  const x = t => left + (t - (now - historyMs)) / historyMs * (right - left);
  const y = v => bottom - (v - yMin) / (yMax - yMin) * (bottom - top);

  ctx.font = '11px system-ui';
  ctx.strokeStyle = '#304353';
  ctx.fillStyle = '#abbdcb';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const py = top + i * (bottom - top) / 4;
    ctx.beginPath(); ctx.moveTo(left, py); ctx.lineTo(right, py); ctx.stroke();
    const label = yMax - i * (yMax - yMin) / 4;
    ctx.fillText(label.toFixed(yMax - yMin >= 8 ? 0 : 1), left - 7, py);
  }
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText(`−${historyMs / 1000} s`, left, bottom + 7);
  ctx.textAlign = 'right';
  ctx.fillText('Now', right, bottom + 7);
  if (!values.length) {
    ctx.textAlign = 'center';
    ctx.fillText('No valid readings in this window', (left + right) / 2, h / 2);
    return;
  }

  ctx.save();
  ctx.beginPath(); ctx.rect(left, top, right - left, bottom - top); ctx.clip();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  let recent = [], sum = 0, previousTime = null;
  ctx.beginPath();
  for (const p of points) {
    if (!Number.isFinite(p.value)) {
      previousTime = null;
      continue;
    }
    const newSegment = previousTime === null || p.t - previousTime > 6000;
    if (newSegment) {
      recent = [];
      sum = 0;
    }
    recent.push(p.value);
    sum += p.value;
    if (recent.length > smoothing) sum -= recent.shift();
    const px = x(p.t), py = y(sum / recent.length);
    if (newSegment) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
    previousTime = p.t;
  }
  ctx.stroke();
  ctx.fillStyle = color;
  for (const p of points) {
    if (!Number.isFinite(p.value)) continue;
    ctx.beginPath(); ctx.arc(x(p.t), y(p.value), 2.5, 0, 2 * Math.PI); ctx.fill();
  }
  ctx.restore();
}

function configureCamera(url) {
  if (cameraConfigured && cameraUrl === url) return;
  cameraConfigured = true;
  cameraUrl = url;
  cameraUsingRelay = false;
  const image = byId('camera-image');
  image.removeAttribute('src');
  image.hidden = !url;
  byId('camera-link').hidden = !url;
  byId('camera-retry').hidden = !url;
  byId('camera-status').textContent = url ? CAMERA_STATUS.connecting : CAMERA_STATUS.unconfigured;
  if (url) {
    byId('camera-link').href = url;
    image.src = url;
  }
}

byId('camera-image').addEventListener('load', () => {
  if (cameraUrl) byId('camera-status').textContent = 'Camera stream connected.';
});
byId('camera-image').addEventListener('error', () => {
  if (!cameraUrl) return;
  if (!cameraUsingRelay) {
    cameraUsingRelay = true;
    byId('camera-status').textContent = CAMERA_STATUS.relaying;
    byId('camera-image').src = '/camera/stream';
    return;
  }
  byId('camera-status').textContent = CAMERA_STATUS.error;
});
byId('camera-retry').addEventListener('click', () => {
  cameraConfigured = false;
  configureCamera(cameraUrl);
});

function render() {
  if (!snapshot) return;
  const { connected, latest } = snapshot;
  const shown = connected ? latest : null;
  const connection = byId('connection');
  connection.textContent = connected ? `UNO online · ${snapshot.serial_port}`
    : snapshot.serial_port ? `No live UNO data · ${snapshot.serial_port}` : 'UNO serial port not configured';
  connection.className = connected ? 'good' : 'muted';
  byId('flame').textContent = shown ? (shown.flame ? 'Triggered' : 'Clear') : '—';
  byId('alarm').textContent = shown ? (shown.alarm ? 'Alarm active' : 'No alarm') : '—';
  byId('alarm').className = shown?.alarm ? 'reading bad' : 'reading';
  byId('tilt').textContent = shown ? `${shown.tilt_deg}°` : '—';
  byId('pan').textContent = shown ? `${shown.pan_deg}°` : '—';
  const alarms = snapshot.alarm_starts;
  byId('events').textContent = `${alarms} ${alarms === 1 ? 'alarm' : 'alarms'} started in this window`;

  const smooth = boundedInput('smooth', 3, 1, 30);
  for (const spec of chartSpecs) {
    const value = shown?.[spec.key];
    byId(spec.id).textContent = Number.isFinite(value) ? `${value} ${spec.unit}` : '—';
    const stats = snapshot[spec.id];
    byId(`${spec.id}-stats`).textContent = stats.count
      ? `Min ${stats.min} ${spec.unit} · Avg ${stats.mean.toFixed(1)} ${spec.unit} · Max ${stats.max} ${spec.unit} · ${stats.count} ${stats.count === 1 ? 'sample' : 'samples'}`
      : 'No statistics for this window';
    const points = snapshot.climate_samples.map(s => ({ t: s.t_ms, value: s[spec.key] }));
    figure(byId(`${spec.id}-chart`), points, snapshot.now_ms, snapshot.window_s * 1000, spec.color, smooth);
  }
  configureCamera(snapshot.camera_url);
}

async function poll() {
  try {
    const windowSeconds = boundedInput('window', 60, 5, 600);
    const response = await fetch(`/api/data?window_s=${windowSeconds}`, {
      cache: 'no-store', signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) throw new Error('Dashboard API error');
    snapshot = await response.json();
    render();
  } catch {
    if (snapshot) {
      snapshot.connected = false;
      render();
    }
    byId('connection').textContent = 'Dashboard server unavailable';
    byId('connection').className = 'bad';
  } finally {
    setTimeout(poll, 1000);
  }
}

window.addEventListener('resize', render);
byId('smooth').addEventListener('change', render);
poll();
