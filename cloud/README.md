# Paw Pulse Cloud

Source snapshot: see [SNAPSHOT.md](SNAPSHOT.md). Device communication firmware is in [../firmware](../firmware).

ESE5190 Fall 2026 Team 13 smart dog collar dashboard, streaming IMU step counter, behavior timeline and device HTTP contract.

Site: https://paw-pulse-t13.appreciativecalf8.chatgpt.site

The dashboard is publicly readable. Only the owner may edit/publish the Site or use browser controls. Owner controls require ChatGPT sign-in. ESP32 uploads require `Authorization: Bearer <PAW_DEVICE_API_KEY>` with a separately provisioned runtime secret. Never commit this credential. Device id: `paw-collar-01`.

## Features

- Primary step dashboard and `/steps` recording lab: streaming DSP with adaptive amplitude, gait timing, periodicity checks, eight-candidate confirmation and rotation/impact rejection. Supports 25–200 Hz; start with 50 Hz.
- Timed behavior log: merge adjacent observed classifications, show start/end/duration, keep data gaps and sources distinct. Currently the most recent 500 inference windows, not a full-day archive.
- IMU, heart rate, contact skin temperature, GPS fix, battery voltage and Wi-Fi RSSI; unavailable values remain null with validity flags.
- Overview health log: the latest 20 heart-rate/skin-temperature records, device alarm flags, capture/receipt time and source. Device-only by default; replay/simulation can be shown explicitly. The history view and telemetry CSV provide additional retained records.
- Overview GPS log: the latest 20 fix-status/coordinate records, timestamps and map links. Missing fixes retain null coordinates; device and test data stay labeled. GPS fields also appear in telemetry history and CSV export.
- One-second dashboard polling, stale-connection indication, recent history, CSV export and durable D1 storage.
- Device alarms and separately identified optional cloud demo thresholds, initially disabled.
- Queued start/stop/reset/test-buzzer/threshold commands, with expiry and explicit device acknowledgements.
- Browser-local demonstration data, never uploaded or used to execute physical commands.
- Executable CNN+LSTM behavior classifier with exported weights and preprocessing; `/model` accepts an uploaded 100 Hz six-axis window or an explicit synthetic reference check.

The neural model classifies behavior. The separate `paw-dsp-1` counter estimates forelimb steps directly from raw IMU cycles; see [algorithm and validation](docs/step-algorithm.md). No real-collar/animal validation has been performed. The neural export was compared with an independent NumPy implementation, not TensorFlow. See [model provenance](docs/model.md).

## Architecture

```text
Sensors -> ATmega328PB -> UART -> ESP32 -> HTTPS -> Sites API + D1
                                  ^                  |
                                  |--- commands -----|
                                                     -> Dashboard
                                                     -> Behavior model
                                                     -> Streaming step DSP
```

ATmega owns sensor timing, local application logic and alarms; a local counter can independently supply its display. ESP32 handles network transport. Cloud DSP receives full raw batches for an independent count. The 100 ms buzzer deadline must not depend on cloud latency. Firmware is the student team's responsibility; none is generated here.

The proposal specifies 50 Hz acceleration. The released classifier requires 100 Hz six-axis input. Coordinate sampling or explicitly validate resampling; the API rejects a falsely relabeled 50 Hz window.

## Interfaces

Read the complete [ESP32 communication contract](docs/communication.md) for payloads, units, retries, idempotency, command acknowledgement and expiry.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/v1/telemetry` | Upload one sensor/status record and receive pending commands |
| GET | `/api/v1/dashboard` | Latest data, recent history, alerts, commands and model status |
| POST | `/api/v1/commands` | Queue a command from the signed-in dashboard |
| POST | `/api/v1/settings` | Save dashboard settings |
| POST | `/api/v1/alerts/{id}/ack` | Acknowledge an event; does not silence the physical buzzer |
| GET | `/api/v1/export` | Export retained telemetry as CSV |
| GET | `/api/v1/model` | Model metadata, supported breeds and latest inference |
| POST | `/api/v1/inference` | Run a 100x6 behavior window and store its result |
| GET/POST | `/api/v1/steps` | Read step status / process a contiguous raw IMU batch |

Model input: `device_id`, `source`, `sampleRateHz:100`, `samples` (100 chronological rows `[ax,ay,az,gx,gy,gz]` in g and degrees/second), and `dogProfile` with `weightKg`, `ageMonths`, exact supported `breed`, `gender` (1/2), `neuteringStatus` (0/1). GET model metadata supplies the vocabulary. Gravity is retained. Supply `recorded_at` as the window end time to build an acquisition-time behavior log; otherwise it is explicitly labeled server receipt time.

Only explicit simulation requests may use `referenceMeanMetadata:true` instead of a real dog profile. This is a numerical smoke test, not a valid real-dog prediction.

## Development

Requires Node 22.13+ and pnpm 11.25.0. Vinext's `sites()` build integration is preserved. D1 binding is `DB`; versioned migrations are in `drizzle/`.

```text
pnpm install
pnpm dev
pnpm exec tsc --noEmit
node tests/model.test.mjs
node --experimental-strip-types --test tests/backend-contract.test.mjs
node --experimental-strip-types --test tests/steps.test.mjs tests/step-store.test.mjs tests/activity-log.test.mjs
```

The optional host integration tool is `node scripts/simulate-device.mjs`. Configure `SITE_URL`, `PAW_DEVICE_API_KEY` and optionally `SIMULATOR_RECORDS` in the local environment. It sends clearly labeled simulated records and cannot acknowledge physical commands. It is not firmware.

## Verification boundaries

Cloud tests do not establish sensor accuracy, dog step accuracy, battery life or the local alarm deadline. Created-to-display latency requires a synchronized device timestamp or measured clock offset; server receipt time alone is insufficient.

The upstream model/code has no explicitly verified reuse license. Model weights execute server-side and inference requires authorization; retain source provenance and review permissions before redistributing the weights. Contact skin temperature is not core temperature; no medical diagnosis is provided.
