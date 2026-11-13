# Paw Pulse device firmware

Current bench configuration: ATmega328PB samples the LSM6DSO at 50 Hz; USART0 PD1/TXD0 sends frames through the level shifter to Feather ESP32-S3 GPIO9 at 38400 baud, 8N1. ESP32 uploads four-second batches to the cloud. The behavior test linearly resamples a one-second window onto a 100 Hz grid and labels inference simulation. The model runs in the cloud.

## Open and build

- **MPLAB X:** open [PawPulse.X](PawPulse.X). The project references `../atmega/` sources and the existing IMU static library. Open in MPLAB X to regenerate local toolchain Makefiles, select your connected programmer, and build/program the ATmega. The supplied configuration uses XC8 3.10 / ATmega328PB and 16 MHz; verify actual board clock.
- **Arduino IDE:** open [esp32/paw_bridge/paw_bridge.ino](esp32/paw_bridge/paw_bridge.ino). Select Adafruit Feather ESP32-S3 No PSRAM and enable USB CDC on boot. Copy `config.example.h` to `config.h`; set your network/device key and confirm scale/upload settings. Never commit `config.h`. Monitor uses 115200.
- **Cloud API/source:** [../cloud](../cloud). The device key must match the cloud secret.

## Files

- `atmega/main.example.c`: current 50 Hz acquisition entry point, already registered in the MPLAB project.
- `atmega/esp_link.c`, `esp_link.h`: nonblocking UART transmission.
- `atmega/imu.h`, `i2c.h`, `lib_i2c_imu.a`: the existing course IMU driver interface/archive; original attribution is retained.
- `esp32/paw_bridge/wire_protocol.h`: shared frame format/CRC.
- `esp32/paw_bridge/resample.h`: temporary linear interpolation for behavior testing.
- `BEHAVIOR_BENCH.zh-CN.md`: current bench-test procedure and limitations.

The course handoff notes restrictions on AI-generated final firmware; the team must follow the course rules for its submission.

## Host checks

```sh
python3 tests/check_protocol.py
c++ -std=c++11 -Wall -Wextra -Werror tests/resample_test.cpp -o /tmp/paw-resample-test
/tmp/paw-resample-test
```

The original IMU implementation is supplied as a static archive, not reconstructed C source. Hardware timing, step accuracy and dog behavior accuracy still need reference measurements.
