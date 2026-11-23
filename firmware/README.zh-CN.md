# ATmega328PB 与 Feather ESP32 S3 通信联调

完整固件的双向 UART、ST7789 和无源蜂鸣器接线见 [回传接线表](RETURN_WIRING.zh-CN.md)。本页其余内容记录早期单向 UART 示例。

> 当前版本：ATmega 原始采集恢复为 50 Hz；ESP 每批 200 组/4 秒上传计步和摘要，同时线性重采样出 100 Hz 的 1 秒行为窗口，行为标记 simulation。两端都需重新烧录。详见 BEHAVIOR_BENCH.zh-CN.md。

I²C 更新：仅替换旧库中的 I²C，保留原 `imu.o`、传感器调用、采样和 UART 格式。`atmega/i2c.c` 是接口兼容层，内部直接编译李征未修改的 `zl_version/i2c.c`；另外加入 `zl_version/timebase.c`，不要重复编译 `zl_version/i2c.c`。库放在目标文件之后正常链接，不能用 whole-archive；不再需要 linker wrap。Timer0 毫秒计时和全局中断须在第一次 I²C 交易前启动，见 [Mac 交接说明](MAC_HANDOFF.zh-CN.md)。本地兼容测试和 GNU AVR 链接已通过，MPLAB 原生构建与上板验证仍待执行。




这套代码把现有 IMU 的六轴原始读数从 ATmega 发送给 ESP32，再由 ESP32 换算单位并上传原 Paw Pulse 网站。ATmega 保留采样和本地控制职责，ESP32 负责串口接收、组包和 Wi-Fi/HTTPS。当前实现上行链路；云端命令只提示 pending 数量，尚未实现命令下发到 ATmega、执行或 ACK。

## 1 接线

```text
IMU -- 双向 I2C 电平转换 --> ATmega328PB -- USART0 / 38400 8N1 --> UART 电平转换 --> ESP GPIO9
                               PC4 SDA       PD1/TXD0 (J201-2)       B1 -> A1       板上标 9
                               PC5 SCL
```

按当前接线规划，ATmega 发串口数据，ESP32 只接收；不需要 ESP TX 回线。ATmega328PB 的硬件 TWI0 保持 **PC4=SDA0、PC5=SCL0**。

| 信号 | 接法 |
| --- | --- |
| ATmega 发送 → ESP 接收 | `J201` 第 2 脚 `PD1/TXD0` → 转换板 `B1`；`A1` → Feather 标 `9` 的 `GPIO9` |
| UART 转换板 HV | ATmega 板 `5V` |
| UART 转换板 LV 和 OE | Feather 板 `3V` |
| 共地 | ATmega、Feather、转换板的 GND 相连 |

| Qwiic 线 | ATmega 蓝板接点 |
| --- | --- |
| 红：电源 | `J202` 第 4 脚 `3V3` |
| 黑：地 | `J202` 第 6 或 7 脚 `GND` |
| 蓝：SDA | 经双向 I²C 电平转换接 `J203` 第 5 脚 `PC4` |
| 黄：SCL | 经双向 I²C 电平转换接 `J203` 第 6 脚 `PC5` |

接头编号与线色按你提供的蓝板接线规划记录。UART 转换板的 B 侧为 5 V、A 侧为 3.3 V；OE 由 3.3 V 硬件使能，固件不额外控制 OE。IMU 使用 3.3 V 供电，SDA/SCL 经双向转换后接 MCU。

本代码已经改为 **USART0 / PD1**。不要同时调用旧 Lab 的 `uart_init()` 或通过同一个 USART0 `printf()` 输出调试文字，以免重配串口或把调试输出混入二进制样本流。ESP 的 USB `Serial` 仍用于独立调试，`Serial1` 从 GPIO9 接收，未分配 TX 引脚。这里使用的是板上标 `9` 的焊盘，不是板上标 `RX` 的 GPIO38 焊盘。

MCU 示例仍按 16 MHz 配置，`F_CPU` 需要与你板子的实际时钟一致。参考：[ATmega328PB 数据手册](https://ww1.microchip.com/downloads/en/DeviceDoc/40001906C.pdf)、[Feather ESP32-S3 引脚说明](https://learn.adafruit.com/adafruit-esp32-s3-feather/pinouts)。

## 2 文件和 ATmega 接入点

| 文件 | 内容 |
| --- | --- |
| `atmega/esp_link.c`、`esp_link.h` | USART0 初始化、发送环形缓冲和 TX 空中断 |
| `atmega/main.example.c` | 对接现有 IMU API 的完整 main 示例；使用 Timer1 的 50 Hz 采样槽 |
| `esp32/paw_bridge/paw_bridge.ino` | 串口接收、独立 HTTPS 任务、两个云端接口 |
| `esp32/paw_bridge/wire_protocol.h` | 两端共用的二进制格式、CRC 和接收状态 |
| `esp32/paw_bridge/config.example.h` | Wi-Fi、API key 和量程换算模板 |
| `esp32/paw_bridge/cloud_ca.h` | 当前网站所用 GTS Root R4 公共根证书 |

若已有自己的 `main.c`，只加入 `esp_link.c` 和头文件，在初始化阶段调用 `esp_link_init()`，开启中断，然后在**每次真实采样成功后**调用下面的发送函数。不要把两个 main 或重复 ISR 同时加入工程。

```c
#include "esp_link.h"

/* 初始化一次：esp_link_init(); 然后由应用统一 sei(); */
/* 放在现有的 50 Hz IMU 采样任务里： */
paw_sample s = {0};
s.boot = acquisition_boot_id;  // 每次 ATmega 启动更新；Wi-Fi 重连不变
s.seq = acquisition_slot;      // 每个采样槽递增，读失败/发送失败仍推进
s.time_ms = acquisition_slot * 20UL; // 仅适用于真实的 20 ms 定时采样槽
s.rate_hz = 50;
s.raw[0] = imu.acc_x; s.raw[1] = imu.acc_y; s.raw[2] = imu.acc_z;
s.raw[3] = imu.gyro_x; s.raw[4] = imu.gyro_y; s.raw[5] = imu.gyro_z;
if (!esp_link_try_send(&s)) {
    // 发送队列已满；记录丢帧，继续本地任务，不等待网络。
}
```

上面的 `acquisition_boot_id`、`acquisition_slot` 和 `imu` 来自你的现有采样任务；独立例子 `main.example.c` 已给出 EEPROM boot 计数和 Timer1 槽计数。不要把原来 Lab 中 `_delay_ms(500)` 的 2 Hz 循环直接声明成 50 Hz。示例时间戳是采样任务的定时槽，不是 IMU 内部采样/FIFO 时间；需测量定时槽到实际 I2C 读取的延迟与抖动。遇到过期槽、I2C 失败、无新数据或溢出时跳过该帧，不补造数据。

现有 Lab 3 中 `imu.h` 声明的 API 为 `IMU_init()`、`IMU_checkNewData()` 和 `IMU_getAll()`。示例依赖原驱动，未重新实现传感器寄存器初始化。`0x6b` 沿用旧例子，需要按实际 WHO_AM_I、SA0、器件型号、量程和 ODR 核实；检查 gyro 与 accel 两组都有足够的新数据。当前代码不会把 IMU 内部温度当作接触式皮温。

`F_CPU` 必须与真实 MCU 时钟一致。38400 baud、8N1 在 16 MHz 和 8 MHz 的误差约 0.16%；不要直接复用旧 Lab `uart.c` 中的双停止位设置。

## 3 ESP 烧录和配置

1. 用 Arduino IDE 打开 `esp32/paw_bridge/paw_bridge.ino`。按实板选择 Feather ESP32-S3；本机验证使用 **Adafruit Feather ESP32-S3 No PSRAM**、Arduino-ESP32 **3.3.12**，启用 **USB CDC On Boot**。
2. 先保持 `CLOUD_UPLOAD_ENABLED=false`，上传后开 115200 的 USB 串口监视器。这个 115200 是 USB 调试设置；两 MCU 之间固定为 38400、8N1。
3. MCU 开始采样后，每秒应看到 `good` 大致增加 50，`crc_bad` 和 `queue_drop` 保持为 0。转动 IMU，核对六轴原始值变化。`good=0` 时先查 J201-2/PD1→B1/A1→GPIO9、电平、共地、时钟和中断。
4. 把 `config.example.h` 复制为同目录的 `config.h`，填写 Wi-Fi SSID/密码和原 Sites 项目的 `PAW_DEVICE_API_KEY`。使用普通设备可连接的 2.4 GHz 网络；示例未实现校园网企业认证或网页认证。
5. 读取实际量程寄存器，填写 `ACCEL_G_PER_LSB` 和 `GYRO_DPS_PER_LSB`，再设 `IMU_SCALE_CONFIRMED=true`。默认的 0.000061 g/LSB、0.00875 dps/LSB **仅对应示例的 ±2 g、±250 dps 设置**。手头器件尚需确认，不能只按默认值启用。
6. 设置 `CLOUD_UPLOAD_ENABLED=true`，重新编译上传。

根证书已从 [Google 官方证书地址](https://pki.goog/repo/certs/gtsr4.pem) 获取并用于验证原站点健康接口；不需要填私钥。网站变更证书链时重新核对根证书。代码先通过 SNTP 获得时钟，再验证证书、域名和 HTTPS，保留 CA 校验。API key 只写本地 `config.h`，该文件已被本目录 `.gitignore` 排除。

## 4 实际上传的接口

基地址：`https://paw-pulse-t13.appreciativecalf8.chatgpt.site`，设备为 `paw-collar-01`。

```text
POST /api/v1/steps
POST /api/v1/telemetry
Content-Type: application/json
Authorization: Bearer <设备 API key>
```

`/steps` 每批 50 行，顺序为 `[ax, ay, az, gx, gy, gz]`，单位为 **g、deg/s**。上传 JSON 示例的结构如下；`samples` 实际由接收到的 50 组真读数生成，不是将原始 int16 直接当 g 上传：

```text
{
  "device_id": "paw-collar-01",
  "session_id": "<本次连续采样会话>",
  "seq": <批次序号，从 0 开始>,
  "start_time_ms": <本批第一组的 MCU 采样时间>,
  "sampleRateHz": 50,
  "source": "device",
  "samples": <50 行换算后的六轴数据>
}
```

`/telemetry` 上传最近一组 IMU 摘要、传感器有效性和 RSSI。其 `boot_id` 来自 MCU 启动计数，`seq` 使用该组样本序号；`recorded_at=null`，因为当前未把 MCU 采样时钟映射到 UTC。心率、接触温度、GPS、电池电压暂为 invalid/null，报警标志暂为 false。**本通信示例尚未接入心率驱动及本地报警状态**；心率原始 PPG 也不能直接写入 `bpm` 字段。后续需要在 MCU 数据帧中扩展相应状态。

代码对 HTTP 200 的响应还会检查 telemetry 的 `accepted` 或 steps 的 `totalSteps`；成功例子日志：

```text
[HTTPS] /api/v1/steps status=200 confirmed=1
[HTTPS] /api/v1/telemetry status=200 confirmed=1
```

这里是预期日志格式，不是实板成功记录。Dashboard：<https://paw-pulse-t13.appreciativecalf8.chatgpt.site>。

## 5 帧格式与异常处理

串口每帧 32 字节、little-endian，50 Hz 时为 1600 byte/s（含 8N1 线路开销约 16 kbit/s）。

| 字节偏移 | 长度 | 含义 |
| --- | --- | --- |
| 0 | 2 | `A5 5A` 帧头 |
| 2 | 1 | 协议版本 1 |
| 3 | 1 | 类型 1：六轴 raw sample |
| 4 | 4 | MCU boot ID |
| 8 | 4 | 采样槽序号 |
| 12 | 4 | MCU 采样时间 ms |
| 16 | 2 | 采样率 Hz |
| 18 | 12 | 六个 signed int16，ax/ay/az/gx/gy/gz |
| 30 | 2 | 前 30 字节的 CRC-16/CCITT-FALSE |

ESP 收数在 `loop()` 中持续进行，HTTPS 在独立任务中运行；接收队列保留最多 400 组（约 8 秒）。网络一直慢于产生数据的速度时队列仍会满，`queue_drop` 会显示丢弃计数。串口没有逐帧 ACK 或永久离线存储；CRC 发现坏帧并恢复帧边界，序号与时间连续性检查发现缺口。掉电不保证保存未确认的数据。

HTTP 超时、408、429 和 5xx 使用退避与抖动重试，并保持**同一份请求 JSON 和身份**。401/403 或重定向停止云端上传，修正配置后重启；其他 4xx 丢弃并提示排查。缺帧、MCU 重启、时间回绕或被拒的 step 批次使后续批次重新创建 step session。**新 session 会重置云端会话步数**，当前不是跨断网的每日累计。

正常网络下以每 50 组上传一批为目标；两个 HTTPS 请求串行执行，实际吞吐和时延需要实测。上传阶段不会停止 UART 接收，但网络耗时超过一秒时会积压。接收不到 MCU 样本时不生成假 heartbeat；网页应显示陈旧状态。远程命令仅显示 pending 数量，不宣称已执行；本地 100 ms 报警仍由 ATmega 自行负责。

## 6 验证状态

已完成的软件检查：

- ESP UART-only 和启用 cloud 分支的构建均通过；云端构建使用占位配置，未烧录。
- 协议测试通过：独立 Python 编码/CRC 对照、有符号边界、256 个单 bit 翻转、噪声/截断和 32 个丢字节位置恢复；主机 AddressSanitizer/UndefinedBehaviorSanitizer 检查通过。
- ATmega 两个 C 文件通过使用 AVR 头文件的 Clang 语法检查；原 Arduino avr-gcc 为 x86_64，不能在当前环境运行；迁入 MPLAB 项目时改用本机 **MPLAB XC8 3.10**，已连同原 IMU 静态库完成 ATmega328PB 编译链接；不含实板运行时栈峰值验证。
- 2026-11-13 对原站点 `/api/v1/health` 的只读 HTTPS 请求返回 `status:ok`；使用随附 GTS Root R4 证书也验证通过。

尚需实物完成：IMU 型号/量程确认、50 Hz 时序、两板串口、设备密钥认证写入、云端真实采样接收和断网恢复。本 sketch 的 config.h 仍为待填写模板，因此未发送设备 POST，没有把主机生成样本写入生产站点。

运行主机协议检查：

```sh
python3 tests/check_protocol.py
```

示例 ESP 构建命令（在本目录执行，先按说明准备配置）：

```sh
arduino-cli compile --fqbn esp32:esp32:adafruit_feather_esp32s3_nopsram:CDCOnBoot=cdc esp32/paw_bridge
```

参考：[Arduino-ESP32 UART API](https://docs.espressif.com/projects/arduino-esp32/en/latest/api/serial.html)、[Espressif 官方 HTTPS 例子](https://github.com/espressif/arduino-esp32/blob/master/libraries/HTTPClient/examples/BasicHttpsClient/BasicHttpsClient.ino)。云端 schema 以交接包 `paw-pulse-cloud/lib/paw-contract.ts`、`step-contract.ts` 和 `docs/communication.md` 为准。

交接包提示课程 Manual 对 AI 生成 final firmware 有限制。以上作为单独的参考实现和联调材料保存；课程提交前由团队按课程要求理解、核对并完成自己的实现。

## 7 本机工程与仓库源码

当前源码布局见 [README.md](README.md)，Mac 接入步骤见 [MAC_HANDOFF.zh-CN.md](MAC_HANDOFF.zh-CN.md)。MPLAB 打开本机原有、位于仓库外的工程，将仓库源码作为 Existing Item 添加；本仓库不再保存 `.X` 工程目录。Arduino IDE 打开 `esp32/paw_bridge/paw_bridge.ino`。本仓库不含本地 config.h，请从模板创建。
