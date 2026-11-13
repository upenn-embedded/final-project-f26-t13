# Dog collar behavior model deployment notes

This package exports the actual trained CNN and LSTM weights from the public Dog Movement Recognition project into a dependency-free JavaScript runtime. It classifies behaviors; it does not count steps or estimate vital signs.

## Integration

Copy `model-runtime.mjs` and `model-data.mjs` together. They use only standard JavaScript typed arrays, `atob`, `Math`, and `performance.now`. No filesystem, native Node addon, TensorFlow library, or Python process is required at inference time.

```javascript
import { predictBehavior, MODEL_INFO } from './model-runtime.mjs';

const result = predictBehavior({
  samples, // Exactly 100 chronological rows: [ax, ay, az, gx, gy, gz].
  sampleRateHz: 100,
  dogProfile: {
    weightKg: 13,
    ageMonths: 20,
    breed: 'Crossbreed',
    gender: 1,
    neuteringStatus: 0,
  },
});
```

The numbers above are the first training metadata example, not defaults to apply to an unknown dog. The caller must configure the real profile. Gender coding is 1 for male and 2 for female. Neutering coding is 0 for not neutered and 1 for neutered, matching the source dataset's data description. `MODEL_INFO.metadataMapping.breeds` supplies the exact supported breed vocabulary. An unrecognized breed fails explicitly. The training data include only a limited range of dogs; broader age, weight, and breed support has not been established.

Inputs must use acceleration in g, angular velocity in degrees per second, and the training collar axis convention. Do not remove gravity unless matching preprocessing is established. Units, placement, orientation, sensor timing, and gaps need to be checked before interpreting any classification. Input resampling is the caller's responsibility; 50 Hz must not be falsely labeled 100 Hz.

An advanced caller may instead provide `metadataVector`, an already standardized vector of exactly 32 features in the documented order. Normal requests without either a profile or such a vector fail with `DOG_PROFILE_REQUIRED`. The explicit `referenceMeanMetadata: true` option substitutes standardized zeros only for labeled synthetic smoke tests; this does not describe a real dog.

The result contains a winning behavior label, softmax scores for all 17 labels, `status: experimental`, `metadataMode`, and `processingMs`. The `confidence` value is a model softmax score, not a calibrated probability of correctness. `stepCount` is always null. Do not add scores across windows and call them steps.

## Model and preprocessing provenance

Primary model source: <https://github.com/olayinkags/Dog-Movement-Recognition>

Downloaded source files: `dog_movement_model.h5`, `scaler_seq.pkl`, `scaler_meta.pkl`, `labelEncoder.pkl`, the training notebook, prediction notebook, and README. `model-info.json` records the weight checksum. The original H5 has 2,708,880 bytes and includes optimizer state. The exported inference-only parameters occupy 873,668 bytes and contain 218,417 float32 values.

The network has two Conv1D layers (64 and 128 channels), max pooling after each, LSTM layers with 128 and 64 units, a parallel 32-feature metadata branch, concatenation, dense layers, and a 17-class softmax. Inference ignores Dropout layers, starts both LSTM states at zero for each window, and uses Keras gate order input/forget/candidate/output.

The upstream metadata scaler is fitted to a NumPy array and therefore has no `feature_names_in_`. The release omits the original dog metadata spreadsheet and a categorical feature mapping. We reconstructed the mapping from this public copy of the original dataset's `DogInfo.csv`:

<https://raw.githubusercontent.com/CamiloSR/Dog-Behaviour-Analysis/main/data/DogInfo.csv>

The table has 26 breed names. Pandas' sorted dummy-column order, weight maximum 41 kg, and age maximum 116 months reproduce the visible normalized values and displayed metadata column ordering in the first five rows of the upstream training notebook. The resulting count is exactly the model's 32 metadata inputs. `MODEL_INFO.metadataMapping` records the full order and source checksum. This is a reconstructed mapping with corroborating notebook evidence, not an author-supplied mapping artifact.

Original dataset and credit: Vehkaoja et al., Movement Sensor Dataset for Dog Behavior Classification, <https://data.mendeley.com/datasets/vxhx934tbn/2>, CC BY 4.0. The dataset uses 100 Hz accelerometer and gyroscope measurements from collar and harness sensors. Model preprocessing selects the neck channels only.

The upstream code/model repository did not contain an explicit LICENSE file when inspected. Public availability is not a verified unrestricted reuse license. Retain source attribution and review permission before broader distribution. The new runtime implementation does not imply a license grant for the upstream weights.

## Verification and practical limits

`verify-model.mjs` checks the exported weight SHA-256, compares JavaScript against an independent NumPy forward pass on three deterministic synthetic windows, checks profile encoding equivalence, and exercises missing metadata, unknown breed, invalid window, and wrong sampling-rate rejection.

The maximum observed probability difference was 2.44e-7. Local warm inference was approximately 7 ms and the first call approximately 95 ms in bundled Node on the development machine. These are local measurements, not hosted performance guarantees. A Cloudflare Worker deployment must still be measured for actual CPU, startup, and memory limits.

TensorFlow is not installed in the local runtime; numerical parity against TensorFlow/Keras itself has not been established. No real collar trace, unseen dog, step-count accuracy, health interpretation, or field performance has been validated. The numerical tests establish export consistency, not model accuracy.

The upstream notebook randomly splits overlapping windows using `train_test_split`, rather than keeping dogs and recording sessions separate. Its reported scores should not be presented as verified generalization to new dogs.

## Reproducing the export

`export_model.py` reads the exact downloaded H5 and preprocessing artifacts, exports inference tensors, and builds the independent NumPy reference vectors. It requires local NumPy, h5py and joblib. It deliberately substitutes simple estimator record classes when inspecting saved sklearn data; no sklearn estimator code is needed at deployment.

`node verify-model.mjs` reruns the numerical and input-validation checks and writes `verification.json`.
