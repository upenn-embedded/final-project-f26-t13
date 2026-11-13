# Final Project

**Team Number:** 13

**Team Name:** Paw Pulse

| Team Member Name | Email Address                  |
| ---------------- | ------------------------------ |
| Yifan Ye         | yifan25@engineering.upenn.edu  |
| Zheng Li         | liz140@engineering.upenn.edu   |
| Junhao Li        | junhaoli@engineering.upenn.edu |

**GitHub Repository URL:** https://github.com/upenn-embedded/final-project-f26-t13

**GitHub Pages Website URL:** TBD (for final submission)

## Final Project Proposal

### 1. Abstract

We are building a smart pet collar that monitors an animal’s health and location in real time. An ATmega328PB microcontroller collects data from an inertial measurement unit for step and activity counting, an optical PPG sensor for heart rate, a contact temperature sensor, and a GPS module for position. Readings appear on a small onboard LCD, where buttons switch between pages, and are uploaded once per second to a phone-accessible dashboard. When temperature rises too high or heart rate leaves a safe range, a buzzer sounds within 100 milliseconds to alert nearby owners. The system helps owners detect illness, overheating, and lost pets early. Accuracy targets are validated against controlled reference tests, while accuracy on real animals remains unverified and is planned for future work.

### 2. Motivation

Pets cannot tell us when they feel unwell, and many health problems, such as fever, overheating, or an abnormal heart rate, are easy to miss until they become serious. Pets can also wander off or get lost, leaving owners with little information about where to look. Existing pet trackers often focus on location alone, while health-oriented wearables can be expensive and depend on closed ecosystems.

Our project combines activity tracking, heart rate, body temperature, and GPS location in one low-cost collar built around a simple microcontroller. We want owners to see their pet’s condition at a glance, on the collar’s LCD or on a phone dashboard, and to be alerted immediately when a reading looks dangerous. The project is also a chance to integrate several sensors on a shared I2C bus, schedule them under real-time timing constraints, and build a complete embedded system from sensing and local control to wireless reporting.

### 3. System Block Diagram

![System Block Diagram](images/system-block-diagram.png)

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
| --------- | ----------------------------------------------------------------------------------------- |
| MCU       | Microcontroller unit. The ATmega328PB handles sensor acquisition and local control.       |
| IMU       | Inertial measurement unit. Its acceleration data are used to estimate steps and activity. |
| PPG       | Photoplethysmography. Optical sensing used to estimate heart rate.                        |
| BPM       | Beats per minute. The unit used to report heart rate.                                     |
| I2C       | Two-wire serial bus shared by the IMU, temperature, PPG, and GPS sensors.                 |
| GPS       | Global Positioning System. Provides the collar's geographic position.                     |
| Dashboard | The phone-accessible interface for viewing sensor readings, location, and alerts.         |

**5.2 Functionality**

| ID     | Description                                                                                                                                                    |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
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
| ------------------ | -------------------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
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

| ID     | Hardware Requirement                                                                                                                                                                                                                                     | Validation Method                                                                                                                                                                                  |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HRS-01 | The ATmega328PB shall serve as the main controller and interface with the sensors, LCD, and Feather ESP32 through I²C, SPI, and UART, respectively.                                             | Inspect the wiring and verify transactions using a logic analyzer.                                                                                                                                 |
| HRS-02 | A contact temperature sensor shall support measurements from 20°C to 45°C and provide readings at least once per second. After calibration and thermal stabilization, error on a controlled reference surface shall not exceed ±0.5°C.               | Compare readings at 25°C, 35°C, and 40°C against a reference thermometer on a stable contact surface.                                                                                           |
| HRS-03 | A GNSS receiver shall provide latitude, longitude, and fix status at least once per second after acquiring a valid outdoor fix. At least 90% of 60 stationary valid readings shall fall within 10 m of a reference location under open-sky conditions.  | Log GNSS output at a known outdoor location and calculate position error.                                                                                                                          |
| HRS-04 | The battery-powered system shall operate for at least 60 minutes with GNSS enabled, periodic Wi-Fi uploads, and the LCD active. The 3.3 V rail shall remain within ±5% during normal operation without unintended resets.                               | Perform a battery discharge test and measure supply voltage during Wi-Fi transmission.  |
| HRS-05 | A three-axis accelerometer shall provide 16-bit acceleration readings at a sampling rate of at least 50 Hz. For the initial validated animal and walking condition, estimated step-count error shall be no greater than 15% per trial.                  | Record acceleration and timestamps for 60 seconds and verify the sampling rate.                                                                                                                    |

### 7. Bill of Materials (BOM)
| Component | Model / Board | Interface | Estimated Cost |
|---|---|---|---:|
| IMU | Adafruit LSM6DS3TR-C | I²C | $9.95 |
| Temperature sensor | Adafruit TMP117 | I²C | $11.50 |
| GPS receiver | Adafruit PA1010D | I²C | $29.95 |
| LCD | Adafruit 1.14″ ST7789 TFT | SPI + GPIO | $9.95 |
| Wireless module | Adafruit Feather ESP32 V2 | UART | $19.95 |
| Rechargeable batteries | Panasonic AAA NiMH, 1.2 V, 750 mAh × 3 | Power | $11.67 |
| Battery holder | Adafruit three-AAA holder | Power | $1.95 |
| Boost converter | Adafruit TPS61023 MiniBoost | Power | $3.95 |
| Optional PPG board | SparkFun SEN-16474, MAX30101 | I²C | ≈ $34.39 |
| **Listed components subtotal** | | | **$98.87** |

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
| Milestone | Functionality Achieved (Planned) | Distribution of Work |
|---|---|---|
| **Sprint #1** | Establish stable power and MCU operation. Test I²C communication with the IMU, temperature, GPS and PPG sensors individually. | **Junhao Li** — power, wiring, IMU acquisition, and ATmega-to-ESP32 UART. **Yifan Ye** — Paw Pulse website and ESP32-to-website uploads. **Zheng Li** — other sensors. |
| **Sprint #2** | Integrate sensor acquisition and basic data processing. Implement LCD pages, button input and buzzer control. | **Yifan Ye:** LCD, buttons and buzzer. **Zheng Li:** sampling, step counting and experimental heart-rate estimation. **Junhao Li:** UART telemetry and dashboard development. |
| **Sprint #3** | Demonstrate live sensor readings on the LCD and phone dashboard. Trigger alarms using controlled or simulated inputs. | **Yifan Ye:** hardware assembly. **Zheng Li:** firmware integration and timing checks. **Junhao Li:** Wi-Fi reporting and dashboard integration. |
| **Final Demo** | Complete the enclosure and demonstrate the full system. Present timing logs, controlled reference comparisons and battery-runtime results. | **Yifan Ye:** enclosure and power tests. **Zheng Li:** sensing and alarm validation. **Junhao Li:** dashboard validation and evidence organization. **All members:** final demonstration and report. |

### Sprint 1 — IMU and ESP32 bring-up (November 13, 2026)

#### Overall status

- **Current state.** The bench prototype streams six-axis motion data through the ATmega328PB and ESP32-S3 to Paw Pulse. The live API reported a 50 Hz device stream and the dashboard showed a cloud step estimate.
- **Other sensor progress (Zheng Li)** — ______
- **Connection to the final goal.** The IMU provides motion input for collar step counting. The ESP32 upload path delivers those readings to the dashboard and gives the team a way to check whether new data arrive.
- **Hardware status.** The ATmega328PB Xplained Mini, SparkFun LSM6DSO, Feather ESP32-S3, and UART level shifter are available for bench integration.
- **Other sensor hardware (Zheng Li)** — parts available ______, working status ______, spares ______.

#### Plan

Estimates are rough planning figures. Actual task times were not recorded.

| Task | Estimated time | Assigned team member | Definition of done |
| --- | --- | --- | --- |
| Bring up the ATmega328PB and LSM6DSO on the bench | 1 hours | Junhao Li | The MCU starts reliably on bench power, reads the IMU identity over I²C, and produces three acceleration and three gyroscope channels that respond to movement. |
| Configure periodic IMU acquisition | 2 hours | Junhao Li | The ATmega produces timestamped 16-bit samples for all six axes on a 20 ms schedule. A 60-second capture is saved for interval and dropped-sample checks. |
| Bring up ATmega-to-ESP32 UART | 1 hour | Junhao Li | The ESP32 receives and parses timestamped six-axis records from the ATmega over UART at 57,600 baud (8N1). |
| Upload six-axis batches from ESP32 to Paw Pulse | 2 hours | Yifan Ye | The ESP32 converts the readings to g and °/s and uploads a 50-sample batch over HTTPS. Paw Pulse accepts it at `/api/v1/steps`. |
| Develop and verify the Paw Pulse dashboard | 3 hour | Yifan Ye | The dashboard displays the cloud step estimate from uploaded device data. Save a dashboard capture and record creation-to-display times against the three-second target. |
| Other sensors — ______ | ______ | Zheng Li | ______ |

#### Proof of work

- The ATmega acquisition program compiled with MPLAB XC8, and the Feather ESP32-S3 forwarding program compiled with the Arduino ESP32 toolchain.
- The dashboard capture shows the device-input session at 50 Hz and a cloud estimate of 91 steps. The count awaits comparison against a video reference. [Sprint 1 dashboard capture](validation/sprint-1/dashboard.png)
- <img width="1252" height="668" alt="image" src="https://github.com/user-attachments/assets/624f3748-9ccf-4089-a733-df3a7ee90cd7" />
- The live endpoint exposes the current session and its declared sample rate. [Paw Pulse dashboard](https://paw-pulse-t13.appreciativecalf8.chatgpt.site/) · [Live step API](https://paw-pulse-t13.appreciativecalf8.chatgpt.site/api/v1/steps)
- <img width="1221" height="655" alt="image" src="https://github.com/user-attachments/assets/1a19c716-6962-46d9-9de9-c3966f290c7b" />

- **Other sensor evidence (Zheng Li)** — ______

#### Reflection and adjustments

The first firmware draft used Arduino libraries, so it failed to compile in the MPLAB XC8 project. The ATmega code was moved to register-level C and adjusted for the LSM6DSO available on the bench. The original per-second step summary did not contain the six-axis samples needed by the cloud counter, so the prototype switched to sending raw samples in one-second batches.

Sprint 1 focused on getting that motion path through to the dashboard. The 60-second interval and dropped-sample capture (HRS-05 and SRS-01), and the creation-to-display timing check (SRS-05) are still open.

- **Other sensor challenges and adjustments (Zheng Li)** — ______
- **Other sensor follow-up and actual time (Zheng Li)** — ______

## MVP Demo

## Final Report

Don't forget to make the GitHub pages public website!
If you’ve never made a GitHub pages website before, you can follow this webpage (though, substitute your final project repository for the GitHub username one in the quickstart guide):  [https://docs.github.com/en/pages/quickstart](https://docs.github.com/en/pages/quickstart)

### 1. Video

### 2. Images

### 3. Results

#### 3.1 Software Requirements Specification (SRS) Results

| ID     | Description                                                                                               | Validation Outcome                                                                          |
| ------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| SRS-01 | The IMU 3-axis acceleration will be measured with 16-bit depth every 100 milliseconds +/-10 milliseconds. | Confirmed, logged output from the MCU is saved to "validation" folder in GitHub repository. |

#### 3.2 Hardware Requirements Specification (HRS) Results

| ID     | Description                                                                                                                        | Validation Outcome                                                                                                      |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| HRS-01 | A distance sensor shall be used for obstacle detection. The sensor shall detect obstacles at a maximum distance of at least 10 cm. | Confirmed, sensed obstacles up to 15cm. Video in "validation" folder, shows tape measure and logged output to terminal. |
|        |                                                                                                                                    |                                                                                                                         |

### 4. Conclusion

## References
