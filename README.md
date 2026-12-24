# 即时英译中 v2.0.2（国内下载源验证版）

Chrome Manifest V3 扩展。保留网页识别、站点术语词典、视口优先与动态内容翻译、中英对照、还原、右键菜单和快捷键。

## 三个独立引擎

- **轻量离线**：本交付包默认使用 Chrome Translator API（Chrome 138+，须确认浏览器和设备支持），首次点击「一键启用轻量翻译」自动检查、下载语言包、验证中文试译、启动后台会话并保存配置。之后翻译时按需自动启动，空闲释放内存。无需 Python、Ollama 或 API 密钥。语言包并未随 ZIP 附带。
- **通用本地大模型**：支持 OpenAI 兼容接口（包括 Strata / llama.cpp / LM Studio 等）与 Ollama 原生接口。自动探测预设回环端口和用户配置地址，并读取接口报告的模型列表；不能枚举任意 Windows 进程及端口。Ollama 可读取 /api/ps 识别正在加载的模型。其它服务的 /v1/models 不一定代表模型已经载入内存。
- **云端 API**：兼容 OpenAI 接口，正文会发送到所配置服务商，需要有效密钥。

## 安装

1. 解压 ZIP 到固定目录；直接修改的项目目录也可使用。
2. Chrome 打开 chrome://extensions/，启用开发者模式，点「加载已解压的扩展程序」，选择含 manifest.json 的目录。
3. 已加载 1.2.1 的用户可在原扩展卡片点击重新加载，网页刷新一次，既有网站名单和引擎配置保留。
4. 点击扩展图标 → 全部设置 → 选择引擎。轻量模式初次使用时只需点击「一键启用轻量翻译」；如语言包下载失败或 API 不可用，改用本地/云端。
5. 在目标网页点击「翻译本页」或 Alt+Shift+T；Alt+Shift+O 切换原文。

## Strata / llama.cpp / Ollama 自动检测

默认端口：47831、47832、11434、1234、8080、8000、5001、7860、4891、15200。检测前启动本地推理服务，不需要重复启动模型。设置中点自动检测，选服务和模型即可。

手动地址可填写：
- http://127.0.0.1:47831/v1
- http://127.0.0.1:47832/v1
- http://127.0.0.1:11434
- 自己的局域网地址和端口（仅明确填写后请求；不会扫描局域网）。

兼容接口默认不发送密钥；若服务启用了认证，填写可选本地 API 密钥。通过 /v1/models 及 /v1/chat/completions 调用。无可用模型时请在服务中加载或选择；自动检测不会调用操作系统命令启动模型。云端备用与轻量模式的备用策略分开，轻量默认不向云端发送正文。

## OPUS-MT 可选后端（尚未随本交付包集成）

当前工作环境联网下载被限制，不能将 OPUS-MT INT8 权重和 Transformers.js / ONNX Runtime Web 打包。插件已预留真正的 OPUS-MT 推理适配代码，不含伪造译文或远程执行脚本。Chrome 原生翻译是独立、明确标示的临时后端，不是 OPUS-MT。

在具备 Node.js 和 npm/模型仓库网络的开发电脑运行：
  powershell -ExecutionPolicy Bypass -File tools/install-opus-runtime.ps1

脚本默认从 npm 国内镜像安装固定版本 Transformers.js 3.8.1，并从 HF Mirror 下载固定提交的 q8 模型文件，包含模型配置、分词器、编码器和合并解码器；文件下载完成后才复制到项目。重新加载扩展，默认自动选择已检测到的 OPUS-MT 运行库，点击一键启用；也可在高级设置中手动选择。未打包运行库时隐藏 OPUS-MT 选项，不要求普通用户执行此脚本。运行库已预设 WASM q8；若模型未预先打包，首次需联网获取 onnx-community/opus-mt-en-zh 数据文件（编码器与合并解码器约 246 MB，不含分词等文件）。如自行准备模型文件，可按 models/onnx-community/opus-mt-en-zh/ 的 Hugging Face 仓库结构存放，运行时优先尝试本地文件。该准备脚本和 OPUS-MT 真实推理尚未经本机实测。

上游模型：https://huggingface.co/Helsinki-NLP/opus-mt-en-zh （Apache-2.0）。
ONNX 转换：https://huggingface.co/onnx-community/opus-mt-en-zh （仓库标注 CC-BY-4.0）。第三方组件实际打包时需保留许可证、版本锁和归属说明，并复核再分发条款。

## 本次变更与测试

- 三引擎独立调度、双协议本地服务探测、模型选择、凭据隔离。
- 轻量翻译独立的显式回退策略、后台页面和标记/URL/邮箱保护。
- 按引擎/模型/术语上下文隔离的 IndexedDB 译文缓存。
- 取消/还原后丢弃过期翻译结果，恢复网页节点翻译状态。
- 语法与静态结构校验；模拟 API 单元测试通过。
- 尚未完成真实 Chrome 语言包下载、真实 Strata/Ollama 翻译与浏览器全流程联调。不能宣称所有真实后端通过；如 API 不可用，设置页会明确报错。

开发测试（需要 Node.js，用户安装扩展不需要）：
  node tools/test-v2.cjs
  node tools/test-routing.cjs
  node tools/test-light-setup.cjs

## v2.0.1 一键启用体验

- 默认自动检测本地运行库，缺少 OPUS-MT 时自动选择 Chrome 英译中语言包；旧的不可用 OPUS-MT 配置不会卡住流程。
- 仅显示当前选中的引擎设置。模型切换、备用策略及手动释放均折叠到高级设置。
- 首次点击启用时先在可交互设置页下载，再由后台真实试译成功后保存启用状态。配置状态保存在当前浏览器，本地模型不随同步设置跨设备迁移。
- 弹窗会提示尚未配置，点击可进入设置；完成一次配置后翻译时自动按需启动。
- 新增一键配置与后台启动模拟测试，仍未在真实浏览器中验证语言包下载和推理。Chrome 不支持本地 Translator API 时不会伪装成功。

## 国内下载源（v2.0.2）
- 默认开发端运行库： https://registry.npmmirror.com/ 。备选： https://registry.npmjs.org/ 。
- 默认模型来源： https://hf-mirror.com/onnx-community/opus-mt-en-zh ，固定版本 4dc37afc6deb160f4c9048260d48019ee497658e。
- 官方备选： https://huggingface.co/onnx-community/opus-mt-en-zh 。
- 魔搭原始模型页面： https://www.modelscope.cn/models/Helsinki-NLP/opus-mt-en-zh/summary 。此仓库未核实具备本扩展要求的完整 ONNX q8 文件，不作为直接下载后端。
- 开发者准备完整离线包： powershell -ExecutionPolicy Bypass -File tools/install-opus-runtime.ps1
- 仅打包运行库、由浏览器首次下载模型： powershell -ExecutionPolicy Bypass -File tools/install-opus-runtime.ps1 -SkipModel
- 若国内镜像不可用，明确改用官方源： powershell -ExecutionPolicy Bypass -File tools/install-opus-runtime.ps1 -Source Official
- 若运行库已安装，可在设置页高级设置选择 HF Mirror / 官方源 / 仅本地。切换下载源后点击「一键启用」；只有后台成功试译才保存启用状态。
- 安装工具仅对解码器使用从上游公开的 SHA256 校验，其他文件仅做基本格式/尺寸检查；整体模型真实性和运行能力仍须验证。第三方包锁文件记录实际依赖。
- 下载源连通性不由扩展保证；不能因镜像域名在中国大陆通常可访问而宣称已经下载成功。

## 真实测试记录（2026-12-24）
| 项目 | 实际结果 |
|---|---|
| npm 官方与 npmmirror 查询 | 失败：执行环境 npm only-if-cached，目标未缓存 |
| Hugging Face / HF Mirror / 魔搭 HTTPS 请求 | 失败：环境代理 127.0.0.1:9 拒绝连接 |
| 本机 Chrome 英中语言包 | 检测到 TranslateKit en_zh 文件；尚未验证真实推理 |
| 扩展 Chrome 实机联调 | 未完成：Chrome 测试窗口连接超时 |
| OPUS-MT 下载与 WASM 推理 | 未完成：运行库和模型未下载、未安装 |
| 模拟测试 | test-v2 / test-routing / test-light-setup 通过（不等于真实推理） |
| JS / PowerShell 语法 | 通过 |
| 真实网页翻译与动态内容、还原 | 尚未实测 |

真实验收步骤：在 Chrome 重新加载当前目录，进入扩展设置选轻量翻译、点击一键启用并确认试译实际中文。打开测试英文网页，执行翻译；检查页面正文、中英切换和还原，再断网刷新进行离线复测。OPUS-MT 的首次下载应采用未缓存的环境进行测试，不能将预置语言包误记为首次下载成功。若下载失败、后台未响应或页面段落未返回译文，当前版本显示失败而非绿色完成标志。