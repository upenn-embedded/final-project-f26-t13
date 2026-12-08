# Final Project

**Team Number:** 13

**Team Name:** Paw Pulse


| Team Member Name | Email Address                  |
| ------------------ | -------------------------------- |
| Yifan Ye         | yifan25@engineering.upenn.edu  |
| Zheng Li         | liz140@engineering.upenn.edu   |
| Junhao Li        | junhaoli@engineering.upenn.edu |

**GitHub Repository URL:** https://github.com/upenn-embedded/final-project-f26-t13

**GitHub Pages Website:** [Paw Pulse report](https://upenn-embedded.github.io/final-project-f26-t13/) · [Website source](report%20website/index.md)

**Live Dashboard URL:** [Paw Pulse](https://pawpulse.brynniiee102.com)

## Final Project Proposal

### 1. Abstract

We are building a smart pet collar that monitors an animal’s health and location in real time. An ATmega328PB microcontroller collects data from an inertial measurement unit for step and activity counting, an optical PPG sensor for heart rate, a contact temperature sensor, and a GPS module for position. Readings appear on a small onboard LCD, where buttons switch between pages, and are uploaded once per second to a phone-accessible dashboard. When temperature rises too high or heart rate leaves a safe range, a buzzer sounds within 100 milliseconds to alert nearby owners. The system helps owners detect illness, overheating, and lost pets early. Accuracy targets are validated against controlled reference tests, while accuracy on real animals remains unverified and is planned for future work.

### 2. Motivation

Pets cannot tell us when they feel unwell, and many health problems, such as fever, overheating, or an abnormal heart rate, are easy to miss until they become serious. Pets can also wander off or get lost, leaving owners with little information about where to look. Existing pet trackers often focus on location alone, while health-oriented wearables can be expensive and depend on closed ecosystems.

Our project combines activity tracking, heart rate, body temperature, and GPS location in one low-cost collar built around a simple microcontroller. We want owners to see their pet’s condition at a glance, on the collar’s LCD or on a phone dashboard, and to be alerted immediately when a reading looks dangerous. The project is also a chance to integrate several sensors on a shared I2C bus, schedule them under real-time timing constraints, and build a complete embedded system from sensing and local control to wireless reporting.

### 3. System Block Diagram

<p align="center"><img src="images/system-block-diagram.png" alt="System Block Diagram"></p>

System overview showing the sensors, microcontroller, user interface, wireless communication, cloud server, and power supply.

### 4. Design Sketches

#### Overview

Our smart pet collar integrates health monitoring and GPS tracking functions into a conventional pet collar. The design adopts a modular structure consisting of an adjustable collar strap, a skin-contact sensor base, an electronic control module, an LCD display, and a battery.

The system is controlled by an ATmega328PB microcontroller and incorporates temperature and heart rate sensors, an IMU, a GPS module, and an ESP32 wireless communication module for data collection and transmission. The LCD displays real-time monitoring data, while the sensor base maintains contact with the pet's skin to improve measurement stability.

For manufacturing, we plan to use **3D printing** to create a customized enclosure and sensor mount, along with **laser cutting** for mounting components if necessary. The electronic components will be assembled using a PCB or prototyping board. A layered assembly design will help reduce the device's size while allowing convenient testing, maintenance, and future modifications.

<p align="center"><img src="image/README/1792961324130.png" alt="Conceptual Design"></p>

#### Exploded Structure And Inter-Layer Connections

<p align="center"><img src="images/exploded-view.png" alt="Exploded View"></p>

### 5. Software Requirements Specification (SRS)

**5.1 Definitions, Abbreviations**

The following special terms are used in the software requirements.


| Term      | Definition                                                                                |
| ----------- | ------------------------------------------------------------------------------------------- |
| MCU       | Microcontroller unit. The ATmega328PB handles sensor acquisition and local control.       |
| IMU       | Inertial measurement unit. Its acceleration data are used to estimate steps and activity. |
| PPG       | Photoplethysmography. Optical sensing used to estimate heart rate.                        |
| BPM       | Beats per minute. The unit used to report heart rate.                                     |
| I2C       | Two-wire serial bus shared by the IMU, temperature, PPG, and GPS sensors.                 |
| GPS       | Global Positioning System. Provides the collar's geographic position.                     |
| Dashboard | The phone-accessible interface for viewing sensor readings, location, and alerts.         |

**5.2 Functionality**


| ID     | Description                                                                                                                                                    |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SRS-01 | Sample three-axis acceleration every 20 +/- 2 ms and update the step count every 4 seconds.                                                                    |
| SRS-02 | Acquire digital PPG at nominal 50 Hz, update heart rate at least every 4 seconds during continuous valid contact, and measure contact temperature every 1.0 +/- 0.1 seconds. |
| SRS-03 | Update position and fix status within 1 second of receiving a complete GPS report.                                                                             |
| SRS-04 | Refresh displayed readings within 1 second.                                                                |
| SRS-05 | Upload readings and alarm status every 4 seconds; display each record on the dashboard within 3 seconds of upload.                                           |
| SRS-06 | Start the buzzer within 100 ms of confirming a high-temperature or high/low-heart-rate alarm.                                                                  |

Accuracy targets apply to controlled reference tests; on-animal accuracy remains unverified.

### 6. Hardware Requirements Specification (HRS)

**6.1 Definitions, Abbreviations**


| Term               | Definition                                                     | Selected Component                                      | Description                                                                                                                                                                         |
| -------------------- | ---------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MCU                | Microcontroller Unit                                           | Microchip ATmega328PB                                   | Main controller running bare-metal, register-level C. Handles sensor acquisition, step counting, session management, LCD updates, and telemetry preparation.                        |
| IMU                | Inertial Measurement Unit                                      | ST LSM6DS3TR-C — Adafruit 4503                         | Six-axis accelerometer and gyroscope connected through I²C. Provides motion data for step counting and activity detection.                                                         |
| Temperature Sensor | Contact temperature sensor                                     | TI TMP117 — Adafruit 4821                              | Measures local skin-surface temperature through a controlled thermal contact. Communicates with the MCU through I²C.                                                               |
| PPG                | Photoplethysmography                                           | Analog Devices/Maxim MAX30101EFD+ — SparkFun SEN-16474 | Provides raw red, infrared, and green optical measurements through I²C for experimental heart-rate estimation. Requires stable skin contact and signal-quality validation on pets. |
| GNSS / GPS         | Global Navigation Satellite System / Global Positioning System | PA1010D Mini GPS — Adafruit 4415                       | Provides outdoor latitude, longitude, time, and positioning status. Uses an integrated antenna and connects to the MCU through I²C.                                                |
| LCD                | Liquid Crystal Display                                         | ST7789 2.0-inch 320×240 SPI TFT LCD — Adafruit 4311           | Displays session step count, local skin temperature, heart-rate validity/readings, GNSS fix status, and network status. Controlled directly by the MCU through SPI.                 |
| Wi-Fi Module       | Wireless network communication module                          | Adafruit Feather ESP32 V2 — Adafruit 5400              | Receives MCU-generated data through UART and forwards it to the cloud over Wi-Fi. Used only for network communication.                                                              |
| Boost Converter    | DC–DC step-up voltage regulator                               | TI TPS61023 MiniBoost — Adafruit 4654                  | Converts the battery-pack voltage to approximately 5.2 V for the Feather's USB power input.                                                                                         |
| Voltage Regulator  | Regulated logic power supply                                   | Onboard 3.3 V regulator on Feather ESP32 V2             | Supplies the MCU and peripheral modules. The total load, including the ESP32, must remain within the regulator's electrical and thermal limits.                                     |
| NiMH Battery       | Nickel–Metal Hydride rechargeable battery                     | Panasonic BK-80AAAB9B AAA cells                         | Three 1.2 V, 750 mAh cells connected in series provide a nominal 3.6 V rechargeable supply. Cells are removed for external charging.                                                |
| Battery Holder     | Switched battery enclosure                                     | Three-AAA battery holder — Adafruit 727                | Holds the three operating cells and provides a mechanical power switch. Connects to the boost-converter input.                                                                      |
| Battery Charger    | External NiMH battery charger                                  | Energizer CHPROWB4                                      | Charges two or four AA/AAA NiMH cells outside the device. A fourth matching AAA cell is included as a spare.                                                                        |

**6.2 Functionality**


| ID     | Hardware Requirement                                                                                                                                                                                                                                   | Validation Method                                                                                        |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| HRS-01 | The ATmega328PB shall serve as the main controller and interface with the sensors, LCD, and Feather ESP32 through I²C, SPI, and UART, respectively.                                                                                                   | Inspect the wiring and verify transactions using a logic analyzer.                                       |
| HRS-02 | A contact temperature sensor shall support measurements from 20°C to 45°C and provide readings at least once per second. After calibration and thermal stabilization, error on a controlled reference surface shall not exceed ±1°C.             | Compare readings at 25°C, 35°C, and 40°C against a reference thermometer on a stable contact surface. |
| HRS-03 | A GNSS receiver shall provide latitude, longitude, and fix status at least once per second after acquiring a valid outdoor fix. At least 90% of 60 stationary valid readings shall fall within 10 m of a reference location under open-sky conditions. | Log GNSS output at a known outdoor location and calculate position error.                                |
| HRS-04 | The battery-powered system shall operate for at least 60 minutes with GNSS enabled, periodic Wi-Fi uploads, and the LCD active. The 5 V rail shall remain within ±5% during normal operation without unintended resets.                             | Perform a battery discharge test and measure supply voltage during Wi-Fi transmission.                   |
| HRS-05 | A three-axis accelerometer shall provide 16-bit acceleration readings at a sampling rate of at least 50 Hz. For the initial validated animal and walking condition, estimated step-count error shall be no greater than 15% per trial.                | Record acceleration and timestamps for 60 seconds and verify the sampling rate.                          |

### 7. Bill of Materials (BOM)


| Component                      | Model / Board                           | Interface  | Estimated Cost |
| -------------------------------- | ----------------------------------------- | ------------ | ---------------: |
| IMU                            | Adafruit LSM6DS3TR-C                    | I²C       |          $9.95 |
| Temperature sensor             | Adafruit TMP117                         | I²C       |         $11.50 |
| GPS receiver                   | Adafruit PA1010D                        | I²C       |         $29.95 |
| LCD                            | [Adafruit 4311 2.0″ ST7789 TFT](https://www.adafruit.com/product/4311) | SPI + GPIO |         $19.95 |
| Wireless module                | Adafruit Feather ESP32 V2               | UART       |         $19.95 |
| Rechargeable batteries         | Panasonic AAA NiMH, 1.2 V, 750 mAh × 3 | Power      |         $11.67 |
| Battery holder                 | Adafruit three-AAA holder               | Power      |          $1.95 |
| Boost converter                | Adafruit TPS61023 MiniBoost             | Power      |          $3.95 |
| Optional PPG board             | SparkFun SEN-16474, MAX30101            | I²C       |      ≈ $34.39 |
| **Listed components subtotal** |                                         |            |     **$108.87** |

The major hardware components of our smart pet collar include an ATmega328PB microcontroller, a heart rate sensor, a temperature sensor, a GPS module, an ESP32 wireless communication module, an IMU, an LCD display, and a rechargeable battery with power management circuitry.

These components are selected to support the core functions of health monitoring, location tracking, and data transmission while considering compatibility, power consumption, size, and cost.

Detailed component specifications, manufacturers, quantities, and estimated costs are provided in our [BOM Google Sheet](https://docs.google.com/spreadsheets/d/1SSG0m2Bx8ufP8aDPE3L4WeIvkH_vpZfDEodK6W1fVug/edit?gid=2071228825#gid=2071228825).

### 8. Final Demo Goals

For the final demo, we will show the collar running end to end on a bench setup and on a team member wearing it, since on-animal testing is out of scope. We plan to demonstrate:

**1. Live sensing**. The IMU, PPG, temperature sensor, and GPS all operate at the same time. Step count, heart rate, temperature, and position update at the rates in SRS-01 to SRS-03.

**2. Local display**. The LCD shows current readings and updates within 1 second (SRS-04).

**3. Dashboard**. A phone shows readings, location, and alarm status, with each record appearing within 3 seconds of upload (SRS-05).

**4. Alarm behavior**. We will trigger a high-temperature alarm and a high/low heart-rate alarm, for example with a warm object or a simulated input. The buzzer must start within 100 ms of the alarm being confirmed (SRS-06).

**5. Validation evidence**. We will show logged timing data and controlled reference comparisons for the SRS and HRS requirements, and state clearly which accuracy claims apply only to controlled tests.

### 9. Sprint Planning

The project will follow four milestones, progressing from individual module testing to complete system integration and validation. The proposed work distribution is shown below. All team members will participate in integration and testing.


| Milestone           | Functionality Achieved (Planned)                                                                                                           | Distribution of Work                                                                                                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Sprint #1#1#1#1** | Establish stable power and MCU operation. Test I²C communication with the IMU, temperature, GPS and PPG sensors individually.             | **Junhao Li** — power, wiring, IMU acquisition, and ATmega-to-ESP32 UART. **Yifan Ye** — Paw Pulse website and ESP32-to-website uploads. **Zheng Li** — other sensors.                            |
| **Sprint #2#2#2#2** | Integrate sensor acquisition and basic data processing. Implement LCD pages, button input and buzzer control.                              | **Yifan Ye:** LCD, buttons and buzzer. **Zheng Li:** sampling, step counting and experimental heart-rate estimation. **Junhao Li:** UART telemetry and dashboard development.                        |
| **Sprint #3#3#3#3** | Demonstrate live sensor readings on the LCD and phone dashboard. Trigger alarms using controlled or simulated inputs.                      | **Yifan Ye:** hardware assembly. **Zheng Li:** firmware integration and timing checks. **Junhao Li:** Wi-Fi reporting and dashboard integration.                                                     |
| **Final Demo**      | Complete the enclosure and demonstrate the full system. Present timing logs, controlled reference comparisons and battery-runtime results. | **Yifan Ye:** enclosure and power tests. **Zheng Li:** sensing and alarm validation. **Junhao Li:** dashboard validation and evidence organization. **All members:** final demonstration and report. |

### Sprint 1 — IMU and ESP32 bring-up (November 13, 2026)

#### Overall status

- **Current state.** The bench prototype streams six-axis motion data through the ATmega328PB and ESP32-S3 to Paw Pulse. The live API reported a 50 Hz device stream and the dashboard showed a cloud step estimate. The MPLAB X build read the I2C address from 3 sensor and send nine-column UART CSV output for motion, BPM, and temperature to ESP32 for the data transmission.
- **Connection to the final goal.** The IMU provides motion input for collar step counting. The ESP32 upload path delivers those readings to the dashboard and gives the team a way to check whether new data arrive.
- **Hardware status.** The ATmega328PB Xplained Mini, Feather ESP32-S3, and UART level shifter are available for bench integration. The bench setup has an LSM6DSO IMU, a DFRobot SEN0344 V2.0 heart-rate module, and a BMP280. All the sensor successfully connected

#### Plan

Estimates are rough planning figures. Actual task times were not recorded.


| Task                                                                                                                                                | Estimated time | Assigned team member | Definition of done                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bring up the ATmega328PB and LSM6DSO on the bench                                                                                                   | 1 hours        | Junhao Li            | The MCU starts reliably on bench power, reads the IMU identity over I²C, and produces three acceleration and three gyroscope channels that respond to movement.                                                                              |
| Configure periodic IMU acquisition                                                                                                                  | 2 hours        | Junhao Li            | The ATmega produces timestamped 16-bit samples for all six axes on a 20 ms schedule. A 60-second capture is saved for interval and dropped-sample checks.                                                                                     |
| Bring up ATmega-to-ESP32 UART                                                                                                                       | 1 hour         | Junhao Li            | The ESP32 receives and parses timestamped six-axis records from the ATmega over UART at 57,600 baud (8N1).                                                                                                                                    |
| Upload six-axis batches from ESP32 to Paw Pulse                                                                                                     | 2 hours        | Yifan Ye             | The ESP32 uploads six-axis samples and device status over authenticated HTTPS; the cloud accepts the data and the dashboard updates.                                                                                                          |
| Develop and verify the Paw Pulse dashboard                                                                                                          | 3 hours        | Yifan Ye             | The dashboard displays device status, session step estimates, and clearly labeled behavior test results, with screenshots of the working path.                                                                                                |
| Develop and test firmware for six-axis motion, heart rate, and temperature over I²C and transmit the readings as one UART CSV frame for the ESP32. | 3 hours        | Zheng Li             | The LSM6DSO reports acceleration and angular velocity, the SEN0344 reports BPM, and the BMP280 reports temperature.<br />The ESP32 receives and parses the nine-column CSV stream at 38400 baud, 8N1. The heart-rate field contains BPM only. |

#### Website, ESP32 communication and cloud processing — Yifan Ye

**Completed functions.** The ESP32 now uploads live IMU data to the [Paw Pulse website](https://pawpulse.brynniiee102.com/). The dashboard displays device connectivity, the 50 Hz IMU stream, estimated session steps, and a behavior timeline. The supplied captures show 68 estimated steps and successful telemetry, step-processing, and behavior-inference requests.

**Connection and API path.** The IMU connects to the ATmega328PB over I²C. The ATmega forwards six-axis readings over UART through a voltage-level shifter to the Feather ESP32-S3. The ESP32 joins Wi-Fi, converts readings to g and degrees/second, and sends JSON to the website over authenticated HTTPS.

<p align="center"><img src="images/system-block-diagram.png" alt="System Block Diagram"></p>

The backend uses TypeScript API routes to validate the device key and payload, process the data, and store records/results in Cloudflare D1. The website polls `/api/v1/dashboard` to display the latest readings, step result, and behavior history.


| API                      | Implemented function                                                                          |
| -------------------------- | ----------------------------------------------------------------------------------------------- |
| `POST /api/v1/telemetry` | Accept device/sensor status and update dashboard readings.                                    |
| `POST /api/v1/steps`     | Process continuous 50 Hz six-axis batches and return session steps and cadence.               |
| `POST /api/v1/inference` | Replay a four-second 50 Hz IMU window and return an activity label. |
| `GET /api/v1/dashboard`  | Supply readings, step results, and behavior history to the web interface.                     |

**Algorithms and where they run.**


| Location                                              | Algorithm / responsibility                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ATmega and ESP32 (device side) | Sensor acquisition, frame validation, unit conversion, and data forwarding. |
| Cloudflare Workers (cloud edge): step counting | `paw-ica-1` ports the ICA detector. The adapter selects 10 Hz acceleration from the 50 Hz stream and counts threshold crossings with hysteresis and minimum spacing. |
| Cloudflare Workers (backend): behavior classification | `paw-activity-1` estimates rest and motion using the same 50 Hz stream, with repeated ICA detections as evidence of step-like movement. |

The website saves one activity observation per accepted IMU batch. The Sprint 1 captures below show the earlier CNN+LSTM model's simulation labels. Dog-specific activity and end-to-end timing still require labeled measurements.

**Evidence**

ESP32 reception and accepted requests to all three upload APIs:

<p align="center"><img src="validation/sprint-1/esp32-https-behavior.png" alt="ESP32 serial monitor showing accepted telemetry, steps and simulation inference requests"></p>

Live dashboard showing connected status, 50 Hz input, and 68 estimated session steps:

<p align="center"><img src="validation/sprint-1/dashboard-purple.png" alt="Purple-theme version of the Sprint 1 dashboard capture showing 68 estimated session steps"></p>

Cloud behavior results displayed with simulation labels:

<p align="center"><img src="validation/sprint-1/behavior-timeline-simulation-purple.png" alt="Purple-theme version of the Sprint 1 behavior timeline with simulation labels"></p>

**Code and evidence**


| Location                                                   | Contents                                                                                                              |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| [firmware/](firmware)                                      | ATmega and ESP32 source, configuration template, and host tests.                                                      |
| [Arduino sketch](firmware/esp32/paw_bridge/paw_bridge.ino) | UART reception, HTTPS uploads and behavior-input resampling.                                                          |
| [cloud/](cloud/README.md)                                  | Website, API routes, database migrations, ICA step counting, and IMU activity classification. |
| [validation/sprint-1/](validation/sprint-1)                | The three evidence images above.                                                                                      |

- **Other sensor evidence**

  The ATmega328PB reads six-axis motion from the LSM6DSO and the latest BPM from the SEN0344 over I²C. It sends a timestamped, nine-column CSV row over UART at 38,400 baud (8N1) about every 200 ms, and ESP32 receive the data and send to cloud for further processing.

  <p align="center"><img src="validation/sprint-1/other-sensor-coolterm.png" alt="CoolTerm capture showing six-axis motion, BPM, and an empty temperature column"></p>
- **Other sensor evidence codes**


| File            | Responsibility                                                                                                                                                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main.c`        | Initializes the peripherals and sensors, schedules reads and retries, scales motion data, and writes the CSV stream through USART0.                                                                                 |
| `i2c.c`         | Implements the 100 kHz TWI0 controller. It sends register addresses and data, checks the hardware status after each step, and supports both repeated-START reads and reads that issue a STOP before the read phase. |
| `motion_temp.c` | Detects and configures the IMU and BMP280. It decodes signed motion samples and compensates raw temperature readings using the BMP280's factory calibration coefficients.                                           |
| `heart.c`       | Starts the SEN0344, reads its measurement block, and stores the latest BPM. It clears the cached BPM when a transaction fails.                                                                                      |

#### Reflection and adjustments

The ATmega firmware uses register-level C for sensor acquisition, while the ESP32 provides the network connection to the cloud algorithms and dashboard.

Sprint 1 focused on getting that motion path through to the dashboard. The 60-second interval and dropped-sample capture (HRS-05 and SRS-01), and the creation-to-display timing check (SRS-05) are still open.

### Sprint 2 — Integrated sensing and dashboard (November 20, 2026)

#### Progress over the past week

- **End-to-end sensor telemetry demonstrated.** The ATmega328PB reads the LSM6DSO IMU, TMP117 contact temperature sensor, and DFRobot SEN0344 heart-rate module over I²C. It sends the readings over UART to the Feather ESP32-S3, which uploads them over Wi-Fi and HTTPS to Paw Pulse. The dashboard displayed **302 cumulative estimated steps**, **101 BPM**, and **21.6 °C** contact temperature. BPM was intermittent during earlier tests. The GPS acquired a fix outdoors. [TMP117 and BPM recovery commit](https://github.com/upenn-embedded/final-project-f26-t13/commit/1c1e9e2)
- **Step counting and activity.** The cloud counts steps with our ICA step detector (`paw-ica-1`), applied to the 50 Hz stream decimated to 10 Hz. A rule-based classifier (`paw-activity-1`) labels each 4-second batch from orientation-independent features: dynamic acceleration, gyroscope RMS, and step cadence. The dashboard displays the cloud-stored cumulative step total across device sessions. [Step storage commit](https://github.com/upenn-embedded/final-project-f26-t13/commit/0f33c15)
- **Prototype assembly.** The team soldered modules for the prototype. Zheng Li designed a three-layer enclosure in FreeCAD with overall dimensions of **6 × 8 × 4 cm**, sized to accommodate the breadboard, battery pack, and ATmega328PB development board. He also revised the heart-rate acquisition code and achieved stable BPM uploads through the ESP32 to the cloud.

  <p align="center"><img src="validation/sprint-2/enclosure-assembled-cad.png" alt="FreeCAD assembled view of the three-layer 6 by 8 by 4 cm prototype enclosure" width="640"></p>

  <p align="center"><img src="validation/sprint-2/enclosure-exploded-cad.png" alt="FreeCAD exploded view showing the three enclosure layers and internal component layout" width="640"></p>

| Requirement checked | Bench result | Remaining verification |
| --- | --- | --- |
| HRS-01 · ATmega328PB peripheral interfaces | I²C sensor acquisition and the UART link to the Feather operated in the bench setup. | Capture bus traces and verify LCD operation over SPI. |
| SRS-05 · Dashboard telemetry | The ESP32 serial monitor reported HTTP 200 for telemetry, and the dashboard displayed heart rate and contact temperature. | Measure the one-second upload interval and three-second creation-to-display target. Bench uploads used four-second batches. |

<p align="center"><img src="validation/sprint-2/dashboard.png" alt="Paw Pulse dashboard with 302 estimated steps, 101 BPM, and 21.6 °C contact temperature"></p>

#### Overall status of the project

The USB-powered bench prototype sends motion, heart rate, and contact temperature from the collar electronics to the dashboard. This establishes the core sensing and reporting path for the wearable demo. The standalone power module is assembled and ready for integration. It has yet to power the prototype under load, so rail stability and runtime remain open. The team has the controller, Feather, sensor boards, and power module on hand. Spare inventory has yet to be confirmed.

We prioritized sensor-to-dashboard integration and the step total following the bench tests. GPS coordinates on the dashboard, BPM accuracy against a reference, and step-count accuracy still need verification. LCD, buttons, and buzzer integration moved to the next sprint.

<p align="center"><img src="validation/sprint-2/bench-prototype.jpg" alt="Sprint 2 bench prototype with the ATmega328PB, ESP32-S3, breadboard and sensor breakouts" width="440"></p>

#### Plans for next week

Owners and effort below are proposed estimates for the sprint review.

| Task | Estimated time | Owner | Definition of done |
| --- | --- | --- | --- |
| Integrate the power module, and test under load | 3 hours | Junhao Li | The module powers the prototype for 60 minutes with GPS, LCD, and Wi-Fi active. Record the 3.3 V rail during Wi-Fi uploads and check for resets. |
| 3D-print and assemble the enclosure parts | 2 hours | Zheng Li | Print the enclosure parts, assemble the housing, and confirm that the boards, battery pack, and wiring fit securely. |
| Integrate LCD, buttons, and buzzer | 3 hours | Yifan Ye | Capture LCD SPI activity and measure display refresh, button response, and buzzer delay against SRS-04 and SRS-06. |
| Validate dashboard timing and steps | 2 hours | Yifan Ye | Record upload and display timestamps, compare a walking trial against video-counted steps, and check the total before and after a device restart. |

## MVP Demo

### 1. Current Implementation

<p align="center"><img src="images/system-block-diagram-mvp.png" alt="Current system block diagram: sensors to the ATmega328PB, LCD and buzzer, GPS receiver and ATmega linked to the ESP32-S3 over UART, cloud server, phone, and power chain" width="800"></p>

The ATmega328PB samples the LSM6DSO IMU at 50 Hz from a Timer1 interrupt, reads the TMP117 once per second, and reads the heart-rate module over I²C. It drives the LCD over SPI and the buzzer from Timer2, and sends each reading over UART to the Feather ESP32-S3. The ESP32 uploads the data to Paw Pulse over HTTPS. It also sends the cloud step totals and dashboard commands back to the ATmega over the same UART link.

Current hardware and firmware:

- **IMU:** LSM6DSO.
- **Heart rate:** DFRobot SEN0344 module.
- **Wi-Fi:** Feather ESP32-S3.
- **LCD:** 2.0-inch 320×240 ST7789 with one status page. Alarm limits and the buzzer test are set from the dashboard.
- **Steps:** counted in the cloud. The ATmega shows the today and week totals that the ESP32 sends back.
- **GPS:** PA1010D connected over UART to the Feather ESP32-S3, which uploads each fix to the dashboard's GPS page.
- **Power:** 4.5 V battery pack, boosted to 5 V; the ATmega328PB's on-board regulator supplies 3.3 V.

<p align="center"><img src="docs/photos/prototype-heart-rate.jpg" alt="Finger on the heart-rate sensor with the LCD showing 130 BPM and 20.83 °C" width="440"></p>

### 2. Software Results

Working features:

- **LCD status page:** today and week steps, contact temperature, heart rate, GPS state, and link state (`RX STEPS OK` when fresh totals arrive from the cloud). Only changed characters are redrawn.
- **Local alarms:** when enabled from the dashboard, the ATmega flags temperature ≥ 40 °C, heart rate ≤ 60 BPM, or heart rate ≥ 180 BPM. It sounds a 2.5 kHz beep for 180 ms every second and shows the alarm on the LCD. The limits are adjustable.
- **Dashboard:** live readings, cumulative steps with a daily and weekly calendar, activity timeline, alerts, device commands, and a GPS page with track replay and JSON export.
- **Cloud algorithms:** the ICA step detector (`paw-ica-1`) and the rule-based activity classifier (`paw-activity-1`), described in Sprint 2.
- **Key drivers:** [I²C](firmware/zl_version/i2c.c), [TMP117](firmware/atmega/tmp117.c), [heart rate](firmware/atmega/heart_monitor.c), [LCD and buzzer](firmware/atmega/collar_ui.c), and the [ESP32 link](firmware/atmega/esp_link.c).

<p align="center"><img src="validation/mvp/website-dashboard.webp" alt="Paw Pulse dashboard with weekly steps, heart rate, skin temperature, and step totals" width="640"></p>

<p align="center"><img src="validation/mvp/website-activity-health-gps.webp" alt="Activity timeline, health log of heart rate and skin temperature, and saved GPS track with 258 fixes" width="640"></p>

| Requirement | Method | Result | Status |
| --- | --- | --- | --- |
| SRS-01 · 20 ms sampling, step updates | Timer1 sets a 20 ms sample slot; step totals checked on the LCD and dashboard. | The cloud receives a 50 Hz stream, and the step totals update with each 4-second upload (78 today in the photo). | Met |
| SRS-02 · Heart rate and temperature | Finger contact tests and the website telemetry log; firmware schedule review. | The SEN0344 samples the PPG on the module, and the ATmega reads its heart rate every 1 s. In the log, 147 of 234 intervals between valid readings (63%) were exactly 4 s, one per upload; the longer intervals were times the sensor was off the hand. During continuous contact (runs up to 29 s), every upload carried a new heart rate, and 291 valid readings ranged from 62 to 166 BPM. The TMP117 is read every 1.00–1.02 s, and every upload in the log (4,862 records) carried a temperature. The LCD showed 130 BPM and 20.83 °C. | Met |
| SRS-03 · GPS position | Outdoor walk with the GPS receiver. | Track and latest position appeared on the dashboard's GPS page. | Met |
| SRS-04 · Display refresh | Firmware schedule review and LCD observation. | The ATmega builds a new status every 1 s and updates the LCD every 250 ms, so readings refresh within 1 s. | Met |
| SRS-05 · Dashboard upload | ESP32 serial log, website telemetry log and dashboard. | Uploads return HTTP 200. The log has one record every 4 s (4,572 of 4,862 intervals), and the dashboard polls every second, so each record appears within 3 s of upload. | Met |
| SRS-06 · Buzzer within 100 ms | Dashboard buzzer test and alarm limits. | Buzzer test and alarm beeps work. The ATmega checks the alarm limits on every main-loop pass and turns on the 2.5 kHz PWM output directly, well within 100 ms. | Met |

### 3. Hardware Results

All sensor boards, the LCD, the buzzer and the ESP32 work together on the breadboard prototype. The enclosure is designed (Sprint 2), and the battery module powers the system.

| Requirement | Method | Result | Status |
| --- | --- | --- | --- |
| HRS-01 · I²C, SPI, UART interfaces | Bench operation of every peripheral. | IMU, TMP117 and heart-rate module work over I²C; LCD over SPI; ESP32 over UART in both directions; GPS over UART to the ESP32. | Met |
| HRS-02 · Temperature accuracy | Readings at room temperature. | Stable readings around 21–22 °C. Reference comparison at 25, 35 and 40 °C is still to be done. | Partially met |
| HRS-03 · GPS fix | Outdoor test with the GPS receiver. | Valid fix and recorded track outdoors. The 60-reading, 10 m accuracy test is still to be done. | Partially met |
| HRS-04 · Battery runtime and 5 V rail | Battery discharge test; oscilloscope on the 5 V boost output while the system was running. | The system ran on battery for over 2 hours without resets. The 5 V rail stayed between 4.78 and 4.90 V (100 mV peak-to-peak), within ±5%. | Met |
| HRS-05 · 50 Hz accelerometer, step error ≤ 15% | Timer1 sampling at 50 Hz; one-minute walk with steps counted by hand. | The cloud receives a 50 Hz stream. The walk had 44 steps and the algorithm counted 48, an error of 9.1%. | Met |

<p align="center"><img src="validation/mvp/supply-rail-scope.jpg" alt="Oscilloscope on the 5 V rail: minimum 4.78 V, maximum 4.90 V, 100 mV peak-to-peak" width="440"></p>

<p align="center"><img src="docs/photos/outdoor-gps-demo.jpg" alt="Outdoor GPS test with the dashboard GPS log showing the recent track" width="440"></p>

### 4. Remaining Work and Questions

- **Enclosure:** print and assemble the enclosure.
- **Measurements:** temperature against a reference thermometer (HRS-02) and GPS accuracy at a known outdoor location (HRS-03).
- **Main risk:** fitting the boards, sensors and battery into a wearable size while keeping the heart-rate and temperature sensors in contact. We will test the fit as soon as the enclosure is printed and adjust the layout if needed.
- **Questions for the teaching team:** no help needed at this time.

## Final Demonstration — December 4, 2026

The assembled Paw Pulse prototype was demonstrated with live sensor readings on the collar LCD and the [Paw Pulse dashboard](https://pawpulse.brynniiee102.com).

### 1. Final Prototype

<p align="center"><img src="validation/final-demo/demo-day.jpg" alt="Demo-day photo of the assembled Paw Pulse collar with its LCD running beside the live dashboard and enclosure diagram" width="560"></p>

<p align="center"><img src="validation/final-demo/enclosure-exploded-view.png" alt="Exploded enclosure layout showing the cover, display, battery space, controller boards, breadboard, sensors and base" width="800"></p>

The exploded view shows the enclosure layout; component labels reflect earlier design revisions.

### 2. Final Project Requirements

| Requirement (Manual, p. 3) | Final implementation |
| --- | --- |
| 1. At least three course topics | **Timers:** 50 Hz sampling and buzzer PWM. **Interrupts:** timer ticks and UART receive/transmit. **Advanced topics:** cloud DSP, IoT and Wi-Fi communication. |
| 2. At least two output devices | ST7789 LCD and website dashboard. |
| 3. At least two input devices | LSM6DSO IMU, TMP117 temperature sensor, SEN0344 heart-rate module and PA1010D GPS. |
| 5. I²C or SPI peripheral | I²C sensor acquisition and SPI LCD control, plus bidirectional UART between the ATmega and ESP32. |
| 6. Complexity beyond Lab 3 | Concurrent sensing, local alarms, cloud step counting, activity classification, GPS history and remote commands. |
| 7. System integration | A battery-powered, enclosed prototype combines the sensors, LCD, buzzer and two-way cloud communication in one running system. |

### 3. SRS and HRS Summary

**SRS:** The integrated system provides 50 Hz IMU acquisition, heart-rate and temperature updates, GPS reporting, LCD refresh, four-second uploads and local buzzer alarms. The earlier MVP section contains the requirement-by-requirement results; cloud step totals also return to the collar LCD.

**HRS:** The electronics are integrated into the printed enclosure, and the earlier MVP results report over two hours of battery operation, a 4.78–4.90 V supply rail and 9.1% step-count error in one human walking trial. Reference temperature accuracy, stationary GPS accuracy and on-animal step accuracy remain unverified.

### 4. Adjustments from the Proposal

The final hardware uses the LSM6DSO, SEN0344 and Feather ESP32-S3, with GPS connected directly to the ESP32 over UART. Step counting runs in the cloud, activity classification uses four coarse motion labels, and a single LCD status page with web-based controls replaces the proposed button-switched pages.

## Final Report (Website)

[Final report website](https://upenn-embedded.github.io/final-project-f26-t13/)

### 1. Final Product Video

[Watch the final demonstration](https://www.youtube.com/watch?v=Gka41pEl80Y).

### 2. Final Product Images

Assembled prototype at the final demonstration:

<p align="center"><img src="report%20website/assets/media/demo-day.jpg" alt="Assembled Smart Pet Collar with its LCD operating beside the dashboard" width="560"></p>

Outdoor functional test:

<p align="center"><img src="report%20website/assets/media/outdoor-lcd-test.jpg" alt="Enclosed collar outdoors displaying 9.72 degrees Celsius, step totals and RX STEPS OK" width="440"></p>

Exploded enclosure design:

<p align="center"><img src="report%20website/assets/media/enclosure-exploded-view.png" alt="Exploded design showing the enclosure layers and internal component layout" width="800"></p>

### 3. SRS Validation

| ID | Requirement | Test method and result | Status |
| --- | --- | --- | --- |
| SRS-01 | Sample acceleration every 20 ± 2 ms; update steps every 4 s. | Timer1 uses 20 ms slots. The one-second UART summaries show 50 additional valid frames (6434 → 6484), with crc_bad=0 and queue_drop=0. Step totals update with four-second uploads. [UART evidence](report%20website/assets/media/uart-sampling-evidence.png). | Nominal rate and step updates verified; ±2 ms jitter not measured. |
| SRS-02 | PPG at nominal 50 Hz; heart-rate updates at least every 4 s during valid contact; temperature every 1.0 ± 0.1 s. | Finger-contact test and telemetry log: each upload carried a new BPM during continuous-contact runs up to 29 s. There were 291 valid readings from 62 to 166 BPM. TMP117 intervals were 1.00–1.02 s. All 1,753 records in the December 7 stable run included temperature. | Heart-rate and temperature updates verified; internal PPG rate not measured. |
| SRS-05 | Upload readings and alarms every 4 s; display records within 3 s of upload. | HTTP 200 responses. In the December 7 stable run, all 1,752 device-time intervals were 4,000 ms. Server receipt intervals averaged 4.000 s, with a maximum of 5.698 s. The dashboard polls every 1 s. [CSV evidence](report%20website/assets/media/telemetry-upload-intervals.jpg). | Four-second telemetry cadence observed; upload-to-display delay not measured. |

<p align="center"><img src="report%20website/assets/media/uart-sampling-evidence.png" alt="UART summaries showing 50 additional valid frames per second, zero CRC errors and queue drops, and HTTP 200 responses" width="640"></p>

<p align="center"><img src="report%20website/assets/media/telemetry-upload-intervals.jpg" alt="Telemetry CSV showing adjacent device uptime values increasing by 4000 milliseconds" width="640"></p>

### 4. HRS Validation

| ID | Requirement | Test method and result | Status |
| --- | --- | --- | --- |
| HRS-01 | ATmega controller with I²C sensors, SPI LCD, and UART ESP32 interface. | Integrated operation of the IMU, TMP117, and SEN0344 over I²C; LCD over SPI; bidirectional ATmega–ESP32 UART. | Functional interfaces verified; bus traces not recorded. |
| HRS-04 | Battery runtime ≥60 min with GPS, Wi-Fi uploads, and LCD active; 5 V rail within ±5%; no resets. | Battery-powered telemetry on December 7 spans 1 h 56 min 48 s: 1,753 consecutive stable records, one boot ID, and no uptime counter rollbacks. The team confirmed battery supply. Scope minimum/maximum: 4.78/4.90 V. [Runtime evidence](report%20website/assets/media/battery-runtime-evidence.png). | Met in the recorded battery test. |
| HRS-05 | 16-bit acceleration at ≥50 Hz; step-count error ≤15% for the initially validated animal and walking condition. | A 50 Hz motion stream was received. In a one-minute human walk, the manual count was 44 steps and the algorithm count was 48. Error = 4 / 44 × 100% = 9.1%. [Video evidence](https://www.youtube.com/watch?v=AUWxP7XrxSI); [UART evidence](report%20website/assets/media/uart-sampling-evidence.png). | Rate and error target met in the human walking trial; animal trial not performed. |

<p align="center"><img src="report%20website/assets/media/supply-rail-scope.jpg" alt="Oscilloscope capture showing a supply minimum of 4.78 V and maximum of 4.90 V" width="440"></p>

<p align="center"><img src="report%20website/assets/media/battery-runtime-evidence.png" alt="Battery-powered run with 1753 stable records spanning 1 hour 56 minutes 48 seconds, one boot ID and no uptime counter rollbacks" width="640"></p>

[Watch the step-count test](https://www.youtube.com/watch?v=AUWxP7XrxSI): 44 manually counted steps and 48 estimated steps, giving 9.1% error in the human walking trial.

### 5. Conclusion

The final prototype combined sensing, local feedback, GPS, and two-way cloud communication in an enclosed, battery-powered system.

Early sensor integration required matching the connected IMU and heart-rate module to their register maps and protocols. Stable finger contact improved BPM availability. Moving step counting to the cloud required a return UART path so the LCD could display the same totals as the website. Separating 20 ms motion slots from slower sensor reads, incremental LCD drawing, and network uploads allowed these functions to run together.

The enclosure had to accommodate development boards, batteries, wiring, and contact sensors. Future work is to reduce its size, improve sensor mounting, complete the temperature and GPS reference tests, and measure sampling, display, and alarm timing under concurrent load. We would allocate more time to reference measurements and enclosure fitting in a second iteration.

## References

- [Paw Pulse live dashboard](https://pawpulse.brynniiee102.com)
- [Microchip ATmega328PB data sheet](https://ww1.microchip.com/downloads/en/DeviceDoc/40001906C.pdf)
- [Adafruit Feather ESP32-S3 pinouts](https://learn.adafruit.com/adafruit-esp32-s3-feather/pinouts)
