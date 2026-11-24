import { env } from "cloudflare:workers";
import {
  activeAlarms, defaultSettings, DEVICE_ID, sameRecord, settingsSchema,
  type Alert, type Command, type CommandInput, type Dashboard,
  type Settings, type StoredTelemetry, type Telemetry,
} from "./paw-contract";
import { ApiError } from "./paw-http";

type RecordRow = { id: string; body_json: string; received_at: string };
type CommandRow = { id: string; device_id: string; type: Command["type"]; payload_json: string; status: Command["status"]; created_at: string; expires_at: string; acked_at: string | null; message: string | null };
const LATEST_SQL = `SELECT t.id, t.body_json, t.received_at FROM paw_telemetry t
  JOIN paw_boots b ON b.device_id=t.device_id AND b.boot_id=t.boot_id
  WHERE t.device_id=? ORDER BY CASE WHEN t.source='device' THEN 1 ELSE 0 END DESC,
  b.first_seen_at DESC, b.rowid DESC, t.seq DESC LIMIT 1`;
const LATEST_ID_SQL = `SELECT t.id FROM paw_telemetry t
  JOIN paw_boots b ON b.device_id=t.device_id AND b.boot_id=t.boot_id
  WHERE t.device_id=? ORDER BY CASE WHEN t.source='device' THEN 1 ELSE 0 END DESC,
  b.first_seen_at DESC, b.rowid DESC, t.seq DESC LIMIT 1`;

function database(): D1Database {
  if (!env.DB) throw new ApiError(503, "storage_not_configured", "The Site database has not been connected yet.");
  return env.DB;
}
function record(row: RecordRow): StoredTelemetry {
  return { ...JSON.parse(row.body_json) as Telemetry, id: row.id, received_at: row.received_at };
}
function command(row: CommandRow, now: string): Command {
  const { payload_json, ...fields } = row;
  return { ...fields, payload: JSON.parse(payload_json), status: row.status === "pending" && row.expires_at < now ? "expired" : row.status };
}
async function latestRecord(db: D1Database): Promise<StoredTelemetry | null> {
  const row = await db.prepare(LATEST_SQL).bind(DEVICE_ID).first<RecordRow>();
  return row ? record(row) : null;
}

export async function getSettings(db = database()): Promise<Settings> {
  const row = await db.prepare("SELECT body_json FROM paw_settings WHERE id=?").bind(DEVICE_ID).first<{body_json: string}>();
  return row ? settingsSchema.parse(JSON.parse(row.body_json)) : { ...defaultSettings };
}

export async function readDashboard(): Promise<Dashboard> {
  const db = database();
  const now = new Date().toISOString();
  const [settings, latest, historyRows, alertRows, commandRows, sessionCommand] = await Promise.all([
    getSettings(db), latestRecord(db),
    db.prepare("SELECT id,body_json,received_at FROM paw_telemetry WHERE device_id=? ORDER BY received_at DESC,seq DESC LIMIT 120").bind(DEVICE_ID).all<RecordRow>(),
    db.prepare("SELECT id,device_id,record_id,kind,message,origin,source,created_at,acknowledged_at FROM paw_alerts WHERE device_id=? ORDER BY created_at DESC LIMIT 100").bind(DEVICE_ID).all<Alert>(),
    db.prepare("SELECT * FROM paw_commands WHERE device_id=? ORDER BY created_at DESC LIMIT 50").bind(DEVICE_ID).all<CommandRow>(),
    db.prepare("SELECT * FROM paw_commands WHERE device_id=? AND status='applied' AND type IN ('start_session','stop_session') ORDER BY created_at DESC LIMIT 1").bind(DEVICE_ID).first<CommandRow>(),
  ]);
  const commands = commandRows.results.map((row) => command(row, now));
  return {
    device: { id: DEVICE_ID, name: settings.deviceName, petName: settings.petName, lastSeenAt: latest?.received_at ?? null,
      sessionState: sessionCommand ? sessionCommand.type === "start_session" ? "recording" : "stopped" : "unknown" },
    latest, history: historyRows.results.map(record).reverse(), alerts: alertRows.results, commands, settings, model: null,
  };
}

async function pendingCommands(db: D1Database, now: string): Promise<Command[]> {
  const result = await db.prepare("SELECT * FROM paw_commands WHERE device_id=? AND status='pending' AND expires_at>=? ORDER BY created_at LIMIT 16").bind(DEVICE_ID, now).all<CommandRow>();
  return result.results.map((row) => command(row, now));
}

export async function acceptTelemetry(incoming: Telemetry) {
  const db = database();
  const serverTime = new Date().toISOString();
  const existing = await db.prepare("SELECT id,body_json,received_at FROM paw_telemetry WHERE device_id=? AND boot_id=? AND seq=?")
    .bind(incoming.device_id, incoming.boot_id, incoming.seq).first<RecordRow>();
  if (existing) {
    if (!sameRecord(JSON.parse(existing.body_json), incoming)) throw new ApiError(409, "sequence_conflict", "This boot_id and seq already identify a different record. Retry the original body unchanged.");
    return { accepted: true, duplicate: true, record_id: existing.id, server_time: serverTime, next_upload_ms: 1000, commands: incoming.source === "device" ? await pendingCommands(db, serverTime) : [] };
  }
  const id = crypto.randomUUID();
  const settings = await getSettings(db);
  const alarms = activeAlarms(incoming, settings);
  const state = { _source: incoming.source, ...Object.fromEntries(["temperature_high", "heart_rate_low", "heart_rate_high"].map((kind) => [kind, alarms.some((a) => a.kind === kind)])) };
  const statements: D1PreparedStatement[] = [
    db.prepare("INSERT INTO paw_boots(device_id,boot_id,first_seen_at,last_seq) VALUES(?,?,?,?) ON CONFLICT(device_id,boot_id) DO UPDATE SET last_seq=MAX(last_seq,excluded.last_seq)").bind(DEVICE_ID, incoming.boot_id, serverTime, incoming.seq),
    db.prepare("INSERT INTO paw_telemetry(id,device_id,boot_id,seq,uptime_ms,recorded_at,received_at,source,body_json) VALUES(?,?,?,?,?,?,?,?,?)")
      .bind(id, DEVICE_ID, incoming.boot_id, incoming.seq, incoming.uptime_ms, incoming.recorded_at, serverTime, incoming.source, JSON.stringify(incoming)),
    db.prepare("UPDATE paw_commands SET status='expired' WHERE device_id=? AND status='pending' AND expires_at<?").bind(DEVICE_ID, serverTime),
  ];
  const messages = {
    temperature_high: "Temperature alarm reported.",
    heart_rate_low: "Low heart-rate alarm reported.",
    heart_rate_high: "High heart-rate alarm reported.",
  };
  for (const alarm of alarms) {
    const message = alarm.origin === "device" ? messages[alarm.kind] : `Demo threshold crossed: ${alarm.kind.replaceAll("_", " ")}.`;
    // Both the latest-record guard and the transition check execute in the
    // same transactional D1 batch, so late packets cannot regress alarm state.
    statements.push(db.prepare(`INSERT INTO paw_alerts(id,device_id,record_id,kind,message,origin,source,created_at,acknowledged_at)
      SELECT ?,?,?,?,?,?,?,?,NULL WHERE (${LATEST_ID_SQL})=? AND (NOT COALESCE(
      (SELECT json_extract(body_json,?) FROM paw_alarm_state WHERE device_id=?),0)
      OR COALESCE((SELECT json_extract(body_json,'$._source') FROM paw_alarm_state WHERE device_id=?),'')<>?)`)
      .bind(`${id}-${alarm.kind}`, DEVICE_ID, id, alarm.kind, message, alarm.origin, incoming.source, serverTime,
        DEVICE_ID, id, `$.${alarm.kind}`, DEVICE_ID, DEVICE_ID, incoming.source));
  }
  statements.push(db.prepare(`INSERT INTO paw_alarm_state(device_id,body_json)
    SELECT ?,? WHERE (${LATEST_ID_SQL})=? ON CONFLICT(device_id) DO UPDATE SET body_json=excluded.body_json`)
    .bind(DEVICE_ID, JSON.stringify(state), DEVICE_ID, id));
  // Acks are repeated by the device until its request is accepted. The command
  // remains pending until an explicit applied/rejected acknowledgement arrives.
  // A late ack is retained: the device is responsible for checking command TTL.
  for (const ack of incoming.command_acks) {
    statements.push(db.prepare("UPDATE paw_commands SET status=?,acked_at=?,message=? WHERE id=? AND device_id=? AND status IN ('pending','expired')")
      .bind(ack.status, serverTime, ack.message ?? null, ack.id, DEVICE_ID));
  }
  // A boot with a GPS fix is a saved recording. Keep its original payloads,
  // including no-fix boundaries, indefinitely; ordinary telemetry still rolls.
  // This also preserves retry/conflict identity without duplicating or rewriting data.
  statements.push(db.prepare(`DELETE FROM paw_telemetry WHERE id IN (
    SELECT t.id FROM paw_telemetry t WHERE t.device_id=? AND NOT EXISTS (
      SELECT 1 FROM paw_telemetry g INDEXED BY paw_gps_boot_index WHERE g.device_id=t.device_id AND g.boot_id=t.boot_id
        AND json_extract(g.body_json,'$.sensors.gps.valid')=1)
    ORDER BY t.received_at DESC,t.id DESC LIMIT -1 OFFSET 10000)`).bind(DEVICE_ID));
  statements.push(db.prepare("DELETE FROM paw_alerts WHERE id IN (SELECT id FROM paw_alerts WHERE device_id=? ORDER BY created_at DESC LIMIT -1 OFFSET 1000)").bind(DEVICE_ID));
  statements.push(db.prepare("DELETE FROM paw_commands WHERE id IN (SELECT id FROM paw_commands WHERE device_id=? AND status!='pending' ORDER BY created_at DESC LIMIT -1 OFFSET 1000)").bind(DEVICE_ID));
  try { await db.batch(statements); }
  catch (error) {
    // A retry may race the original upload. A unique-key conflict is safe only
    // when the stored record is exactly the original body.
    const raced = await db.prepare("SELECT id,body_json,received_at FROM paw_telemetry WHERE device_id=? AND boot_id=? AND seq=?")
      .bind(DEVICE_ID, incoming.boot_id, incoming.seq).first<RecordRow>();
    if (!raced) throw error;
    if (!sameRecord(JSON.parse(raced.body_json), incoming)) throw new ApiError(409, "sequence_conflict", "This sequence already identifies another record.");
    return { accepted: true, duplicate: true, record_id: raced.id, server_time: serverTime, next_upload_ms: 1000, commands: incoming.source === "device" ? await pendingCommands(db, serverTime) : [] };
  }
  return { accepted: true, duplicate: false, record_id: id, server_time: serverTime, next_upload_ms: 1000, commands: incoming.source === "device" ? await pendingCommands(db, serverTime) : [] };
}

export async function queueCommand(input: CommandInput): Promise<Command> {
  const db = database();
  const now = new Date();
  const count = await db.prepare("SELECT COUNT(*) AS n FROM paw_commands WHERE device_id=? AND status='pending' AND expires_at>=?").bind(DEVICE_ID, now.toISOString()).first<{ n: number }>();
  if ((count?.n ?? 0) >= 16) throw new ApiError(429, "command_queue_full", "Wait for the device to acknowledge existing commands.");
  const item: Command = { id: crypto.randomUUID(), device_id: DEVICE_ID, type: input.type, payload: input.payload,
    status: "pending", created_at: now.toISOString(), expires_at: new Date(now.getTime() + 60000).toISOString(), acked_at: null, message: null };
  await db.prepare("INSERT INTO paw_commands(id,device_id,type,payload_json,status,created_at,expires_at,acked_at,message) VALUES(?,?,?,?,?,?,?,?,?)")
    .bind(item.id, item.device_id, item.type, JSON.stringify(item.payload), item.status, item.created_at, item.expires_at, null, null).run();
  return item;
}

export async function saveSettings(value: Settings): Promise<Settings> {
  await database().prepare("INSERT INTO paw_settings(id,body_json) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body_json=excluded.body_json")
    .bind(DEVICE_ID, JSON.stringify(value)).run();
  return value;
}

export async function acknowledgeAlert(id: string): Promise<void> {
  const result = await database().prepare("UPDATE paw_alerts SET acknowledged_at=COALESCE(acknowledged_at,?) WHERE id=? AND device_id=?")
    .bind(new Date().toISOString(), id, DEVICE_ID).run();
  if (!result.meta.changes) throw new ApiError(404, "alert_not_found", "Alert not found.");
}

export async function exportTelemetry(): Promise<string> {
  const result = await database().prepare("SELECT id,body_json,received_at FROM paw_telemetry WHERE device_id=? ORDER BY received_at DESC LIMIT 10000").bind(DEVICE_ID).all<RecordRow>();
  const header = ["id", "source", "boot_id", "seq", "recorded_at", "received_at", "uptime_ms", "steps", "heart_rate_bpm", "temperature_c", "latitude", "longitude", "accel_x_g", "accel_y_g", "accel_z_g", "battery_mv", "rssi_dbm", "gps_valid"];
  const cell = (value: unknown) => {
    const raw = value === null || value === undefined ? "" : String(value);
    // CSV exported values must not become spreadsheet formula instructions.
    const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const rows = result.results.reverse().map((row) => {
    const r = record(row); const s = r.sensors;
    return [r.id, r.source, r.boot_id, r.seq, r.recorded_at, r.received_at, r.uptime_ms, r.step_count,
      s.heart_rate.bpm, s.temperature.celsius, s.gps.latitude, s.gps.longitude,
      ...(s.imu.accel_g ?? [null, null, null]), r.battery_mv, r.rssi_dbm, s.gps.valid].map(cell).join(",");
  });
  return [header.join(","), ...rows].join("\r\n");
}

export async function getLatestInference(modelId: string): Promise<Record<string, unknown> | null> {
  const row = await database().prepare("SELECT id,created_at,source,body_json FROM paw_inference WHERE device_id=? AND json_extract(body_json,'$.modelId')=? ORDER BY CASE WHEN source='device' THEN 1 ELSE 0 END DESC,created_at DESC,rowid DESC LIMIT 1")
    .bind(DEVICE_ID, modelId).first<{ id: string; created_at: string; source: string; body_json: string }>();
  return row ? { ...JSON.parse(row.body_json), id: row.id, created_at: row.created_at, source: row.source } : null;
}

export async function getInferenceHistory(modelId: string): Promise<Record<string, unknown>[]> {
  const rows = await database().prepare("SELECT id,created_at,source,body_json FROM paw_inference WHERE device_id=? AND json_extract(body_json,'$.modelId')=? ORDER BY created_at DESC,rowid DESC LIMIT 500")
    .bind(DEVICE_ID, modelId).all<{ id: string; created_at: string; source: string; body_json: string }>();
  return rows.results.map((row) => ({ ...JSON.parse(row.body_json), id: row.id, created_at: row.created_at, source: row.source }));
}

export async function saveInference(result: Record<string, unknown>): Promise<Record<string, unknown>> {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const source = typeof result.source === "string" ? result.source : "device";
  const db = database();
  await db.batch([
    db.prepare("INSERT INTO paw_inference(id,device_id,created_at,source,body_json) VALUES(?,?,?,?,?)").bind(id, DEVICE_ID, createdAt, source, JSON.stringify(result)),
    db.prepare("DELETE FROM paw_inference WHERE id IN (SELECT id FROM paw_inference WHERE device_id=? ORDER BY created_at DESC LIMIT -1 OFFSET 1000)").bind(DEVICE_ID),
  ]);
  return { ...result, id, created_at: createdAt, source };
}
