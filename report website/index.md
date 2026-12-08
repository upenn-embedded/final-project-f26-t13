---
title: Smart Pet Collar
description: "Paw Pulse final project: implementation, demonstration, SRS and HRS results, and conclusion."
---

<div id="top"></div>
<p class="report-label">ESE 5190 · Team 13</p>

# Smart Pet Collar

**Yifan Ye · Zheng Li · Junhao Li**<br>
Final demonstration: December 4, 2026

## Overview
{: #overview}

Paw Pulse is a battery-powered pet-collar prototype that measures motion, heart rate, contact temperature, and outdoor location. An ATmega328PB reads the sensors, drives an ST7789 LCD, and controls a buzzer. A Feather ESP32-S3 uploads data over Wi-Fi and returns cloud step totals and dashboard commands to the ATmega.

### Motivation and goals

The project combines activity, health readings, and location in one collar and a phone-accessible dashboard. Our goals were concurrent sensor acquisition, local display and alarms, wireless reporting, and remote control of alarm settings.

## Demonstration
{: #demonstration}

{% include media.html id="demo-video" %}

## Final product
{: #final-product}

| Part | Final implementation | Interface and role |
| --- | --- | --- |
| Main controller | ATmega328PB Xplained Mini | Bare-metal C acquisition, scheduling, display, and alarms. |
| Motion | LSM6DSO six-axis IMU | I²C acceleration and angular velocity, sampled at 50 Hz. |
| Temperature | TMP117 | I²C contact-temperature measurement approximately once per second. |
| Heart rate | DFRobot SEN0344 | I²C readout of the module's processed BPM. |
| Location | PA1010D | UART connection to the ESP32-S3 for position and fix status. |
| Wireless controller | Feather ESP32-S3 | UART to the ATmega; Wi-Fi and HTTPS to the cloud. |
| Display | 2.0-inch, 320 × 240 ST7789 TFT | SPI connection to the ATmega; one status page. |
| Audible output | Buzzer | ATmega Timer2 generates a 2.5 kHz tone. |
| Power | 4.5 V battery pack and 5 V boost stage | The ATmega board's regulator supplies 3.3 V. |
| Housing | Printed, layered enclosure | Holds the boards, battery, breadboard, sensors, and wiring. |

The three-layer FreeCAD enclosure design measured 6 × 8 × 4 cm. The final demonstration used an assembled enclosure.

{% include media.html id="exterior" %}

{% include media.html id="outdoor-test" %}

{% include media.html id="interior" %}

## System design
{: #system-design}

| Path | Purpose |
| --- | --- |
| Sensors → ATmega → ESP32 | Motion, BPM, temperature, and device status. |
| PA1010D → ESP32 → cloud | GPS fixes and track history. |
| ESP32 → `POST /api/v1/telemetry` | Upload readings and alarm status. |
| ESP32 → `POST /api/v1/steps` | Submit motion batches for step counting. |
| ESP32 → `POST /api/v1/inference` | Submit four-second motion windows for activity classification. |
| Website → `GET /api/v1/dashboard` | Retrieve readings, step totals, and activity history. |
| Cloud → ESP32 → ATmega | Return step totals and alarm commands. |

{% include media.html id="system-diagram" %}

### Firmware

Timer1 defines 20 ms IMU acquisition slots. Sensor transfers run in the main loop. The TMP117 and heart-rate module are read approximately once per second.

The ATmega generates status once per second and services the LCD every 250 ms. The LCD shows daily and weekly steps, temperature, heart rate, GPS state, and link state. Only changed characters are redrawn. `RX STEPS OK` indicates receipt of fresh cloud totals.

The main loop checks enabled alarm thresholds: temperature ≥ 40 °C, heart rate ≤ 60 BPM, or heart rate ≥ 180 BPM. During an alarm, Timer2 produces a 2.5 kHz beep for 180 ms every second. The dashboard can change thresholds and trigger a buzzer test.

### Cloud processing

The `paw-ica-1` step detector selects 10 Hz acceleration from the 50 Hz stream and counts threshold crossings using hysteresis and minimum spacing. Stored totals persist across device sessions and appear in daily and weekly histories.

The `paw-activity-1` classifier uses dynamic acceleration, gyroscope RMS, and step cadence to assign four motion labels to each four-second batch.

## Software Requirements Specification (SRS) Results
{: #software-validation}

| ID | Requirement | Test method and result | Status |
| --- | --- | --- | --- |
| SRS-01 | Sample acceleration every 20 ± 2 ms; update steps every 4 s. | Timer1 uses 20 ms slots. The one-second UART summaries show 50 additional valid frames (6434 → 6484), with crc_bad=0 and queue_drop=0. Step totals update with four-second uploads. [UART evidence](#media-uart-evidence). | Nominal rate and step updates verified; ±2 ms jitter not measured. |
| SRS-02 | PPG at nominal 50 Hz; heart-rate updates at least every 4 s during valid contact; temperature every 1.0 ± 0.1 s. | Finger-contact test and telemetry log: each upload carried a new BPM during continuous-contact runs up to 29 s. There were 291 valid readings from 62 to 166 BPM. TMP117 intervals were 1.00–1.02 s. All 1,753 records in the December 7 stable run included temperature. | Heart-rate and temperature updates verified; internal PPG rate not measured. |
| SRS-03 | Update position and fix status within 1 s of a complete GPS report. | An outdoor walk produced a valid fix, a recorded track, and a displayed latest position. | GPS function verified; report-to-update delay not measured. |
| SRS-04 | Refresh displayed readings within 1 s. | LCD observation and firmware review: status generated every 1 s; LCD serviced every 250 ms. [Outdoor LCD photo](#media-outdoor-test). | Display operation verified; timing checked by schedule review. |
| SRS-05 | Upload readings and alarms every 4 s; display records within 3 s of upload. | HTTP 200 responses. In the December 7 stable run, all 1,752 device-time intervals were 4,000 ms. Server receipt intervals averaged 4.000 s, with a maximum of 5.698 s. The dashboard polls every 1 s. [CSV evidence](#media-csv-upload-evidence). | Four-second telemetry cadence observed; upload-to-display delay not measured. |
| SRS-06 | Start the buzzer within 100 ms of confirming a temperature or heart-rate alarm. | Alarm beeps and dashboard buzzer tests worked. Main-loop threshold checks enable the 2.5 kHz PWM directly. | Alarm operation verified; confirmation-to-PWM delay not measured. |

{% include media.html id="uart-evidence" %}

{% include media.html id="csv-upload-evidence" %}

{% include media.html id="dashboard" %}

## Hardware Requirements Specification (HRS) Results
{: #hardware-validation}

| ID | Requirement | Test method and result | Status |
| --- | --- | --- | --- |
| HRS-01 | ATmega controller with I²C sensors, SPI LCD, and UART ESP32 interface. | Integrated operation of the IMU, TMP117, and SEN0344 over I²C; LCD over SPI; bidirectional ATmega–ESP32 UART. | Functional interfaces verified; bus traces not recorded. |
| HRS-02 | Temperature range 20–45 °C, at least 1 Hz, and error ≤ ±1 °C. | Indoor readings around 21–22 °C; acquisition intervals of 1.00–1.02 s. An outdoor test showed 9.72 °C on the LCD; weather records indicated approximately 9 °C ambient. [Photo](#media-outdoor-test). | Partially met. Reference comparisons at 25, 35, and 40 °C not completed. |
| HRS-03 | Position and fix status at least 1 Hz; ≥90% of 60 stationary fixes within 10 m of a reference. | Outdoor GPS fix and walking track displayed on the dashboard. | Partially met. Stationary accuracy and output rate not measured. |
| HRS-04 | Battery runtime ≥60 min with GPS, Wi-Fi uploads, and LCD active; 5 V rail within ±5%; no resets. | Battery-powered telemetry on December 7 spans 1 h 56 min 48 s: 1,753 consecutive stable records, one boot ID, and no uptime counter rollbacks. The team confirmed battery supply. Scope minimum/maximum: 4.78/4.90 V. [Runtime evidence](#media-runtime-evidence). | Met in the recorded battery test. |
| HRS-05 | 16-bit acceleration at ≥50 Hz; step-count error ≤15% for the initially validated animal and walking condition. | A 50 Hz motion stream was received. In a one-minute human walk, the manual count was 44 steps and the algorithm count was 48. Error = 4 / 44 × 100% = 9.1%. [Video evidence](#media-step-evidence); [UART evidence](#media-uart-evidence). | Rate and error target met in the human walking trial; animal trial not performed. |

{% include media.html id="step-evidence" %}

{% include media.html id="power-evidence" %}

{% include media.html id="runtime-evidence" %}

{% include media.html id="gps" %}

## Design evolution
{: #design-evolution}

| Proposal or early implementation | Final implementation |
| --- | --- |
| LSM6DS3TR-C and MAX30101 raw PPG board. | LSM6DSO and SEN0344, which supplies processed BPM. |
| BMP280 temperature experiment. | TMP117 contact-temperature sensor. |
| Feather ESP32 V2 and MCU-side I²C GPS. | Feather ESP32-S3 with GPS connected directly over UART. |
| Step processing on the microcontroller. | Cloud step counting, with totals returned to the LCD. |
| Button-switched LCD pages. | One status page; alarm settings and buzzer test on the dashboard. |
| One-second uploads. | Four-second batches. |
| CNN+LSTM simulation. | Rule-based activity classifier. |

## Conclusion
{: #conclusion}

The final prototype combined sensing, local feedback, GPS, and two-way cloud communication in an enclosed, battery-powered system.

Early sensor integration required matching the connected IMU and heart-rate module to their register maps and protocols. Stable finger contact improved BPM availability. Moving step counting to the cloud required a return UART path so the LCD could display the same totals as the website. Separating 20 ms motion slots from slower sensor reads, incremental LCD drawing, and network uploads allowed these functions to run together.

The enclosure had to accommodate development boards, batteries, wiring, and contact sensors. Future work is to reduce its size, improve sensor mounting, complete the temperature and GPS reference tests, and measure sampling, display, and alarm timing under concurrent load. We would allocate more time to reference measurements and enclosure fitting in a second iteration.

## Team
{: #team}

{% include media.html id="team-photo" %}

| Team member | Contribution |
| --- | --- |
| Junhao Li | Power and wiring, IMU acquisition, ATmega-to-ESP32 UART, and system integration. |
| Zheng Li | Sensor acquisition, heart-rate protocol revisions, module soldering, and FreeCAD enclosure design. |
| Yifan Ye | Website, ESP32-to-cloud uploads, step and activity processing, dashboard integration, LCD, and buzzer. |
| All members | Integration, testing, final demonstration, and report preparation. |

## Software and references
{: #appendix}

### Libraries and tools

| Layer | Libraries, tools, and responsibilities |
| --- | --- |
| ATmega | MPLAB X / XC8; C and AVR register, interrupt, atomic, delay, EEPROM, and program-memory utilities. Project modules implement sensor reads, LCD drawing, timers, alarms, and UART framing. |
| ESP32 | Arduino-ESP32, WiFi/WiFiMulti for connectivity, WiFiClientSecure for TLS, HTTPClient for HTTPS, and cJSON for JSON serialization and parsing. |
| Dashboard and API | React, TypeScript, and vinext; Zod for request validation; Lucide for icons. |
| Cloud and storage | Cloudflare Workers and D1; Drizzle for database schemas and migrations. |
| Report | Jekyll, Minimal theme, and jekyll-seo-tag. |

Package versions are listed in [cloud/package.json](https://github.com/upenn-embedded/final-project-f26-t13/blob/main/cloud/package.json) and its lockfile.

### References

- [Project source, proposal, and sprint records](https://github.com/upenn-embedded/final-project-f26-t13)
- [Paw Pulse dashboard](https://pawpulse.brynniiee102.com)
- [Bill of materials](https://docs.google.com/spreadsheets/d/1SSG0m2Bx8ufP8aDPE3L4WeIvkH_vpZfDEodK6W1fVug/edit?gid=2071228825#gid=2071228825)
- [Microchip ATmega328PB data sheet](https://ww1.microchip.com/downloads/en/DeviceDoc/40001906C.pdf)
- [Adafruit Feather ESP32-S3 pinouts](https://learn.adafruit.com/adafruit-esp32-s3-feather/pinouts)
