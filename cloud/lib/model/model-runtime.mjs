import { MODEL_INFO, PREPROCESSING, TENSORS, WEIGHTS_BASE64 } from './model-data.mjs';

export { MODEL_INFO };
let tensorCache;

function tensors() {
  if (tensorCache) return tensorCache;
  const bytes = Uint8Array.from(atob(WEIGHTS_BASE64), char => char.charCodeAt(0));
  const floats = new Float32Array(bytes.buffer);
  tensorCache = Object.fromEntries(TENSORS.map(spec => [spec.name, floats.subarray(spec.offset, spec.offset + spec.length)]));
  return tensorCache;
}

function fail(message, code = 'INVALID_MODEL_INPUT') {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function finiteVector(value, length, name) {
  if (!value || value.length !== length) fail(`${name} must contain exactly ${length} finite numbers.`);
  for (const n of value) if (typeof n !== 'number' || !Number.isFinite(n)) fail(`${name} must contain only finite numbers.`);
  return Float32Array.from(value);
}

/** Encode ordinary dog-profile fields using reconstructed upstream column order. */
export function encodeDogMetadata(profile) {
  if (!profile || typeof profile !== 'object') fail('A dog profile or explicit 32-feature standardized metadataVector is required.', 'DOG_PROFILE_REQUIRED');
  const { weightKg, ageMonths, breed, gender, neuteringStatus } = profile;
  if (typeof weightKg !== 'number' || !Number.isFinite(weightKg) || weightKg <= 0 || weightKg > 120) fail('weightKg must be a positive finite number at most 120.');
  if (typeof ageMonths !== 'number' || !Number.isFinite(ageMonths) || ageMonths < 0 || ageMonths > 360) fail('ageMonths must be a finite number between 0 and 360.');
  const mapping = MODEL_INFO.metadataMapping;
  if (!mapping.breeds.includes(breed)) fail(`Unsupported breed. Use the exact trained vocabulary; supported values are ${mapping.breeds.join(', ')}.`, 'UNSUPPORTED_BREED');
  if (gender !== 1 && gender !== 2) fail('gender must be 1 (male) or 2 (female), matching upstream coding.');
  if (neuteringStatus !== 0 && neuteringStatus !== 1) fail('neuteringStatus must be 0 (not neutered) or 1 (neutered), matching upstream coding.');
  const raw = [weightKg / mapping.maxWeightKg, ageMonths / mapping.maxAgeMonths,
    ...mapping.breeds.map(value => value === breed ? 1 : 0),
    gender === 1 ? 1 : 0, gender === 2 ? 1 : 0,
    neuteringStatus === 0 ? 1 : 0, neuteringStatus === 1 ? 1 : 0];
  return Float32Array.from(raw, (value, i) => (value - PREPROCESSING.metadataMean[i]) / PREPROCESSING.metadataScale[i]);
}

function dense(input, name, outputSize, relu = true) {
  const w = tensors()[`${name}/${name}/kernel`];
  const b = tensors()[`${name}/${name}/bias`];
  const out = new Float32Array(outputSize);
  for (let o = 0; o < outputSize; o++) {
    let sum = b[o];
    for (let i = 0; i < input.length; i++) sum += input[i] * w[i * outputSize + o];
    out[o] = relu ? Math.max(0, sum) : sum;
  }
  return out;
}

function conv(input, timesteps, channels, name, outputs, same = false) {
  const w = tensors()[`${name}/${name}/kernel`];
  const b = tensors()[`${name}/${name}/bias`];
  const length = same ? timesteps : timesteps - 2;
  const out = new Float32Array(length * outputs);
  for (let t = 0; t < length; t++) {
    for (let o = 0; o < outputs; o++) {
      let sum = b[o];
      for (let k = 0; k < 3; k++) {
        const sourceT = t + k - (same ? 1 : 0);
        if (sourceT < 0 || sourceT >= timesteps) continue;
        for (let c = 0; c < channels; c++) sum += input[sourceT * channels + c] * w[(k * channels + c) * outputs + o];
      }
      out[t * outputs + o] = Math.max(0, sum);
    }
  }
  return { values: out, length };
}

function maxPool(input, timesteps, channels) {
  const length = Math.floor(timesteps / 2);
  const out = new Float32Array(length * channels);
  for (let t = 0; t < length; t++) for (let c = 0; c < channels; c++) {
    out[t * channels + c] = Math.max(input[t * 2 * channels + c], input[(t * 2 + 1) * channels + c]);
  }
  return { values: out, length };
}

const sigmoid = x => 1 / (1 + Math.exp(-x));

function lstm(input, timesteps, channels, name, units, returnSequences) {
  const base = `${name}/${name}/lstm_cell/`;
  const w = tensors()[base + 'kernel'];
  const r = tensors()[base + 'recurrent_kernel'];
  const b = tensors()[base + 'bias'];
  const gatesSize = 4 * units;
  let hidden = new Float32Array(units);
  const cell = new Float32Array(units);
  const sequence = returnSequences ? new Float32Array(timesteps * units) : null;
  for (let t = 0; t < timesteps; t++) {
    const gates = new Float64Array(gatesSize);
    for (let g = 0; g < gatesSize; g++) gates[g] = b[g];
    for (let c = 0; c < channels; c++) {
      const value = input[t * channels + c];
      const offset = c * gatesSize;
      for (let g = 0; g < gatesSize; g++) gates[g] += value * w[offset + g];
    }
    for (let c = 0; c < units; c++) {
      const value = hidden[c];
      const offset = c * gatesSize;
      for (let g = 0; g < gatesSize; g++) gates[g] += value * r[offset + g];
    }
    const next = new Float32Array(units);
    for (let u = 0; u < units; u++) {
      // Keras gate order: input, forget, candidate, output.
      cell[u] = sigmoid(gates[units + u]) * cell[u] + sigmoid(gates[u]) * Math.tanh(gates[2 * units + u]);
      next[u] = sigmoid(gates[3 * units + u]) * Math.tanh(cell[u]);
    }
    hidden = next;
    if (sequence) sequence.set(hidden, t * units);
  }
  return sequence || hidden;
}

/**
 * Run the exact exported upstream behavior network.
 * samples: 100 chronological rows of [ax,ay,az,gx,gy,gz], in g and deg/s.
 * Metadata must be supplied via dogProfile or standardized metadataVector.
 * The explicit referenceMeanMetadata option is only for synthetic smoke tests.
 */
export function predictBehavior({ samples, sampleRateHz = 100, dogProfile, metadataVector, referenceMeanMetadata = false } = {}) {
  const start = performance.now();
  if (sampleRateHz !== 100) fail('This trained model requires 100 Hz input. Resample explicitly before inference.', 'SAMPLE_RATE_MISMATCH');
  if (!Array.isArray(samples) || samples.length !== 100) fail('samples must contain exactly 100 chronological six-axis rows.');
  const x = new Float32Array(600);
  for (let t = 0; t < 100; t++) {
    const row = finiteVector(samples[t], 6, `samples[${t}]`);
    for (let c = 0; c < 6; c++) x[t * 6 + c] = (row[c] - PREPROCESSING.sequenceMean[c]) / PREPROCESSING.sequenceScale[c];
  }
  const suppliedModes = Number(metadataVector !== undefined) + Number(dogProfile !== undefined) + Number(referenceMeanMetadata === true);
  if (suppliedModes > 1) fail('Choose exactly one metadata source.');
  let meta;
  let metadataMode;
  if (metadataVector !== undefined) {
    meta = finiteVector(metadataVector, 32, 'metadataVector');
    metadataMode = 'explicit_standardized_vector';
  } else if (dogProfile !== undefined) {
    meta = encodeDogMetadata(dogProfile);
    metadataMode = 'dog_profile';
  } else if (referenceMeanMetadata === true) {
    meta = new Float32Array(32);
    metadataMode = 'reference_mean_smoke_test_only';
  } else {
    fail('A dogProfile is required. Mean metadata must never be silently substituted.', 'DOG_PROFILE_REQUIRED');
  }
  let a = conv(x, 100, 6, 'conv1d', 64);
  a = maxPool(a.values, a.length, 64);
  a = conv(a.values, a.length, 64, 'conv1d_1', 128, true);
  a = maxPool(a.values, a.length, 128);
  const recurrent = lstm(a.values, a.length, 128, 'lstm', 128, true);
  const motion = lstm(recurrent, a.length, 128, 'lstm_1', 64, false);
  const metadata = dense(dense(meta, 'dense', 64), 'dense_1', 32);
  const joined = new Float32Array(96);
  joined.set(motion); joined.set(metadata, 64);
  const logits = dense(dense(joined, 'dense_2', 64), 'dense_3', 17, false);
  const max = Math.max(...logits);
  const exp = Array.from(logits, value => Math.exp(value - max));
  const sum = exp.reduce((a, b) => a + b, 0);
  const probabilities = exp.map((value, i) => ({ label: MODEL_INFO.labels[i], probability: value / sum }));
  const winner = probabilities.reduce((a, b) => a.probability >= b.probability ? a : b);
  return { modelId: MODEL_INFO.id, status: 'experimental', label: winner.label,
    confidence: winner.probability, probabilities, metadataMode,
    stepCount: null, windowSamples: 100, sampleRateHz: 100,
    processingMs: Math.round((performance.now() - start) * 100) / 100 };
}
