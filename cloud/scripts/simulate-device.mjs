import { randomUUID } from "node:crypto";

// Host-side integration tool, not ESP32 or ATmega firmware.
const origin = process.env.SITE_URL || "http://127.0.0.1:5173";
const parsedOrigin = new URL(origin);
if (parsedOrigin.protocol !== "https:" && !["127.0.0.1", "localhost"].includes(parsedOrigin.hostname)) {
  throw new Error("Use HTTPS except for loopback preview.");
}
const total = Number(process.env.SIMULATOR_RECORDS || 60);
if (!Number.isInteger(total) || total < 1 || total > 3600) throw new Error("SIMULATOR_RECORDS must be 1–3600.");
const headers = { "Content-Type": "application/json" };
if (process.env.PAW_DEVICE_API_KEY) headers.Authorization = `Bearer ${process.env.PAW_DEVICE_API_KEY}`;
else if (!["127.0.0.1", "localhost"].includes(parsedOrigin.hostname)) throw new Error("Configure PAW_DEVICE_API_KEY locally before uploading.");
const bootId = randomUUID();
const started = Date.now();
let acknowledgements = [];
let steps = 0;
let recording = false;
for (let seq = 0; seq < total; seq++) {
  const body = {
    schema_version: 1,
    device_id: "paw-collar-01",
    boot_id: bootId,
    seq,
    uptime_ms: Date.now() - started,
    recorded_at: new Date().toISOString(),
    source: "simulation",
    sensors: {
      imu: { valid: true, sample_rate_hz: 50, accel_g: [0.02 * Math.sin(seq), 0.03 * Math.cos(seq), 1], gyro_dps: [0, 0, 0] },
      heart_rate: { valid: false, bpm: null },
      temperature: { valid: false, celsius: null },
      gps: { valid: false, latitude: null, longitude: null },
    },
    step_count: steps,
    alarms: { temperature_high: false, heart_rate_low: false, heart_rate_high: false },
    battery_mv: null,
    rssi_dbm: -55,
    command_acks: acknowledgements,
  };
  const response = await fetch(new URL("/api/v1/telemetry", origin), { method: "POST", headers, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`Upload rejected (${response.status}): ${(await response.text()).slice(0, 250)}`);
  const result = await response.json();
  acknowledgements = (result.commands || []).map(command => {
    if (command.type === "start_session") recording = true;
    if (command.type === "stop_session") recording = false;
    if (command.type === "reset_steps") steps = 0;
    return { id: command.id, status: command.type === "test_buzzer" ? "rejected" : "applied", message: "Host simulator only; no physical hardware." };
  });
  if (recording) steps += 2;
  console.log(JSON.stringify({ seq, accepted: result.accepted, duplicate: result.duplicate, commandCount: result.commands?.length || 0, source: "simulation" }));
  if (seq < total - 1) await new Promise(resolve => setTimeout(resolve, Math.max(0, started + (seq + 1) * 1000 - Date.now())));
}
