import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import { predictBehavior, encodeDogMetadata, MODEL_INFO } from "../lib/model/model-runtime.mjs";
import { WEIGHTS_BASE64 } from "../lib/model/model-data.mjs";

const references = JSON.parse(fs.readFileSync(new URL("./fixtures/model-reference.json", import.meta.url), "utf8"));
assert.equal(crypto.createHash("sha256").update(Buffer.from(WEIGHTS_BASE64, "base64")).digest("hex"), MODEL_INFO.weightsSha256);
for (const reference of references) {
  const result = predictBehavior({ samples: reference.samples, metadataVector: reference.metadataVector });
  const error = Math.max(...result.probabilities.map((p, i) => Math.abs(p.probability - reference.probabilities[i])));
  assert.ok(error < 2e-5, `NumPy comparison error ${error}`);
  assert.equal(result.stepCount, null);
  assert.ok(Math.abs(result.probabilities.reduce((s, p) => s + p.probability, 0) - 1) < 1e-12);
  const profileResult = predictBehavior({ samples: reference.samples, dogProfile: { weightKg: 13, ageMonths: 20, breed: "Crossbreed", gender: 1, neuteringStatus: 0 } });
  assert.equal(profileResult.label, result.label);
  console.log(`PASS ${reference.case}: ${result.label}; maximum probability error ${error}`);
}
assert.throws(() => predictBehavior({ samples: references[0].samples }), /dogProfile/);
assert.throws(() => predictBehavior({ samples: references[0].samples, sampleRateHz: 50 }), /100 Hz/);
assert.throws(() => encodeDogMetadata({ weightKg: 13, ageMonths: 20, breed: "unknown", gender: 1, neuteringStatus: 0 }), /Unsupported breed/);
console.log("PASS model checksum, metadata, units/shape guards and independent numerical references");
