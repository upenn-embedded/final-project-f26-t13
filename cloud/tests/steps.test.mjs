import assert from "node:assert/strict";
import { test } from "node:test";
import { createStepState, processStepBatch, STEP_ALGORITHM_VERSION } from "../lib/steps/step-runtime.mjs";

function signal(rate, seconds, frequency = 2.5, amplitude = 0.18, gyro = 25) {
  return Array.from({ length: Math.round(rate * seconds) }, (_, i) => {
    const phase = i / rate * 2 * Math.PI * frequency;
    return [0.025 * Math.sin(phase), 0.015 * Math.cos(phase), 1 + amplitude * Math.sin(phase), gyro * Math.sin(phase), 0, 0];
  });
}
function stream(rows, rate, chunkSize = rate) {
  let state = createStepState(rate), result;
  for (let i = 0; i < rows.length; i += chunkSize) {
    ({ state, result } = processStepBatch(rows.slice(i, i + chunkSize), rate, state));
  }
  return { state, result };
}

test("stationary sensor noise never becomes steps", () => {
  const rows = signal(50, 30, 2.7, 0, 0).map((row, i) => [0.001 * Math.sin(i * 1.17), 0.002 * Math.cos(i * 0.71), 1 + 0.001 * Math.sin(i * 2.31), 0.2, 0, 0]);
  const { result } = stream(rows, 50);
  assert.equal(result.totalSteps, 0);
  assert.equal(result.status, "no_periodic_gait");
});

test("rhythmic gait counts events, confirms pending events and estimates cadence", () => {
  const rows = signal(50, 20);
  let state = createStepState(50);
  let first = processStepBatch(rows.slice(0, 100), 50, state);
  assert.equal(first.result.totalSteps, 0);
  assert.ok(first.result.pendingCandidates > 0);
  const second = processStepBatch(rows.slice(100, 250), 50, first.state);
  assert.ok(second.result.totalSteps >= 8, "continuous confirmation backfills candidates");
  const { result } = stream(rows, 50);
  assert.ok(result.totalSteps >= 46 && result.totalSteps <= 50, `50 generated cycles; got ${result.totalSteps}`);
  assert.ok(Math.abs(result.cadenceSpm - 150) < 8);
  assert.equal(result.status, "counting");
  assert.ok(result.quality.periodicity > 0.8);
});

test("smaller secondary peaks do not erase a regular gait", () => {
  const rows = Array.from({ length: 750 }, (_, index) => {
    const phase = 2 * Math.PI * index / 50;
    return [0, 0, 1 + 0.04 * Math.sin(phase) + 0.055 * Math.sin(4 * phase), 0, 0, 0];
  });
  const { result } = stream(rows, 50, 200);
  assert.ok(result.totalSteps >= 13 && result.totalSteps <= 15, `15 gait cycles; got ${result.totalSteps}`);
  assert.equal(result.status, "counting");
});

test("isolated impacts and very short bursts do not increment the counter", () => {
  const rows = Array.from({ length: 1500 }, () => [0, 0, 1, 0, 0, 0]);
  for (const start of [100, 700, 1200]) {
    for (let i = 0; i < 8; i++) rows[start + i][2] += Math.sin(i / 8 * Math.PI * 2) * 0.8;
  }
  assert.equal(stream(rows, 50).result.totalSteps, 0);
  assert.equal(stream(signal(50, 1.5), 50).result.totalSteps, 0);
});

test("high-frequency vibration and fast collar rotation are rejected", () => {
  assert.equal(stream(signal(50, 20, 8, 0.6, 0), 50).result.totalSteps, 0);
  const shaking = stream(signal(50, 20, 3, 0.3, 800), 50);
  assert.equal(shaking.result.totalSteps, 0);
  assert.equal(shaking.result.status, "motion_rejected");
});

test("batch boundaries and serialized continuation do not change the count or state", () => {
  const rows = signal(50, 25);
  const oneSecond = stream(rows, 50, 50);
  const oddChunks = stream(rows, 50, 37);
  const tenSeconds = stream(rows, 50, 500);
  assert.deepEqual(oddChunks.state, oneSecond.state);
  assert.deepEqual(tenSeconds.state, oneSecond.state);
  const first = processStepBatch(rows.slice(0, 500), 50, createStepState(50));
  const resumed = processStepBatch(rows.slice(500, 1000), 50, JSON.parse(JSON.stringify(first.state)));
  const uninterrupted = processStepBatch(rows.slice(500, 1000), 50, first.state);
  assert.deepEqual(resumed, uninterrupted);
});

test("sampling-rate-aware filters work at 25, 50, 100, 104 and 200 Hz", () => {
  const counts = [25, 50, 100, 104, 200].map((rate) => stream(signal(rate, 20), rate).result.totalSteps);
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 2, JSON.stringify(counts));
  for (const count of counts) assert.ok(count >= 45 && count <= 50);
});

test("sample quantization and causal confirmation allow cadence-band edges", () => {
  for (const frequency of [0.8, 1.2, 2.25, 3.75, 4.5]) {
    const { result } = stream(signal(50, 40, frequency), 50);
    const expected = frequency * 40;
    assert.ok(Math.abs(result.totalSteps - expected) <= 3, `${frequency} Hz: expected ${expected} generated cycles, got ${result.totalSteps}`);
  }
});

test("constant mounting orientation does not determine the counted axis", () => {
  const rows = signal(50, 20);
  const rotated = rows.map(([x, y, z, gx, gy, gz]) => [z, y, -x, gz, gy, -gx]);
  assert.equal(stream(rotated, 50).result.totalSteps, stream(rows, 50).result.totalSteps);
});

test("a rest resets bout confirmation while preserving the accumulated count", () => {
  const walking = signal(50, 10);
  const first = stream(walking, 50);
  const resting = processStepBatch(Array.from({ length: 250 }, () => [0, 0, 1, 0, 0, 0]), 50, first.state);
  assert.equal(resting.result.totalSteps, first.result.totalSteps);
  assert.equal(resting.result.cadenceSpm, null);
  assert.equal(resting.result.status, "no_periodic_gait");
  const shortRestart = processStepBatch(signal(50, 1), 50, resting.state);
  assert.equal(shortRestart.result.totalSteps, first.result.totalSteps);
});

test("streaming state stays bounded and bad input cannot mutate a saved state", () => {
  const { state } = stream(signal(200, 120), 200);
  assert.ok(JSON.stringify(state).length < 30000);
  assert.equal(state.algorithmVersion, STEP_ALGORITHM_VERSION);
  const saved = structuredClone(state);
  assert.throws(() => processStepBatch([[1, 2, NaN, 4, 5, 6]], 200, state), /finite/);
  assert.deepEqual(state, saved);
  assert.throws(() => processStepBatch([[0, 0, 1, 0, 0, 0]], 50, state), /mismatch/);
  assert.throws(() => createStepState(10), /25 to 200/);
});
