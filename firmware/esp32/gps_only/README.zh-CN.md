# 独立 ESP32 GPS 采集与历史上传

用途：拿一块单独的 ESP32，只连接 GPS，到室外采集一段真实坐标。数据先保存到板载 Flash，再通过 Wi-Fi 上传到现有 Paw Pulse 网页。室内展示时读取这段历史，不要求 GPS 当场有定位。

本目录是独立 Arduino sketch，与 `paw_bridge` 分开烧录；不需要 ATmega、IMU、温度、心率或屏幕。默认每隔至少 **2 秒** 保存一个新的有效定位。有网就上传；室外没有 Wi-Fi 也可以采集，回到有网处自动补传。上传完成后本地记录仍保留。

## 1. 接口表：GPS 与 ESP32

默认依据现有项目中的 **Feather ESP32-S3** 和 **Adafruit PA1010D GPS breakout（4415）**。实际新板型号不同，先按该板引脚图调整 `config.h` 中的 UART 引脚；特别是普通 ESP32-WROOM 的 GPIO9/10 通常用于 Flash，不能照搬这里的 9/10。

| GPS 引脚 | Feather ESP32-S3 接口 | 方向 / 用途 |
| --- | --- | --- |
| `VIN` | `3V / 3.3V` | GPS 供电；此表针对 PA1010D 成品 breakout |
| `GND` | `GND` | 共地 |
| `TXO / TX` | `D9 / GPIO9` | **GPS → ESP32**，接收 NMEA 文本；必接 |
| `RXI / RX` | 留空 | 固件只接收 GPS，不发送配置命令；无需接线 |
| `SDA / SCL` | 留空 | 此版本使用 UART，不使用 I²C |
| `PPS / WAKE / RST / 3Vo` | 留空 | 此版本不需要 |

只需 **电源、地、GPS TXO → ESP RX** 三根线。ESP32 通过 USB 供电并烧录；GPS 的 TXO 从原来 ATmega 的 GPS 接口移到这块新板。`GPS_TX_PIN=10` 仅为 ESP32 UART 预留，不必把 D10 接到 GPS。

串口参数：GPS **9600 baud / 8N1**，电脑 USB 日志 **115200 baud**。PA1010D 的 TXO 是 3.3 V 逻辑，可以直接接 ESP32；如果换了别的 GPS 模块，要先核实供电和 TX 电平。

依据：[PA1010D 官方引脚、电压与默认波特率](https://learn.adafruit.com/adafruit-mini-gps-pa1010d-module/pinouts)、[官方 UART 接线示例](https://learn.adafruit.com/adafruit-mini-gps-pa1010d-module/arduino-uart-usage)。

## 2. 烧录

1. Arduino IDE 打开同目录 `gps_only.ino`，整个 `gps_only` 文件夹中的 `.h` 文件要一起保留。
2. 将 `config.example.h` 复制为同目录 `config.h`，填写：
   - `WIFI_NETWORKS`：2.4 GHz Wi-Fi 或手机热点及密码，可以列多个网络。
   - `DEVICE_API_KEY`：原站点使用的设备密钥 `PAW_DEVICE_API_KEY`，不是网页登录令牌。32–256 个字母、数字、`_`、`-`，不要提交到 Git。
   - `GPS_RX_PIN`、`GPS_TX_PIN`：如果不是 Feather S3，按实际板子调整。
   - `CLOUD_ORIGIN`：默认已填现有 Paw Pulse 地址，末尾不要加 `/`。
3. 选择实际开发板。当前验证目标是 **Adafruit Feather ESP32-S3 No PSRAM（8MB Flash）**，Arduino-ESP32 **3.3.12**，**USB CDC On Boot = Enabled**。同目录 `partitions.csv` 必须保留：它在保留默认应用与 UF2 偏移的同时，为 LittleFS 提供 `spiffs` 分区。Feather 默认的 `ffat` 分区不能直接供此代码挂载。其他 Flash 容量的板子需要相应调整此分区表。全部依赖均为 ESP32 board package 自带，不需安装 GPS 或 JSON 第三方库。
4. 上传后打开 115200 串口监视器，行结束符选 Newline。新板若提示 `[Flash] Not mounted`，确认 Flash 中没有需要保留的资料后发送一次 **`FORMAT`**，初始化文件系统并重启。已有记录的板子若挂载失败，应先恢复数据再初始化。固件不会自动格式化。
5. 观察 `[STATUS] fs=1 recording=1`。配置好上传后应有 `cloud_configured=1`。未填网络/密钥时仍能离线采集，只会提示云端未启用。

本机 `config.h` 的热点名称和密码已与 `firmware/esp32/paw_bridge/config.h` 对齐。连接成功会打印 `[WiFi] Connected ... IP=...`；失败会打印 `status` 和 `disconnect_reason`。Wi-Fi 连接独立于 Flash 初始化、GPS 定位、设备密钥和上传开关，因此 `fs=0` 不会阻止连接热点，但须先初始化存储才能采集。连接尝试最多等待 30 秒。当前为排查实测的手机热点超时而关闭 Wi-Fi modem sleep，以连接连续性优先，会增加耗电；这不等于已证明省电模式是超时原因。

如果使用 iPhone 热点，在“设置 → 个人热点”开启“允许其他人加入”和“最大兼容性”（若有），连接时先停留在该页面；最大兼容性会使用 2.4 GHz 与 WPA2。安卓热点将频段设为 2.4 GHz。依据：[Apple 热点排障](https://support.apple.com/en-us/119837)、[最大兼容性说明](https://support.apple.com/guide/security-pdf/wi-fi-security-with-apple-devices-secfd166f620/web)。

命令行编译示例（在 `firmware` 目录）：

```sh
arduino-cli compile --fqbn esp32:esp32:adafruit_feather_esp32s3_nopsram:CDCOnBoot=cdc esp32/gps_only
```

不要选择全片擦除或更换分区方案来更新已有数据的板子，否则可能清掉采集资料。此版本没有清空日志的日常命令，采集后先导出备份。

## 3. 先录一段室外数据

1. 给 ESP32 和 GPS 稳定供电，把 GPS 天线朝上放在视野开阔的室外。首次定位可能需要数分钟。
2. 等待日志出现 `[GPS saved] ... UTC=... lat=... lon=...`。这才代表坐标已写入 Flash；仅有 `rx_bytes` 增加只代表收到了串口数据。
3. 建议先走 **3–5 分钟**，获取约 90–150 个点。可以开手机热点边走边传，也可以完全离线采集。
4. 结束时通过 USB 串口发送 **`STOP`**。若室外不方便接电脑，可在结束后正常供电带回室内，再连 USB 发送 `STOP` 或直接运行导出脚本；室内没有新定位时不会继续存入旧坐标。
5. 保持板子有电，连接已配置的 Wi-Fi，等待 `[HTTPS] status=200 accepted=1`。发送 `STATUS`，当 `cursor` 等于 `bytes` 的已用值时，现有日志已经全部确认上传。不要把后面的最大容量值误当作已用值。
6. 在 [完整 GPS 日志页](https://pawpulse.brynniiee102.com/gps) 查看整次采集，按 **Capture time** 识别室外采集时间。此页面按 ESP32 boot 选择录制，轨迹读取全部点；表格分页不会缩短轨迹，可导出完整 CSV / JSON。普通 Dashboard 仍只返回最近 120 条遥测，但 GPS 采集记录已独立读取，并排除在普通遥测的滚动清理之外。

采集数据没有实时定位依赖：GPS 在室内无 fix，不影响已上传的历史。**现有托管网页仍需要网络访问；本次没有增加网页断网缓存或动画回放功能。** 本地 `.ndjson` 和 `.csv` 可不联网保存及打开，后续回放直接使用这些真实记录。

现有接口固定使用逻辑设备 `paw-collar-01`。独立 GPS 固件沿用这个 ID，但每次启动生成独立的 `gps-...` boot ID。因此同时开主板上传不会产生序号冲突，不过两个板会共同影响 Dashboard 的“最新一笔”，GPS-only 记录中的其他传感器为空。建议采集和演示这段 GPS 历史时暂停主板的云端上传，避免最新状态互相覆盖。

## 4. 电脑备份

先关闭 Arduino Serial Monitor / CoolTerm，避免串口被占用，然后运行：

```sh
python3 -m pip install pyserial
python3 export_gps.py /dev/cu.usbmodemXXXX --out gps-outdoor-01.ndjson
```

把端口替换为 Arduino IDE 当前显示的端口。脚本会暂停采集及上传，读取 Flash 全部记录，并生成：

| 文件 | 用途 |
| --- | --- |
| `gps-outdoor-01.ndjson` | 一行一个完整遥测 JSON，保留真实时间和唯一标识，供后续回放 |
| `gps-outdoor-01.csv` | 时间、经纬度、有效性、来源及序号，可直接查看 |
| `gps-outdoor-01.serial.txt` | 原始导出文本，保留异常/掉电中断行用于排查 |

脚本不删除 Flash，不重复上传，不覆盖已有同名输出。导出后采集保持停止，上传保持暂停；需要恢复时发送 `START` 和 `UPLOAD ON`。重启会使用配置中的自动启动设置。导出期间保持供电。

也可以在串口发送 `EXPORT`，复制 `GPS NDJSON BEGIN` 与 `GPS NDJSON END` 之间的 JSON 行。格式中不包含 Wi-Fi 密码或 API key。

## 5. 网页 HTTP 接口表

上传地址：`https://paw-pulse-t13.appreciativecalf8.chatgpt.site/api/v1/telemetry`

| 项目 | 约定 |
| --- | --- |
| 方法 | `POST`，每次一个 GPS 采集记录 |
| 传输 | HTTPS，校验证书；沿用项目已有的 GTS Root R4 根证书 |
| 请求头 | `Content-Type: application/json` |
| 身份认证 | `Authorization: Bearer <PAW_DEVICE_API_KEY>` |
| `schema_version` | 固定 `1` |
| `device_id` | 固定 `paw-collar-01`，匹配当前服务端约束 |
| `boot_id` | 每次启动独立的 `gps-<随机标识>`；同一笔记录重传时不改变 |
| `seq` | 本次启动内从 `0` 递增，每笔持久保存的定位占一个序号 |
| `uptime_ms` | 采集时的 ESP32 开机毫秒数 |
| `recorded_at` | **GPS 提供的真实 UTC 采集时间**，例如 `2026-11-24T18:00:01.250Z`；补传不改为上传时间 |
| `source` | 固定 `device`，表示真实硬件采集；延迟上传仍为真实采集。未来主动重放成新记录时应另用 `replay` |
| `sensors.gps.valid` | 只有真实有效定位才保存，固定 `true` |
| `sensors.gps.latitude` | 十进制度，北正南负，范围 `-90…90`，保留 6 位小数 |
| `sensors.gps.longitude` | 十进制度，东正西负，范围 `-180…180`，保留 6 位小数 |
| `sensors.imu` | `valid=false`、`sample_rate_hz=0`、`accel_g=null`、`gyro_dps=null` |
| `sensors.heart_rate` | `valid=false`、`bpm=null` |
| `sensors.temperature` | `valid=false`、`celsius=null` |
| `step_count` / `battery_mv` | `null` |
| `alarms` | 三个报警标志均为 `false` |
| `rssi_dbm` | 采集时 Wi-Fi 信号强度；当时没联网则为 `null`，补传时不修改 |
| `command_acks` | 空数组；此固件不执行项圈控制命令 |
| 上传成功 | HTTP `200` **且 JSON `accepted=true`**，再持久保存已上传游标 |
| 超时 / HTTP 408、429、5xx | 保留记录，按 1–30 秒退避重试，GPS 采集继续 |
| 重定向 / 其他 4xx | 暂停上传并保留数据；检查 URL、密钥、格式或序号冲突，修复后重启 / `RETRY` |
| 去重 | `device_id + boot_id + seq` 标识唯一记录；重试发送原始记录，服务端 `duplicate=true` 同样视为成功 |

其他已有网页接口：

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `GET` | `/api/v1/dashboard` | 查看近期历史与当前状态 |
| `GET` | `/api/v1/export` | 普通遥测 CSV，最多 10,000 条 |
| `GET` | `/api/v1/gps` | 完整 GPS 采集历史，支持 boot 筛选和游标分页 |
| `GET` | `/api/v1/gps/export` | 完整 GPS CSV，不受普通遥测导出的 10,000 条限制 |

服务端 schema 使用严格字段校验，因此虽然只采 GPS，仍须发送其他传感器的 `invalid/null` 占位；不能只发两个经纬度字段。

## 6. USB 串口接口表

115200 baud，发送命令后加换行。

| 命令 | 行为 |
| --- | --- |
| `STATUS` | 查看采集开关、当次采集数、总日志字节、上传游标、联网配置状态 |
| `WIFI SCAN` | 扫描并报告配置里的热点是否可见、信号强度、信道与认证类型；不打印密码 |
| `START` | 开始保存后续新定位，不擦除旧数据 |
| `STOP` | 停止采集；已有记录仍可上传 |
| `UPLOAD OFF` | 暂停后续云端上传；正在进行的一次请求可能仍会完成 |
| `UPLOAD ON` | 恢复上传；需要已填好网络与密钥 |
| `RETRY` | 解除 HTTP 永久错误导致的暂停，从原待传记录重试 |
| `EXPORT` | 停止采集并输出全部本地 NDJSON；本身不会关闭上传 |
| `FORMAT` | **仅文件系统未挂载时可用**，初始化文件系统并重启；会破坏该分区已有内容，先确认是新板 |

## 7. 存储与定位边界

- 本地日志默认最多 512 KiB，实际还受分区空间限制；接近满时停止采集并明确报错，**不会覆盖旧数据**。已上传记录也占用空间，适合此次几分钟的采集。
- 只解析校验和正确的 `$GPRMC` / `$GNRMC`。要求定位状态 `A`、真实模式 `A/D`（或旧格式无模式字段）、合法经纬度和 2024–2099 年内的合法日期。GPS 必须输出 RMC，只有 GGA 不会入库。
- 无定位、校验失败、非法坐标、模拟/推算模式不会入库；不把未定位的 `0,0` 当作新位置，也不从旧定位推算当前位置。真正有效的 `0,0` 仍是合法坐标。
- 每笔写完关闭日志文件，断电前完整提交的记录可在重启后补传；突然断电时最后正在写的一笔仍可能损坏。启动时隔离未结束的尾行，上传会跳过损坏行并打印提示，原始导出仍保留它。
- HTTPS 在独立任务中运行，避免 TLS 超时阻塞 UART 接收。证书使用 UTC 验证；有网络时用 SNTP，同步前也可使用有效 GPS 时间。
- 当前托管站点接口以仓库里的实现为依据。未通过实际硬件采集和带密钥请求验证之前，不应把编译通过当作端到端采集成功。

## 8. 本地验证

在 `firmware` 目录：

```sh
clang++ -std=c++11 -Wall -Wextra -Werror tests/test_gps_only.cpp -o /tmp/test_gps_only
/tmp/test_gps_only
```

此检查验证 NMEA 校验、南北/东西符号、坐标边界、无定位与模拟模式拒绝、日期/闰日/UTC 小数秒、异常长输入后的恢复，以及遥测 JSON 序列化。输出的一行 JSON 只是合成测试向量，不是实际采集记录，不会自动上传。
