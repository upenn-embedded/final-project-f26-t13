# Paw Pulse Cloud

ESE5190 Fall 2026 Team 13 smart dog collar dashboard, streaming IMU step counter, behavior timeline and device HTTP contract.

Site: https://pawpulse.brynniiee102.com/

The dashboard is publicly readable. Only the owner may edit/publish the Site or use browser controls. Owner controls require the owner to sign in. ESP32 uploads require `Authorization: Bearer <PAW_DEVICE_API_KEY>` with a separately provisioned runtime secret. Never commit this credential. Device id: `paw-collar-01`.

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
                                                     -> Behavior model
                                                     -> Streaming step DSP
```

ATmega owns sensor timing, the LCD and local alarms. ESP32 uploads raw IMU batches and sensor summaries over HTTPS, then returns confirmed cloud today/week step totals over bidirectional UART for the LCD. The bridge also forwards test-buzzer and threshold commands and transports device acknowledgements. Local alarm handling remains independent of network latency.

The live ICA step counter and rule-based activity classifier use the same 50 Hz six-axis batches (200 samples / four seconds). The four activity labels are Resting, Light activity, Active and Step-like movement. Legacy 100 Hz inference requests are preview-only and do not populate the live timeline.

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

Hosting configuration is tracked in `.hosting/hosting.json`. Both Vite and the Sites build plugin read this source path. Running `pnpm build` copies it to `dist/.openai/hosting.json` for deployment; the generated `dist/` directory stays ignored by Git. After pulling on another computer, run the commands below from this `cloud/` directory.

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


## Complete saved GPS recordings

`/gps` loads the full selected ESP32 boot independently of the 120-record live dashboard window. It includes the full capture-time trajectory, start/end and capture-span summary, point inspection/playback, searchable paginated log and complete CSV/JSON downloads. The overview GPS card also reads the complete latest saved recording through the GPS API.

- `GET /api/v1/gps?boot=<boot_id>&source=device&limit=500` returns GPS-boot records and recording summaries. `source=all` explicitly includes replay/simulation. `cursor` paginates in normalized capture-time order (receipt fallback), using a fixed receipt-time snapshot and a stable ID tie-breaker. Maximum page size is 1,000; the client follows every page.
- `GET /api/v1/gps/export?boot=<boot_id>&source=device` streams the complete selected recording as CSV, with no 10,000-record cap.
- A boot which has reported a valid GPS fix is retained in `paw_telemetry`, including its original payloads and no-fix boundaries. Such recordings are excluded from ordinary rolling telemetry pruning; the 10,000-row retry window applies to non-GPS boots. Existing unique record identity and retry-conflict checks remain unchanged.
- Migration `0003_gps_recordings.sql` only adds indexes; it does not rewrite or delete existing data. No previously pruned data is reconstructed. GPS solid traces split at no-fix records, boot/source changes or capture gaps over 30 seconds. Dashed connectors bridge time/no-fix gaps within the same boot and source, without inventing samples or adding unobserved distance. Both overview and full GPS log render these connectors.
- Coordinates and original UTC timestamps remain unchanged. The GPS log displays New York time explicitly. Visual playback does not submit new telemetry or change a record's `source`.

Validation: `node --test tests/gps-history.test.mjs tests/backend-store.test.mjs` includes full pagination, timezone offsets, snapshot isolation, retention after ordinary pruning, preserved retry identity and CSV export above 10,000 records.


### Health line continuity and GPS display denoising

The combined health chart and Heart rate tab connect successive available BPM readings even when intervening telemetry has unavailable BPM or a long time gap. No missing BPM values are written or synthesized.

GPS display jitter reduction uses a centered three-point median independently within each continuous segment. Endpoints, no-fix boundaries, boot/source changes and long gaps are preserved. The full GPS page has a **Reduce GPS jitter** toggle (on by default); the overview also uses the denoised display. The point inspector, log table, saved payloads and CSV/JSON exports retain original coordinates. Gap connectors still link the displayed segment endpoints.
