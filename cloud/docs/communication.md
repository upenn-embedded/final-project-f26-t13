# Paw Pulse device communication

This is the application contract for the Team 13 collar and Paw Pulse cloud dashboard. The dashboard is publicly readable; device writes and owner controls require separate authorization. This documents the messages for the team to implement; it is not generated ATmega or ESP32 firmware.

## Architecture

The ATmega328PB owns sensor acquisition, local display, local step-count logic, alarm decisions and buzzer control. ESP32 is a Wi-Fi/TLS transport module: it forwards MCU data to the Site, returns cloud commands to the MCU and transports acknowledgements. Cloud step DSP, behavior inference and the dashboard run outside the MCU. Do not move the 100 ms local alarm requirement into an Internet round trip.

The three main sensor groups are IMU, heart rate and contact temperature. GPS is a separate optional location field already present in the proposal. Battery voltage, RSSI and per-sensor validity make missing modules and broken connections visible.

Use HTTPS request/response for the first version. The MCU/ESP32 publishes one summary every second. The JSON response carries pending downlink commands, so a separate inbound connection or MQTT broker is not required. Remote command latency includes the one-second poll interval plus network and processing time. It is not a 100 ms control path.

## Site access

Base origin after publication: `https://paw-pulse-t13.appreciativecalf8.chatgpt.site`.

Anyone can read the public dashboard, history and exported records. Only the owner may edit/publish the Site, change settings, issue commands, acknowledge alerts or run browser inference. A device or host integration needs the separately provisioned application API key. Send that credential only to this Site using this header:

```text
Authorization: Bearer <PAW_DEVICE_API_KEY>
Content-Type: application/json
```

The application validates this key before accepting telemetry or an inference request. The former private-Site `OAI-Sites-Authorization` header is not an application device key and does not authorize writes. Never place credentials in tracked source, UI bundles, screenshots or sample payloads. The hosted key is stored as a Sites runtime secret.

Owner actions require the configured owner's signed-in ChatGPT identity and a same-origin request. Merely signing in as another person does not grant control. Telemetry rejects a cross-origin browser `Origin` header. Non-browser HTTPS device requests can omit `Origin`. `GET /api/v1/access` exposes only `canManage`, `signedIn` and an owner sign-in path; it exposes no account identity or credential.

## Summary upload

`POST /api/v1/telemetry`

Limit: 16 KiB JSON body. The only configured device ID is `paw-collar-01`. The schema is strict: unknown fields, non-finite numbers, contradictory validity flags and unsupported versions are rejected with HTTP 400. No made-up default sensor readings are inserted.

```json
{
  "schema_version": 1,
  "device_id": "paw-collar-01",
  "boot_id": "b55d2e05",
  "seq": 0,
  "uptime_ms": 1000,
  "recorded_at": null,
  "source": "device",
  "sensors": {
    "imu": {
      "valid": true,
      "sample_rate_hz": 50,
      "accel_g": [0.01, -0.02, 1.0],
      "gyro_dps": [0.0, 0.0, 0.0]
    },
    "heart_rate": { "valid": false, "bpm": null },
    "temperature": { "valid": false, "celsius": null },
    "gps": { "valid": false, "latitude": null, "longitude": null }
  },
  "step_count": null,
  "alarms": {
    "temperature_high": false,
    "heart_rate_low": false,
    "heart_rate_high": false
  },
  "battery_mv": null,
  "rssi_dbm": -54,
  "command_acks": []
}
```

Units are g for acceleration, degrees/second for gyroscope, Celsius, BPM, battery millivolts, RSSI dBm, milliseconds for uptime and decimal degrees for GPS. Raw IMU register values must be converted using the configured full-scale setting. An invalid reading is `null`, not zero or an old reading. IMU validity requires a three-axis acceleration vector and a positive sample rate; gyroscope can be null when it is not acquired. GPS is either a valid latitude/longitude pair or two nulls.

`boot_id` identifies one MCU acquisition boot. Keep it unchanged across Wi-Fi reconnects and upload retries. Increment `seq` once per new summary record. Generate a fresh boot ID after MCU reboot. `recorded_at` is a UTC ISO-8601 timestamp if a synchronized clock is available, otherwise null. The server always adds `received_at`. A null creation timestamp means receive-to-display timing can be measured, but does not prove the SRS creation-to-display latency target.

Retry an unconfirmed upload using exactly the same body, boot ID and sequence number. Duplicate requests return the original record ID and `duplicate: true`; they do not create another history entry, heartbeat or alarm. Reusing the same identity with changed content returns HTTP 409. Older sequence numbers and late packets from an already-known older boot cannot replace the current reading. A newly observed boot becomes the new epoch: do not drain an unseen old boot's backlog after starting a new boot. Live `source: device` records take display priority over replay or simulation records.

`source` must be `device`, `replay` or `simulation`. Replay/simulation records are explicitly labelled and cannot receive or acknowledge actual hardware commands. Browser demo mode uses local synthetic data without writing telemetry to the cloud.

Response example:

```json
{
  "accepted": true,
  "duplicate": false,
  "record_id": "server-generated-id",
  "server_time": "2026-11-13T18:00:00.000Z",
  "next_upload_ms": 1000,
  "commands": [
    {
      "id": "stable-command-id",
      "device_id": "paw-collar-01",
      "type": "test_buzzer",
      "payload": {},
      "status": "pending",
      "created_at": "2026-11-13T18:00:00.000Z",
      "expires_at": "2026-11-13T18:01:00.000Z",
      "acked_at": null,
      "message": null
    }
  ]
}
```

Keep TLS certificate verification enabled. Use bounded request timeouts, one outstanding upload at a time and exponential retry backoff with jitter on connectivity errors, HTTP 429 or HTTP 5xx. Preserve the record identity during retries. Do not rapidly retry HTTP 400 or 409 unchanged. Keep sensor acquisition and local alarm handling independent of a stalled network path. Use a bounded transport buffer and record any dropped sample counts in development logs.

## Downlink commands and acknowledgements

Owner UI: `POST /api/v1/commands` with `{ "type": "start_session", "payload": {} }`.

Allowed commands: `start_session`, `stop_session`, `reset_steps`, `test_buzzer`, `set_thresholds`. The first four have an empty payload. A threshold payload can include `thresholdsEnabled`, `temperatureHighC`, `heartRateLowBpm` and `heartRateHighBpm`; low must be below high. Commands expire after 60 seconds and are returned on subsequent device uploads until acknowledged or expired. At most 16 unexpired commands can be pending.

The MCU must deduplicate command IDs, reject expired or unsupported commands, apply each accepted command only once and send its result back through ESP32. Include acknowledgements in a later summary:

```json
{
  "command_acks": [
    { "id": "stable-command-id", "status": "applied" },
    { "id": "another-command-id", "status": "rejected", "message": "Buzzer not fitted" }
  ]
}
```

The server retains pending status until an explicit acknowledgement arrives. Queuing a start command does not itself mean the physical collar is recording; acknowledging an alert on the website does not silence the local buzzer. A delayed acknowledgement can resolve an expired command because it records what the device actually reports having done. The device remains responsible for enforcing expiry before execution.

## Dashboard endpoints

| Endpoint | Purpose |
| --- | --- |
| `GET /api/v1/dashboard` | Latest data, up to 120 recent summaries, up to 100 alerts, up to 50 commands and settings |
| `GET /api/v1/settings` | Current dashboard configuration |
| `POST /api/v1/settings` | Replace the complete settings object; `PATCH` is currently an alias with the same complete-body requirement |
| `POST /api/v1/alerts/{id}/ack` | Acknowledge a displayed alert; no hardware action |
| `GET /api/v1/export` | CSV export of the retained summary records |
| `POST /api/v1/inference` | Separate model-window endpoint added by the model integration; refer to its model contract |

Default configuration is `{ "deviceName": "Collar 01", "petName": "Your dog", "thresholdsEnabled": false, "temperatureHighC": 40, "heartRateLowBpm": 60, "heartRateHighBpm": 180 }`. Numeric thresholds are demonstration settings, not validated veterinary limits. Saving cloud settings does not automatically change MCU settings; a `set_thresholds` command and acknowledgement are required for device configuration. Explicit local alarm flags are displayed even when optional cloud threshold evaluation is disabled. Alerts preserve both their origin (`device` or `cloud`) and telemetry source (`device`, `replay` or `simulation`). Repeated active flags do not create one alarm per second; a new event is created after the condition clears and rises again.

D1 retains the latest 10,000 summary records, 1,000 alert events, approximately 1,000 resolved commands and 1,000 inference results. At a continuous 1 Hz upload rate, 10,000 summaries cover about 2 hours 47 minutes. This is prototype retention, not long-term archival. Command responses are bounded; old pending commands are expired during uploads. Export important Sprint validation recordings before they leave retention.

## MCU-to-ESP32 transport planning

Agree a UART configuration before implementing firmware; 115200 baud, 8 data bits, no parity and 1 stop bit is a practical initial setting to verify on the actual boards. Confirm common ground and voltage-level compatibility. The team should define framing, maximum frame size, checksum, timeout and acknowledgement behavior in its own firmware implementation. Summary messages are one per second; raw model samples need a separate stream. Avoid building a full 100-sample JSON body in the ATmega328PB's limited SRAM: stream sample frames and use ESP32's network transport buffering. Sensor interpretation and alarm decisions stay on the MCU or cloud; ESP32 only handles transport.

The proposal currently requires acceleration at 50 Hz, while the candidate CNN/LSTM uses a 100-sample six-axis window intended to cover roughly one second at 100 Hz. A 50 Hz, 100-sample window lasts two seconds and must not be relabelled as a 100 Hz one-second window. Agree the required gyroscope acquisition and sample rate, or explicitly resample and validate model behavior. The one-second summary vector is for display and cannot reconstruct a full inference window.

The deployed behavior model outputs behavior probabilities. The separate step endpoint below processes raw samples; a one-second summary vector cannot be used in its place. Summary `step_count` may remain null when the local MCU counter is not connected. Model integration must preserve unit conversions, channel order, scalers and dog metadata encoding, and display source and verification status.

## Streaming cloud step count

`POST /api/v1/steps` uses the device API key or the signed-in owner's same-origin session. Send these fields:

| Field | Meaning |
| --- | --- |
| `device_id` | `paw-collar-01` |
| `session_id` | New unique 1–80 character letters/digits/underscore/hyphen ID at recording start or after missing samples |
| `seq` | Starts at 0, increases by exactly 1; retry the same sequence with the original body |
| `start_time_ms` | Sampling-clock time of the first sample, e.g. MCU uptime; not request arrival time |
| `sampleRateHz` | Integer 25–200; 50 is the recommended initial configuration |
| `source` | `device`, `replay`, or `simulation`; keep fixed within a session |
| `samples` | Chronological rows `[ax,ay,az,gx,gy,gz]`, acceleration in g and angular velocity in degrees/second |

Each request contains 0.5–10 seconds, at most 2,000 rows and 192 KiB JSON. Start with one second of 50 Hz samples per batch. Keep raw sensor acquisition at a fixed rate even when Wi-Fi stalls. Stream samples over UART into a bounded ESP32 transport buffer; do not build a large JSON document in ATmega SRAM.

The next start time must equal `previous start_time_ms + previous row count * 1000 / sampleRateHz`. Rate and source cannot change in a session. Missing data, reordering and conflicting retries return 409 rather than inventing samples. A new session resets the session count and gait confirmation. The dashboard lifetime total sums all saved device session counts. Exact retries return the original result with `duplicate:true` and do not count twice. Recent batch identities are retained up to 20,000; older retries are rejected by the session sequence check.

Responses include `totalSteps`, `addedSteps`, `cadenceSpm`, `status`, `pendingCandidates`, `quality`, `reasons`, sampling offsets and source. Eight rhythmic candidates must pass checks before a bout is confirmed, so the first increment is delayed and may add several steps together. Quality fields describe signal properties, not an accuracy percentage. The intended step definition is alternating forelimb footfalls; the mapping from collar cycles requires video validation. See [algorithm design](step-algorithm.md).

`GET /api/v1/steps` reads the current result; `/api/v1/dashboard` includes it as `stepCounter`. A device result takes priority over replay/simulation. The homepage shows `lifetimeSteps` across all saved device sessions and the latest batch increment when live; `/steps` displays explicitly labeled recording analyses. Existing `reset_steps` commands target the device counter. Reset cloud DSP by starting a new raw-data session; do not assume the command changes a cloud session automatically.

## Behavior timeline

`POST /api/v1/inference` accepts optional `recorded_at`, an ISO-8601 timestamp with timezone marking the **end** of its 100-sample, 100 Hz window. The server stores `windowStartAt`, `windowEndAt` and `timingBasis`. With a timestamp the basis is `device_recorded`; without it the basis is `server_received`, explicitly not verified acquisition time. Synchronize the ESP32 clock before using wall-clock behavior logs.

The dashboard merges adjacent same-label, same-source, same-time-basis windows. Unknown gaps are excluded; overlapping/retried windows do not double their duration. Both start/end and observed duration are shown. The current log covers up to 500 recent inference windows (about 8 minutes 20 seconds at continuous 1 Hz), with per-source behavior totals. Older results without time windows do not create durations. This is a recent observation log, not continuous all-day tracking. The 50 Hz step counter and 100 Hz behavior model have separate input contracts; do not relabel 50 Hz samples to make a behavior window.

## Step totals and timed device log

The dashboard's main counter is **this week's steps**, Monday–Sunday in `America/New_York`. Day/week buckets use server receipt time, not a claimed UTC acquisition timestamp. The visible step log groups positive device increments into dated hourly totals; it does not show per-batch diagnostics or zero-step rows. Replay and simulation never contribute to these device totals.

New ESP32 firmware sends `boot_id: "esp-<startup-random-id>"` in each `/api/v1/steps` request. Keep it unchanged across Wi-Fi reconnects and sampling-session gaps; generate a new identifier only on ESP32 restart. The existing `session_id` still changes after sampling gaps and protects DSP continuity. `boot_id` is optional for backward compatibility; recognized old session IDs can supply the ESP32 identifier. Unknown legacy boot identities remain null.

Successful step POST responses retain `totalSteps` as the **current DSP session total** and also return:

| Field | Meaning |
| --- | --- |
| `sessionSteps` | Explicit alias for the legacy `totalSteps` field |
| `lifetimeSteps` | Saved total across all real device sessions |
| `todaySteps` | Real device steps received on the current New York calendar day |
| `weekSteps` | Real device steps received in the current Monday-based New York week |
| `bootSteps` | Saved steps for the request's ESP32 startup; null if identity is unknown |
| `boot_id` | Identifier used for that startup total |
| `dayKey`, `weekStart`, `timeZone`, `asOf` | Counter date boundaries and response timestamp |

An unchanged retry does not add another ledger entry. Its original DSP result is returned with current aggregate totals. Period boundaries honor daylight saving time rather than assuming every day has 24 hours.

The durable `paw_step_ledger` is separate from the capped request-retry table. On first use after migration, retained historical batches are imported once using their original receipt timestamps. Older session totals whose batch timestamps were already pruned stay in `lifetimeSteps` and appear as `untimedSteps`; they are not assigned invented dates. GET `/api/v1/steps` and the dashboard include the latest 100 timed real-device updates under `history`, plus the latest 100 positive hourly aggregates under `hourlyHistory`.

The ESP32 sketch reads and retains all four aggregate fields and logs `lifetime`, `today`, `week`, and `esp_boot` separately. Reflash the updated sketch to enable this behavior. Its current UART remains receive-only; this change does not implement sending totals back to the ATmega LCD.