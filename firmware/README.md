# Paw Pulse device firmware

Current bench configuration: ATmega328PB samples the LSM6DSO at 50 Hz; USART0 PD1/TXD0 sends frames through the level shifter to Feather ESP32-S3 GPIO9 at 38400 baud, 8N1. ESP32 uploads four-second batches to the cloud. The behavior test linearly resamples a one-second window onto a 100 Hz grid and labels inference simulation. The model runs in the cloud.

## Open and build

- **MPLAB X:** keep your existing project and tested sensor code. Use the GUI to add `atmega/i2c.c` and `zl_version/timebase.c`. The compatibility file compiles LiZheng's original I2C source internally, so do not also add `zl_version/i2c.c`. Keep the original IMU archive, linked normally after project objects, without whole-archive. Target ATmega328PB, confirm the actual clock and retain short enums. See [Mac handoff](MAC_HANDOFF.zh-CN.md). No project configuration is generated here.
- **Arduino IDE:** open [esp32/paw_bridge/paw_bridge.ino](esp32/paw_bridge/paw_bridge.ino). Select Adafruit Feather ESP32-S3 No PSRAM and enable USB CDC on boot. Copy `config.example.h` to `config.h`; set your network/device key and confirm scale/upload settings. Never commit `config.h`. Monitor uses 115200.
- **Cloud API/source:** [../cloud](../cloud). The device key must match the cloud secret.

## Files

- `atmega/main.example.c`: current 50 Hz acquisition example; add it only if the external project has no other main or conflicting Timer1 ISR.
- `atmega/esp_link.c`, `esp_link.h`: nonblocking UART transmission.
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
