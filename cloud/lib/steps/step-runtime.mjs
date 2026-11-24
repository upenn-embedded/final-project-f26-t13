/*
 * Cloud adapter for Team ZL-YYF's ESE5190 ICA StepDetector (eee23d3).
 * The original used 10 Hz acceleration in g, rounded to four decimal places.
 * Source: https://github.com/upenn-embedded/ESE5190f26-ICA-ZL-YYF/blob/eee23d3/step_detector.py
 */
export const STEP_ALGORITHM_VERSION = "paw-ica-1";

export const STEP_PARAMETERS = Object.freeze({
  minimumSampleRateHz: 25,
  maximumSampleRateHz: 200,
  preferredSampleRateHz: 50,
  detectorRateHz: 10,
  gravityTimeConstantMs: 1000,
  smoothingTimeConstantMs: 100,
  highThresholdG: 0.12,
  lowThresholdG: 0.03,
  minimumStepIntervalMs: 300,
  settlingMs: 1000,
});

const P = STEP_PARAMETERS;
const CADENCE_MAX_AGE_MS = 2000;

function validateRate(rate) {
  if (!Number.isInteger(rate) || rate < P.minimumSampleRateHz || rate > P.maximumSampleRateHz) {
    throw new RangeError("Step counting requires an integer sample rate from 25 to 200 Hz.");
  }
}

export function createStepState(sampleRateHz) {
  validateRate(sampleRateHz);
  return {
    algorithmVersion: STEP_ALGORITHM_VERSION, sampleRateHz, sampleCount: 0, totalSteps: 0,
    phase: sampleRateHz - P.detectorRateHz, firstSampleMs: null, lastSampleMs: null,
    gravity: 1, signal: 0, armed: true, lastStepMs: null, stepIntervalMs: null,
  };
}

function validateSamples(samples, rate) {
  if (!Array.isArray(samples) || samples.length < 1 || samples.length > rate * 10) {
    throw new RangeError("A step batch must contain 1 sample to 10 seconds of samples.");
  }
  for (const row of samples) {
    if (!Array.isArray(row) || row.length !== 6 || row.some(value => typeof value !== "number" || !Number.isFinite(value))) {
      throw new TypeError("Each sample must contain exactly six finite numbers: ax, ay, az, gx, gy, gz.");
    }
    if (row.some((value, axis) => Math.abs(value) > (axis < 3 ? 64 : 10000))) {
      throw new RangeError("Sample exceeds supported sensor units or ranges.");
    }
  }
}

// Convert the six-decimal ESP values to the precision of the original ICA stream.
function icaAcceleration(value) {
  return Math.sign(value) * Math.round(Math.abs(value) * 10000 + 1e-9) / 10000;
}

function updateDetector(state, timestampMs, row) {
  const ax = icaAcceleration(row[0]);
  const ay = icaAcceleration(row[1]);
  const az = icaAcceleration(row[2]);
  const magnitude = Math.sqrt(ax * ax + ay * ay + az * az);
  if (state.lastSampleMs === null) {
    state.firstSampleMs = timestampMs;
    state.lastSampleMs = timestampMs;
    state.gravity = magnitude;
    return;
  }

  const dt = timestampMs - state.lastSampleMs;
  state.lastSampleMs = timestampMs;
  state.gravity += dt / (P.gravityTimeConstantMs + dt) * (magnitude - state.gravity);
  state.signal += dt / (P.smoothingTimeConstantMs + dt) * (magnitude - state.gravity - state.signal);

  if (state.signal <= P.lowThresholdG) state.armed = true;
  if (timestampMs - state.firstSampleMs < P.settlingMs || !state.armed || state.signal < P.highThresholdG) return;

  // Consume the excursion even if it falls inside the minimum step interval.
  state.armed = false;
  const interval = state.lastStepMs === null ? null : timestampMs - state.lastStepMs;
  if (interval !== null && interval < P.minimumStepIntervalMs) return;

  state.totalSteps++;
  state.lastStepMs = timestampMs;
  state.stepIntervalMs = interval;
}

export function processStepBatch(samples, sampleRateHz, inputState) {
  validateRate(sampleRateHz);
  validateSamples(samples, sampleRateHz);
  if (!inputState || inputState.algorithmVersion !== STEP_ALGORITHM_VERSION || inputState.sampleRateHz !== sampleRateHz) {
    throw new TypeError("State version/sample rate mismatch. Start a new recording session.");
  }

  const state = { ...inputState };
  let observations = 0;
  let signalEnergy = 0;
  let gyroEnergy = 0;
  for (const row of samples) {
    const index = state.sampleCount++;
    gyroEnergy += row[3] ** 2 + row[4] ** 2 + row[5] ** 2;
    // At 50 Hz select every fifth sample. Preserve phase across HTTP batches.
    state.phase += P.detectorRateHz;
    if (state.phase < sampleRateHz) continue;
    state.phase -= sampleRateHz;
    updateDetector(state, Math.round(index * 1000 / sampleRateHz), row);
    observations++;
    signalEnergy += state.signal ** 2;
  }

  const addedSteps = state.totalSteps - inputState.totalSteps;
  const endMs = (state.sampleCount - 1) * 1000 / sampleRateHz;
  const hasRecentStep = state.lastStepMs !== null && endMs - state.lastStepMs <= CADENCE_MAX_AGE_MS;
  const warmingUp = state.firstSampleMs === null || endMs - state.firstSampleMs < P.settlingMs;
  const status = warmingUp ? "warming_up" : addedSteps > 0 || hasRecentStep ? "counting" : "no_periodic_gait";
  const cadenceSpm = hasRecentStep && state.stepIntervalMs && state.stepIntervalMs <= CADENCE_MAX_AGE_MS
    ? 60000 / state.stepIntervalMs
    : null;
  return {
    state,
    result: {
      algorithmVersion: STEP_ALGORITHM_VERSION, experimental: true, totalSteps: state.totalSteps, addedSteps,
      sampleCount: state.sampleCount, durationSeconds: state.sampleCount / sampleRateHz, cadenceSpm, status,
      reasons: [warmingUp ? "The ICA acceleration filters are settling."
        : status === "counting" ? "Acceleration excursions passed the ICA thresholds and minimum step interval."
        : "The ICA detector found no recent steps."],
      quality: { signalRmsG: observations ? Math.sqrt(signalEnergy / observations) : Math.abs(state.signal),
        periodicity: 0, gyroRmsDps: Math.sqrt(gyroEnergy / samples.length) },
      pendingCandidates: 0,
      stepDefinition: "Estimated steps from collar acceleration using the ICA detector.",
    },
  };
}
