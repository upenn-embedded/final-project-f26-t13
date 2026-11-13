# Dog collar step counting

The primary counter is `paw-dsp-1`, an original, research-informed streaming DSP
prototype in `lib/steps/step-runtime.mjs`. It estimates steps from raw six-axis IMU
samples. It does not convert the separate behavior classifier's labels into steps
and does not require ChatGPT or any paid model API.

## What one step means

The intended quantity is alternating **forelimb footfalls**, following the canine
pedometer literature. It is neither all four paws added together nor a full stride
of one selected paw. The present implementation detects cyclic collar motion and
uses one accepted cycle as one estimated step. That mapping must be checked against
synchronized video for the actual dog and mounting position. Harmonics, different
gaits and collar movement can break the mapping.

## Processing

1. Estimate the gravity direction with a causal low-pass filter and project
   acceleration onto it, then subtract the gravity component. This reduces
   dependence on the sensor's fixed mounting orientation.
2. Smooth the dynamic signal with a sampling-rate-aware 5.5 Hz low-pass filter.
   Track a robust, adaptive amplitude threshold from recent signal quantiles.
3. Pair a positive excursion with a negative excursion. Require minimum excursion
   and peak-to-trough duration, and record the intervening downward crossing.
4. Check candidate intervals against a configurable experimental gait band
   (currently 0.8–4.5 Hz), interval regularity, and signal autocorrelation at that
   cadence. Autocorrelation only checks recurrence; it never creates extra steps.
5. Require eight rhythmic candidates before starting a bout. On confirmation,
   add those candidates retrospectively, then count accepted events individually.
   Rest or loss of rhythm ends the bout and requires confirmation again.
6. Reject intervals with very fast rotation, large impacts or an unreliable
   gravity estimate. Gyroscope RMS above 300 deg/s is the current conservative
   rejection setting. This does not identify every scratch or head shake.

These numbers are prototype parameters, not validated limits for every dog. Slow
or very short walks can be missed; leash pulling, turning, gait changes, loose
collars and rhythmic non-walking motion can cause errors. No veterinary accuracy
claim is made.

## Sampling and state

Start with **50 Hz** and send calibrated units: `ax,ay,az` in g and `gx,gy,gz` in
degrees/second. Integer rates from 25 to 200 Hz are accepted, including 104 Hz.
The filter coefficients depend on the declared rate; sending 50 Hz samples while
declaring 100 Hz is invalid. These limits express implementation support, not a
claim that every supported rate has equal real-world accuracy.

`processStepBatch(samples, sampleRateHz, state)` accepts a contiguous,
non-overlapping batch of up to ten seconds and returns a new JSON-serializable
state plus a summary. Filtering, candidates and counts carry across uploads; batch
boundaries do not reset the algorithm. State keeps only a short quality trace and
candidate list. The API must check request identity, sample offsets and duplicates
before processing. After missing samples or a rate change, start a fresh session;
do not stitch separated motion into a fictitious continuous walk.

`totalSteps`, `sampleCount` and `durationSeconds` are session totals. `addedSteps`
is the increment for this batch; it can jump by eight or more when a bout becomes
confirmed. Pending candidates are not counted yet. `cadenceSpm` is unavailable
outside an accepted bout. The quality fields describe the recent signal and are
not probabilities that the count is correct.

## Evidence and deliberate differences

[Ladha et al. (2018)](https://pmc.ncbi.nlm.nih.gov/articles/PMC5861607/)
describe a canine collar pedometer with orientation handling, falling crossings,
gait timing and candidate-window rejection. Their 13-dog, 100 Hz study reported
91% detection and PPV 0.98; those results belong to their algorithm and experiment.
The published 0.2 Hz step-signal low-pass description conflicts with its stated
step-frequency range. Its zero-phase processing is also not causal streaming.
This implementation therefore does **not** claim to reproduce that paper.

[Analog Devices AN-2554](https://www.analog.com/en/resources/app-notes/an-2554.html)
describes a 50 Hz human pedometer using filtering, dynamic amplitude checks and
consecutive-candidate confirmation. It informs the startup gate here; its human
performance does not establish accuracy on a dog collar. All code here is original.

## Verification and the next data collection

The automated synthetic tests check stationary noise, isolated impacts, short
bursts, periodic motion, high-frequency vibration, rapid rotation, mounting-axis
changes, rate changes, rest/restart, bounded state and serialization/batch
invariance. They verify software behavior, **not dog step accuracy**.

Record several dogs if possible, with synchronized 60 fps video and IMU data.
Include rest, walking at different speeds, short walks, turns, leash pulling,
trotting, scratching and shaking. Annotate left/right forelimb footfalls and
non-walking intervals. Tune on some recordings and report count error, missed
steps and false positives on separate recordings. Adjust parameters or use a
learned motion gate only when those held-out recordings show the need.
