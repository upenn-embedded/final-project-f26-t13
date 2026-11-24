import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";
import { telemetrySchema } from "../lib/paw-contract.ts";

// Execute the authored store against SQLite with the same prepared-statement
// and transactional-batch surface as D1. Only platform imports are replaced;
// queries, transition logic, validation and persistence remain unchanged.
const storeUrl = new URL("../lib/paw-store.ts", import.meta.url);
let source = readFileSync(storeUrl, "utf8")
  .replace('import { env } from "cloudflare:workers";', "const env = { get DB() { return globalThis.__pawTestDb; } };")
  .replace('from "./paw-contract"', `from ${JSON.stringify(new URL("../lib/paw-contract.ts", import.meta.url).href)}`)
  .replace('import { ApiError } from "./paw-http";', "class ApiError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }");
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const store = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);

class Statement {
  constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...args) { return new Statement(this.db, this.sql, args); }
  async first() { return this.db.prepare(this.sql).get(...this.args) ?? null; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.args) }; }
  async run() { const result = this.db.prepare(this.sql).run(...this.args); return { success: true, meta: { changes: Number(result.changes) } }; }
}

function setup() {
  const db = new DatabaseSync(":memory:");
  const migrations = readdirSync(new URL("../drizzle/", import.meta.url)).filter((name) => name.endsWith(".sql")).sort();
  for (const name of migrations) db.exec(readFileSync(new URL(`../drizzle/${name}`, import.meta.url), "utf8"));
  globalThis.__pawTestDb = {
    prepare(sql) { return new Statement(db, sql); },
    async batch(statements) {
      db.exec("BEGIN");
      try { const result = []; for (const statement of statements) result.push(await statement.run()); db.exec("COMMIT"); return result; }
      catch (error) { db.exec("ROLLBACK"); throw error; }
    },
  };
  return db;
}

function frame(overrides = {}) {
  return telemetrySchema.parse({
    schema_version: 1, device_id: "paw-collar-01", boot_id: "boot-a", seq: 0,
    uptime_ms: 1000, recorded_at: null, source: "device",
    sensors: {
      imu: { valid: true, sample_rate_hz: 50, accel_g: [0, 0, 1], gyro_dps: [0, 0, 0] },
      heart_rate: { valid: false, bpm: null }, temperature: { valid: false, celsius: null },
      gps: { valid: false, latitude: null, longitude: null },
    }, step_count: null, alarms: { temperature_high: false, heart_rate_low: false, heart_rate_high: false },
    battery_mv: null, rssi_dbm: -54, command_acks: [], ...overrides,
  });
}

test("store starts empty and persists an upload only once", async () => {
  const db = setup();
  assert.equal((await store.readDashboard()).latest, null);
  const body = frame();
  const first = await store.acceptTelemetry(body);
  const retry = await store.acceptTelemetry(body);
  assert.equal(first.duplicate, false);
  assert.equal(retry.duplicate, true);
  assert.equal(first.record_id, retry.record_id);
  assert.equal((await store.readDashboard()).history.length, 1);
  await assert.rejects(store.acceptTelemetry({ ...body, step_count: 55 }), (error) => error.status === 409);
  db.close();
});

test("real SQL keeps the newest sequence and newest observed boot current", async () => {
  const db = setup();
  await store.acceptTelemetry(frame({ seq: 10 }));
  await store.acceptTelemetry(frame({ seq: 9 }));
  assert.equal((await store.readDashboard()).latest.seq, 10);
  await store.acceptTelemetry(frame({ boot_id: "boot-b", seq: 0 }));
  await store.acceptTelemetry(frame({ boot_id: "boot-a", seq: 11 }));
  assert.equal((await store.readDashboard()).latest.boot_id, "boot-b");
  await store.acceptTelemetry(frame({ boot_id: "replay-new", seq: 100, source: "replay" }));
  assert.equal((await store.readDashboard()).latest.boot_id, "boot-b");
  db.close();
});

test("alarms trigger on transitions and late packets cannot regress state", async () => {
  const db = setup();
  const alarm = { temperature_high: true, heart_rate_low: false, heart_rate_high: false };
  await store.acceptTelemetry(frame({ seq: 1, alarms: alarm }));
  await store.acceptTelemetry(frame({ seq: 2, alarms: alarm }));
  assert.equal((await store.readDashboard()).alerts.length, 1);
  await store.acceptTelemetry(frame({ seq: 0 }));
  await store.acceptTelemetry(frame({ seq: 3, alarms: alarm }));
  assert.equal((await store.readDashboard()).alerts.length, 1);
  await store.acceptTelemetry(frame({ seq: 4 }));
  await store.acceptTelemetry(frame({ seq: 5, alarms: alarm }));
  const dashboard = await store.readDashboard();
  assert.equal(dashboard.alerts.length, 2);
  await store.acknowledgeAlert(dashboard.alerts[0].id);
  assert.ok((await store.readDashboard()).alerts[0].acknowledged_at);
  db.close();
});

test("a queued command is delivered only to device data and needs acknowledgement", async () => {
  const db = setup();
  const queued = await store.queueCommand({ type: "start_session", payload: {} });
  assert.equal((await store.readDashboard()).device.sessionState, "unknown");
  const replay = await store.acceptTelemetry(frame({ source: "replay", boot_id: "replay" }));
  assert.deepEqual(replay.commands, []);
  const device = await store.acceptTelemetry(frame());
  assert.equal(device.commands[0].id, queued.id);
  await store.acceptTelemetry(frame({ seq: 1, command_acks: [{ id: queued.id, status: "applied" }] }));
  const dashboard = await store.readDashboard();
  assert.equal(dashboard.commands[0].status, "applied");
  assert.equal(dashboard.device.sessionState, "recording");
  db.close();
});

test("cloud settings and inference results persist with source separation", async () => {
  const db = setup();
  const settings = await store.getSettings();
  await store.saveSettings({ ...settings, petName: "Test dog" });
  assert.equal((await store.getSettings()).petName, "Test dog");
  await store.saveInference({ modelId: "paw-activity-1", source: "device", label: "Resting" });
  await store.saveInference({ modelId: "paw-activity-1", source: "replay", label: "Active" });
  await store.saveInference({ modelId: "dog-movement-cnn-lstm-v1", source: "device", label: "Drinking" });
  assert.equal((await store.getLatestInference("paw-activity-1")).label, "Resting");
  assert.deepEqual(new Set((await store.getInferenceHistory("paw-activity-1")).map(row => row.label)), new Set(["Resting", "Active"]));
  await store.acceptTelemetry(frame());
  const csv = await store.exportTelemetry();
  assert.ok(csv.includes("received_at"));
  assert.ok(csv.includes('"boot-a"'));
  db.close();
});
