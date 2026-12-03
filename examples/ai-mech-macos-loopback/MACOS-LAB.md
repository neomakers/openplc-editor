# Apple Silicon 本机 OpenPLC 演练

这是 AI-Mech 为 **OpenPLC Editor 4.4.0** 编写的教学桥，使用 Editor 实际编译的 WebAssembly 程序，提供仅限本机的 Modbus TCP 到模拟器 Modbus RTU 转发。它不是 OpenPLC 官方内置的 TCP 服务，不连接物理 PLC。此示例用两个 `%QX` 位作为软件测试变量，**不是实际接线或安全控制方案**。

## 本机已验证（2026-12-03）

- macOS 27.2、Apple Silicon；官方 Editor 4.4.0 ARM 镜像 SHA-256 `2b449b1693f58b58cb05730835a92a90fe0a312f5f739e33e92bd342b4bff2f0`，应用 Developer ID 签名及 Apple 公证通过。应用已安装至 `/Applications/OpenPLC Editor.app`。
- 在真实 Editor 中建立 ST 程序 `test_out := test_in;`，用内置模拟器编译运行，通过 Debugger 依次强制输入 FALSE、TRUE、FALSE，观察输出 FALSE、TRUE、FALSE；释放强制值并停止，日志显示 Simulator stopped、连接断开。
- 给模拟器配置 Modbus Server 后，Editor 明确警告该目标不支持此配置并在编译时忽略。直接连接所配 `127.0.0.1:15020` 被拒绝；因此下面的桥是额外适配，不能称为官方内置 TCP。
- 使用本项目桥启动同一工程生成的 `simulator.wasm`，真实 Modbus TCP 客户端在同一连接中写入 0、1、0 并读取两位，结果依次 `0/0`、`1/1`、`0/0`；断开后输入复位。自动测试也检查拒绝写入输出位及源码不匹配。未与 CST 交互，未测试真实设备。
- Editor 首次启动时部分 Arduino 库下载超时；本模拟器构建成功不代表其他 Arduino 板卡构建已具备全部依赖。

## 从零重现

1. 安装 [OpenPLC Editor 4.4.0 官方 Apple Silicon 版](https://github.com/Autonomy-Logic/openplc-editor/releases/tag/v4.4.0)，先按官方发行记录验证摘要和签名。需要 Node.js 24 和 Python 3；本机分别用 v24.22.1、3.9.6。
2. 在 Editor 中打开 `simulation-project`，目标选择 **OpenPLC Simulator**，打开 `main`，按 Play 编译运行，确认 Console 出现 `Simulator is running`，然后按同一按钮停止。本机也已验证使用绝对路径编译：`openplc-cli compile "$(pwd)/simulation-project" --target 'OpenPLC Simulator'`。本机相对路径曾报告成功但未在预期目录生成 WASM，所以请使用绝对路径并确认 `build/OpenPLC Simulator/simulator.wasm` 存在。不要在桥运行时同时重编译。
3. 在此文件所在目录运行 `node --no-warnings simulator-modbus.mjs`。成功会输出 JSON，显示 `127.0.0.1:15020`、Unit ID 1；如果端口被占用可指定 `--port 15021`。进程独占模拟器实例，按 Ctrl+C 停止。
4. 另开终端，同目录运行 `python3 demo_modbus.py`。应依次输出 `输入=0 输出=0`、`输入=1 输出=1`、`输入=0 输出=0`。若更改端口则两边都传 `--port 15021`。该客户端只连接 IPv4 回环地址。
5. 可在同一目录运行 `node --test tests/simulator-modbus.test.mjs`，它使用空闲的回环端口和实际编译的 WASM，测试后关闭进程。须先完成第 2 步生成 WASM。

## 点位与限制

- 零基 Modbus PDU 线圈 0 → `%QX0.0`（`test_in`，仅软件测试输入）；线圈 1 → `%QX0.1`（`test_out`，程序输出）。Unit ID 为 1。
- 桥仅支持 FC 01 读取两个线圈及 FC 05 写入线圈 0；拒绝写入线圈 1、其他地址和其他功能码。仅允许一个 TCP 客户端；断线、空闲超时或停止时将输入归零。它不是通用网关，也不是生产或安全系统。
- 程序改动后必须重新编译。桥启动时校验示例源码内容及编译时间，发现不匹配或源码比 WASM 新时拒绝运行；这不是密码学上的构建溯源。WASM 构建结果不作为源码发布。
- 桥每 20 ms 推进一次模拟时间；每个请求也推进一次扫描，因此大量请求会加快虚拟时间。此实现不适合定时精度、实时性或性能评估。
- 在模拟器里运行的同一项目与桥运行的 WASM 是**两个不同实例**，状态不共享；先停止 Editor 的模拟器再开桥。桥没有接入现有浏览器教学控制器或 CST。
- 官方项目及生成运行时涉及 GPLv3 等许可，请阅读 [Editor 仓库许可证](https://github.com/Autonomy-Logic/openplc-editor/blob/v4.4.0/LICENSE)；本项目桥与示例按 GPL-3.0-only 发布。依赖与商标归各自权利人。
