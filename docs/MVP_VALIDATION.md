# Paw Pulse MVP Validation Record

This milestone implements ATmega six-axis IMU acquisition, raw PPG signal acquisition, and ESP32 UART/Wi-Fi/HTTPS communication. This record captures the setup, measurements, and evidence for those functions. Result cells are completed from the recorded tests; implementation status alone does not establish a timing, accuracy, or reliability pass.

## 1. Test Setup

| Item | Recorded configuration |
| --- | --- |
| Test date and team members | |
| Firmware commit / build identifier | |
| MCU board and exact part | |
| MCU supply voltage and actual clock | |
| IMU board / device identity / I²C address | |
| IMU full-scale ranges and conversion factors | |
| IMU output data rates / acquisition scheduling | |
| Heart-rate sensor model / interface / address or ADC channel | |
| PPG channels, sample rate, LED current, FIFO/readout settings | |
| ESP32 board revision / Arduino core version | |
| UART instance, pins, baud and framing | |
| Level conversion and common-ground arrangement | |
| Power supply and measurement instruments | |
| Wi-Fi test conditions | |
| Data source and test subject / fixture | |
| Wiring photograph / schematic | |

Reference connections: ATmega328PB TWI0 uses PC4/SDA0 and PC5/SCL0. The ESP32 prototype is a Feather ESP32-S3; record the UART pins actually used rather than inferring them from the proposal's ESP32 V2 selection. Keep credentials out of screenshots, logs, and committed files.

### Planned Wiring

| Signal | Planned connection |
| --- | --- |
| MCU UART TX to ESP RX | `J201` pin 2, `PD1/TXD0` (USART0) → shifter `B1`; shifter `A1` → Feather pad `9` / `GPIO9` |
| UART shifter supply / enable | HV → ATmega-board `5V`; LV and OE → Feather `3V` |
| Common ground | ATmega, ESP32 and level-shifter GND connected |
| IMU Qwiic red / power | `J202` pin 4, `3V3` |
| IMU Qwiic black / ground | `J202` pin 6 or 7, `GND` |
| IMU Qwiic blue / SDA | Through bidirectional I²C level conversion to `J203` pin 5, `PC4/SDA0` |
| IMU Qwiic yellow / SCL | Through bidirectional I²C level conversion to `J203` pin 6, `PC5/SCL0` |

UART is configured for 38400 baud, 8N1, MCU-to-ESP only. Keep the MCU USART0 sample stream separate from any old USART0 `printf` debugging. The table records the wiring plan; wiring photographs and measured results remain to be entered above and below.

## 2. IMU Acquisition

The MCU reads all three acceleration axes and all three gyroscope axes. Record raw signed values and the configured conversions to g and degrees/second. The initial IMU acquisition target is 50 Hz; the proposal's acceleration interval requirement is 20 +/- 2 ms.

| Test | Method / criterion | Measured result | Outcome | Evidence |
| --- | --- | --- | --- | --- |
| Device identification | Read the device ID and configuration registers; match the actual part and address. | | | |
| Stationary data | Record six axes with the sensor at rest; inspect acceleration magnitude and gyro offset using the configured scale. | | | |
| Axis orientation | Tilt/rotate the board in each direction; check channel order and sign. | | | |
| Sample timing | Capture timestamps or a timing GPIO; compare acquisition intervals with 20 +/- 2 ms. | | | |
| Continuous capture | Record a continuous interval and count samples, I²C errors, missed slots and overflows. | | | |
| UART transfer | Compare source samples with decoded ESP32 samples, including negative values. | | | |

| Measurement | Value |
| --- | --- |
| Recording duration | |
| Number of valid six-axis samples | |
| Measured mean sample rate | |
| Minimum / mean / maximum acquisition interval | |
| Interval jitter and measurement basis | |
| I²C errors / missed samples / queue overflows | |
| Raw and converted data log | |

## 3. Heart-rate Sensor Signal Acquisition

The completed function is raw optical/PPG signal acquisition. Record the actual sensor, contact arrangement, selected optical channels, and acquisition timing. BPM estimation, reference agreement, and performance on a pet require separate evidence. Raw sample amplitude must not be reported as BPM.

| Test | Method / criterion | Measured result | Outcome | Evidence |
| --- | --- | --- | --- | --- |
| Sensor initialization | Confirm communication and read back the implemented configuration. | | | |
| Raw signal readout | Log the optical channels or analog signal actually acquired by the MCU. | | | |
| Contact comparison | Compare stable contact, removed contact, and motion; document signal behavior and clipping. | | | |
| Sample timing | Measure the actual PPG sample rate; SRS-02's target is nominal 100 Hz. | | | |
| Buffer/FIFO handling | Record overflow, missing samples, and readout behavior while the IMU also runs. | | | |
| Concurrent operation | Run PPG, IMU and UART together; inspect timing interference and bus errors. | | | |

| Measurement | Value |
| --- | --- |
| Recording duration and contact/test conditions | |
| PPG sample count and measured rate | |
| Signal range / clipping / saturation observations | |
| Readout errors / lost samples / FIFO overflows | |
| Raw waveform log / plot | |
| BPM method and reference, if evaluated separately | |
| BPM accuracy and update interval, if evaluated | |

## 4. ESP32 Communication

The implemented path is MCU UART to Feather ESP32-S3 to the original Paw Pulse HTTPS API. The current bench configuration uploads 200 original 50 Hz samples per four-second batch, followed by telemetry and one simulation behavior window resampled onto a 100 Hz grid. The original one-second reporting requirement remains open. The supplied screenshot reports one upload sequence of 980 ms; this is not a creation-to-display latency measurement.

| Test | Method / criterion | Measured result | Outcome | Evidence |
| --- | --- | --- | --- | --- |
| UART reception | Compare MCU and ESP32 logs; record framing/checksum errors and missing sequence numbers. | | | |
| Wi-Fi / HTTPS | Connect to the test network, validate TLS, and read `/api/v1/health`. | | | |
| Authenticated telemetry | Record a redacted request to `/api/v1/telemetry`, HTTP status, and JSON acceptance. | Serial monitor shows status=200 confirmed=1. Full request body is not included in the screenshot. | Acceptance demonstrated in the supplied capture. | [Serial monitor](../validation/sprint-1/esp32-https-behavior.png) |
| IMU batch upload | Send the actual six-axis recording to `/api/v1/steps`; inspect rate, units, session and sequence. | Steps upload shows status=200 confirmed=1 and total=68. | Acceptance demonstrated; reference count accuracy is unverified. | [Serial monitor](../validation/sprint-1/esp32-https-behavior.png) |
| Dashboard display | Compare the serial count with the displayed session result. | Serial and dashboard both show 68 estimated steps; dashboard shows connected status and 50 Hz input. | Display path demonstrated; sample-to-display latency unmeasured. | [Dashboard](../validation/sprint-1/dashboard.png) |
| Upload interval | Measure intervals across multiple accepted records. | | | |
| End-to-end latency | Correlate sample/record creation and dashboard display with a documented common timing basis; target within 3 s. | | | |
| Identical retry | Resend the original body with the same identity; confirm duplicate handling without another record/count. | | | |
| Disconnect / reconnect | Interrupt Wi-Fi and record recovery, dropped samples, buffer state and session behavior. | | | |
| Invalid / absent sensor | Verify that missing data remain invalid/null; raw PPG is not inserted as BPM. | | | |

| Measurement | Value |
| --- | --- |
| Test duration and attempted / accepted uploads | |
| Telemetry minimum / mean / maximum upload interval | |
| Step-batch minimum / mean / maximum upload interval | |
| Creation-to-display latency and clock synchronization method | |
| Network errors / HTTP failures / duplicate responses | |
| UART checksum/framing errors / missed sequences | |
| Queue depth / overflow count / dropped sample count | In the supplied capture: queued=49 after upload_ms=980; crc_bad=0, queue_drop=0. Snapshot only. |
| Disconnect duration / recovery time | |
| Redacted request / response log | |
| Dashboard screenshot or video | [Dashboard](../validation/sprint-1/dashboard.png), [behavior simulation timeline](../validation/sprint-1/behavior-timeline-simulation.png). |

If acquisition time is not synchronized to wall-clock time, server receive time alone cannot establish creation-to-display latency. If a gap opens a new cloud step session, document the counter reset; do not report it as uninterrupted cumulative counting. Pending cloud commands and actual MCU command execution/acknowledgements are separate integration tests.

## 5. Requirement Coverage

| Requirement | Coverage from this milestone | Validation outcome | Evidence |
| --- | --- | --- | --- |
| SRS-01 | Acceleration acquisition is implemented. Sampling interval, step accuracy and one-second step updates need their own measurements. | | |
| SRS-02 | Raw PPG acquisition is implemented. PPG timing, valid BPM updates and contact-temperature timing are separate checks. | | |
| SRS-05 | UART and HTTPS uplink are implemented. Upload interval and creation-to-display latency require measurement. | | |
| HRS-01 | Sensor/MCU/UART communication is integrated for the MVP. LCD SPI and all remaining final peripherals require their own checks. | | |
| HRS-05 | Six-axis acquisition supports the acceleration data path. Resolution, rate and step-error targets need recorded validation. | | |

SRS-03, SRS-04, SRS-06 and HRS-02 through HRS-04 remain part of final-system validation. This milestone's three completed functions do not establish completion of those requirements.

## 6. Evidence Index and Follow-up

| Evidence item | Path or URL | Captured by / date |
| --- | --- | --- |
| Wiring and powered prototype | | |
| IMU configuration and raw log | | |
| Acquisition timing capture | | |
| PPG raw waveform / log | | |
| MCU-to-ESP32 serial trace | | |
| Redacted HTTPS requests and responses | | |
| Dashboard capture | [Dashboard](../validation/sprint-1/dashboard.png) | User-supplied, November 13, 2026 |
| Retry and reconnect test | | |
| MVP demonstration video | | |

**Observed limitations:**

**Issues and corrective actions:**

**Next integration tasks:**

Return to the [project README](../README.md).
