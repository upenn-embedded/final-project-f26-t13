import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTIVITY_MODEL, classifyActivity, createActivityState } from "../lib/activity/activity-runtime.mjs";
import { createStepState, processStepBatch } from "../lib/steps/step-runtime.mjs";

const RATE = 50;
const still = (axis = 2) => Array.from({ length: 200 }, (_, i) =>
  [0, 1, 2].map(a => Number(a === axis) + 0.002 * Math.sin(i + a)).concat([1, 0, -1]));
const gait = () => Array.from({ length: 200 }, (_, i) => [0, 0, 1 + 0.45 * Math.sin(2 * Math.PI * 2 * i / RATE), 10, 0, 0]);

function stream(windows) {
  let steps = createStepState(RATE);
  let activity = createActivityState(RATE);
  return windows.map(rows => {
    const counted = processStepBatch(rows, RATE, steps);
    steps = counted.state;
    const classified = classifyActivity(rows, RATE, activity, counted.result);
    activity = JSON.parse(JSON.stringify(classified.state));
    return classified.result.label;
  });
}

test("a stationary collar is Resting across mounting orientations", () => {
  for (const axis of [0, 1, 2]) {
    assert.deepEqual(stream([still(axis), still(axis)]), ["Resting", "Resting"]);
  }
});

test("activity integrates with the shipping ICA detector and settles back to Resting", () => {
  assert.deepEqual(stream([still(), gait(), gait(), still(), still()]),
    ["Resting", "Resting", "Step-like movement", "Step-like movement", "Resting"]);
});

test("rotation-only movement is Active; a stale cadence does not turn rest into gait", () => {
  const spinning = still().map(row => [...row.slice(0, 3), 300, 0, 0]);
  assert.equal(classifyActivity(spinning, RATE, createActivityState(RATE), { addedSteps: 1, cadenceSpm: 120 }).result.label, "Active");
  const rest = classifyActivity(still(), RATE, createActivityState(RATE), { addedSteps: 0, cadenceSpm: 120 });
  assert.equal(rest.result.label, "Resting");
  assert.equal(rest.result.modelId, ACTIVITY_MODEL.id);
});

test("one unusual window does not replace the current activity", () => {
  assert.deepEqual(stream([still(), gait(), still()]), ["Resting", "Resting", "Resting"]);
});
