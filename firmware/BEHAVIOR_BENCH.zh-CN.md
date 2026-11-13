# 云端行为分类桌面重采样测试

按用户指定，暂用稳定的 50 Hz 传感器采集，通过 ESP 线性重采样为 100 Hz 模型输入。模型仍位于原站点的 Cloudflare Workers，ESP 不运行模型。

## 数据链路

ATmega 的定时任务恢复为 20 ms 一槽；无新数据、I2C 失败或超时槽仍跳过。ESP 保留原有 50 Hz 时间/序号连续性检查，缺帧不插值跨越。每 200 组（4 秒）上传一个真实 50 Hz steps 批次，并上传 telemetry（sample_rate_hz=50）。

行为分支取该连续批次最后 51 个原始样本，覆盖 1000 ms。输出模型时间网格为 0、10、…、990 ms，共 100 行：偶数行保留对应原始值，奇数行取前后两点的均值。最后一行使用第 50/51 个输入的中点，不外推、不把 50 个样本的时长拉伸。换算仍为 g 和 deg/s。

行为 JSON 声明模型输入的 sampleRateHz=100，source=simulation、referenceMeanMetadata=true。这里的 100 Hz 是插值网格，不是传感器原生采样率；不新增可测高频信息，50→100 Hz 模型准确度未验证。未虚构狗的真实资料。每 4 秒只分类一个约 1 秒窗口，其余间隔保持未知。UTC 采样时间未同步，网页按服务器收到时间标记。

## 烧录与验收

1. MPLAB 对当前项目 Build 并重新烧录 ATmega，恢复 50 Hz。
2. Arduino IDE 重新上传 esp32/paw_bridge/paw_bridge.ino；保留 config.h 的热点、设备 key 和开启的上传开关。
3. 接线和串口保持 PD1 → B1/A1 → GPIO9、38400 baud、8N1；USB Monitor 使用 115200。
4. good 每秒应增加约 50；crc_bad、queue_drop 不持续增长，session 不反复重置，Batch samples=200。
5. 日志出现 Behavior input raw=50Hz -> linear resample=100Hz，以及 Behavior simulation label/score、inference status=200 confirmed=1。
6. 网站查看带 simulation 标签的行为时间线。预测分数不是正确率，桌面动作不是已验证的狗行为。

## 已做与待验证

ESP 编译、主机重采样斜坡/六轴/有符号极值测试通过，主机 AddressSanitizer/UndefinedBehaviorSanitizer 检查通过。MPLAB 构建也需在文件更新后重新执行。实物重烧后的稳定性和行为响应仍需日志确认。

先前原生 100 Hz 尝试出现持续采样缺口，已恢复稳定版采样，具体丢槽原因尚未确认。不要为掩盖问题而把不连续样本拼在一起。云端另做过一组明确 simulation 的合成静止输入烟测，返回 HTTP 200 / Drinking；此记录不代表设备实际识别结果或标签准确度。
