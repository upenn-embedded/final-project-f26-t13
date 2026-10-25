# Final Project

**Team Number:** 13

**Team Name:**

| Team Member Name | Email Address |
|------------------|---------------|
| Yifan Ye | yifan25@engineering.upenn.edu |
| Zheng Li | liz140@engineering.upenn.edu |
| Junhao Li | junhaoli@engineering.upenn.edu |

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

#### Exterior View
![Exterior View](images/exterior-view.png)

#### Exploded Structure And Inter-Layer Connections
![Exploded View](images/exploded-view.png)

### 5. Software Requirements Specification (SRS)

**5.1 Definitions, Abbreviations**

The following terms are used or expected in the software requirements.

| Term | Definition |
| ---- | ---------- |
| MCU | Microcontroller unit. The ATmega328PB handles sensor acquisition and local control. |
| IMU | Inertial measurement unit. Its acceleration data are used to estimate steps and activity. |
| PPG | Photoplethysmography. Optical sensing used to estimate heart rate. |
| BPM | Beats per minute. The unit used to report heart rate. |
| I2C | Two-wire serial bus shared by the IMU, temperature, PPG, and GPS sensors. |
| PWM | Pulse-width modulation. The MCU output signal used to control the buzzer driver. |
| GPS | Global Positioning System. Provides the collar's geographic position. |
| LCD | Liquid crystal display. The local screen on the collar. |
| Dashboard | The phone-accessible interface for viewing sensor readings, location, and alerts. |

**5.2 Functionality**

| ID | Description |
| -- | ----------- |
| SRS-01 | Sample three-axis acceleration every 20 +/- 2 ms and update the step count once per second. |
| SRS-02 | Acquire digital PPG at nominal 100 Hz, update heart rate at least every 2 seconds with valid input, and measure contact temperature every 1.0 +/- 0.1 seconds. |
| SRS-03 | Update position and fix status within 1 second of receiving a complete GPS report. |
| SRS-04 | Refresh displayed readings within 1 second and respond to page-selection buttons within 500 ms. |
| SRS-05 | Upload readings and alarm status once per second; display each record on the dashboard within 3 seconds of creation. |
| SRS-06 | Start the buzzer within 100 ms of confirming a high-temperature or high/low-heart-rate alarm. |

Accuracy targets apply to controlled reference tests; on-animal accuracy remains unverified.

### 6. Hardware Requirements Specification (HRS)

**6.1 Definitions, Abbreviations**

Here, you will define any special terms, acronyms, or abbreviations you plan to use for hardware

**6.2 Functionality**

| ID     | Description                                                                                                                        |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| HRS-01 | A distance sensor shall be used for obstacle detection. The sensor shall detect obstacles at a maximum distance of at least 10 cm. |
| HRS-02 | A noisemaker shall be inside the trap with a strength of at least 55 dB.                                                           |
| HRS-03 | An electronic motor shall be used to reset the trap remotely and have a torque of 40 Nm in order to reset the trap mechanism.      |
| HRS-04 | A camera sensor shall be used to capture images of the trap interior. The resolution shall be at least 480p.                       |

### 7. Bill of Materials (BOM)


### 8. Final Demo Goals
For the final demo, we will show the collar running end to end on a bench setup and on a team member wearing it, since on-animal testing is out of scope. We plan to demonstrate:

**1. Live sensing**. The IMU, PPG, temperature sensor, and GPS all operate at the same time. Step count, heart rate, temperature, and position update at the rates in SRS-01 to SRS-03.

**2. Local display**. The LCD shows current readings and updates within 1 second. Buttons switch between pages within 500 ms (SRS-04).

**3. Dashboard**. A phone shows readings, location, and alarm status, with each record appearing within 3 seconds of creation (SRS-05).

**4. Alarm behavior**. We will trigger a high-temperature alarm and a high/low heart-rate alarm, for example with a warm object or a simulated input. The buzzer must start within 100 ms of the alarm being confirmed (SRS-06).

**5. Validation evidence**. We will show logged timing data and controlled reference comparisons for the SRS and HRS requirements, and state clearly which accuracy claims apply only to controlled tests.

### 9. Sprint Planning

| Milestone  | Functionality Achieved | Distribution of Work |
| ---------- | ---------------------- | -------------------- |
| Sprint #1  |                        |                      |
| Sprint #2  |                        |                      |
| MVP Demo   |                        |                      |
| Final Demo |                        |                      |

**This is the end of the Project Proposal section. The remaining sections will be filled out based on the milestone schedule.**

## Sprint Review #1

### Last week's progress

### Current state of project

### Next week's plan

## Sprint Review #2

### Last week's progress

### Current state of project

### Next week's plan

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

