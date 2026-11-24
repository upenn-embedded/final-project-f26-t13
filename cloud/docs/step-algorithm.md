# ICA step counting

The cloud uses `paw-ica-1`, a port of the team’s [ESE5190 ICA StepDetector](https://github.com/upenn-embedded/ESE5190f26-ICA-ZL-YYF/blob/eee23d3/step_detector.py). The ICA prototype counted human steps. Mapping its collar detections to dog forelimb footfalls needs a synchronized video comparison.

## Input and counting

- The ESP32 still sends contiguous 50 Hz six-axis batches. The adapter selects every fifth sample and rounds acceleration in g to the original ICA resolution of four decimals. The phase carries across batches. Replay rates from 25 to 200 Hz use the nearest available sample on or after each nominal 10 Hz tick.
- The detector takes acceleration magnitude, estimates the gravity baseline with a one-second time constant, and smooths the difference with a 100 ms time constant.
- After one second of settling, an upward crossing at 0.12 g counts if at least 300 ms has elapsed since the previous count. The signal must fall to 0.03 g to rearm. These are the original ICA parameters.
- The gyroscope is reported for context. The detector uses acceleration only. `pendingCandidates` and `quality.periodicity` remain numeric fields for older dashboard clients and are zero for this algorithm. Cadence is derived from the latest recent interstep interval.

Saved DSP1, DSP2, and DSP3 sessions retain their cumulative steps and sample clocks when the ICA filters start. Duplicate uploads retain their original results. An ESP32 sampling gap starts a new session. Raw six-axis recordings for tuning can be collected locally from the ATmega serial stream.
