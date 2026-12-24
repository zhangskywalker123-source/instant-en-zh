# 测试报告 — 即时英译中 v3.0.0

- 测试日期：2026-12-24
- 结论标记只有三种：**通过 / 失败 / 未执行**；模拟测试不写作实机通过。
- 原始日志：`docs/test-logs/*.log`（脚本输出行以 `E2E_RESULT` 开头，未加工）。

## 0. 测试环境

| 项 | 值 |
|---|---|
| 实机浏览器 | Microsoft Edge **159.0.4402.78**（Chromium 内核，`--load-extension` 仍可用） |
| Chrome | 159.0.8154.113 已安装；官方稳定版已移除此命令行参数（实测 `--disable-extensions-except` 被忽略、扩展不加载），**未在 Chrome 内执行自动化**（见 §C） |
| 系统 | Windows 11 x64 |
| 逻辑核心 / 内存（`navigator.hardwareConcurrency` / `deviceMemory`） | 8 核 / 16 GB（**不是 8GB 设备**） |
| 跨源隔离 | `crossOriginIsolated = false` → WASM 单线程 |
| 存储配额（`navigator.storage.estimate`） | 约 162–182 GiB，测试用 488.2 MiB；`persisted = 未授予` |
| 推理后端 | onnxruntime-web WASM（随 `transformers.min.js` 打包），`dtype=q8`、`numThreads=1` |
| 夹具服务 | `python -m http.server 8765 --bind 127.0.0.1 --directory tools/fixtures` |
| 测试驱动 | `tools/e2e-test.cjs`（CDP，独立临时 profile `%TEMP%\ut-e2e-profile-v3`，每次全新启动） |

> 最终整轮套件（e2e_v3）跑完后，仅又修改了三处 UI/展示逻辑：`model-manager.js` 状态归一化（把上次会话残留的 running 显示为空闲已卸载）、`market.js` 按钮文案、`options.html` 页头版本文本；随后用同一 profile 重跑了 `marketui`（日志 `marketui2.log`）确认市场 UI。未改变推理/下载/翻译逻辑。

## A. 工程测试

| 用例 | 结果 | 证据 |
|---|---|---|
| Manifest JSON 有效、MV3、权限含 `unlimitedStorage`/`offscreen`、CSP `wasm-unsafe-eval` | 通过 | `node tools/test-v3-model.cjs` |
| 全部 JS 语法检查（`node --check` ×17 文件，worker 以 ESM 方式检查） | 通过 | 开发过程命令输出 |
| 原有 3 份 Node 模拟测试（本地探测、路由、轻量配置、manifest/UI ID） | 通过 | `test-v2.cjs`、`test-routing.cjs`、`test-light-setup.cjs` |
| v3 静态/单元：清单字段/哈希格式/体积=合计/适配器 ID/清单不含脚本/状态机/UI 接线/拒绝未授权网页调用/无公钥拒绝远程清单 | 通过 | `tools/test-v3-model.cjs` |
| 扩展在真实浏览器加载、SW 启动、offscreen 创建、Worker 启动、能力上报 | 通过 | `e2e-test.cjs basic`（capabilities `adapter=transformers-js-marian, backend=onnxruntime-web/wasm`） |
| 真实下载（多源 GET、流式写入 OPFS）、文件大小核对、逐文件 SHA-256 校验 | 通过 | 两个模型安装日志：`install_en.log`、`install_zh.log` |
| 真实加载 + 真实推理自测（非模拟） | 通过 | 同上（自测输出见 §B） |
| 配置页模型市场真实渲染：5 张卡片、状态徽标、按钮可用性、不支持模型按钮 disabled、设备/存储信息 | 通过 | `marketui2.log`、截图 `docs/options-market.png` |
| Service Worker 休眠后宿主存活（42 s 后 offscreen 仍存在、模型仍 loaded） | 通过 | 开发期 `e2e-test.cjs eval`（同一代码，早一轮 profile） |
| 暂停/断点续传 | 未执行 | 代码已实现（Range + OPFS 断点），未在真实浏览器做中断续传自动化用例 |
| 损坏文件/哈希不匹配恢复 | 未执行 | 代码已实现（删除坏文件并报错），未做真实篡改用例 |
| Worker 超时/错误拒绝 pending 请求 | 未执行 | 代码已实现，未做注入故障用例 |
| 页面关闭取消未完成任务 | 未执行 | 现有内容脚本无 cancel 消息；属已知限制 |
| CSP / 不执行远程代码 | 通过 | `test-v3-model.cjs`：worker 仅 import 随包 `transformers.min.js`；清单不含脚本字段 |

## B. 模型测试（真实浏览器，Edge 159）

### B.1 安装 → 校验 → 加载 → 自测 → 启用

| 模型 | 结果 | 全流程耗时 | 加载耗时 | 自测耗时 | 自测输出 |
|---|---|---|---|---|---|
| `opus-mt-en-zh-q8`（ONNX q8，255,907,815 B） | **通过** | 38,157 ms | 8,577 ms | 725 ms | `欢迎收看本页 这是本地翻译自我测试` |
| `opus-mt-zh-en-q8`（ONNX q8，255,908,371 B） | **通过** | 37,048 ms | 7,046 ms | 794 ms | `Welcome to this page, which is self-measured by a local translation model.` |

- 两模型均为国内镜像 hf-mirror 成功；下载过程由页面宿主事件驱动，OPFS 最终占用 488.2 MiB（两模型），与清单合计（511,816,086 B ≈ 488.1 MiB）一致。
- 切换模型：先安装/启用 en→zh，再安装/自测 zh→en，旧模型自动释放后新模型加载成功（无并存双模型）。
- 推理 Worker 在同一浏览器进程内完成推理后，后续查询健康检查通过；空闲卸载（`idleSeconds=3`）后 6s 状态为 `idle_unloaded`、`loaded=false`（`idle.log`）。

### B.2 翻译质量抽样（真实输出，未改写）

**en→zh**（`tr_en.log`，首条含 8.8 s 冷加载，其后 516–928 ms/条）：

| 原文 | 译文 | 耗时 |
|---|---|---|
| Hello, welcome to this page. This is a local translation self test. | 欢迎收看本页 这是本地翻译自我测试 | 8,779 ms（含加载） |
| Click the button to translate this page into Simplified Chinese. | 单击按钮将此页面翻译为简化中文。 | 516 ms |
| This repository contains 42 files with a total size of 256 MB; see https://example.com/docs for details. | 该存储库包含42个文件,总大小为256 MB;参见 https://example.com/docs 详细信息。 | 890 ms |
| Open the pull request to review the code diff and resolve merge conflicts before merging the branch. | 公开拉动请求, 以在合并分支之前审查代码 diff 并解决合并冲突 。 | 928 ms |
| The quick brown fox jumps over the lazy dog while the compiler optimizes the intermediate representation. | 快速棕狐跳过懒狗 编译者优化中间代表 | 554 ms |

**zh→en**（`tr_zh.log`，首条含 8.3 s 冷加载，其后 533–782 ms/条）：

| 原文 | 译文 | 耗时 |
|---|---|---|
| 欢迎使用本页面，这是一个本地翻译模型测试。 | Welcome to this page, which is a local translation model test. | 8,250 ms（含加载） |
| 请打开设置页面，然后点击翻译本页按钮。 | Open the setup page and click on the translation page button. | 533 ms |
| 这个仓库包含 42 个文件，总大小为 256 MB，支持 https://example.com/docs 链接。 | This repository contains 42 files, with a total size of OCRT, supported https://example.com/docs link. | 674 ms |
| 点击“拉取请求”查看代码差异，并确认合并冲突已解决。 | Click to " Pull requests " to view code differences and confirm that a merger conflict has been resolved. | 782 ms |

- 保护项：URL、邮箱、`<pre><code>` 整块、`do-not-translate-this-string` 字面量均保持原样（见 §D 页面结果）。
- 质量评估（如实）：140M 小模型短句可用，长句和技术术语有直译/误译（`commit`→“承诺”、`256 MB`→“OCRT”）。已写入模型限制说明与 UI 卡片。

### B.3 不支持模型

| 用例 | 结果 | 证据 |
|---|---|---|
| `install qingyi-mt-140m` 被拒绝并返回真实原因 | 通过 | 返回“仅提供 CTranslate2 权重（model.bin，141,899,552 字节）……当前浏览器不支持” |
| 市场卡片对 3 个不支持候选显示 disabled 按钮 + 原因 | 通过 | `marketui2.log` |
| 卸载并删除权重 | 未执行 | 代码已实现（OPFS 递归删除 + IndexedDB 删除），未做真实浏览器用例 |

### B.4 方向真实性

- `opus-mt-en-zh-q8` 仅 en→zh、`opus-mt-zh-en-q8` 仅 zh→en，清单 `bidirectional:false`，界面显示“单向”；未伪造双向。

## C. 设备测试

| 用例 | 结果 | 说明 |
|---|---|---|
| 本机（8 逻辑核 / 16 GB / CPU-only WASM）完整安装、加载、翻译 | 通过 | 见 §B/§D；吞吐约 107–205 字符/秒（en→zh）、34–149 字符/秒（zh→en，批次间波动） |
| 真实 **8GB RAM CPU-only** 设备 | **未执行** | 无 8GB 测试机；仅 16GB 机器数据。`navigator.deviceMemory` 为近似值；内存峰值无法从浏览器取得，标记不可用 |
| 模型切换 | 通过 | en→zh 安装后切换 zh→en 成功 |
| 空闲卸载 + 下次翻译自动重载 | 通过 | `idle.log`；重载后翻译成功（`offline.log` 新进程从 OPFS 加载） |
| 浏览器关闭/重启后保留已安装模型 | 通过 | 每轮 e2e 均为全新浏览器进程，模型状态与权重从 OPFS 恢复并翻译成功 |
| 断网使用（屏蔽所有外部 DNS，仅 127.0.0.1） | 通过 | `offline.log`：`离线翻译工作没有网络。` / `请单击设置按钮。` |
| 内存不足保护 | 未执行 | 未做强制低内存注入；OOM 时 Worker 会报错并进入 `run_failed`，未实测 |
| Chrome 实机 | **未执行** | Chrome 159 官方版禁用 `--load-extension` 自动化；手动加载未受影响。可用 Chrome for Testing 复测 |

## D. 网页端到端测试

夹具：`tools/fixtures/en-article.html`（GitHub 风格技术文章：标题/段落/长句/URL/邮箱/代码块/列表/工业设计段落）、`zh-article.html`（中文对应）。

| 用例 | en→zh（`page_en.log`） | zh→en（`page_zh.log`） |
|---|---|---|
| 引擎/模型设置 | engine=model, modelId=opus-mt-en-zh-q8, direction=en-zh | engine=model, modelId=opus-mt-zh-en-q8, direction=zh-en |
| 本页翻译完成度 | **通过**：11/11 单元，0 失败，`replaced=11` | **通过**：9/9 单元，0 失败，`replaced=9` |
| 页面实际调用所选本地模型 | **通过**：模型宿主记录 `running`、`last_ms`/`last_chars` 更新；云端 key 为空、未配置回退；未走 Chrome 内置 | 同左 |
| 保护项（代码块/URL/邮箱/字面量） | **通过**：`function add(a, b) { return a + b; }`、`const repository = 'do-not-translate-this-string';`、URL、邮箱原样 | **通过**：代码块保留；URL/邮箱保留（该段其余中文分词未完全译出，见已知问题） |
| 动态新增内容自动翻译 | **通过**：追加 `<p>` 后 18.4 s 内变为 `动态插入段落应自动翻译。`（含空闲重载耗时） | **通过**：9.1 s 内变为 `Dynamic load: Additional paragraphs should be translated automatically.` |
| 原文恢复 | **通过**：恢复后文本与翻译前一致 | **通过** |
| 重复翻译避免 | 通过（同一节点 `__utQueued`；恢复后重新计数正常） | 通过 |
| 视口优先/滚动提升优先级 | 未执行（算法存在，无自动化断言） | 未执行 |
| 真实 github.com 页面 | 未执行（仅在本地夹具验证 GitHub 术语/代码块结构） | 未执行 |

**已知问题（如实记录）**

1. zh→en 页面中含 URL/邮箱的段落：`官方文档地址是 https://example.com/docs，如有问题也可以联系 support@example.com。` 输出为 `Official file address is https://example.com/docs，如有问题也可以联系 support@example.com。`——URL 前后的中文片段未被翻译（模型对以标点开头/结尾的短片段输出不稳定或保护切分后片段过短），属已知缺陷，后续应把 URL/邮箱替换为占位符整句送入模型。
2. OPUS-MT 译文生硬（见 §B.2）属模型能力限制，不是链路错误。
3. 页面等待循环在 zh→en 完成后 `pageStatus.active` 仍为 true（不影响译文与还原），状态字段语义需在后续修正。

## E. 旧功能回归

| 功能 | Node 测试 | 真实浏览器 |
|---|---|---|
| 网页文本识别/分块/属性跳过规则 | 通过（`test-v2.cjs` 覆盖标记/URL 保护/分块覆盖） | 通过（夹具文章 11 单元全部译出、代码块跳过） |
| GitHub 站点术语词典/本地 UI 词典 | 通过（`test-v2.cjs` manifest/UI ID） | 未执行（真实 github.com 未测） |
| 动态内容识别 | — | 通过（en/zh 两页动态段落均翻译，见 §D） |
| 原文恢复/中英对照/悬停原文/快捷键 | 未单独断言 | 原文恢复通过；对照/悬停/快捷键未执行 |
| 黑白名单 | 通过（Node 模拟站点规则） | 未执行 |
| 云端 API / 本地 Ollama 服务 / 轻量 Chrome Translator | 通过（`test-routing.cjs`、`test-light-setup.cjs` 模拟路由与配置） | 未执行（无 API 密钥 / 无本地推理服务 / 未单独验证 Chrome 语言包下载） |
| 未授权不自动调用云端 | 通过（静态：回退仅在显式设置且只对 cloud 引擎生效；页面测试云端 key 为空仍用本地模型完成） | 通过（见 §D） |
| 模型失败时旧引擎/旧模型保持可用 | 未执行 | 未执行（代码在 `activateModel` 失败分支尝试恢复上一个模型，未做故障注入实测） |

## F. 汇总

| 类别 | 通过 | 失败 | 未执行 |
|---|---|---|---|
| A 工程 | 10 | 0 | 5 |
| B 模型 | 5（含安装/自测×2、抽样×2、拒绝不支持×1） | 0 | 2 |
| C 设备 | 5 | 0 | 3（含 8GB 设备、Chrome、OOM） |
| D 网页端到端 | 6 类断言 ×2 方向 | 0 | 3 |
| E 旧功能回归 | 模拟全部通过 + 动态/恢复实机通过 | 0 | 真实 GitHub 页/云/本地服务/悬停/对照/快捷键 |

**未通过（0 项）**；**未执行项**已在上文逐条列出，未用模拟结果替代。
