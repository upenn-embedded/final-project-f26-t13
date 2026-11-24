import assert from "node:assert/strict";
import { test } from "node:test";
import { createStepState, processStepBatch, STEP_ALGORITHM_VERSION } from "../lib/steps/step-runtime.mjs";

const rate = 50;
const stationary = (seconds) => Array.from({ length: rate * seconds }, () => [0, 0, 1, 0, 0, 0]);
const walking = (seconds) => Array.from({ length: rate * seconds }, (_, i) => {
  const phase = 2 * Math.PI * 2 * i / rate;
  return [0, 0, 1 + 0.45 * Math.sin(phase), 10, 0, 0];
});

function stream(rows, size, sampleRate = rate) {
  let state = createStepState(sampleRate), result;
  for (let i = 0; i < rows.length; i += size) {
    ({ state, result } = processStepBatch(rows.slice(i, i + size), sampleRate, state));
  }
  return { state, result };
}

test("ICA detects no steps while stationary and counts a normal walking signal", () => {
  const still = stream(stationary(8), 200).result;
  assert.equal(still.totalSteps, 0);
  assert.equal(still.status, "no_periodic_gait");
  const gait = stream([...stationary(2), ...walking(10)], 200).result;
  assert.equal(gait.totalSteps, 20);
  assert.equal(gait.cadenceSpm, 120);
  assert.equal(gait.algorithmVersion, STEP_ALGORITHM_VERSION);
});

test("50 Hz selects every fifth sample and carries its phase across upload boundaries", () => {
  const rows = [...stationary(2), ...walking(10)];
  const betweenDetectorSamples = rows.map((row, index) => index % 5 === 0 ? row : [0, 0, 4, 10, 0, 0]);
  assert.deepEqual(stream(rows, 200).state, stream(betweenDetectorSamples, 37).state);
  assert.equal(stream(rows, 37).state.lastSampleMs, 11900);
});

test("pending filter and cadence state survive serialization, and a pause clears live cadence", () => {
  const input = [...stationary(2), ...walking(10)];
  const first = processStepBatch(input.slice(0, 347), rate, createStepState(rate));
  const resumed = processStepBatch(input.slice(347), rate, JSON.parse(JSON.stringify(first.state)));
  assert.deepEqual(resumed.state, stream(input, 200).state);
  const resting = processStepBatch(stationary(4), rate, resumed.state);
  assert.equal(resting.result.totalSteps, resumed.result.totalSteps);
  assert.equal(resting.result.cadenceSpm, null);
});

test("replay rates from 25 to 200 Hz keep an approximately 10 Hz detector clock", () => {
  for (const sampleRate of [25, 50, 100, 104, 200]) {
    const input = Array.from({ length: sampleRate * 4 }, () => [0, 0, 1, 0, 0, 0]);
    const { state, result } = stream(input, 37, sampleRate);
    assert.equal(result.totalSteps, 0);
    assert.ok(Math.abs(state.lastSampleMs - 3900) <= 1000 / sampleRate);
  }
});

test("ICA ignores the gyro for step decisions and validates its public input", () => {
  const input = [...stationary(2), ...walking(8)];
  const variant = input.map(([ax, ay, az]) => [ax, ay, az, 800, 0, 0]);
  const { state, result } = stream(input, 200);
  assert.equal(stream(variant, 200).result.totalSteps, result.totalSteps);
  const saved = structuredClone(state);
  assert.throws(() => processStepBatch([[1, 2, NaN, 4, 5, 6]], 50, state), /finite/);
  assert.deepEqual(state, saved);
  assert.throws(() => processStepBatch([[0, 0, 1, 0, 0, 0]], 100, state), /mismatch/);
  assert.throws(() => createStepState(10), /25 to 200/);
});
