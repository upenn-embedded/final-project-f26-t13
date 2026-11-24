import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// This test writes synthetic `source: device` frames only into the local
// development database. Refuse every non-loopback origin before sending any
// request so fixtures can never impersonate a real deployed collar.
const origin = new URL(process.env.TEST_ORIGIN ?? "http://127.0.0.1:5173");
if (!["127.0.0.1", "localhost", "[::1]", "::1"].includes(origin.hostname)
  || !["http:", "https:"].includes(origin.protocol)
  || origin.username || origin.password) {
  throw new Error("API integration writes local synthetic device fixtures; TEST_ORIGIN must be loopback.");
}
const base = origin.origin;
const cookies = new Map();
const fixtureBoot = `api-test-${randomUUID()}`;
let checks = 0;

function saveCookies(response) {
  for (const value of response.headers.getSetCookie()) {
    const pair = value.split(";", 1)[0];
    const equals = pair.indexOf("=");
    if (equals > 0) cookies.set(pair.slice(0, equals), pair.slice(equals + 1));
  }
}
function cookieHeader() { return [...cookies].map(([key, value]) => `${key}=${value}`).join("; "); }

async function request(path, { method = "GET", body, browser = false, expected = 200, headers = {} } = {}) {
  const response = await fetch(new URL(path, base), {
    method, redirect: "manual",
    headers: {
      Accept: "application/json",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(browser ? { Origin: base, Cookie: cookieHeader() } : {}),
      ...(!browser && method === "POST" && process.env.PAW_DEVICE_API_KEY ? { Authorization: `Bearer ${process.env.PAW_DEVICE_API_KEY}` } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  saveCookies(response);
  const text = await response.text();
  let result;
  try { result = JSON.parse(text); } catch { result = text; }
  assert.equal(response.status, expected, `${method} ${path}: ${response.status} ${text.slice(0, 600)}`);
  return result;
}

async function signInLocalBrowser() {
  let next = new URL("/signin-with-chatgpt?return_to=/", base);
  for (let hop = 0; hop < 6; hop++) {
    assert.equal(next.origin, base, "Local sign-in unexpectedly redirected outside preview.");
    const response = await fetch(next, { redirect: "manual", headers: { Cookie: cookieHeader() } });
    saveCookies(response);
    const location = response.headers.get("location");
    await response.arrayBuffer();
    if (!location || response.status < 300 || response.status >= 400) break;
    next = new URL(location, next);
  }
  assert.ok(cookies.size > 0, "The portable mock sign-in did not issue a cookie. Enable the documented local Sites auth integration.");
}

function fixture(overrides = {}) {
  return {
    schema_version: 1, device_id: "paw-collar-01", boot_id: fixtureBoot, seq: 10,
    uptime_ms: 10000, recorded_at: null, source: "device",
    sensors: {
      imu: { valid: false, sample_rate_hz: 0, accel_g: null, gyro_dps: null },
      heart_rate: { valid: false, bpm: null }, temperature: { valid: false, celsius: null },
      gps: { valid: false, latitude: null, longitude: null },
    }, step_count: null,
    alarms: { temperature_high: false, heart_rate_low: false, heart_rate_high: false },
    battery_mv: null, rssi_dbm: null, command_acks: [], ...overrides,
  };
}

function pass(name) { checks++; process.stdout.write(`PASS ${name}\n`); }

await request("/api/v1/dashboard");
pass("dashboard baseline is available");

const original = fixture();
const first = await request("/api/v1/telemetry", { method: "POST", body: original });
assert.equal(first.accepted, true);
assert.equal(first.duplicate, false);
let dashboard = await request("/api/v1/dashboard");
assert.equal(dashboard.latest.boot_id, fixtureBoot);
assert.equal(dashboard.latest.sensors.temperature.celsius, null);
assert.equal(dashboard.latest.step_count, null);
pass("nullable sensors are stored without invented values");

const countBeforeRetry = dashboard.history.length;
const receivedBeforeRetry = dashboard.latest.received_at;
const duplicate = await request("/api/v1/telemetry", { method: "POST", body: original });
assert.equal(duplicate.duplicate, true);
assert.equal(duplicate.record_id, first.record_id);
dashboard = await request("/api/v1/dashboard");
assert.equal(dashboard.history.length, countBeforeRetry);
assert.equal(dashboard.latest.received_at, receivedBeforeRetry);
pass("exact retry preserves record identity, history and last-seen timestamp");

await request("/api/v1/telemetry", { method: "POST", body: fixture({ step_count: 7 }), expected: 409 });
await request("/api/v1/telemetry", { method: "POST", body: fixture({ device_id: "unregistered-collar" }), expected: 400 });
await request("/api/v1/telemetry", { method: "POST", body: fixture({ seq: 11 }), headers: { Origin: "https://untrusted.example" }, expected: 403 });
pass("conflicting identity, unknown devices and cross-origin uploads are rejected");

await request("/api/v1/telemetry", { method: "POST", body: fixture({ seq: 9, uptime_ms: 9000 }) });
dashboard = await request("/api/v1/dashboard");
assert.equal(dashboard.latest.seq, 10);
pass("late sequence does not override current reading");

await request("/api/v1/telemetry", {
  method: "POST", expected: 400,
  body: fixture({ source: "replay", boot_id: `replay-${fixtureBoot}`, command_acks: [{ id: "unseen-command", status: "applied" }] }),
});
pass("replay cannot acknowledge a hardware command");

await signInLocalBrowser();
const queued = await request("/api/v1/commands", { method: "POST", browser: true, expected: 201, body: { type: "start_session", payload: {} } });
assert.equal(queued.status, "pending");
const pending = await request("/api/v1/telemetry", { method: "POST", body: original });
assert.ok(pending.commands.some((command) => command.id === queued.id));
const retryPending = await request("/api/v1/telemetry", { method: "POST", body: original });
assert.equal(retryPending.commands.find((command) => command.id === queued.id)?.id, queued.id);
const replayResponse = await request("/api/v1/telemetry", { method: "POST", body: fixture({ source: "replay", boot_id: `replay-${fixtureBoot}`, seq: 0 }) });
assert.deepEqual(replayResponse.commands, []);
pass("browser command is durable, retry-stable and excluded from replay responses");

await request("/api/v1/telemetry", { method: "POST", body: fixture({ seq: 11, uptime_ms: 11000, command_acks: [{ id: queued.id, status: "applied" }] }) });
dashboard = await request("/api/v1/dashboard");
assert.equal(dashboard.commands.find((command) => command.id === queued.id)?.status, "applied");
assert.equal(dashboard.device.sessionState, "recording");
pass("session state changes after explicit device acknowledgement");

const originalSettings = await request("/api/v1/settings");
try {
  await request("/api/v1/settings", {
    method: "POST", browser: true,
    body: { ...originalSettings, thresholdsEnabled: true, temperatureHighC: 40, heartRateLowBpm: 60, heartRateHighBpm: 180 },
  });
  const hot = fixture({ seq: 12, uptime_ms: 12000 });
  hot.sensors.temperature = { valid: true, celsius: 42 };
  await request("/api/v1/telemetry", { method: "POST", body: hot });
  dashboard = await request("/api/v1/dashboard");
  const events = dashboard.alerts.filter((event) => event.record_id === dashboard.latest.id && event.kind === "temperature_high");
  assert.equal(events.length, 1);
  assert.equal(events[0].origin, "cloud");
  const alertId = events[0].id;
  const alertCount = dashboard.alerts.length;
  await request("/api/v1/telemetry", { method: "POST", body: { ...hot, seq: 13, uptime_ms: 13000 } });
  dashboard = await request("/api/v1/dashboard");
  assert.equal(dashboard.alerts.length, alertCount);
  await request(`/api/v1/alerts/${encodeURIComponent(alertId)}/ack`, { method: "POST", browser: true });
  dashboard = await request("/api/v1/dashboard");
  assert.ok(dashboard.alerts.find((alert) => alert.id === alertId)?.acknowledged_at);
  pass("demo threshold transition creates one alert and supports acknowledgement");
} finally {
  await request("/api/v1/settings", { method: "POST", browser: true, body: originalSettings });
  await request("/api/v1/telemetry", { method: "POST", body: fixture({ seq: 14, uptime_ms: 14000 }) });
}

const rawSession = `steps-${fixtureBoot}`;
const raw = Array.from({ length: 250 }, (_, i) => [0, 0, 1 + .45 * Math.sin(2 * Math.PI * 2 * i / 50), 0, 0, 0]);
const rawBody = { device_id: "paw-collar-01", session_id: rawSession, seq: 0, start_time_ms: 0, sampleRateHz: 50, source: "device", samples: raw };
const stepFirst = await request("/api/v1/steps", { method: "POST", body: rawBody });
const stepRetry = await request("/api/v1/steps", { method: "POST", body: rawBody });
assert.equal(stepRetry.duplicate, true);
assert.equal(stepRetry.totalSteps, stepFirst.totalSteps);
const stepSecond = await request("/api/v1/steps", { method: "POST", body: { ...rawBody, seq: 1, start_time_ms: 5000 } });
assert.equal(stepSecond.sampleCount, 500);
assert.ok(stepSecond.totalSteps >= 16 && stepSecond.totalSteps <= 21);
await request("/api/v1/steps", { method: "POST", body: { ...rawBody, seq: 2, start_time_ms: 10020 }, expected: 409 });
dashboard = await request("/api/v1/dashboard");
assert.equal(dashboard.stepCounter.latest.totalSteps, stepSecond.totalSteps);
pass("streaming raw IMU counts at 50 Hz, survives retries and rejects sampling gaps");

assert.equal(stepSecond.activity.modelId, "paw-activity-1");
assert.equal(dashboard.model.id, "paw-activity-1");
assert.equal(dashboard.latestInference.modelId, "paw-activity-1");
assert.ok(dashboard.activityLog.segments.some(segment => segment.source === "device"));

const trace = Array.from({ length: 200 }, () => [0, 0, 1, 0, 0, 0]);
const windowEnd = new Date(Date.now() - 4000).toISOString();
const behavior = { device_id: "paw-collar-01", source: "replay", sampleRateHz: 50,
  recorded_at: windowEnd, samples: trace };
const behaviorFirst = await request("/api/v1/inference", { method: "POST", body: behavior });
assert.equal(behaviorFirst.label, "Resting");
await request("/api/v1/inference", { method: "POST", body: behavior });
const legacy = await request("/api/v1/inference", { method: "POST", body: {
  ...behavior, source: "simulation", sampleRateHz: 100, samples: trace.slice(0, 100), referenceMeanMetadata: true,
} });
assert.equal(legacy.label, "Resting");
assert.equal(legacy.confidence, 0);
assert.equal(legacy.previewOnly, true);
dashboard = await request("/api/v1/dashboard");
const segment = dashboard.activityLog.segments.find(s => s.source === "replay" && s.label === "Resting"
  && s.startAt === new Date(Date.parse(windowEnd) - 4000).toISOString());
assert.ok(segment);
assert.equal(segment.durationSeconds, 4);
assert.equal(segment.timingBasis, "device_recorded");
assert.equal(dashboard.activityLog.segments.some(s => s.source === "simulation"), false);
pass("live and replay activity use the same classifier and legacy previews stay out of the timeline");

for (const path of ["/api/v1/commands", "/api/v1/settings", "/api/v1/inference", "/api/v1/steps", "/api/v1/telemetry"]) {
  await request(path, { method: "POST", body: {}, headers: { Authorization: "Bearer invalid-key-that-is-at-least-32-characters" }, expected: path === "/api/v1/commands" || path === "/api/v1/settings" ? 401 : 401 });
}
pass("public API visitors cannot write settings, controls, sensor data or inference");
process.stdout.write(`Local API integration: ${checks} checks passed. Synthetic fixture boot ${fixtureBoot}.\n`);
