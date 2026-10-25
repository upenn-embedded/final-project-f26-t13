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

### 2. Motivation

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

