# Paw Pulse 回传、屏幕与蜂鸣器

IMU、TMP117 和 SEN0344 继续共用现有 I²C。ATmega328PB 与 Feather ESP32-S3 使用双向 UART，配置 38,400 baud、8N1。

## 板间 UART

| 方向 | 接线 |
| --- | --- |
| ATmega → ESP，原线 | ATmega `J201-2 / PD1 / TXD0` → 电平转换器 `B1` → `A1` → Feather `D9 / GPIO9` |
| ESP → ATmega，新线 | Feather `D10 / GPIO10` → 电平转换器 `A2` → `B2` → ATmega `J201-1 / PD0 / RXD0` |
| 转换器供电与共地 | A/LV 接 Feather 3.3 V。B/HV 接 ATmega 5 V。两板与转换器 GND 相连。原有 OE 保持使能。 |

ATmega 板载 mEDBG 的 USB 串口也能驱动 PD0。启用回传线前，关掉 ATmega 的 CoolTerm、串口录制器等程序，让 mEDBG DTR 释放。ATmega 的 USB 仍可用于烧录和供电，ESP 的 USB 串口仍可用。再次使用 ATmega mEDBG 串口录制时，先拔掉 ESP 回传到 PD0 的线，以免两个 TX 同时驱动。[Microchip mEDBG 接线](https://onlinedocs.microchip.com/oxy/GUID-FC2A0384-AC9D-45B4-951E-5C0DEFE8B2E9-en-US-5/GUID-B1413EC6-A511-412A-88EF-934D43813A56.html) · [DTR 说明](https://onlinedocs.microchip.com/oxy/GUID-FC2A0384-AC9D-45B4-951E-5C0DEFE8B2E9-en-US-5/GUID-4063E88C-69CE-4393-ABBF-46E406D92BD3.html)

## Adafruit 4311 ST7789 2.0 英寸屏（320×240）

| 屏幕丝印 | ATmega328PB Xplained Mini |
| --- | --- |
| `VIN` | `J202-5`，5 V |
| `GND` | `J202-6` 或 `J202-7` |
| `SCK` | `J200-6 / PB5 / SCK0` |
| `MOSI` | `J200-4 / PB3 / MOSI0` |
| `LCD CS` | `J200-3 / PB2` |
| `D/C` | `J203-3 / PC2` |
| `RESET` | `J203-4 / PC3` |

`MISO`、`SD CS` 和 `BACKLIGHT` 悬空，SD 卡槽空着。背光默认开启。屏幕的 `3.3V` 是板载稳压输出，留空。GPS 的 TX 仍接 `J200-5 / PB4 / RXD1`。原来可选的 `PB3` GPS 文本调试线改给屏幕 MOSI，接屏前先拔掉该调试线。烧录 ATmega 时，GPS TX 按原流程临时从 PB4 拔开，烧录后接回。[ST7789 引脚](https://learn.adafruit.com/2-0-inch-320-x-240-color-ips-tft-display/pinouts) · [Xplained Mini 手册](https://ww1.microchip.com/downloads/en/devicedoc/50002660a.pdf)

## 两脚无源蜂鸣器

- `J201-4 / PD3 / OC2B` 通过 **1 kΩ** 电阻接 NPN 管的基极。NPN 发射极接 GND，集电极接蜂鸣器负端，蜂鸣器正端接它的额定电源。蜂鸣器电源与 ATmega 共地。
- 电磁式蜂鸣器两端并联续流二极管，阴极接电源正极。压电式用 NPN 低侧驱动时，可在蜂鸣器两端并联约 **4.7 kΩ** 提供放电路径。先按型号或丝印确认额定电压。
- Timer2 输出约 **2.5 kHz** PWM。网页的 **Test buzzer** 鸣叫约 350 ms。阈值报警使用短鸣。

## 烧录后核对

1. ATmega 在本机 MPLAB X 工程使用 [完整固件源文件列表](README.md#open-and-build)，ESP32 烧录 [paw_bridge.ino](esp32/paw_bridge/paw_bridge.ino)。ESP32 USB 串口使用 115200。
2. 收到云端计步结果时，ESP 串口打印 `[Return] TODAY=... WEEK=...`，屏幕应刷新当天和本周步数。温度、心率和 GPS 状态直接使用 ATmega 上的有效读数。
3. 网页 **Device & API → Test buzzer**。ESP 串口应先出现 `[Return] Sent command`，再出现 `[Return] ATmega applied command`。网页会在下一笔成功遥测收到 ACK 后更新状态。
4. 自动报警由 ATmega 按有效温度、心率和已收到的阈值判断。网页设置里打开阈值，再点 **Send limits to collar**。阈值存于运行内存，ATmega 重启后需再发送。配置成功后，断网时仍能依据本地读数报警。
