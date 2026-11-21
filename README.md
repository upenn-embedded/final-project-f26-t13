# Final Project

**Team Number:** 13

**Team Name:** Paw Pulse


| Team Member Name | Email Address                  |
| ------------------ | -------------------------------- |
| Yifan Ye         | yifan25@engineering.upenn.edu  |
| Zheng Li         | liz140@engineering.upenn.edu   |
| Junhao Li        | junhaoli@engineering.upenn.edu |

**GitHub Repository URL:** https://github.com/upenn-embedded/final-project-f26-t13

**GitHub Pages Website URL:** TBD (for final submission)

**Live Dashboard URL:** [Paw Pulse](https://pawpulse.brynniiee102.com)

## Final Project Proposal

### 1. Abstract

We are building a smart pet collar that monitors an animal’s health and location in real time. An ATmega328PB microcontroller collects data from an inertial measurement unit for step and activity counting, an optical PPG sensor for heart rate, a contact temperature sensor, and a GPS module for position. Readings appear on a small onboard LCD, where buttons switch between pages, and are uploaded once per second to a phone-accessible dashboard. When temperature rises too high or heart rate leaves a safe range, a buzzer sounds within 100 milliseconds to alert nearby owners. The system helps owners detect illness, overheating, and lost pets early. Accuracy targets are validated against controlled reference tests, while accuracy on real animals remains unverified and is planned for future work.

### 2. Motivation

Pets cannot tell us when they feel unwell, and many health problems, such as fever, overheating, or an abnormal heart rate, are easy to miss until they become serious. Pets can also wander off or get lost, leaving owners with little information about where to look. Existing pet trackers often focus on location alone, while health-oriented wearables can be expensive and depend on closed ecosystems.

Our project combines activity tracking, heart rate, body temperature, and GPS location in one low-cost collar built around a simple microcontroller. We want owners to see their pet’s condition at a glance, on the collar’s LCD or on a phone dashboard, and to be alerted immediately when a reading looks dangerous. The project is also a chance to integrate several sensors on a shared I2C bus, schedule them under real-time timing constraints, and build a complete embedded system from sensing and local control to wireless reporting.

### 3. System Block Diagram

[System Block Diagram](images/paw-pulse-data-flow.png)

Current implemented IMU-to-cloud path, including device communication, cloud step processing, and the simulation behavior test. Other planned collar modules are described below.

### 4. Design Sketches

#### Overview

Our smart pet collar integrates health monitoring and GPS tracking functions into a conventional pet collar. The design adopts a modular structure consisting of an adjustable collar strap, a skin-contact sensor base, an electronic control module, an LCD display, and a battery.

The system is controlled by an ATmega328PB microcontroller and incorporates temperature and heart rate sensors, an IMU, a GPS module, and an ESP32 wireless communication module for data collection and transmission. The LCD displays real-time monitoring data, while the sensor base maintains contact with the pet's skin to improve measurement stability.

For manufacturing, we plan to use **3D printing** to create a customized enclosure and sensor mount, along with **laser cutting** for mounting components if necessary. The electronic components will be assembled using a PCB or prototyping board. A layered assembly design will help reduce the device's size while allowing convenient testing, maintenance, and future modifications.

![Conceptual Design](image/README/1792961324130.png)

#### Exploded Structure And Inter-Layer Connections

![Exploded View](images/exploded-view.png)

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
| SRS-01 | Sample three-axis acceleration every 20 +/- 2 ms and update the step count once per second.                                                                    |
| SRS-02 | Acquire digital PPG at nominal 100 Hz, update heart rate at least every 2 seconds with valid input, and measure contact temperature every 1.0 +/- 0.1 seconds. |
| SRS-03 | Update position and fix status within 1 second of receiving a complete GPS report.                                                                             |
| SRS-04 | Refresh displayed readings within 1 second and respond to page-selection buttons within 500 ms.                                                                |
| SRS-05 | Upload readings and alarm status once per second; display each record on the dashboard within 3 seconds of creation.                                           |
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
| LCD                | Liquid Crystal Display                                         | ST7789 1.14-inch SPI TFT LCD — Adafruit 4383           | Displays session step count, local skin temperature, heart-rate validity/readings, GNSS fix status, and network status. Controlled directly by the MCU through SPI.                 |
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
| HRS-02 | A contact temperature sensor shall support measurements from 20°C to 45°C and provide readings at least once per second. After calibration and thermal stabilization, error on a controlled reference surface shall not exceed ±0.5°C.             | Compare readings at 25°C, 35°C, and 40°C against a reference thermometer on a stable contact surface. |
| HRS-03 | A GNSS receiver shall provide latitude, longitude, and fix status at least once per second after acquiring a valid outdoor fix. At least 90% of 60 stationary valid readings shall fall within 10 m of a reference location under open-sky conditions. | Log GNSS output at a known outdoor location and calculate position error.                                |
| HRS-04 | The battery-powered system shall operate for at least 60 minutes with GNSS enabled, periodic Wi-Fi uploads, and the LCD active. The 3.3 V rail shall remain within ±5% during normal operation without unintended resets.                             | Perform a battery discharge test and measure supply voltage during Wi-Fi transmission.                   |
| HRS-05 | A three-axis accelerometer shall provide 16-bit acceleration readings at a sampling rate of at least 50 Hz. For the initial validated animal and walking condition, estimated step-count error shall be no greater than 15% per trial.                | Record acceleration and timestamps for 60 seconds and verify the sampling rate.                          |

### 7. Bill of Materials (BOM)


| Component                      | Model / Board                           | Interface  | Estimated Cost |
| -------------------------------- | ----------------------------------------- | ------------ | ---------------: |
| IMU                            | Adafruit LSM6DS3TR-C                    | I²C       |          $9.95 |
| Temperature sensor             | Adafruit TMP117                         | I²C       |         $11.50 |
| GPS receiver                   | Adafruit PA1010D                        | I²C       |         $29.95 |
| LCD                            | Adafruit 1.14″ ST7789 TFT              | SPI + GPIO |          $9.95 |
| Wireless module                | Adafruit Feather ESP32 V2               | UART       |         $19.95 |
| Rechargeable batteries         | Panasonic AAA NiMH, 1.2 V, 750 mAh × 3 | Power      |         $11.67 |
| Battery holder                 | Adafruit three-AAA holder               | Power      |          $1.95 |
| Boost converter                | Adafruit TPS61023 MiniBoost             | Power      |          $3.95 |
| Optional PPG board             | SparkFun SEN-16474, MAX30101            | I²C       |      ≈ $34.39 |
| **Listed components subtotal** |                                         |            |     **$98.87** |

The major hardware components of our smart pet collar include an ATmega328PB microcontroller, a heart rate sensor, a temperature sensor, a GPS module, an ESP32 wireless communication module, an IMU, an LCD display, and a rechargeable battery with power management circuitry.

These components are selected to support the core functions of health monitoring, location tracking, and data transmission while considering compatibility, power consumption, size, and cost.

Detailed component specifications, manufacturers, quantities, and estimated costs are provided in our [BOM Google Sheet](https://docs.google.com/spreadsheets/d/1SSG0m2Bx8ufP8aDPE3L4WeIvkH_vpZfDEodK6W1fVug/edit?gid=2071228825#gid=2071228825).

### 8. Final Demo Goals

For the final demo, we will show the collar running end to end on a bench setup and on a team member wearing it, since on-animal testing is out of scope. We plan to demonstrate:

**1. Live sensing**. The IMU, PPG, temperature sensor, and GPS all operate at the same time. Step count, heart rate, temperature, and position update at the rates in SRS-01 to SRS-03.

**2. Local display**. The LCD shows current readings and updates within 1 second. Buttons switch between pages within 500 ms (SRS-04).

**3. Dashboard**. A phone shows readings, location, and alarm status, with each record appearing within 3 seconds of creation (SRS-05).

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

[System Block Diagram](images/paw-pulse-data-flow.png)

The backend uses TypeScript API routes to validate the device key and payload, process the data, and store records/results in Cloudflare D1. The website polls `/api/v1/dashboard` to display the latest readings, step result, and behavior history.


| API                      | Implemented function                                                                          |
| -------------------------- | ----------------------------------------------------------------------------------------------- |
| `POST /api/v1/telemetry` | Accept device/sensor status and update dashboard readings.                                    |
| `POST /api/v1/steps`     | Process continuous 50 Hz six-axis batches and return session steps and cadence.               |
| `POST /api/v1/inference` | Run the behavior model on a 100×6 input window and return a behavior label and model scores. |
| `GET /api/v1/dashboard`  | Supply readings, step results, and behavior history to the web interface.                     |

**Algorithms and where they run.**


| Location                                              | Algorithm / responsibility                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ATmega and ESP32 (device side)                        | Sensor acquisition, frame validation, unit conversion, and data forwarding. The ESP32 also performs temporary 50-to-100 Hz linear resampling for the behavior test.                                                                                                                               |
| Cloudflare Workers (cloud edge): step counting        | `paw-dsp-1`, a streaming DSP algorithm: gravity compensation, smoothing, adaptive thresholds, peak/trough detection, and rhythm/periodicity checks. Eight regular candidates confirm a walking bout; rotation/impact gates reject unsuitable motion. State carries across continuous uploads.     |
| Cloudflare Workers (backend): behavior classification | A pretrained **CNN + LSTM**, with **17 behavior classes** and **218,417 parameters**, exported to a JavaScript inference runtime. Conv1D layers extract motion patterns and LSTM layers process their temporal structure. [Model source](https://github.com/olayinkags/Dog-Movement-Recognition). |

For the current desktop behavior test, the ESP32 resamples the original 50 Hz stream onto a 100 Hz grid and submits one one-second window every four seconds. Requests use reference test metadata and are labeled **simulation**. Step counting continues to use original 50 Hz data. These tests demonstrate the complete data/model/display path; behavior accuracy on a dog and the resampling adaptation remain unvalidated. Current uploads use four-second batches, so the original one-second reporting and three-second creation-to-display targets remain open.

**Evidence**

ESP32 reception and accepted requests to all three upload APIs:

![ESP32 serial monitor showing accepted telemetry, steps and simulation inference requests](validation/sprint-1/esp32-https-behavior.png)

Live dashboard showing connected status, 50 Hz input, and 68 estimated session steps:

![Purple-theme version of the Sprint 1 dashboard capture showing 68 estimated session steps](validation/sprint-1/dashboard-purple.png)

Cloud behavior results displayed with simulation labels:

![Purple-theme version of the Sprint 1 behavior timeline with simulation labels](validation/sprint-1/behavior-timeline-simulation-purple.png)

**Code and evidence**


| Location                                                   | Contents                                                                                                              |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| [firmware/](firmware/README.md)                            | ATmega and ESP32 source, configuration template, and host tests.                                                      |
| [Mac firmware handoff](firmware/MAC_HANDOFF.zh-CN.md)       | Add the firmware sources to the separately maintained MPLAB project.                                                 |
| [Arduino sketch](firmware/esp32/paw_bridge/paw_bridge.ino) | UART reception, HTTPS uploads and behavior-input resampling.                                                          |
| [cloud/](cloud/README.md)                                  | Website, API routes, database migrations, step DSP, and CNN + LSTM runtime. [Snapshot provenance](cloud/SNAPSHOT.md). |
| [validation/sprint-1/](validation/sprint-1)                | The three evidence images above.                                                                                      |

- **Other sensor evidence**

  The ATmega328PB reads six-axis motion from the LSM6DSO and the latest BPM from the SEN0344 over I²C. It sends a timestamped, nine-column CSV row over UART at 38,400 baud (8N1) about every 200 ms, and ESP32 receive the data and send to cloud for further processing.

  ![CoolTerm capture showing six-axis motion, BPM, and an empty temperature column](validation/sprint-1/other-sensor-coolterm.png)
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
- **Step counting algorithm.** The new cloud counter band-passes the acceleration magnitude (0.5–5 Hz), detects peaks with an adaptive threshold, and starts counting after four evenly spaced peaks instead of eight. It no longer restarts on one missed or extra peak, and it ignores small fast motions like panting. The dashboard displays the cloud-stored cumulative step total across device sessions. [Step storage commit](https://github.com/upenn-embedded/final-project-f26-t13/commit/0f33c15)
- **Prototype assembly.** The team soldered modules for the prototype. Zheng Li designed a three-layer enclosure in FreeCAD with overall dimensions of **6 × 8 × 4 cm**, sized to accommodate the breadboard, battery pack, and ATmega328PB development board. He also revised the heart-rate acquisition code and achieved stable BPM uploads through the ESP32 to the cloud.

  <img src="validation/sprint-2/enclosure-assembled-cad.png" alt="FreeCAD assembled view of the three-layer 6 by 8 by 4 cm prototype enclosure" width="640">

  <img src="validation/sprint-2/enclosure-exploded-cad.png" alt="FreeCAD exploded view showing the three enclosure layers and internal component layout" width="640">

| Requirement checked | Bench result | Remaining verification |
| --- | --- | --- |
| HRS-01 · ATmega328PB peripheral interfaces | I²C sensor acquisition and the UART link to the Feather operated in the bench setup. | Capture bus traces and verify LCD operation over SPI. |
| SRS-05 · Dashboard telemetry | The ESP32 serial monitor reported HTTP 200 for telemetry, and the dashboard displayed heart rate and contact temperature. | Measure the one-second upload interval and three-second creation-to-display target. Bench uploads used four-second batches. |

![Paw Pulse dashboard with 302 estimated steps, 101 BPM, and 21.6 °C contact temperature](validation/sprint-2/dashboard.png)

#### Overall status of the project

The USB-powered bench prototype sends motion, heart rate, and contact temperature from the collar electronics to the dashboard. This establishes the core sensing and reporting path for the wearable demo. The standalone power module is assembled and ready for integration. It has yet to power the prototype under load, so rail stability and runtime remain open. The team has the controller, Feather, sensor boards, and power module on hand. Spare inventory has yet to be confirmed.

We prioritized sensor-to-dashboard integration and the step total following the bench tests. GPS coordinates on the dashboard, BPM accuracy against a reference, and step-count accuracy still need verification. LCD, buttons, and buzzer integration moved to the next sprint.

<img src="validation/sprint-2/bench-prototype.jpg" alt="Sprint 2 bench prototype with the ATmega328PB, ESP32-S3, breadboard and sensor breakouts" width="440">

#### Plans for next week

Owners and effort below are proposed estimates for the sprint review.

| Task | Estimated time | Owner | Definition of done |
| --- | --- | --- | --- |
| Integrate the power module, and test under load | 3 hours | Junhao Li | The module powers the prototype for 60 minutes with GPS, LCD, and Wi-Fi active. Record the 3.3 V rail during Wi-Fi uploads and check for resets. |
| Validate GPS coordinates and BPM | 2 hours | Zheng Li | Save 60 stationary fixes at a known outdoor location and verify the coordinates on the dashboard. Log BPM with stable contact and compare it against a reference. |
| Integrate LCD, buttons, and buzzer | 3 hours | Yifan Ye | Capture LCD SPI activity and measure display refresh, button response, and buzzer delay against SRS-04 and SRS-06. |
| Validate dashboard timing and steps | 2 hours | Yifan Ye | Record upload and display timestamps, compare a walking trial against video-counted steps, and check the total before and after a device restart. |

## MVP Demo

### 1. Implemented Functions

The MVP demonstrated the full path for motion, heart rate, and contact temperature from the sensors through the ATmega328PB and Feather ESP32-S3 to the Paw Pulse dashboard. The dashboard displayed heart rate, contact temperature, and cumulative steps estimated in the cloud from the six-axis IMU stream.


| Module              | Implemented behavior                                                                                                                    | Scope of completion                                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| IMU                 | Read three-axis acceleration and three-axis angular velocity on the ATmega through I²C.                                                | Six-axis signal acquisition is implemented. Use the validation record to enter sampling timing, scale settings, and observations. |
| Heart-rate sensor   | Read BPM from the DFRobot SEN0344 over I²C and forward valid readings to the dashboard. | The Sprint 2 capture shows 101 BPM. Readings were intermittent, and accuracy against a reference remains open. |
| Contact temperature | Read the TMP117 over I²C and forward contact temperature to the dashboard. | The Sprint 2 capture shows 21.6 °C. Accuracy and timing against HRS-02 remain open. |
| GPS | Acquire a position fix outdoors. | An outdoor fix was obtained. Dashboard coordinate display remains to be verified. |
| Power module | Assemble the standalone power module. | Prototype integration, supply stability under load, and battery runtime remain open. |
| ESP32 communication | Transfer MCU data over UART, connect the Feather ESP32-S3 to Wi-Fi, and send authenticated HTTPS packets to the existing Paw Pulse API. | The uplink is implemented. Measured upload interval, latency, continuity, and recovery results are recorded separately.           |

The MVP uses the Feather ESP32-S3 available for prototyping. The Feather ESP32 V2 and other part selections in the proposal/BOM above describe the planned final hardware; use the [MVP validation record](docs/MVP_VALIDATION.md) to enter the exact boards used for this milestone.

### 2. System Data Flow

[System Block Diagram](images/paw-pulse-data-flow.png)

The ATmega328PB's hardware TWI0 pins are PC4/SDA0 and PC5/SCL0. The IMU remains connected to the ATmega. UART carries MCU data to the ESP32, using a common ground and logic levels compatible with the ESP32's 3.3 V inputs. Pin assignments, actual MCU clock, voltage levels, and sensor configuration are recorded with the test setup.

The current wiring plan uses ATmega `J201` pin 2 (`PD1/TXD0`, USART0) through level-shifter `B1`/`A1` to Feather pad `9` (`GPIO9`). The shifter's HV is connected to MCU-board 5 V, LV and OE to Feather 3 V, with all grounds connected. The IMU Qwiic red lead connects to `J202` pin 4 (3V3), black to `J202` pin 6 or 7 (GND), blue/SDA through bidirectional I²C level conversion to `J203` pin 5 (PC4), and yellow/SCL through conversion to `J203` pin 6 (PC5). The UART link is one-way at 38400 baud, 8N1; ESP USB debug output is separate.

The cloud device ID is `paw-collar-01`. Requests use `Content-Type: application/json` and `Authorization: Bearer <device API key>`; credentials are kept outside tracked source and evidence files.


| API                      | Purpose                                                       | Data and timing contract                                                                                                                                                     |
| -------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/health`     | Check cloud service connectivity.                             | Read-only health response.                                                                                                                                                   |
| `POST /api/v1/telemetry` | Upload sensor validity and status summaries.                  | Current bench configuration: one summary per four-second batch; the one-second requirement remains open. Unavailable values remain invalid/null; raw PPG values are not BPM. |
| `POST /api/v1/steps`     | Upload continuous six-axis samples for cloud step processing. | Current bench configuration: 200 rows at 50 Hz per four-second batch, in `[ax, ay, az, gx, gy, gz]` order, acceleration in g and angular velocity in degrees/second.         |
| `POST /api/v1/inference` | Cloud behavior-model desktop test.                            | One one-second window per batch, linearly resampled from 50 Hz onto a 100 Hz input grid; explicitly labeled `simulation` with reference test metadata.                       |

Retries preserve the original payload and record identity. A gap starts a new continuous step session, while the cloud retains the cumulative device total. Local display and alarms, enclosure, and battery runtime remain open for the final demo.

### 3. Demonstration and Evidence

**Demo video:**

**Bench captures:** November 13 and November 20, 2026.

**Firmware revision:**

**Wiring photograph:** [Sprint 2 bench prototype](validation/sprint-2/bench-prototype.jpg)

**Dashboard screenshot:** [Connected collar with 302 cumulative estimated steps, 101 BPM, and 21.6 °C](validation/sprint-2/dashboard.png)


| Demonstration                                                                     | Observed result                                                                                                                                             | Evidence                                                                                                                                  |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Read six axes while the IMU is stationary, tilted, and rotated.                   |                                                                                                                                                             |                                                                                                                                           |
| Display heart rate and contact temperature from the bench prototype. | The dashboard displayed 101 BPM and 21.6 °C. A controlled contact and calibration trial remains open. | [Sprint 2 dashboard](validation/sprint-2/dashboard.png) |
| Transfer MCU packets to ESP32 and upload real IMU data to the dashboard.          | Captured UART counters show no CRC errors or queue drops; step and telemetry requests are confirmed, and the dashboard displays 68 estimated session steps. | [Serial monitor](validation/sprint-1/esp32-https-behavior.png), [dashboard](validation/sprint-1/dashboard.png)                            |
| Run the cloud behavior desktop test.                                              | A 50-to-100 Hz resampled window is accepted by `/inference`; labels appear with simulation tags. Classification accuracy is unverified.                     | [Serial monitor](validation/sprint-1/esp32-https-behavior.png), [behavior timeline](validation/sprint-1/behavior-timeline-simulation.png) |
| Retry an upload and verify that the original record/batch is not counted twice.   |                                                                                                                                                             |                                                                                                                                           |
| Interrupt and restore Wi-Fi, then inspect sample gaps and upload recovery.        |                                                                                                                                                             |                                                                                                                                           |

Measured values, test conditions, logs, and SRS/HRS mappings belong in the [MVP validation record](docs/MVP_VALIDATION.md). An implemented feature is not a recorded pass against a timing or accuracy requirement; those outcomes are entered after reviewing the corresponding measurements.

## Final Report

The tables below track the requirements defined in the proposal. Validation outcomes and evidence are left for the final measurements. The live application is linked above; the GitHub Pages submission URL is recorded separately when available.

### 1. Video

**Final demonstration video:**

### 2. Images

**Completed device and enclosure:**

**Circuit and wiring:**

**Local display and dashboard:**

### 3. Results

#### 3.1 Software Requirements Specification (SRS) Results


| ID     | Requirement                                                                                                                                                    | Validation Outcome                                                                                                                                                                                    | Evidence                                                                                               |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| SRS-01 | Sample acceleration every 20 +/- 2 ms and update the step count once per second.                                                                               | Partial: 50 Hz input and a nonzero cloud count are displayed. Current cloud updates follow four-second batches; interval tolerance and count accuracy remain unmeasured.                              | [Serial](validation/sprint-1/esp32-https-behavior.png), [dashboard](validation/sprint-1/dashboard.png) |
| SRS-02 | Acquire digital PPG at nominal 100 Hz, update heart rate at least every 2 seconds with valid input, and measure contact temperature every 1.0 +/- 0.1 seconds. |                                                                                                                                                                                                       |                                                                                                        |
| SRS-03 | Update position and fix status within 1 second of a complete GPS report.                                                                                       |                                                                                                                                                                                                       |                                                                                                        |
| SRS-04 | Refresh displayed readings within 1 second and respond to page-selection buttons within 500 ms.                                                                |                                                                                                                                                                                                       |                                                                                                        |
| SRS-05 | Upload readings and alarm status once per second and display each record within 3 seconds of creation.                                                         | Partial: accepted HTTPS uploads and dashboard display demonstrated. Current batching is four seconds; one-second reporting and three-second creation-to-display compliance have not been established. | [Serial](validation/sprint-1/esp32-https-behavior.png), [dashboard](validation/sprint-1/dashboard.png) |
| SRS-06 | Start the buzzer within 100 ms of confirming a temperature or heart-rate alarm.                                                                                |                                                                                                                                                                                                       |                                                                                                        |

#### 3.2 Hardware Requirements Specification (HRS) Results


| ID     | Requirement                                                                                                                                                                | Validation Outcome                                                                                                                                            | Evidence                                                                                               |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| HRS-01 | Use the ATmega328PB as the main controller and interface with sensors, LCD, and ESP32 through I²C, SPI, and UART.                                                         | Partial: IMU-to-MCU-to-ESP-to-cloud motion path demonstrated. This evidence does not validate LCD SPI or the remaining peripherals.                           | [Serial](validation/sprint-1/esp32-https-behavior.png), [dashboard](validation/sprint-1/dashboard.png) |
| HRS-02 | Measure a controlled contact surface from 20°C to 45°C at least once per second, with calibrated error no greater than +/-0.5°C.                                        |                                                                                                                                                               |                                                                                                        |
| HRS-03 | Provide GNSS coordinates/fix status at least once per second after fix; at least 90% of 60 stationary valid readings are within 10 m of the reference location.            |                                                                                                                                                               |                                                                                                        |
| HRS-04 | Operate for at least 60 minutes with GNSS, periodic Wi-Fi uploads, and LCD active; keep the 3.3 V rail within +/-5% without unintended resets.                             |                                                                                                                                                               |                                                                                                        |
| HRS-05 | Provide 16-bit acceleration at at least 50 Hz; evaluate the proposal's step-count error target of no greater than 15% per trial under its specified validation conditions. | Partial: configured 50 Hz six-axis stream and session count are visible. Independent sample-timing capture and reference-count error measurement remain open. | [Serial](validation/sprint-1/esp32-https-behavior.png), [dashboard](validation/sprint-1/dashboard.png) |

HRS-05's proposal refers to an initial validated animal, while the final demo plan limits testing to bench and human-worn conditions. Record the actual test subject and conditions with the result; a bench or human-worn trial does not establish on-animal accuracy.

### 4. Conclusion

**Final integration outcome:**

**Remaining limitations:**

**Future work:**

## References

- [MVP validation record](docs/MVP_VALIDATION.md)
- [Paw Pulse live dashboard](https://pawpulse.brynniiee102.com)
- [Microchip ATmega328PB data sheet](https://ww1.microchip.com/downloads/en/DeviceDoc/40001906C.pdf)
- [Adafruit Feather ESP32-S3 pinouts](https://learn.adafruit.com/adafruit-esp32-s3-feather/pinouts)
