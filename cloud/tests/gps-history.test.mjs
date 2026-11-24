import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";
import { telemetrySchema } from "../lib/paw-contract.ts";

async function moduleFor(file) {
  let source = readFileSync(new URL(`../lib/${file}.ts`, import.meta.url), "utf8")
    .replace('import { env } from "cloudflare:workers";', "const env = { get DB() { return globalThis.__gpsTestDb; } };")
    .replace('from "./paw-contract"', `from ${JSON.stringify(new URL("../lib/paw-contract.ts", import.meta.url).href)}`)
    .replace('import { ApiError } from "./paw-http";', "class ApiError extends Error { constructor(status, code, message) { super(message); this.status=status; this.code=code; } }");
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
}
const gps = await moduleFor("gps-store"), store = await moduleFor("paw-store"), client = await moduleFor("gps-client"), track = await moduleFor("gps-track");
class Statement {
  constructor(db, sql, args = []) { Object.assign(this, { db, sql, args }); }
  bind(...args) { return new Statement(this.db, this.sql, args); }
  async first() { return this.db.prepare(this.sql).get(...this.args) ?? null; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.args) }; }
  async run() { const result = this.db.prepare(this.sql).run(...this.args); return { success: true, meta: { changes: Number(result.changes) } }; }
}
function setup() {
  const db = new DatabaseSync(":memory:");
  for (const name of readdirSync(new URL("../drizzle/", import.meta.url)).filter(n => n.endsWith(".sql")).sort()) db.exec(readFileSync(new URL(`../drizzle/${name}`, import.meta.url), "utf8"));
  globalThis.__gpsTestDb = {
    prepare(sql) { return new Statement(db, sql); },
    async batch(statements) {
      db.exec("BEGIN");
      try { const result = []; for (const statement of statements) result.push(await statement.run()); db.exec("COMMIT"); return result; }
      catch (error) { db.exec("ROLLBACK"); throw error; }
    },
  };
  return db;
}
function frame(seq = 0, options = {}) {
  const { valid = true, ...rest } = options;
  return telemetrySchema.parse({ schema_version: 1, device_id: "paw-collar-01", boot_id: "gps-recording", seq,
    uptime_ms: seq * 2000, recorded_at: new Date(Date.parse("2026-11-24T15:00:00Z") + seq * 2000).toISOString(), source: "device",
    sensors: { imu: { valid: false, sample_rate_hz: 0, accel_g: null, gyro_dps: null },
      heart_rate: { valid: false, bpm: null }, temperature: { valid: false, celsius: null },
      gps: { valid, latitude: valid ? 39.95 : null, longitude: valid ? -75.19 : null } },
    step_count: null, alarms: { temperature_high: false, heart_rate_low: false, heart_rate_high: false },
    battery_mv: null, rssi_dbm: null, command_acks: [], ...rest });
}
function insert(db, record, id = `row-${record.boot_id}-${record.seq}`, receipt = "2026-11-24T16:00:00.000Z") {
  db.prepare("INSERT INTO paw_telemetry VALUES(?,?,?,?,?,?,?,?,?)").run(id, record.device_id, record.boot_id,
    record.seq, record.uptime_ms, record.recorded_at, receipt, record.source, JSON.stringify(record));
  db.prepare("INSERT OR IGNORE INTO paw_boots VALUES(?,?,?,?)").run(record.device_id, record.boot_id, receipt, record.seq);
}
const query = (params = {}) => gps.gpsQuery(new URLSearchParams(params));

test("full GPS history exceeds the 120-row dashboard and retains no-fix boundaries", async () => {
  const db = setup();
  for (let i = 0; i < 258; i++) insert(db, frame(i, { valid: i !== 100 }));
  assert.equal((await store.readDashboard()).history.length, 120);
  const log = await gps.readGpsLog(query());
  assert.equal(log.total, 258); assert.equal(log.fix_count, 257); assert.equal(log.records.length, 258);
  assert.equal(log.records[0].seq, 0); assert.equal(log.records.at(-1).seq, 257);
  assert.equal(log.records[100].sensors.gps.valid, false);
  assert.equal(log.sessions[0].fixes, 257);
  db.close();
});

test("GPS boot payloads and identity survive ordinary rolling telemetry pruning", async () => {
  const db = setup();
  const original = frame(0), noFix = frame(1, { valid: false });
  insert(db, original, "saved-fix"); insert(db, noFix, "saved-no-fix");
  const statement = db.prepare("INSERT INTO paw_telemetry VALUES(?,?,?,?,?,?,?,?,?)");
  db.exec("BEGIN");
  for (let i = 0; i < 10005; i++) {
    const row = frame(i, { boot_id: "plain-sensors", valid: false });
    statement.run(`ordinary-${i}`, row.device_id, row.boot_id, i, row.uptime_ms, row.recorded_at,
      "2026-11-24T17:00:00.000Z", row.source, JSON.stringify(row));
  }
  db.exec("COMMIT");
  await store.acceptTelemetry(frame(10006, { boot_id: "plain-sensors", valid: false }));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM paw_telemetry WHERE boot_id='plain-sensors'").get().n, 10000);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM paw_telemetry WHERE boot_id='gps-recording'").get().n, 2);
  assert.equal((await store.acceptTelemetry(original)).duplicate, true);
  await assert.rejects(store.acceptTelemetry({ ...original, rssi_dbm: -40 }), e => e.status === 409);
  assert.equal((await gps.readGpsLog(query())).total, 2);
  db.close();
});

test("keyset cursors handle equal times and timezone offsets without missing rows", async () => {
  const db = setup();
  insert(db, frame(0, { recorded_at: "2026-11-24T10:00:00-05:00" }), "equal-b");
  insert(db, frame(1, { recorded_at: "2026-11-24T15:00:00Z" }), "equal-a");
  insert(db, frame(2, { recorded_at: "2026-11-24T15:00:01Z" }), "later");
  const first = await gps.readGpsLog(query({ limit: "1" }));
  const second = await gps.readGpsLog(query({ limit: "1", cursor: first.next_cursor }));
  const third = await gps.readGpsLog(query({ limit: "1", cursor: second.next_cursor }));
  assert.deepEqual([first.records[0].id, second.records[0].id, third.records[0].id], ["equal-a", "equal-b", "later"]);
  assert.equal(third.next_cursor, null); assert.equal(first.start_at, "2026-11-24T15:00:00.000Z");
  await assert.rejects(gps.readGpsLog(query({ boot: "another-boot", cursor: first.next_cursor })), e => e.status === 400);
  await assert.rejects(gps.readGpsLog(query({ cursor: "invalid" })), e => e.status === 400);
  assert.throws(() => query({ limit: "1001" }), e => e.status === 400);
  db.close();
});

test("pagination snapshot excludes late arrivals, and simulations are explicit", async () => {
  const db = setup(); insert(db, frame(0)); insert(db, frame(1));
  insert(db, frame(0, { boot_id: "simulated", source: "simulation" }));
  const first = await gps.readGpsLog(query({ limit: "1" }));
  insert(db, frame(2), "future-arrival", new Date(Date.now() + 10000).toISOString());
  const next = await gps.readGpsLog(query({ limit: "100", cursor: first.next_cursor }));
  assert.equal(next.records.length, 1); assert.equal(next.total, 2);
  assert.equal(first.sessions.length, 1);
  assert.equal((await gps.readGpsLog(query({ source: "all" }))).sessions.length, 2);
  db.close();
});

test("CSV export has no 10,000-row truncation", async () => {
  const db = setup(); db.exec("BEGIN");
  for (let i = 0; i < 10025; i++) insert(db, frame(i));
  db.exec("COMMIT");
  const response = await gps.exportGps(query());
  const lines = (await response.text()).trim().split("\r\n");
  assert.equal(lines.length, 10026); assert.match(lines.at(-1), /"10024"/);
  db.close();
});

test("client loads every page for the full selected boot", async () => {
  const db = setup(); db.exec("BEGIN");
  for (let i = 0; i < 1205; i++) insert(db, frame(i));
  db.exec("COMMIT");
  const oldFetch = globalThis.fetch; let calls = 0;
  globalThis.fetch = async url => { calls++; return Response.json(await gps.readGpsLog(gps.gpsQuery(new URL(url, "https://test.invalid").searchParams))); };
  try {
    const full = await client.loadGpsRecording("", false, new AbortController().signal);
    assert.equal(full.records.length, 1205); assert.equal(full.records.at(-1).seq, 1204); assert.equal(calls, 3);
  } finally { globalThis.fetch = oldFetch; db.close(); }
});

test("track orders capture times and splits loss-of-fix, boot, gap and source boundaries", () => {
  const rows = [frame(0), frame(1, { valid: false }), frame(2), frame(3, { boot_id: "boot-b" }),
    frame(30, { boot_id: "boot-b" }), frame(31, { boot_id: "boot-b", source: "simulation" })]
    .map((r, i) => ({ ...r, id: `p${i}`, received_at: "2026-11-24T17:00:00Z" }));
  const result = track.gpsTrack([...rows].reverse());
  assert.equal(result.fixes.length, 5); assert.equal(result.segments.length, 5);
  assert.equal(result.fixes[0].seq, 0); assert.equal(result.fixes.at(-1).seq, 31);
  assert.equal(result.gapLinks.length, 2);
  assert.deepEqual(result.gapLinks.map(link => link.reason), ["no_fix", "time_gap"]);
  assert.deepEqual(result.gapLinks.map(link => [link.from.seq, link.to.seq]), [[0, 2], [3, 30]]);
  assert.equal(result.distanceMeters, 0, "unobserved connectors are not counted as measured distance");
});

test("arbitrarily long capture gaps are connected only within one boot and source", () => {
  const rows = [frame(0), frame(1, { recorded_at: "2026-11-25T15:00:00Z" }),
    frame(2, { boot_id: "another-recording", recorded_at: "2026-11-25T15:00:01Z" }),
    frame(3, { boot_id: "another-recording", source: "simulation", recorded_at: "2026-11-25T15:00:02Z" })]
    .map((r, i) => ({ ...r, id: `gap-${i}`, received_at: "2026-11-26T15:00:00Z" }));
  const result = track.gpsTrack([...rows].reverse());
  assert.equal(result.fixes.length, 4);
  assert.equal(result.gapLinks.length, 1);
  assert.equal(result.gapLinks[0].gapMs, 86400000);
  assert.equal(result.gapLinks[0].from.id, "gap-0");
  assert.equal(result.gapLinks[0].to.id, "gap-1");
});

test("GPS display median removes an isolated spike without changing raw records or segment endpoints", () => {
  const rows = [0, 1, 2, 3, 4].map(i => ({ ...frame(i), id: `noise-${i}`, received_at: "2026-11-24T17:00:00Z" }));
  rows[2].sensors.gps.latitude = 40.5; rows[2].sensors.gps.longitude = -74;
  const original = JSON.stringify(rows), filtered = track.denoiseGps(rows);
  assert.equal(filtered.length, rows.length);
  assert.equal(filtered[2].sensors.gps.latitude, 39.95);
  assert.equal(filtered[2].sensors.gps.longitude, -75.19);
  assert.equal(filtered[0], rows[0]); assert.equal(filtered.at(-1), rows.at(-1));
  assert.equal(JSON.stringify(rows), original);
  const separated = [rows[0], { ...rows[2], recorded_at: "2026-11-24T18:00:00Z" },
    { ...rows[4], recorded_at: "2026-11-24T18:00:02Z" }];
  assert.deepEqual(track.denoiseGps(separated), separated, "do not smooth across a time gap or a short segment");
});
