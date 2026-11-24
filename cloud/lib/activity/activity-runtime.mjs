export const ACTIVITY_LABELS = Object.freeze(["Resting", "Light activity", "Active", "Step-like movement"]);
export const ACTIVITY_MODEL = Object.freeze({
  id: "paw-activity-1",
  name: "IMU activity classifier",
  labels: ACTIVITY_LABELS,
  input: { shape: [200, 6], sampleRateHz: 50 },
});

const REST_DYNAMIC_G = 0.04;
const REST_GYRO_DPS = 20;
const ACTIVE_DYNAMIC_G = 0.12;
const ACTIVE_GYRO_DPS = 80;

export function createActivityState(sampleRateHz) {
  return { modelId: ACTIVITY_MODEL.id, sampleRateHz, gravity: null, label: null, candidate: null };
}

/** Classify one six-axis window in g and degrees per second. */
export function classifyActivity(samples, sampleRateHz, previous, step = {}) {
  if (!samples.length) throw new RangeError("An activity window needs at least one sample.");
  if (previous.modelId !== ACTIVITY_MODEL.id || previous.sampleRateHz !== sampleRateHz) {
    throw new TypeError("Activity state model/sample rate mismatch. Start a new session.");
  }

  const gravity = previous.gravity?.slice() ?? samples[0].slice(0, 3);
  const gravityAlpha = 1 - Math.exp(-1 / sampleRateHz);
  let dynamic = 0;
  let gyroPower = 0;
  for (const row of samples) {
    let moving = 0;
    for (let axis = 0; axis < 3; axis++) {
      gravity[axis] += gravityAlpha * (row[axis] - gravity[axis]);
      moving += (row[axis] - gravity[axis]) ** 2;
    }
    dynamic += Math.sqrt(moving);
    gyroPower += row[3] ** 2 + row[4] ** 2 + row[5] ** 2;
  }

  const dynamicG = dynamic / samples.length;
  const gyroRmsDps = Math.sqrt(gyroPower / samples.length);
  const cadenceSpm = step.cadenceSpm ?? null;
  let rawLabel;
  if (dynamicG < REST_DYNAMIC_G && gyroRmsDps < REST_GYRO_DPS) {
    rawLabel = "Resting";
  } else if ((step.addedSteps ?? 0) >= 2 && cadenceSpm !== null && cadenceSpm >= 60) {
    rawLabel = "Step-like movement";
  } else if (dynamicG >= ACTIVE_DYNAMIC_G || gyroRmsDps >= ACTIVE_GYRO_DPS) {
    rawLabel = "Active";
  } else {
    rawLabel = "Light activity";
  }

  // Keep a single unusual window from flipping the live label.
  const label = previous.label === null || previous.candidate === rawLabel ? rawLabel : previous.label;
  const candidate = label === rawLabel ? null : rawLabel;
  return {
    state: { ...previous, gravity, label, candidate },
    result: {
      modelId: ACTIVITY_MODEL.id, experimental: true, label, rawLabel,
      features: { dynamicG, gyroRmsDps, cadenceSpm },
    },
  };
}
