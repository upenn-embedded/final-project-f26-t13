---
title: Final project report
description: "Paw Pulse: final architecture, measured results, software and hardware validation, and project reflection."
---

<div id="top"></div>
<p class="report-label">ESE 5190 · Final report</p>

# From sensing to a connected collar

<p class="report-deck">Motion, contact temperature, heart rate and location — with local feedback and a two-way cloud connection.</p>

**Yifan Ye · Zheng Li · Junhao Li**<br>
Final demonstration: December 4, 2026

<div class="summary-metrics" aria-label="Reported prototype results">
  <div><strong>50 Hz</strong><span>Motion stream</span></div>
  <div><strong>4 s</strong><span>Telemetry batch interval</span></div>
  <div><strong>&gt; 2 h</strong><span>Reported battery runtime</span></div>
  <div><strong>9.1%</strong><span>Step error · one human walk</span></div>
</div>

<div class="report-note"><p>This draft summarizes the latest project README and includes images from its development record. The demonstration video is included below; timing evidence and additional product photographs are still to be added. Measured results, reported observations and open validation work are identified separately.</p></div>

## Overview
{: #overview}

Paw Pulse is a battery-powered collar prototype that combines motion, heart rate, contact temperature, and outdoor location with a local display and a web dashboard. An ATmega328PB acquires sensor readings, refreshes an ST7789 LCD, and generates local buzzer alarms. A Feather ESP32-S3 transports readings to the cloud and returns cloud step totals and dashboard commands to the ATmega. The assembled system was demonstrated on December 4, 2026.

The recorded results include a 50 Hz motion stream, four-second telemetry batches, over two hours of battery operation without resets, and a one-minute walking trial with 48 estimated steps against 44 manually counted steps. Temperature-reference accuracy, stationary GPS accuracy, timing bounds under load, and on-animal accuracy require further measurements. Heart-rate results demonstrate optical measurement and communication during human finger contact.

## Demonstration
{: #demonstration}

Watch the final demonstration below, or [open the video directly]({{ "/assets/media/final-demonstration.mp4" | relative_url }}).

{% include media.html id="demo-video" %}

### Motivation and goals

Owners benefit from seeing changes in activity, contact temperature, heart rate, and location together. Paw Pulse explores that combined view using a small controller, accessible sensor boards, and a phone-accessible dashboard. The engineering goals were concurrent sensor acquisition, local feedback, wireless reporting, and a complete return path from the cloud to the collar.

The final prototype combines timer scheduling, interrupts, I²C sensor interfaces, an SPI display, bidirectional UART, Wi-Fi, cloud signal processing, and mechanical packaging. The LCD and web dashboard present readings, while the buzzer provides a nearby alert. Experimental alarm thresholds can be changed from the website.

## Final product
{: #final-product}

| Part | Final implementation | Interface and role |
| --- | --- | --- |
| Main controller | ATmega328PB Xplained Mini | Bare-metal C acquisition, scheduling, display, and local alarms. |
| Motion | LSM6DSO six-axis IMU | I²C acceleration and angular velocity sampled by the controller at 50 Hz. |
| Temperature | TMP117 | I²C contact-temperature reading approximately once per second. |
| Heart rate | DFRobot SEN0344 | I²C readout of the module's processed BPM. |
| Location | PA1010D | UART connection directly to the ESP32-S3 for outdoor position and fix status. |
| Wireless controller | Feather ESP32-S3 | UART connection to the ATmega, plus Wi-Fi and HTTPS to the cloud. |
| Display | 2.0-inch, 320 × 240 ST7789 TFT | SPI connection to the ATmega and one status page. |
| Audible output | Buzzer | ATmega Timer2 generates a 2.5 kHz tone. |
| Power | Final documented 4.5 V battery pack and 5 V boost stage | The ATmega board supplies the 3.3 V rail through its onboard regulator. |
| Housing | Printed, layered enclosure | Houses the boards, battery, breadboard, sensors, and wiring. |

The FreeCAD enclosure design developed during Sprint 2 measured 6 × 8 × 4 cm and used three layers to accommodate the development boards and battery. The final demonstration used an assembled enclosure. Its exploded drawing retains some labels from earlier component revisions, so the table above follows the final implementation described in the README.

The proposal specified three 1.2 V NiMH cells and a nominal 3.6 V pack. The final implementation section describes a 4.5 V pack boosted to 5 V. The report follows that final description, while cell chemistry and the final battery bill of materials need reconciliation in the hardware record.

{% include media.html id="exterior" %}

{% include media.html id="interior" %}

## System design
{: #system-design}

The ATmega reads the IMU, TMP117, and SEN0344 over I²C. It sends motion and status readings through the UART link to the ESP32-S3, which validates frames, converts motion units, and uploads data over authenticated HTTPS. The PA1010D supplies GPS reports directly to the ESP32 through its own UART connection.

The cloud accepts device telemetry, processes motion batches, and stores readings and results in Cloudflare D1. The web dashboard polls for the latest sensor status, step totals, activity observations, and GPS history. The ESP32 also returns the cloud's step totals and dashboard commands over UART, allowing the collar LCD to show the same daily and weekly totals and the controller to apply remote alarm settings.

| Path | Purpose |
| --- | --- |
| Sensors → ATmega → ESP32 | Motion, BPM, temperature, and device status. |
| PA1010D → ESP32 → cloud | GPS fixes and track history. |
| ESP32 → `POST /api/v1/telemetry` | Store readings and device status. |
| ESP32 → `POST /api/v1/steps` | Submit continuous motion batches for step processing. |
| ESP32 → `POST /api/v1/inference` | Submit a four-second motion window for an activity observation. |
| Website → `GET /api/v1/dashboard` | Retrieve current readings, step results, and activity history. |
| Cloud → ESP32 → ATmega | Return step totals and dashboard commands. |

{% include media.html id="system-diagram" %}

### Firmware and cloud architecture

#### Acquisition and local feedback

Timer1 defines 20 ms IMU acquisition slots, corresponding to 50 Hz. The TMP117 and heart-rate module are read approximately once per second. The README reports TMP117 intervals of 1.00–1.02 s. The timer schedules acquisition; sensor transfers run in the main loop. This schedule supports slower health measurements alongside the motion stream.

The ATmega constructs updated status once per second and services the LCD every 250 ms. The page shows daily and weekly steps, contact temperature, heart-rate validity and BPM, GPS state, and link state. The renderer redraws changed characters to limit display work. `RX STEPS OK` indicates that fresh cloud totals have returned to the collar.

The local alarm evaluates enabled thresholds in the main loop. The documented defaults are temperature ≥ 40 °C, heart rate ≤ 60 BPM, or heart rate ≥ 180 BPM. Timer2 produces a 2.5 kHz beep for 180 ms every second during an alarm. Dashboard controls can change the limits or trigger the buzzer test. These limits were demonstration settings and require appropriate validation before use with animals.

The repository identifies separate modules for I²C, TMP117, heart-rate monitoring, LCD and buzzer control, and the ESP32 link. That separation lets acquisition, local feedback, and transport be reviewed independently. The final system uses register-level C on the ATmega and an Arduino-ESP32 application for networking.

#### Step counting, activity, and storage

The cloud step detector, `paw-ica-1`, adapts the course ICA detector. It selects 10 Hz acceleration from the 50 Hz device stream and counts threshold crossings using hysteresis and minimum spacing. The website stores cumulative totals across device sessions and presents daily and weekly histories.

The final activity classifier, `paw-activity-1`, uses dynamic acceleration, gyroscope RMS, and step cadence to assign four coarse motion labels to each four-second batch. The earlier Sprint 1 images showed CNN+LSTM simulation labels. The final description identifies the rule-based classifier as the implementation used for the integrated prototype. Labeled animal recordings are still needed to evaluate those activity labels.

Four-second batches reduce communication overhead and align step and activity updates with the final SRS. The dashboard polls every second. The proposal abstract originally described one-second uploads, while the final SRS-05 specifies four seconds. Validation below uses the final four-second requirement and identifies latency claims that still depend on direct measurement.

### How to read the results

The following tables separate reported observations from timing conclusions based on scheduling or code review. The README marks all six SRS items as met. The report retains the demonstrated results and identifies the measurements still needed to establish every numerical bound.

## Software validation
{: #software-validation}

| ID | Final target | Method and reported result | Verification status |
| --- | --- | --- | --- |
| SRS-01 | Three-axis acceleration every 20 ± 2 ms, with step-count updates every 4 s. | Timer1 defines 20 ms slots. The cloud receives a 50 Hz stream and step totals update with four-second uploads. | Function and nominal rate demonstrated. A complete interval and dropped-sample capture is needed to establish the ±2 ms bound under load. |
| SRS-02 | Digital PPG nominally 50 Hz, new heart rate at least every 4 s during valid contact, and temperature every 1.0 ± 0.1 s. | The module performs optical sampling internally. ATmega BPM reads occur every 1 s. Of 234 valid-reading intervals, 147 were exactly 4 s. During continuous-contact runs up to 29 s, every upload carried a new BPM. There were 291 valid values from 62 to 166 BPM. Reported TMP117 intervals were 1.00–1.02 s, and all 4,862 telemetry records contained temperature. | BPM and temperature reporting demonstrated. The nominal 50 Hz internal PPG rate and physiological accuracy require separate evidence. |
| SRS-03 | Update position and fix status within 1 s of receiving a complete GPS report. | An outdoor walk produced a valid fix, a recorded track, and the latest position on the GPS page. | Function demonstrated. Report-reception and update timestamps are needed to establish the 1 s bound. |
| SRS-04 | Refresh displayed readings within 1 s. | Schedule review gives one-second status generation and 250 ms LCD service. Readings and returned step totals appeared on the LCD. | Display operation demonstrated and schedule reviewed. Worst-case acquisition-to-visible latency remains to be measured. |
| SRS-05 | Upload readings and alarm status every 4 s, with dashboard appearance within 3 s of upload. | Serial output reported HTTP 200. The telemetry analysis reports exactly 4 s for 4,572 of 4,862 intervals. The dashboard polls once per second. | Four-second uploads demonstrated for most recorded intervals. Polling supports the design, while paired upload and browser timestamps are needed to establish the 3 s bound. |
| SRS-06 | Start the buzzer within 100 ms of confirming a high-temperature or high/low-BPM alarm. | Dashboard buzzer tests and alarm beeps operated. Main-loop threshold checks enable the 2.5 kHz PWM directly. | Alarm function demonstrated and response path reviewed. A confirmation-to-PWM trace is needed to establish the 100 ms bound. |

**Motion and display timing.** A configured timer rate establishes the intended acquisition cadence. It does not directly measure delayed reads, missed slots, or visible display latency when sensing, UART, and LCD work run together. A future timing capture should include sample timestamps, gaps, and acquisition-to-display delay during concurrent operation.

**Health reporting.** Continuous finger contact was important for repeatable BPM uploads. The longer intervals in the log occurred when the sensor was removed from the hand. The display example showed 130 BPM and 20.83 °C, while the Sprint 2 dashboard showed 101 BPM and 21.6 °C. These observations establish sensing and transport. They do not establish reference heart-rate accuracy or animal skin-temperature accuracy.

**Upload timing.** Approximately 94% of the reported telemetry intervals were exactly four seconds. The other intervals need inspection before claiming a strict upload deadline. Dashboard polling frequency provides a nominal opportunity to fetch a new record each second. Direct end-to-end timestamps would also capture network and rendering delays.

{% include media.html id="timing-evidence" %}

{% include media.html id="dashboard" %}

## Hardware validation
{: #hardware-validation}

| ID | Target | Method and reported result | Verification status |
| --- | --- | --- | --- |
| HRS-01 | ATmega controller with I²C sensors, SPI LCD, and UART ESP32 interface. | Integrated bench operation of IMU, TMP117, and SEN0344 on I²C, LCD on SPI, and two-way ATmega–ESP32 UART. GPS operates on UART to ESP32. | Functional integration demonstrated. The prescribed logic-analyzer transaction record remains useful supporting evidence. |
| HRS-02 | Contact temperature from 20 to 45 °C, at least 1 Hz, with error ≤ ±0.5 °C after calibration and stabilization. | Stable room-temperature readings around 21–22 °C and approximately one-second acquisition. | Partially verified. Reference comparisons at 25, 35, and 40 °C remain open, so the range and accuracy target are unverified. |
| HRS-03 | At least 1 Hz latitude, longitude, and fix status after outdoor fix, with ≥90% of 60 stationary readings within 10 m of a reference. | Outdoor fix and recorded walking track appeared on the dashboard. | Partially verified. The 60-reading stationary reference test and update-rate measurement remain open. |
| HRS-04 | At least 60 min on battery with GNSS, Wi-Fi uploads, and LCD active, and a 5 V rail within ±5% without resets. | The reported discharge test ran for over 2 h without resets. Oscilloscope extrema were 4.78–4.90 V during operation. | Reported runtime exceeds the target, and extrema lie inside 4.75–5.25 V. Preserve a test record confirming the complete concurrent load. |
| HRS-05 | 16-bit three-axis acceleration at ≥50 Hz, with step error ≤15% for the validated animal and walking condition. | The cloud receives 50 Hz motion. In a one-minute human walking trial, 44 manual steps were compared with 48 algorithm steps. Absolute relative error was 4/44 = 9.1%. | Rate and one human walking result demonstrated. Animal-specific error, repeated trials, and orientation robustness remain unverified. |

**Power.** Over two hours of reported runtime provides at least twice the requested one-hour duration. The lowest recorded supply, 4.78 V, is 4.4% below 5 V. The embedded capture lists extrema spanning 120 mV and a separate 100 mV peak-to-peak readout; that difference remains to be reconciled. Both descriptions place the recorded rail within the specified voltage band.

**Step-count comparison.** The single walking trial falls below the 15% error threshold for that human trial. A stronger test would repeat walks at different speeds and orientations, preserve a video reference, and report each trial's error. Controlled human results provide a starting point for later animal recordings.

**Temperature and GPS.** Stable room-temperature readings and an outdoor GPS track establish integrated operation. The controlled temperature-reference test and stationary location-error test remain the specific unfinished HRS validations.

{% include media.html id="power-evidence" %}

{% include media.html id="gps" %}

## Design evolution
{: #design-evolution}

| Proposal or early implementation | Final implementation and consequence |
| --- | --- |
| LSM6DS3TR-C and raw MAX30101-based PPG board in the proposed parts list. | LSM6DSO and SEN0344 are used. The heart-rate module supplies processed BPM, so the final MCU application consumes the module result. |
| Earlier BMP280 temperature experiment. | TMP117 provides the final contact-temperature measurement. |
| Feather ESP32 V2 and MCU-side GPS over I²C. | Feather ESP32-S3 transports data, and PA1010D connects directly to it over UART. |
| Step processing on the microcontroller. | Cloud `paw-ica-1` counts steps, and the results return to the LCD through the ESP32. Local display and alarms continue on the ATmega. |
| Proposed button-switched LCD pages. | One status page displays current readings, with alarm settings and buzzer test controlled from the dashboard. |
| One-second uploads described in the original abstract. | The final SRS and implementation use four-second batches. This reduces request frequency and sets the cloud update cadence. |
| Earlier CNN+LSTM simulation. | The final system uses a rule-based classifier with four coarse activity labels. |

## Conclusion
{: #conclusion}

Early bring-up required matching the IMU identity and the heart-rate module's actual protocol to the connected hardware. The separate sensor test progressed from timestamped serial data to the integrated UART and HTTPS path. Intermittent BPM during early tests made contact conditions and validity handling important, and later finger-contact runs demonstrated repeated BPM uploads.

The project also required aligning acquisition, cloud processing, and user feedback. Counting steps in the cloud required a return channel so that the collar LCD and website could show the same stored totals. Separating fast motion sampling from slower health reporting and four-second networking batches made those responsibilities explicit.

Mechanical integration progressed from a layered FreeCAD layout to the enclosed demonstration. Development boards, battery space, wiring, and contact sensors compete for enclosure volume. The remaining wearable work includes improving mounting, sensor contact, comfort, and the relationship between sensor placement and measurement quality.

The next validation steps are the three-point temperature-reference comparison, the 60-fix stationary GPS test, repeated reference-counted walks, and synchronized timing traces for sensing, display, uploads, and alarms. On-animal recordings and labeled activity trials are required before claims about pet step accuracy, behavior classification, or health interpretation.

The main accomplishment was completing a two-way sensing and feedback path in one enclosed, battery-powered system. A key lesson was that a functioning display or cloud upload is only one part of validation: each timing and accuracy requirement also needs a repeatable measurement. Starting again, we would capture reference data and timing traces earlier, freeze the final component list sooner, and reserve more time for enclosure fit and sensor-contact tests.

## Team
{: #team}

The README records both completed work and sprint assignments. The contributions below follow those records. Planned sprint estimates are excluded from reported effort.

| Team member | Recorded contribution and responsibility |
| --- | --- |
| Junhao Li | Power and wiring, IMU acquisition, and the ATmega-to-ESP32 UART path. Sprint assignments included power-module integration and load testing, telemetry integration, and validation evidence. |
| Zheng Li | Sensor acquisition, heart-rate protocol revisions and stable BPM uploads, module soldering, and the three-layer FreeCAD enclosure design. Sprint assignments included enclosure printing and assembly and sensor/alarm validation. |
| Yifan Ye | Paw Pulse website, ESP32-to-cloud uploads, step and activity processing, and dashboard integration. Later sprint assignments included LCD and buzzer integration and timing/step validation. |
| All members | System integration, testing, final demonstration, and report preparation. |

## Appendix and sources
{: #appendix}

### Software and dependencies

The implementation spans the ATmega application, ESP32 transport, and web application. The list below describes the recorded dependencies and separates project code from the libraries that provide runtime and development support.

| Layer | Dependencies and responsibility |
| --- | --- |
| ATmega | MPLAB X / XC8, standard C and AVR register, interrupt, atomic, delay, EEPROM and program-memory utilities. Project C modules implement sensor transactions, display updates, timers, alarms and UART framing. |
| Earlier IMU example | The retained `lib_i2c_imu.a` belongs to the earlier example. It must be identified separately from the final sensor implementation when reviewing source ownership. |
| ESP32 transport | Arduino-ESP32, WiFi/WiFiMulti, WiFiClientSecure and HTTPClient provide the network runtime, Wi-Fi, TLS and HTTPS. cJSON serializes and parses request and response data. |
| Cloud interface | React, TypeScript and vinext implement the dashboard and API routes. Zod validates structured requests; Lucide supplies interface icons. |
| Storage and hosting | Cloudflare Workers execute API and signal-processing code. D1 persists records and totals; Drizzle defines the schema and migrations. |
| Report website | Jekyll renders Markdown and Liquid templates; Minimal supplies the base theme; jekyll-seo-tag supplies document metadata. |

**Protocol responsibilities.** The project's I²C driver sends a device address and register pointer, reads or writes the register data with ACK/NACK handling, and bounds stalled transfers. Sensor drivers interpret those bytes as motion, signed temperature, or processed BPM. The SEN0344 supplies the heart-rate estimate; the final MCU application does not infer BPM from a raw optical waveform.

The UART link transports sample/status frames toward the ESP32 and step totals/commands back toward the ATmega. WiFiClientSecure provides the TLS connection; HTTPClient sends requests; cJSON converts between C data and JSON. The cloud validates requests before storage and processing. Networking and cloud round trips are separate from the ATmega's local alarm decision.

The step detector `paw-ica-1` and activity classifier `paw-activity-1` are project processing code. Full package declarations and versions are in [cloud/package.json](https://github.com/upenn-embedded/final-project-f26-t13/blob/main/cloud/package.json) and its lockfile. A deeper source-by-source appendix should accompany any additional external firmware library used in the final submitted build.

### Requirement and evidence gaps

The course manual requires an analog input measured by the microcontroller's ADC. The final hardware documented in the README lists digital I²C and UART sensors; it does not demonstrate that ADC input. This remains an evidence gap and is not counted as satisfied in this report. Other open measurements are listed against their SRS or HRS rows above.

The proposed BOM lists an estimated subtotal of **$108.87**, plus an optional PPG board. Several final parts changed, so that estimate is a planning figure rather than a verified final cost. The [team BOM sheet](https://docs.google.com/spreadsheets/d/1SSG0m2Bx8ufP8aDPE3L4WeIvkH_vpZfDEodK6W1fVug/edit?gid=2071228825#gid=2071228825) should be reconciled with the final hardware table.

### Source and development record

The project progressed from IMU and serial bring-up in Sprint 1, through health-sensor uploads and enclosure CAD in Sprint 2, to integrated LCD, alarms, cloud feedback and the enclosed final demonstration. The [project README](https://github.com/upenn-embedded/final-project-f26-t13/blob/main/README.md) retains the proposal, sprint milestones and evidence history.

### References

- [Source README snapshot](https://github.com/upenn-embedded/final-project-f26-t13/blob/adf267d/README.md) — basis for the numerical results and final hardware description.
- ESE 5190 F26 Final Project Manual, “Final Report (Website)” — required report sections.
- [Project implementation](https://github.com/upenn-embedded/final-project-f26-t13)
- [Paw Pulse dashboard](https://pawpulse.brynniiee102.com)
- [Microchip ATmega328PB data sheet](https://ww1.microchip.com/downloads/en/DeviceDoc/40001906C.pdf)
- [Adafruit Feather ESP32-S3 pinouts](https://learn.adafruit.com/adafruit-esp32-s3-feather/pinouts)

### Website references

The report follows the media-first, requirement-by-requirement organization of the course examples, with original project text and the requested Minimal theme.

- [Minimal theme](https://github.com/pages-themes/minimal).
- [OPL2 Drum Machine](https://ese3500.github.io/final-project-embedded-percussion/) — demonstration, product views, validation and reflection.
- [PRIME Hydration](https://ese3500.github.io/final-project-prime-hydration/) — expected versus achieved performance.
- [Sid’s Shield](https://ssuhaila23.github.io/) — sensor-to-dashboard system explanation.
- [Clawsome Claverine](https://ese3500.github.io/final-project-clawsome-claverine/) — proposal and implementation history.
