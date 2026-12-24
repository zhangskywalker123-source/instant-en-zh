# 即时英译中 v3.0.0

Chrome / Edge Manifest V3 扩展：网页英⇄中翻译。v3 新增**本地模型市场**——用户在设置页选择模型 → 下载 → 校验 → 自动初始化 → 真实推理自测 → 启用；权重存放在浏览器 OPFS，由扩展内置的 WASM 推理 Worker（Transformers.js 3.8.1 + onnxruntime-web，CPU 单线程 q8）在浏览器内部完成翻译，不安装 EXE、不需要 Python / Node.js / Ollama。

原有能力全部保留：三个独立引擎（Chrome 内置轻量翻译 / 本地大模型服务 / 云端 API）、GitHub 站点术语词典、视口优先与动态内容翻译、中英对照/仅替换、悬停原文、还原、右键菜单、快捷键、黑白名单、翻译缓存。

## 翻译引擎（四个独立引擎，互不冒充）

| 引擎 | 说明 | 是否上传正文 |
|---|---|---|
| **本地模型**（新增） | 下方模型市场下载并启用。当前可用：OPUS-MT 英译中（en→zh）、OPUS-MT 中译英（zh→en），各约 244 MiB，ONNX int8 q8。 | 否（全部在浏览器内推理） |
| 轻量离线 | Chrome 138+ 内置 Translator API 语言包（需一键启用）；若项目内附带 `models/` 与运行时也可走 OPUS 组件。界面会明确标识当前实际后端。 | 否 |
| 通用本地大模型服务 | 自动探测 Ollama / Strata / llama.cpp / LM Studio 等本机 HTTP 服务（OpenAI 兼容或 Ollama 原生）。扩展不负责安装或启动这些服务。 | 否（发往本机服务） |
| 云端 API | OpenAI 兼容接口，需要用户自己填写密钥；**仅在用户选择云端或显式开启回退时才发送正文**。 | 是（所配置服务商） |

## 安装（用户）

1. 解压 `dist/即时英译中_v3.0.0.zip` 到固定目录（或使用 GitHub 仓库源码目录）。
2. Edge 打开 `edge://extensions/`（Chrome 为 `chrome://extensions/`），打开「开发人员模式」，点「加载解压缩的扩展」，选择含 `manifest.json` 的目录。
3. 点击扩展图标 → 全部设置 → 引擎选「本地模型」→ 在「本地模型市场」卡片点 **下载并启用**。
   扩展会自动：分块/断点续传下载（国内镜像 hf-mirror 优先，官方源兜底）→ 校验每个文件大小与 SHA-256 → 存入 OPFS → 初始化模型 → 用真实句子自测 → 通过后设为当前引擎。任一步失败都会显示原因并保留旧引擎/旧模型。
4. 打开英文网页（或中文网页，配合中译英模型），点扩展图标「翻译本页」或按 `Alt+Shift+T`；`Alt+Shift+O` 在译文/原文间切换。

已安装模型在浏览器重启后仍保留；空闲卸载后下次翻译会自动从本地 OPFS 重新加载（默认空闲 120 秒卸载，可在设置 `modelIdleSeconds` 调整，0 为不自动卸载）。

## 模型市场与兼容性

| 模型 | 方向 | 格式/量化 | 实际下载大小 | 许可证 | 状态 |
|---|---|---|---|---|---|
| `opus-mt-en-zh-q8` | en→zh | ONNX int8 (q8) | 255,907,815 B（约 244 MiB） | ONNX 仓库 CC-BY-4.0 / 上游 Apache-2.0 | ✅ 实机验证通过 |
| `opus-mt-zh-en-q8` | zh→en | ONNX int8 (q8) | 255,908,371 B（约 244 MiB） | 同上 | ✅ 实机验证通过 |
| `qingyi-mt-140m` | 声称多语 | CTranslate2（无 ONNX） | — | MIT | ❌ 当前浏览器不支持 |
| `hy-mt3-1.8b-q4_k_m` | 声称多语 | GGUF Q4_K_M 1.35 GB | — | Apache-2.0 | ❌ 当前浏览器不支持 |
| `hy-mt1.5-1.8b-q4_k_m` | 声称多语 | GGUF Q4_K_M 1.13 GB | — | 未明确声明（待复核） | ❌ 不支持 / 待审核 |

- 清单在 `src/models/catalog.json`：只声明数据文件（路径/大小/SHA-256/源 URL）与随包适配器 ID `transformers-js-marian`，不含任何远程脚本。远程清单默认禁用；`verifySignedCatalog` 已实现 Ed25519 验签，未配置固定公钥一律拒绝。
- OPUS-MT 两个方向是**两个独立模型**，不是同一模型双向。详见 `docs/model-compatibility.md`。
- 扩展内已随包分发 Transformers.js 3.8.1（Apache-2.0）与 onnxruntime-web（MIT），许可证文本在 `src/light/vendor/`。

## 开发与构建

```bash
# 不需要构建步骤：源码即扩展。打包可加载 ZIP（manifest.json 位于 ZIP 根目录）：
node tools/build-zip.cjs            # 输出 dist/即时英译中_v3.0.0.zip

# Node 静态/模拟测试
node tools/test-v2.cjs
node tools/test-routing.cjs
node tools/test-light-setup.cjs
node tools/test-v3-model.cjs

# 真实浏览器（CDP）实机测试：使用仍支持 --load-extension 的 Edge（Chrome 137+ 官方版已禁用该参数）
python -m http.server 8765 --bind 127.0.0.1 --directory tools/fixtures &   # 夹具页面
node tools/e2e-test.cjs basic
node tools/e2e-test.cjs install opus-mt-en-zh-q8
node tools/e2e-test.cjs translate opus-mt-en-zh-q8 en-zh
node tools/e2e-test.cjs page opus-mt-en-zh-q8 en-zh
node tools/e2e-test.cjs marketui
```

更多文档：
- `docs/audit-v2.0.2.md` 重构前审计与功能矩阵
- `docs/architecture.md` 模块图 / 消息协议 / 状态机 / 风险
- `docs/model-compatibility.md` 模型兼容性矩阵
- `docs/test-report.md` 实机测试报告（Edge + Chrome 159，通过 / 失败 / 未执行）
- `docs/build-and-install.md` 构建、打包与安装说明
- `docs/model-integration-guide.md` 后续新增模型接入指南
- `docs/licenses.md` 依赖与许可证
- `docs/rollback.md` 回滚到 v2.0.2 的方法

## 已知限制

- 未在真实 8GB 内存设备上实测（测试机 16GB），该验收项标记为「未执行」；OPUS-MT q8 在 8GB CPU-only 机器上的峰值内存与速度需实机复核。
- OPUS-MT 140M 属小模型：短句较准确，长句/技术术语可能出现生硬直译（实测原文见测试报告）。
- WASM 单线程推理约 100–200 字符/秒；切换模型需要数秒重新加载。
- 页面关闭后的任务取消、Service Worker 休眠恢复为尽力而为：推理状态在 offscreen 宿主内，不随 SW 休眠丢失，但 SW 内存里的待发队列不持久化。
- Chrome 官方稳定版（159 实测）已禁用命令行 `--load-extension`；自动化测试在 Edge 完成，并在 Chrome 159 上用 `Extensions.loadUnpacked` + CDP attach 完成实机复测（见 `docs/test-report.md` §G）。Chrome 手动「加载已解压的扩展程序」不受影响。

## 旧版本

v2.0.2 基线保存在 Git 标签 `v2.0.2-baseline`，原始 ZIP 仍在项目目录（`即时英译中_v2.0.0.zip` / `v2.0.1` / `v2.0.2-国内下载源验证版.zip`），目录备份在 `C:\ai项目文件包\网页实时英译中插件_回滚备份_v2.0.2\`。
