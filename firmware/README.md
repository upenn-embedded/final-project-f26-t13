# Paw Pulse device firmware

ATmega328PB samples the LSM6DSO at 50 Hz and sends IMU and sensor-status frames to the Feather ESP32-S3 over USART0 at 38400 baud, 8N1. The Feather returns confirmed cloud step totals and supported commands on the same UART. The ATmega drives the ST7789 over SPI0 and the passive buzzer with Timer2 PWM. See the [return wiring and hardware checks](RETURN_WIRING.zh-CN.md).

## Open and build

- **Full MPLAB X firmware:** target ATmega328PB at the measured board clock (16 MHz on the current setup). Add `main.c`, `esp_link.c`, `collar_ui.c`, `gps.c`, `heart_monitor.c`, and `tmp117.c` from `atmega/`, plus `i2c.c`, `motion_temp.c`, and `timebase.c` from `zl_version/`. Keep this source list in your local MPLAB X project.
- **Legacy IMU-archive build:** use `atmega/main.example.c`, the compatibility `atmega/i2c.c`, and the normal archive link as described in the [Mac handoff](MAC_HANDOFF.zh-CN.md). Select one main program and its matching I²C driver for each build.
- **Arduino IDE:** open [esp32/paw_bridge/paw_bridge.ino](esp32/paw_bridge/paw_bridge.ino). Select Adafruit Feather ESP32-S3 No PSRAM and enable USB CDC on boot. Copy `config.example.h` to `config.h`; set your network/device key and confirm scale/upload settings. Never commit `config.h`. Monitor uses 115200.
- **Cloud API/source:** [../cloud](../cloud). The device key must match the cloud secret.

## Files

- `atmega/main.c`: 50 Hz acquisition with return commands, local thresholds, and display. `atmega/main.example.c` remains the IMU-only example.
- `atmega/esp_link.c`, `esp_link.h`: interrupt-driven UART receive and transmit.
- `atmega/i2c.c`: legacy ABI compatibility layer over LiZheng's unchanged `zl_version/i2c.c`. It converts bool results into existing status codes and retains START/read/write interfaces. LiZheng's code uses build-time `F_CPU` and 100 kHz; the old archive's clock argument is ignored. No linker wrap is needed.
- `atmega/i2c.h`, `imu.h`, `lib_i2c_imu.a`: original interfaces/archive retained. Only `imu.o` is linked; the old `i2c.o` is excluded. Sensor configuration, IMU calls and UART protocol are unchanged.
- `zl_version/timebase.c`: Timer0 millisecond clock for the driver's 5 ms timeout. Initialize it and enable interrupts before the first sensor transaction. Do not add a duplicate Timer0 ISR if the project already provides this timebase.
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

Run `tests/check_i2c.ps1 -HostCompiler <path-to-tcc-gcc-or-clang.exe> -AvrBin <path-to-avr-bin>` for compatibility tests and an ATmega328PB compile/link check. It checks that `imu.o` is kept and the old `i2c.o` is absent. Its GNU AVR printf-symbol alias is for the local check only; native MPLAB XC8 and board validation remain pending.

The original IMU sensor object is retained; only the I2C implementation is replaced. The former standalone I2C implementation and tests are archived outside this repository. Hardware timing, step accuracy and dog behavior accuracy still need reference measurements.
