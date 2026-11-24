# Paw Pulse Cloud

Source snapshot: see [SNAPSHOT.md](SNAPSHOT.md). Device communication firmware is in [../firmware](../firmware).

ESE5190 Fall 2026 Team 13 smart dog collar dashboard, streaming IMU step counter, behavior timeline and device HTTP contract.

Site: [Paw Pulse](https://pawpulse.brynniiee102.com)

The dashboard is publicly readable. Only the owner may edit/publish the Site or use browser controls. Owner controls require ChatGPT sign-in. ESP32 uploads require `Authorization: Bearer <PAW_DEVICE_API_KEY>` with a separately provisioned runtime secret. Never commit this credential. Device id: `paw-collar-01`.

## Features

- Primary step dashboard and `/steps` recording lab: the team’s ICA detector, with a 10 Hz acceleration input adapter, hysteresis, and a minimum step interval. The device continues to send 50 Hz IMU data.
- Timed behavior log: merge adjacent observed classifications, show start/end/duration, keep data gaps and sources distinct. Currently the most recent 500 inference windows, not a full-day archive.
- IMU, heart rate, contact skin temperature, GPS fix, battery voltage and Wi-Fi RSSI; unavailable values remain null with validity flags.
- Overview health log: the latest 20 heart-rate/skin-temperature records, device alarm flags, capture/receipt time and source. Device-only by default; replay/simulation can be shown explicitly. The history view and telemetry CSV provide additional retained records.
- Overview GPS log: the latest 20 fix-status/coordinate records, timestamps and map links. Missing fixes retain null coordinates; device and test data stay labeled. GPS fields also appear in telemetry history and CSV export.
- One-second dashboard polling, stale-connection indication, recent history, CSV export and durable D1 storage.
- Device alarms and separately identified optional cloud demo thresholds, initially disabled.
- Queued start/stop/reset/test-buzzer/threshold commands, with expiry and explicit device acknowledgements.
- Browser-local demonstration data, never uploaded or used to execute physical commands.
- IMU activity classification from the live 50 Hz step stream. The owner can replay a four-second trace in `/model`.

The cloud runs [ICA step counting](docs/step-algorithm.md) and [IMU activity classification](docs/model.md). Dog-specific labels and step accuracy still require video-labeled validation.

## Architecture

```text
Sensors -> ATmega328PB -> UART -> ESP32 -> HTTPS -> Sites API + D1
                                  ^                  |
                                  |--- commands -----|
                                                     -> Dashboard
                                                     -> Activity classifier
                                                     -> ICA step counter
```

ATmega owns sensor timing, local application logic and alarms; a local counter can independently supply its display. ESP32 handles network transport. The cloud receives full raw batches for an independent count. The 100 ms buzzer deadline must not depend on cloud latency. Firmware is the student team's responsibility; none is generated here.

The step counter and activity classifier both use the 50 Hz six-axis stream.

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
| GET | `/api/v1/model` | Activity categories, input format and latest observation |
| POST | `/api/v1/inference` | Replay an IMU activity window |
| GET/POST | `/api/v1/steps` | Read step status / process a contiguous raw IMU batch |

For replay, send `source:"replay"`, `sampleRateHz:50` and 200 chronological rows of `[ax,ay,az,gx,gy,gz]` in g and degrees per second. See the [activity contract](docs/model.md).

## Development

Requires Node 22.13+ and pnpm 11.25.0. Vinext's `sites()` build integration is preserved. D1 binding is `DB`; versioned migrations are in `drizzle/`.

```text
pnpm install
pnpm dev
pnpm exec tsc --noEmit
node --experimental-strip-types --test tests/backend-contract.test.mjs
node --experimental-strip-types --test tests/steps.test.mjs tests/step-store.test.mjs tests/activity-runtime.test.mjs tests/activity-log.test.mjs
```

The optional host integration tool is `node scripts/simulate-device.mjs`. Configure `SITE_URL`, `PAW_DEVICE_API_KEY` and optionally `SIMULATOR_RECORDS` in the local environment. It sends clearly labeled simulated records and cannot acknowledge physical commands. It is not firmware.

## Verification boundaries

Cloud tests do not establish sensor accuracy, dog step accuracy, battery life or the local alarm deadline. Created-to-display latency requires a synchronized device timestamp or measured clock offset; server receipt time alone is insufficient.

Contact skin temperature is not core temperature; no medical diagnosis is provided.
