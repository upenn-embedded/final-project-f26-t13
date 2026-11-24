import { env } from "cloudflare:workers";
import { createStepState, processStepBatch, STEP_ALGORITHM_VERSION, type StepState } from "./steps/step-runtime.mjs";
import { ACTIVITY_MODEL, classifyActivity, createActivityState, type ActivityState } from "./activity/activity-runtime.mjs";
import { ApiError } from "./paw-http";
import { DEVICE_ID } from "./paw-contract";
import type { StepBatch, StepSnapshot } from "./step-contract";
import { legacyEspBoot, stepPeriods } from "./step-calendar.mjs";

type SessionRow = {
  session_id: string; source: StepBatch["source"]; sample_rate_hz: number;
  last_seq: number; next_time_ms: number; state_json: string; result_json: string | null;
  created_at: string; updated_at: string;
};
type BatchRow = { payload_hash: string; result_json: string };
function database(): D1Database {
  if (!env.DB) throw new ApiError(503, "storage_not_configured", "The Site database has not been connected.");
  return env.DB;
}
async function digest(input: StepBatch): Promise<string> {
  const data = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(input)));
  return Array.from(new Uint8Array(data), (n) => n.toString(16).padStart(2, "0")).join("");
}
function retry(row: BatchRow, hash: string): StepSnapshot & { duplicate: true } {
  if (row.payload_hash !== hash) throw new ApiError(409, "step_sequence_conflict", "This session and sequence already identify a different batch. Retry the original body unchanged.");
  return { ...JSON.parse(row.result_json), duplicate: true };
}
async function ensureLedger(db: D1Database) {
  const imported = await db.prepare("SELECT device_id FROM paw_step_ledger_imports WHERE device_id=?").bind(DEVICE_ID).first();
  if (imported) return;
  // Import retained retry rows once, outside schema migrations. Missing older
  // timestamps remain unknown; lifetime totals still come from saved sessions.
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO paw_step_ledger(device_id,session_id,seq,source,boot_id,added_steps,session_steps,received_at)
      SELECT device_id,session_id,seq,json_extract(result_json,'$.source'),json_extract(result_json,'$.boot_id'),
        CAST(json_extract(result_json,'$.addedSteps') AS INTEGER),CAST(json_extract(result_json,'$.totalSteps') AS INTEGER),created_at
      FROM paw_step_batches WHERE device_id=?
        AND NOT EXISTS(SELECT 1 FROM paw_step_ledger_imports WHERE device_id=?)`)
      .bind(DEVICE_ID, DEVICE_ID),
    db.prepare("INSERT OR IGNORE INTO paw_step_ledger_imports(device_id,imported_at) VALUES(?,?)").bind(DEVICE_ID, new Date().toISOString()),
  ]);
}

export async function readStepCounter(now = new Date(), requestedBootId?: string | null) {
  const db = database();
  await ensureLedger(db);
  const row = await db.prepare(`SELECT * FROM paw_step_sessions WHERE device_id=? AND result_json IS NOT NULL
    ORDER BY CASE WHEN source='device' THEN 1 ELSE 0 END DESC, created_at DESC, rowid DESC LIMIT 1`)
    .bind(DEVICE_ID).first<SessionRow>();
  const latest = row?.result_json ? JSON.parse(row.result_json) as StepSnapshot : null;
  const bootId = requestedBootId ?? latest?.boot_id ?? (row?.session_id ? legacyEspBoot(row.session_id) : null);
  const periods = stepPeriods(now);
  const [summary, history, hourly] = await Promise.all([
    // One SQL statement gives all four totals the same database snapshot,
    // even if another upload commits while this dashboard request is running.
    db.prepare(`SELECT
      (SELECT COALESCE(SUM(json_extract(result_json,'$.totalSteps')),0) FROM paw_step_sessions
        WHERE device_id=? AND source='device') AS lifetime_steps,
      (SELECT COALESCE(SUM(added_steps),0) FROM paw_step_ledger
        WHERE device_id=? AND source='device' AND received_at>=? AND received_at<?) AS week_steps,
      (SELECT COALESCE(SUM(added_steps),0) FROM paw_step_ledger
        WHERE device_id=? AND source='device' AND received_at>=? AND received_at<?) AS today_steps,
      (SELECT COALESCE(SUM(json_extract(result_json,'$.totalSteps')),0) FROM paw_step_sessions
        WHERE device_id=? AND source='device' AND (json_extract(result_json,'$.boot_id')=?
          OR (json_extract(result_json,'$.boot_id') IS NULL AND session_id GLOB ?))) AS boot_steps,
      (SELECT COALESCE(SUM(added_steps),0) FROM paw_step_ledger WHERE device_id=? AND source='device') AS timed_steps`)
      .bind(DEVICE_ID, DEVICE_ID, periods.week.startAt, periods.week.endAt,
        DEVICE_ID, periods.today.startAt, periods.today.endAt, DEVICE_ID, bootId,
        bootId?.startsWith("esp-") ? `avr-????????-${bootId.slice(4)}-*` : "", DEVICE_ID)
      .first<{lifetime_steps:number;week_steps:number;today_steps:number;boot_steps:number;timed_steps:number}>(),
    db.prepare(`SELECT session_id,seq,boot_id,added_steps,session_steps,received_at FROM paw_step_ledger
      WHERE device_id=? AND source='device' ORDER BY received_at DESC,rowid DESC LIMIT 100`)
      .bind(DEVICE_ID).all<{session_id:string;seq:number;boot_id:string|null;added_steps:number;session_steps:number;received_at:string}>(),
    db.prepare(`SELECT strftime('%Y-%m-%dT%H:00:00.000Z',received_at) AS hour_at,SUM(added_steps) AS steps
      FROM paw_step_ledger WHERE device_id=? AND source='device' AND added_steps>0
      GROUP BY hour_at ORDER BY hour_at DESC LIMIT 100`).bind(DEVICE_ID).all<{hour_at:string;steps:number}>(),
  ]);
  const lifetimeSteps = summary?.lifetime_steps ?? 0;
  return {
    lifetimeSteps, todaySteps: summary?.today_steps ?? 0, weekSteps: summary?.week_steps ?? 0,
    bootSteps: bootId ? summary?.boot_steps ?? 0 : null, bootId, periods, asOf: now.toISOString(), timingBasis: "server_received" as const,
    untimedSteps: Math.max(0, lifetimeSteps - (summary?.timed_steps ?? 0)),
    hourlyHistory: hourly.results.map(entry => ({hourAt:entry.hour_at,steps:entry.steps})),
    history: history.results.map(entry => ({ sessionId: entry.session_id, seq: entry.seq,
      bootId: entry.boot_id ?? legacyEspBoot(entry.session_id), addedSteps: entry.added_steps,
      sessionSteps: entry.session_steps, receivedAt: entry.received_at })),
    algorithmVersion: STEP_ALGORITHM_VERSION, experimental: true,
    sampling: { minHz: 25, maxHz: 200, recommendedHz: 50 },
    latest,
    session: row?.result_json ? { id: row.session_id, source: row.source, lastSeq: row.last_seq, sampleRateHz: row.sample_rate_hz, createdAt: row.created_at, updatedAt: row.updated_at } : null,
  };
}

async function receipt(result: StepSnapshot & {duplicate: boolean}) {
  const counter = await readStepCounter(new Date(), result.boot_id ?? legacyEspBoot(result.session_id));
  return { ...result, sessionSteps: result.totalSteps,
    lifetimeSteps: counter.lifetimeSteps, todaySteps: counter.todaySteps, weekSteps: counter.weekSteps,
    bootSteps: counter.bootSteps, boot_id: counter.bootId, timeZone: counter.periods.timeZone,
    dayKey: counter.periods.today.date, weekStart: counter.periods.week.startDate, asOf: counter.asOf };
}

export async function acceptStepBatch(input: StepBatch) {
  const db = database(), hash = await digest(input);
  await ensureLedger(db);
  const findBatch = () => db.prepare("SELECT payload_hash,result_json FROM paw_step_batches WHERE device_id=? AND session_id=? AND seq=?")
    .bind(DEVICE_ID, input.session_id, input.seq).first<BatchRow>();
  const prior = await findBatch();
  if (prior) return receipt(retry(prior, hash));
  const row = await db.prepare("SELECT * FROM paw_step_sessions WHERE device_id=? AND session_id=?").bind(DEVICE_ID, input.session_id).first<SessionRow>();
  const priorBoot = row?.result_json ? (JSON.parse(row.result_json) as StepSnapshot).boot_id : null;
  const bootId = input.boot_id ?? priorBoot ?? legacyEspBoot(input.session_id);
  if (priorBoot && input.boot_id && priorBoot !== input.boot_id)
    throw new ApiError(409, "step_boot_changed", "A session cannot change ESP32 boot_id. Start a new session after a reboot.");
  if (row && (row.source !== input.source || row.sample_rate_hz !== input.sampleRateHz)) {
    throw new ApiError(409, "step_session_changed", "A session has one source and sampling rate. Start a new session when either changes.");
  }
  const expected = row ? row.last_seq + 1 : 0;
  if (input.seq !== expected) throw new ApiError(409, "step_sequence_gap", `Expected sequence ${expected}. Upload in order; use a new session after a data gap.`);
  // The timestamp is the sampling clock, not HTTP arrival time. Never invent samples to fill network/sensor gaps.
  if (row && Math.abs(input.start_time_ms - row.next_time_ms) > 0.01) {
    throw new ApiError(409, "step_time_gap", "Batches must be contiguous on the sampling clock. Start a new session after lost samples.");
  }
  const saved: StepState & { activity?: ActivityState } = row ? JSON.parse(row.state_json) : createStepState(input.sampleRateHz);
  const { activity: savedActivity, ...savedSteps } = saved;
  // Start fresh ICA filters while preserving saved steps and the sampling clock.
  const state = ["paw-dsp-1", "paw-dsp-2", "paw-dsp-3"].includes(saved.algorithmVersion)
    ? { ...createStepState(input.sampleRateHz), totalSteps: saved.totalSteps, sampleCount: saved.sampleCount }
    : savedSteps;
  if (state.algorithmVersion !== STEP_ALGORITHM_VERSION) throw new ApiError(409, "step_algorithm_changed", "The step algorithm was updated. Start a new session.");
  const activityState = savedActivity?.modelId === ACTIVITY_MODEL.id && savedActivity.sampleRateHz === input.sampleRateHz
    ? savedActivity : createActivityState(input.sampleRateHz);
  const output = processStepBatch(input.samples, input.sampleRateHz, state);
  const activity = classifyActivity(input.samples, input.sampleRateHz, activityState, output.result);
  const now = new Date().toISOString();
  const end = input.start_time_ms + input.samples.length * 1000 / input.sampleRateHz;
  const result: StepSnapshot = { ...output.result, boot_id: bootId, experimental: true, device_id: DEVICE_ID, session_id: input.session_id, seq: input.seq,
    source: input.source, start_time_ms: input.start_time_ms, end_time_ms: end,
    sampleRateHz: input.sampleRateHz, created_at: now, activity: activity.result };
  const observation = {
    ...activity.result, device_id: DEVICE_ID, source: input.source,
    windowStartAt: new Date(Date.parse(now) - (end - input.start_time_ms)).toISOString(),
    windowEndAt: now, timingBasis: "server_received",
  };
  const previousSeq = row?.last_seq ?? -1;
  const previousTime = row?.next_time_ms ?? input.start_time_ms;
  const guard = "device_id=? AND session_id=? AND last_seq=? AND next_time_ms=? AND source=? AND sample_rate_hz=?";
  const guardArgs = [DEVICE_ID, input.session_id, previousSeq, previousTime, input.source, input.sampleRateHz];
  try {
    const changes = await db.batch([
      db.prepare(`INSERT INTO paw_step_sessions(device_id,session_id,source,sample_rate_hz,last_seq,next_time_ms,state_json,result_json,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(device_id,session_id) DO NOTHING`)
        .bind(DEVICE_ID, input.session_id, input.source, input.sampleRateHz, -1, input.start_time_ms, "{}", null, now, now),
      db.prepare(`INSERT INTO paw_step_batches(device_id,session_id,seq,payload_hash,result_json,created_at)
        SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM paw_step_sessions WHERE ${guard})`)
        .bind(DEVICE_ID, input.session_id, input.seq, hash, JSON.stringify(result), now, ...guardArgs),
      db.prepare(`UPDATE paw_step_sessions SET last_seq=?,next_time_ms=?,state_json=?,result_json=?,updated_at=? WHERE ${guard}
        AND EXISTS(SELECT 1 FROM paw_step_batches WHERE device_id=? AND session_id=? AND seq=? AND payload_hash=?)`)
        .bind(input.seq, end, JSON.stringify({ ...output.state, activity: activity.state }), JSON.stringify(result), now, ...guardArgs, DEVICE_ID, input.session_id, input.seq, hash),
      db.prepare(`INSERT OR IGNORE INTO paw_step_ledger(device_id,session_id,seq,source,boot_id,added_steps,session_steps,received_at)
        SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM paw_step_batches WHERE device_id=? AND session_id=? AND seq=? AND payload_hash=?)`)
        .bind(DEVICE_ID, input.session_id, input.seq, input.source, bootId, result.addedSteps, result.totalSteps, now,
          DEVICE_ID, input.session_id, input.seq, hash),
      db.prepare(`INSERT OR IGNORE INTO paw_inference(id,device_id,created_at,source,body_json)
        SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM paw_step_sessions
          WHERE device_id=? AND session_id=? AND last_seq=? AND next_time_ms=? AND updated_at=?)`)
        .bind(`${ACTIVITY_MODEL.id}:${input.session_id}:${input.seq}`, DEVICE_ID, now, input.source, JSON.stringify(observation),
          DEVICE_ID, input.session_id, input.seq, end, now),
      db.prepare("DELETE FROM paw_inference WHERE device_id=? AND rowid IN (SELECT rowid FROM paw_inference WHERE device_id=? ORDER BY created_at DESC,rowid DESC LIMIT -1 OFFSET 1000)")
        .bind(DEVICE_ID, DEVICE_ID),
      db.prepare("DELETE FROM paw_step_batches WHERE rowid IN (SELECT rowid FROM paw_step_batches ORDER BY created_at DESC,rowid DESC LIMIT -1 OFFSET 20000)"),
    ]);
    if (!changes[2].meta.changes) {
      const raced = await findBatch();
      if (raced) return receipt(retry(raced, hash));
      throw new ApiError(409, "step_concurrent_update", "Another batch advanced this session. Read its state and retry in order.");
    }
  } catch (error) {
    const raced = await findBatch();
    if (raced) return receipt(retry(raced, hash));
    throw error;
  }
  return receipt({ ...result, duplicate: false });
}
