import test from "node:test";
import assert from "node:assert/strict";
import { activeAlarms, commandSchema, defaultSettings, isNewCurrentRecord, sameRecord, telemetrySchema } from "../lib/paw-contract.ts";

const valid = () => ({
  schema_version: 1, device_id: "paw-collar-01", boot_id: "boot_01", seq: 0, uptime_ms: 1000,
  recorded_at: null, source: "device",
  sensors: {
    imu: { valid: true, sample_rate_hz: 50, accel_g: [0, 0, 1], gyro_dps: [0, 0, 0] },
    heart_rate: { valid: false, bpm: null }, temperature: { valid: false, celsius: null },
    gps: { valid: false, latitude: null, longitude: null },
  }, step_count: null,
  alarms: { temperature_high: false, heart_rate_low: false, heart_rate_high: false },
  battery_mv: null, rssi_dbm: -54, command_acks: [],
});

test("missing sensors remain null; a valid frame is accepted", () => {
  const frame = telemetrySchema.parse(valid());
  assert.equal(frame.sensors.temperature.celsius, null);
  assert.equal(frame.step_count, null);
});

test("contradictory validity, unknown devices and oversized metadata are rejected", () => {
  const frame = valid(); frame.sensors.heart_rate.bpm = 100;
  assert.equal(telemetrySchema.safeParse(frame).success, false);
  assert.equal(telemetrySchema.safeParse({ ...valid(), device_id: "other-collar" }).success, false);
  assert.equal(telemetrySchema.safeParse({ ...valid(), boot_id: "x".repeat(81) }).success, false);
  assert.equal(telemetrySchema.safeParse({ ...valid(), seq: 1.5 }).success, false);
});

test("replay cannot acknowledge physical commands", () => {
  const frame = { ...valid(), source: "replay", command_acks: [{ id: "command-1", status: "applied" }] };
  assert.equal(telemetrySchema.safeParse(frame).success, false);
});

test("retries normalize identically; sequence reuse with changed data does not", () => {
  const original = telemetrySchema.parse(valid());
  const retry = { ...original }; delete retry.command_acks;
  assert.equal(sameRecord(original, retry), true);
  assert.equal(sameRecord(original, { ...original, step_count: 99 }), false);
});

test("late packets and retired boot packets cannot replace current data", () => {
  const current = telemetrySchema.parse({ ...valid(), seq: 10 });
  assert.equal(isNewCurrentRecord(current, { ...current, seq: 9 }, true), false);
  assert.equal(isNewCurrentRecord(current, { ...current, seq: 11 }, true), true);
  assert.equal(isNewCurrentRecord(current, { ...current, boot_id: "retired", seq: 999 }, true), false);
  assert.equal(isNewCurrentRecord(current, { ...current, boot_id: "new_boot", seq: 0 }, false), true);
  assert.equal(isNewCurrentRecord(current, { ...current, source: "simulation", boot_id: "sim" }, false), false);
});

test("cloud demo thresholds are opt-in; explicit device alarms are still shown", () => {
  const frame = telemetrySchema.parse(valid());
  frame.sensors.temperature = { valid: true, celsius: 42 };
  assert.deepEqual(activeAlarms(frame, defaultSettings), []);
  assert.deepEqual(activeAlarms(frame, { ...defaultSettings, thresholdsEnabled: true }), [{ kind: "temperature_high", origin: "cloud" }]);
  frame.alarms.temperature_high = true;
  assert.deepEqual(activeAlarms(frame, defaultSettings), [{ kind: "temperature_high", origin: "device" }]);
});

test("commands have a closed type set and validate threshold ordering", () => {
  assert.equal(commandSchema.safeParse({ type: "erase_everything" }).success, false);
  assert.equal(commandSchema.safeParse({ type: "test_buzzer", payload: { seconds: 1000 } }).success, false);
  assert.equal(commandSchema.safeParse({ type: "set_thresholds", payload: { heartRateLowBpm: 200, heartRateHighBpm: 100 } }).success, false);
  assert.equal(commandSchema.safeParse({ type: "set_thresholds", payload: { thresholdsEnabled: true } }).success, true);
});
