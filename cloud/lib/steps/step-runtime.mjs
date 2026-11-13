/**
 * Streaming, research-informed canine collar pedometer. This is an original DSP
 * prototype, not a reproduction of published accuracy or a pretrained model.
 * Input acceleration is in g; angular velocity is in degrees/second.
 */
export const STEP_ALGORITHM_VERSION = "paw-dsp-1";

export const STEP_PARAMETERS = Object.freeze({
  minimumSampleRateHz: 25,
  maximumSampleRateHz: 200,
  preferredSampleRateHz: 50,
  gravityCutoffHz: 0.25,
  smoothingCutoffHz: 5.5,
  minimumStepHz: 0.8,
  maximumStepHz: 4.5,
  confirmationCandidates: 8,
  minimumPeriodicity: 0.55,
  maximumGyroRmsDps: 300,
  minimumExcursionG: 0.05,
});

function sampleRate(value) {
  if (!Number.isInteger(value) || value < 25 || value > 200) {
    throw new RangeError("Step counting requires an integer sample rate from 25 to 200 Hz; 50 Hz is the preferred starting point.");
  }
}

export function createStepState(sampleRateHz) {
  sampleRate(sampleRateHz);
  return {
    algorithmVersion: STEP_ALGORITHM_VERSION, sampleRateHz, sampleCount: 0,
    totalSteps: 0, gravity: null, filtered: 0, previous: 0,
    gyroEnergy: 0, threshold: 0.025, nextQualityTime: 0,
    trace: [], phase: 0, peakValue: 0, peakIndex: 0, crossingIndex: null,
    candidates: [], confirmed: false, lastCandidate: null,
    lastRejected: null, lastPeriodicity: 0,
  };
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function quantile(values, fraction) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * fraction)];
}

function intervals(indices, rate) {
  return indices.slice(1).map((value, i) => (value - indices[i]) / rate);
}

function resetBout(state) {
  state.candidates = [];
  state.confirmed = false;
  state.lastCandidate = null;
  state.phase = 0;
  state.crossingIndex = null;
  state.lastPeriodicity = 0;
}

// Check recurrence at the candidate cadence; do not integrate fs/lag into steps.
// The short trace is sampled at 25 Hz and is independent of upload boundaries.
function periodicity(trace, periodSeconds) {
  const values = trace.map((pair) => pair[0]);
  const nominal = Math.round(periodSeconds * 25);
  let best = 0;
  for (let lag = Math.max(2, nominal - 1); lag <= nominal + 1; lag++) {
    const n = values.length - lag;
    if (n < Math.max(12, lag * 2)) continue;
    let aMean = 0, bMean = 0;
    for (let i = 0; i < n; i++) { aMean += values[i]; bMean += values[i + lag]; }
    aMean /= n; bMean /= n;
    let covariance = 0, aEnergy = 0, bEnergy = 0;
    for (let i = 0; i < n; i++) {
      const a = values[i] - aMean, b = values[i + lag] - bMean;
      covariance += a * b; aEnergy += a * a; bEnergy += b * b;
    }
    if (aEnergy > 1e-8 && bEnergy > 1e-8) best = Math.max(best, covariance / Math.sqrt(aEnergy * bEnergy));
  }
  return Math.min(1, Math.max(0, best));
}

function candidate(state, index, rate) {
  if (state.lastCandidate !== null) {
    const interval = (index - state.lastCandidate) / rate;
    // Crossings are sample-quantized; accept the nearest sample at band edges.
    const tolerance = 1 / rate;
    if (interval < 1 / STEP_PARAMETERS.maximumStepHz - tolerance || interval > 1 / STEP_PARAMETERS.minimumStepHz + tolerance) {
      resetBout(state);
    }
  }
  state.lastCandidate = index;
  state.candidates.push(index);
  if (state.candidates.length > 10) state.candidates.shift();
  if (state.candidates.length < 2) return;
  const durations = intervals(state.candidates, rate);
  const middle = median(durations);
  const regular = durations.filter((value) => Math.abs(value - middle) <= middle * 0.3).length / durations.length;
  const score = periodicity(state.trace, middle);
  state.lastPeriodicity = score;
  if (state.confirmed) {
    const newest = durations.at(-1);
    if (Math.abs(newest - middle) > middle * 0.35 || regular < 0.7 || score < 0.35) {
      resetBout(state);
      state.candidates = [index];
      state.lastCandidate = index;
      return;
    }
    state.totalSteps++;
  } else if (state.candidates.length >= STEP_PARAMETERS.confirmationCandidates && regular >= 0.7 && score >= STEP_PARAMETERS.minimumPeriodicity) {
    state.totalSteps += state.candidates.length;
    state.confirmed = true;
  }
}

function inspectSamples(samples, rate) {
  if (!Array.isArray(samples) || samples.length < 1 || samples.length > rate * 10) {
    throw new RangeError("A step batch must contain 1 sample to 10 seconds of samples.");
  }
  for (const row of samples) {
    if (!Array.isArray(row) || row.length !== 6 || row.some((n) => typeof n !== "number" || !Number.isFinite(n))) {
      throw new TypeError("Each sample must contain exactly six finite numbers: ax, ay, az in g, gx, gy, gz in deg/s.");
    }
    if (row.slice(0, 3).some((n) => Math.abs(n) > 64) || row.slice(3).some((n) => Math.abs(n) > 10000)) {
      throw new RangeError("Sample exceeds supported units/ranges (64 g or 10000 deg/s). Convert sensor register values first.");
    }
  }
}

/**
 * Process a contiguous, non-overlapping batch. The caller owns request sequence,
 * duplicate/gap checks and persistence. Returns a new JSON-serializable state.
 * For a known data gap, create a new state and preserve totalSteps externally.
 */
export function processStepBatch(samples, sampleRateHz, inputState) {
  sampleRate(sampleRateHz);
  inspectSamples(samples, sampleRateHz);
  if (!inputState || inputState.algorithmVersion !== STEP_ALGORITHM_VERSION || inputState.sampleRateHz !== sampleRateHz) {
    throw new TypeError("State version/sample rate mismatch. Start a new recording session.");
  }
  const state = structuredClone(inputState);
  const totalBefore = state.totalSteps;
  const gravityAlpha = 1 - Math.exp(-2 * Math.PI * STEP_PARAMETERS.gravityCutoffHz / sampleRateHz);
  const smoothAlpha = 1 - Math.exp(-2 * Math.PI * STEP_PARAMETERS.smoothingCutoffHz / sampleRateHz);
  const gyroAlpha = 1 - Math.exp(-1 / (0.2 * sampleRateHz));

  for (const row of samples) {
    const index = state.sampleCount++;
    const acceleration = row.slice(0, 3);
    if (state.gravity === null) state.gravity = [...acceleration];
    for (let axis = 0; axis < 3; axis++) state.gravity[axis] += gravityAlpha * (acceleration[axis] - state.gravity[axis]);
    const gravityMagnitude = Math.hypot(...state.gravity);
    const accelerationMagnitude = Math.hypot(...acceleration);
    const vertical = gravityMagnitude > 0.2
      ? acceleration.reduce((sum, value, axis) => sum + value * state.gravity[axis], 0) / gravityMagnitude - gravityMagnitude
      : 0;
    const gyroSquared = row[3] ** 2 + row[4] ** 2 + row[5] ** 2;
    state.gyroEnergy += gyroAlpha * (gyroSquared - state.gyroEnergy);
    state.previous = state.filtered;
    state.filtered += smoothAlpha * (vertical - state.filtered);
    const value = state.filtered;
    const time = index / sampleRateHz;
    if (time + 1e-9 >= state.nextQualityTime) {
      state.trace.push([value, Math.sqrt(state.gyroEnergy)]);
      if (state.trace.length > 100) state.trace.shift();
      state.nextQualityTime += 1 / 25;
      const recent = state.trace.slice(-50).map((pair) => pair[0]);
      state.threshold = Math.max(0.025, Math.min(0.18, 0.2 * (quantile(recent, 0.9) - quantile(recent, 0.1))));
    }
    const rejected = Math.sqrt(state.gyroEnergy) > STEP_PARAMETERS.maximumGyroRmsDps || accelerationMagnitude > 4 || gravityMagnitude < 0.2;
    if (rejected) {
      state.lastRejected = index;
      resetBout(state);
      continue;
    }
    // A crossing is certified only after reaching its negative excursion. Allow
    // that causal detection delay before expiring a slow walking bout.
    if (state.lastCandidate !== null && (index - state.lastCandidate) / sampleRateHz > 1 / STEP_PARAMETERS.minimumStepHz + 0.2) resetBout(state);
    // A short settling interval prevents an arbitrary initial sensor orientation
    // from creating a step. A fresh state starts only on a known contiguous run.
    if (index < sampleRateHz * 0.4) continue;
    if (value > state.threshold) {
      if (state.phase === 0) {
        state.phase = 1;
        state.peakValue = value;
        state.peakIndex = index;
        state.crossingIndex = null;
      } else if (value > state.peakValue) {
        state.peakValue = value;
        state.peakIndex = index;
      }
    }
    if (state.phase === 1) {
      if (state.previous > 0 && value <= 0) state.crossingIndex = index;
      const halfWidth = (index - state.peakIndex) / sampleRateHz;
      if (value < -state.threshold && state.crossingIndex !== null) {
        const excursion = state.peakValue - value;
        const eventIndex = state.crossingIndex;
        state.phase = 0;
        state.crossingIndex = null;
        if (halfWidth + 1 / sampleRateHz >= 0.06 && halfWidth <= 0.65 && excursion >= STEP_PARAMETERS.minimumExcursionG) candidate(state, eventIndex, sampleRateHz);
      } else if (halfWidth > 0.8) {
        state.phase = 0;
        state.crossingIndex = null;
      }
    }
  }
  const values = state.trace.map((pair) => pair[0]);
  const signalRmsG = values.length ? Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / values.length) : 0;
  const recentRejection = state.lastRejected !== null && state.sampleCount - state.lastRejected <= sampleRateHz;
  const cadence = state.candidates.length > 1 ? 60 / median(intervals(state.candidates, sampleRateHz)) : null;
  const status = recentRejection ? "motion_rejected"
    : state.confirmed ? "counting"
    : state.sampleCount < sampleRateHz * 2 || state.candidates.length > 0 ? "warming_up"
    : "no_periodic_gait";
  const reasons = status === "motion_rejected" ? ["Fast collar rotation, impact or unreliable gravity direction; affected motion was rejected."]
    : status === "warming_up" ? ["Waiting for eight rhythmic candidates and a periodicity check; confirmed candidates are added retrospectively."]
    : status === "no_periodic_gait" ? ["No sustained gait pattern passed the amplitude, timing and recurrence checks."]
    : ["Rhythmic motion passed the current gates; dog-specific video validation is still required."];
  return {
    state,
    result: {
      algorithmVersion: STEP_ALGORITHM_VERSION, experimental: true,
      totalSteps: state.totalSteps, addedSteps: state.totalSteps - totalBefore,
      sampleCount: state.sampleCount, durationSeconds: state.sampleCount / sampleRateHz,
      cadenceSpm: status === "counting" ? cadence : null, status, reasons,
      quality: { signalRmsG, periodicity: state.lastPeriodicity, gyroRmsDps: Math.sqrt(state.gyroEnergy) },
      pendingCandidates: state.confirmed ? 0 : state.candidates.length,
      stepDefinition: "Estimated alternating forelimb footfalls; not all four paw contacts.",
    },
  };
}
