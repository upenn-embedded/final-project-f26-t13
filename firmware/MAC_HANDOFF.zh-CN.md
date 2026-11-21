# Mac 最小 I²C 替换交接

保留现有已测试的主程序、传感器代码、量程、采样与 UART 格式，只替换 `lib_i2c_imu.a` 中的旧 `i2c.o`。工程设置在 Mac 原有 MPLAB 图形界面中完成，`.X` 工程放在仓库外。

1. 添加 `firmware/atmega/i2c.c` 和 `firmware/zl_version/timebase.c`。前者是旧接口兼容层，内部直接编译李征原 `zl_version/i2c.c`；不要重复添加后者的 i2c.c，也不要因此替换传感器模块或加入李征的 main.c。
2. 保留原 `imu.h`、`i2c.h`、`lib_i2c_imu.a` 和 short enums 设置。通过 GUI 的 Libraries 正常链接该库，放在项目目标文件之后；去掉 whole-archive。此前若添加过 `--wrap=i2c_init`，现在可移除。
3. 首次传感器交易之前，须已调用 `timebase_init()` 并开启中断，才能使李征驱动的 millis() 超时生效。仓库 main.example.c 仅增加对应头文件和初始化，共 5 行（含注释），原传感器调用不变。若原工程已有此 Timer0 计时，不要重复添加 ISR。
4. 保持 ATmega328PB，核实实际时钟与 `F_CPU` 一致（当前 16 MHz）。李征代码据此配置 100 kHz；兼容层忽略旧 IMU 对象传来的 1 MHz 参数。
5. Clean and Build 后检查 map：保留 `lib_i2c_imu.a(imu.o)`，不加载 `lib_i2c_imu.a(i2c.o)`。I²C 函数只能有一份；不要用 whole-archive 解决重名问题。

本地接口兼容测试和 GNU AVR 编译链接已通过。MPLAB/XC8 原生构建和实板仍需验证，先核对原传感器读数、I²C 失败退出和 50 Hz 连续性，不更改已测试的传感器配置。

ESP32 另有步数接口更新：上传本次 ESP32 启动的 boot_id，分别读取 lifetimeSteps、todaySteps、weekSteps、bootSteps。需重刷 ESP32；当前 UART 仍为接收方向，尚不包含向 ATmega LCD 回传总数。