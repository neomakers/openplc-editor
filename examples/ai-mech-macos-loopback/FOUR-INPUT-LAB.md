# 四输入串联 OpenPLC 本机实验

此实验使用 OpenPLC Editor 4.4.0 实际编译的 WASM，执行 `request := part_present AND clamp_ok AND robot_clear AND device_ready;`。四个条件分别在 PLC 程序内部参与运算。测试位均是软件仿真 `%QX`，不是物理输入、接线点表或安全回路；官方 Editor GUI 和本桥使用不同的模拟器实例，状态不共享。

## 编译与运行

在本目录打开终端：

```sh
openplc-cli compile "$(pwd)/four-input-project" --target 'OpenPLC Simulator'
node --no-warnings four-input-modbus.mjs
```

编译前需要安装官方 Editor 及 CLI（本机实测 4.4.0）、Node.js 24；编译后检查 `four-input-project/build/OpenPLC Simulator/simulator.wasm` 存在。桥监听 `127.0.0.1:15021`，使用 Ctrl+C 停止。另开终端、进入本目录，运行：

```sh
python3 four-input-demo.py
```

演示客户端逐行输出四输入和程序输出，共 16 行。仅 `1 1 1 1 -> 1`，其他 15 行输出均为 0。客户端断开后桥复位所有测试输入。需要 Python 3；桥同一时刻只允许一个客户端，CST 适配器使用中不可同时运行此客户端。

在本目录运行 `node --test tests/four-input.test.mjs tests/simulator-modbus.test.mjs` 可同时复验四输入与旧单输入示例。构建产物不随源码发布，须先分别编译需要的示例。旧单输入程序、端口 15020 和接口保持不变。

## 本机 TCP 映射与限制

| Modbus 零基线圈 | ST 软件变量 | 角色 |
| --- | --- | --- |
| 0 | `%QX0.0` `part_present` | 工件到位教学输入，可写 |
| 1 | `%QX0.1` `clamp_ok` | 夹紧教学输入，可写 |
| 2 | `%QX0.2` `robot_clear` | 退臂教学输入，可写 |
| 3 | `%QX0.3` `device_ready` | 就绪教学输入，可写 |
| 4 | `%QX0.4` `request` | 串联逻辑输出，只读 |

桥为本项目自制的 Modbus TCP → RTU 适配，非官方模拟器原生 TCP。Unit ID 1；FC05 写线圈 0–3；FC01 可读取线圈 0–4 范围内任意连续区段，拒绝其他功能和越界访问。只绑定 IPv4 回环，单客户端，30 秒空闲超时。写入各位是独立操作，不是原子事务；每个请求推进一个模拟扫描，桥也每 20 ms 推进一次模拟时间，因此高频请求会加快虚拟时间，不能作为实时或定时性能依据。对接方必须在四次写入确认及匹配版本的读取全部完成前撤销请求，断线、超时、输入变化也应立即撤销其本地请求。

为防止把旧编译结果误认为此示例，桥检查固定的示例源码内容及其修改时间。更改程序后需重新编译；若修改了逻辑或变量，固定映射检查将拒绝运行，需另行审查并修改桥和测试，不能直接把本桥当作通用网关。此检查不是密码学构建溯源。

## 实测记录（2026-12-03）

Apple Silicon macOS 上使用官方 Editor 4.4.0 的 `openplc-cli` 和 STruC++ 0.8.1 编译成功，产物为 `simulator.wasm`。TCP 客户端依次验证 16 组，只有四项均为 1 时输出 1；输出线圈拒绝写入，第二客户端被关闭，原连接继续工作。四输入为 1 时断开连接，随后重连读到五位全 0；四输入为 1 时停止桥，观察到连接关闭，重启后的新实例读到五位全 0。进程退出前内部清零不可从外部直接观察，因此该重启结果不证明清零在退出之前完成。测试后服务已停止。

AI-Mech 项目中的 CST 教学适配器现已支持本四输入桥；该 CST 页面和适配器不包含在本示例目录中，需在完整 AI-Mech 项目中按其文档启动。无实机连接，也不保证工业安全、实时性或现场协议兼容。许可证与官方来源见 [本机实验总说明](MACOS-LAB.md)。
