# IMU activity classification

The website uses `paw-activity-1`. Each accepted `POST /api/v1/steps` batch goes through the ICA step counter and the activity classifier. The ESP32 normally sends 200 six-axis samples at 50 Hz. Acceleration is in g and angular velocity is in degrees per second.

The classifier subtracts a one-second estimate of gravity to measure motion, and measures the RMS gyroscope magnitude. It labels quiet windows **Resting**, distinguishes **Light activity** from **Active**, and reports **Step-like movement** when ICA detects repeated steps in the same window. A new live label must appear twice in a row after the first sample window. The first release uses coarse labels. Dog-specific actions and postures require a video-labeled comparison.

The dashboard and `/model` read results from this classifier. The timeline records one window per accepted batch and uses server receipt time. It excludes old CNN+LSTM predictions. `/model` also lets the site owner replay a 200-row trace without affecting device step totals. Already-flashed ESP32s can still send a separate 100 Hz preview to `POST /api/v1/inference`. Those previews return a label for the serial log and do not enter the timeline. In the legacy response, `confidence: 0` is a compatibility field.

The original [Dog Movement Recognition](https://github.com/olayinkags/Dog-Movement-Recognition) CNN+LSTM export and its verification are available in the repository history.
