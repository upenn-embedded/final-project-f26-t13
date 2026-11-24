import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const telemetry = sqliteTable("paw_telemetry", {
  id: text("id").primaryKey(),
  deviceId: text("device_id").notNull(),
  bootId: text("boot_id").notNull(),
  seq: integer("seq").notNull(),
  uptimeMs: integer("uptime_ms").notNull(),
  recordedAt: text("recorded_at"),
  receivedAt: text("received_at").notNull(),
  source: text("source").notNull(),
  bodyJson: text("body_json").notNull(),
}, (table) => [
  uniqueIndex("paw_record_identity").on(table.deviceId, table.bootId, table.seq),
  index("paw_received_index").on(table.deviceId, table.receivedAt),
  index("paw_gps_boot_index").on(table.deviceId, table.bootId, table.source)
    .where(sql`json_extract(${table.bodyJson},'$.sensors.gps.valid')=1`),
  index("paw_gps_capture_index").on(table.deviceId, table.source, table.recordedAt, table.receivedAt, table.id),
]);

export const boots = sqliteTable("paw_boots", {
  deviceId: text("device_id").notNull(),
  bootId: text("boot_id").notNull(),
  firstSeenAt: text("first_seen_at").notNull(),
  lastSeq: integer("last_seq").notNull(),
}, (table) => [primaryKey({ columns: [table.deviceId, table.bootId] })]);

export const settings = sqliteTable("paw_settings", {
  id: text("id").primaryKey(),
  bodyJson: text("body_json").notNull(),
});

export const alarmState = sqliteTable("paw_alarm_state", {
  deviceId: text("device_id").primaryKey(),
  bodyJson: text("body_json").notNull(),
});

export const inference = sqliteTable("paw_inference", {
  id: text("id").primaryKey(),
  deviceId: text("device_id").notNull(),
  createdAt: text("created_at").notNull(),
  source: text("source").notNull(),
  bodyJson: text("body_json").notNull(),
}, (table) => [index("paw_inference_created_index").on(table.deviceId, table.createdAt)]);

export const alerts = sqliteTable("paw_alerts", {
  id: text("id").primaryKey(),
  deviceId: text("device_id").notNull(),
  recordId: text("record_id").notNull(),
  kind: text("kind").notNull(),
  message: text("message").notNull(),
  origin: text("origin").notNull(),
  source: text("source").notNull(),
  createdAt: text("created_at").notNull(),
  acknowledgedAt: text("acknowledged_at"),
}, (table) => [index("paw_alert_created_index").on(table.deviceId, table.createdAt)]);

export const commands = sqliteTable("paw_commands", {
  id: text("id").primaryKey(),
  deviceId: text("device_id").notNull(),
  type: text("type").notNull(),
  payloadJson: text("payload_json").notNull(),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
  expiresAt: text("expires_at").notNull(),
  ackedAt: text("acked_at"),
  message: text("message"),
}, (table) => [index("paw_command_created_index").on(table.deviceId, table.createdAt)]);

export const stepSessions = sqliteTable("paw_step_sessions", {
  deviceId: text("device_id").notNull(),
  sessionId: text("session_id").notNull(),
  source: text("source").notNull(),
  sampleRateHz: integer("sample_rate_hz").notNull(),
  lastSeq: integer("last_seq").notNull(),
  nextTimeMs: integer("next_time_ms").notNull(),
  stateJson: text("state_json").notNull(),
  resultJson: text("result_json"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [primaryKey({ columns: [table.deviceId, table.sessionId] })]);

export const stepBatches = sqliteTable("paw_step_batches", {
  deviceId: text("device_id").notNull(),
  sessionId: text("session_id").notNull(),
  seq: integer("seq").notNull(),
  payloadHash: text("payload_hash").notNull(),
  resultJson: text("result_json").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [primaryKey({ columns: [table.deviceId, table.sessionId, table.seq] })]);

// Durable counting history; unlike request retry records, this is not pruned.
export const stepLedger = sqliteTable("paw_step_ledger", {
  deviceId: text("device_id").notNull(),
  sessionId: text("session_id").notNull(),
  seq: integer("seq").notNull(),
  source: text("source").notNull(),
  bootId: text("boot_id"),
  addedSteps: integer("added_steps").notNull(),
  sessionSteps: integer("session_steps").notNull(),
  receivedAt: text("received_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.deviceId, table.sessionId, table.seq] }),
  index("paw_step_ledger_time_index").on(table.deviceId, table.source, table.receivedAt),
]);

export const stepLedgerImports = sqliteTable("paw_step_ledger_imports", {
  deviceId: text("device_id").primaryKey(),
  importedAt: text("imported_at").notNull(),
});
