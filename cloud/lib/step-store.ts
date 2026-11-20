import { env } from "cloudflare:workers";
import { createStepState, processStepBatch, STEP_ALGORITHM_VERSION } from "./steps/step-runtime.mjs";
import { ApiError } from "./paw-http";
import { DEVICE_ID } from "./paw-contract";
import type { StepBatch, StepSnapshot } from "./step-contract";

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
export async function readStepCounter() {
  // Each session stores its final count. Summing those rows includes older
  // measurements once and remains correct after a retry or batch history pruning.
  const row = await database().prepare(`WITH
    totals AS (
      SELECT COALESCE(SUM(json_extract(result_json, '$.totalSteps')), 0) AS lifetime_steps
      FROM paw_step_sessions WHERE device_id=? AND source='device' AND result_json IS NOT NULL
    ),
    latest AS (
      SELECT * FROM paw_step_sessions WHERE device_id=? AND result_json IS NOT NULL
      ORDER BY CASE WHEN source='device' THEN 1 ELSE 0 END DESC, created_at DESC, rowid DESC LIMIT 1
    )
    SELECT totals.lifetime_steps, latest.* FROM totals LEFT JOIN latest ON 1=1`)
    .bind(DEVICE_ID, DEVICE_ID).first<(SessionRow | Record<keyof SessionRow, null>) & { lifetime_steps: number }>();
  return {
    lifetimeSteps: row?.lifetime_steps ?? 0,
    algorithmVersion: STEP_ALGORITHM_VERSION, experimental: true,
    sampling: { minHz: 25, maxHz: 200, recommendedHz: 50 },
    latest: row?.result_json ? JSON.parse(row.result_json) as StepSnapshot : null,
    session: row?.result_json ? { id: row.session_id, source: row.source, lastSeq: row.last_seq, sampleRateHz: row.sample_rate_hz, createdAt: row.created_at, updatedAt: row.updated_at } : null,
  };
}
export async function acceptStepBatch(input: StepBatch) {
  const db = database(), hash = await digest(input);
  const findBatch = () => db.prepare("SELECT payload_hash,result_json FROM paw_step_batches WHERE device_id=? AND session_id=? AND seq=?")
    .bind(DEVICE_ID, input.session_id, input.seq).first<BatchRow>();
  const prior = await findBatch();
  if (prior) return retry(prior, hash);
  const row = await db.prepare("SELECT * FROM paw_step_sessions WHERE device_id=? AND session_id=?").bind(DEVICE_ID, input.session_id).first<SessionRow>();
  if (row && (row.source !== input.source || row.sample_rate_hz !== input.sampleRateHz)) {
    throw new ApiError(409, "step_session_changed", "A session has one source and sampling rate. Start a new session when either changes.");
  }
  const expected = row ? row.last_seq + 1 : 0;
  if (input.seq !== expected) throw new ApiError(409, "step_sequence_gap", `Expected sequence ${expected}. Upload in order; use a new session after a data gap.`);
  // The timestamp is the sampling clock, not HTTP arrival time. Never invent samples to fill network/sensor gaps.
  if (row && Math.abs(input.start_time_ms - row.next_time_ms) > 0.01) {
    throw new ApiError(409, "step_time_gap", "Batches must be contiguous on the sampling clock. Start a new session after lost samples.");
  }
  const state = row ? JSON.parse(row.state_json) : createStepState(input.sampleRateHz);
  // Preserve saved counts and filter history when returning to v1. Discard
  // only gait candidates and partial crossings captured under the v2 rules.
  if (state.algorithmVersion === "paw-dsp-2" && STEP_ALGORITHM_VERSION === "paw-dsp-1") {
    Object.assign(state, {
      algorithmVersion: STEP_ALGORITHM_VERSION, threshold: Math.max(0.025, state.threshold),
      phase: 0, peakValue: 0, peakIndex: 0, crossingIndex: null, candidates: [],
      confirmed: false, lastCandidate: null, lastPeriodicity: 0,
    });
  }
  if (state.algorithmVersion !== STEP_ALGORITHM_VERSION) throw new ApiError(409, "step_algorithm_changed", "The step algorithm was updated. Start a new session.");
  const output = processStepBatch(input.samples, input.sampleRateHz, state);
  const now = new Date().toISOString();
  const end = input.start_time_ms + input.samples.length * 1000 / input.sampleRateHz;
  const result: StepSnapshot = { ...output.result, experimental: true, device_id: DEVICE_ID, session_id: input.session_id, seq: input.seq,
    source: input.source, start_time_ms: input.start_time_ms, end_time_ms: end,
    sampleRateHz: input.sampleRateHz, created_at: now };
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
        .bind(input.seq, end, JSON.stringify(output.state), JSON.stringify(result), now, ...guardArgs, DEVICE_ID, input.session_id, input.seq, hash),
      db.prepare("DELETE FROM paw_step_batches WHERE rowid IN (SELECT rowid FROM paw_step_batches ORDER BY created_at DESC,rowid DESC LIMIT -1 OFFSET 20000)"),
    ]);
    if (!changes[2].meta.changes) {
      const raced = await findBatch();
      if (raced) return retry(raced, hash);
      throw new ApiError(409, "step_concurrent_update", "Another batch advanced this session. Read its state and retry in order.");
    }
  } catch (error) {
    const raced = await findBatch();
    if (raced) return retry(raced, hash);
    throw error;
  }
  return { ...result, duplicate: false };
}
