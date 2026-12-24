# 即时英译中 v2.0.2 — 代码审计报告（v3 重构基线）

- 审计日期：2026-12-24
- 审计对象：`C:\ai项目文件包\网页实时英译中插件`（工作目录，manifest 版本 2.0.2）
- 基线提交：`c643d05`（tag `v2.0.2-baseline`，分支 `main`）；重构分支 `refactor/v3-model-market`
- 回滚包：`C:\ai项目文件包\网页实时英译中插件_回滚备份_v2.0.2\`（33 个文件，486,121 字节）

## 1. 文件树与入口

```
manifest.json          MV3 清单（v2.0.2）
README.md              说明（含 OPUS-MT 未集成声明）
安装指南.html          安装说明
icons/                 icon16/32/48/128.png
src/background/
  service-worker.js    753 行  入口：importScripts 加载 shared/config、light-provider、local-service、light-client
  local-service.js      67 行  本地推理服务探测（Ollama / OpenAI 兼容）
  light-client.js       73 行  offscreen 文档生命周期 + 轻量翻译请求
src/content/
  content.js           669 行  入口：扫描/队列/进度/设置监听/悬浮球/标题翻译
  segmenter.js         413 行  文本节点收集（块级/内联判定、噪声过滤、属性翻译）
  renderer.js          423 行  译文标记解析、替换/对照写回、悬停原文、还原
  sitepacks.js         975 行  GitHub 站点精确词表/正则/术语（UT_DICT）
  styles.css
src/light/
  offscreen.html / offscreen.js / runtime.js / validate-worker.js   轻量翻译运行时
src/options/           options.html(283 行) options.js(551 行) options.css   设置页
src/popup/             popup.html(178 行) popup.js(249 行)
src/shared/
  config.js            DEFAULTS / MSG / CMD / SKIP_TAGS / hostMatches / normalizeOllamaBase
  light-provider.js     OPUS 与 Chrome 语言包的选择逻辑
tools/
  install-opus-runtime.ps1   从 npmmirror/HF Mirror 拉取 Transformers.js 3.8.1 + OPUS-MT q8（本机未执行过）
  test-v2.cjs / test-routing.cjs / test-light-setup.cjs   Node 模拟测试（三份均通过）
```

源码合计 27 个文件（src/tools/icons），JS 约 9,200 行。

## 2. Manifest 审计

| 项 | 实际值 |
|---|---|
| manifest_version | 3 |
| version | 2.0.2 |
| permissions | storage, contextMenus, activeTab, scripting, declarativeNetRequest, declarativeNetRequestWithHostAccess, offscreen |
| host_permissions | `<all_urls>` |
| content_scripts | http/https，document_idle，5 个 JS + 1 个 CSS |
| web_accessible_resources | **未声明**（offscreen 内部页面不需要，但意味着页面侧不能 import 扩展资源） |
| CSP | `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'` |
| 缺省项 | 无 `unlimitedStorage`、无 `alarms`、无 `sidePanel` |

权限评估：`<all_urls>` + DNR 是当前全网翻译 + 删除本地服务 Origin 头的必要代价；`declarativeNetRequestWithHostAccess` 仅用于本地 Ollama 规则。没有多余权限，但也没有为模型下载/存储预留 `unlimitedStorage`。

## 3. 当前翻译链路

```
content.js scan() → segmenter.collect() 收集文本节点/属性
  → unit 入队（viewportRank：视口内 0 / 下方 1 / 上方 2）
  → pump() 按 settings.batchSize 分批
  → send({type:'ut:translate', texts, glossary})   ← 仅传纯文本数组
  → service-worker onMessage → enqueue(chain 串行) → translateTexts()
      → IndexedDB 缓存 ut-translations-v2（key = sha256(引擎上下文)|原文）
      → runEngine() 三选一：
          local → UT_LOCAL.probe/discover → /api/chat 或 /v1/chat/completions
          cloud → /chat/completions（Bearer key）
          light → UT_LIGHT.translate → offscreen.html → runtime.js（Chrome Translator 或 OPUS）
      → 失败时按 settings.fallbackToCloud / lightFallback 显式回退
  → content.js 收到 translations → renderer.commit() 写回 DOM
  → renderer.restore() / toggleOriginal() 还原
```

要点：
- 请求没有 requestId / timeout / 取消协议；`send()` 只做 `chrome.runtime.sendMessage` 回调。
- 队列串行在 service worker 内存里（`chain` Promise）；SW 休眠即丢队列，但 content 端未感知。
- 缓存按「引擎+模型+地址+术语」做 context 分桶，命中则跳过推理。
- 页面关闭后无取消消息；过期的译文由 content 端自己判断（`doRestore` 后丢弃）。

## 4. 功能实现矩阵

| 功能 | 位置 | 状态 | 证据/说明 |
|---|---|---|---|
| 网页文本识别（块级/内联/噪声/属性） | segmenter.js | 已实现未验证（真实浏览器） | `collect/walk/buildUnit/collectAttrs` 完整；仅 Node 语法级测试 |
| 视口优先排序 | content.js `viewportRank` | 已实现未验证 | 用 getBoundingClientRect 排序，**没有 IntersectionObserver**，滚动只靠重扫排序 |
| 动态内容识别 | content.js `setupObserver` | 已实现未验证 | 1 处 MutationObserver + `observeDynamic` 开关 |
| GitHub 术语词典 | sitepacks.js（975 行）+ `UT_DICT.glossaryString` | 已实现 | 精确表/正则/术语经 `glossary` 字段随请求发往后端，也用于本地词典替换 |
| 术语匹配与缓存 | service-worker `TECH_GLOSSARY`；缓存 key 含术语上下文 | 已实现 | 术语变化会换缓存桶（等于不命中） |
| 中英对照 / 仅替换 | renderer.js `commit` / `commitBilingual` | 已实现未验证 | 由 `displayMode` 控制 |
| 悬停查看原文 | renderer.js `bindHover/showTip` | 已实现未验证 | 设置项 `showOriginalOnHover` 已绑定到 `R.configure` |
| 原文恢复 / 中英切换 | renderer.js `restore/toggleOriginal` | 已实现未验证 | 快捷键 Alt+Shift+T / Alt+Shift+O |
| 黑白名单 | service-worker `toggleInList` + options | 已实现 | 两名单互斥 |
| 云端 OpenAI 兼容 API | service-worker `callCloud` | 已实现未验证（未实测真实 key） | 支持超时与 401/402/404 提示 |
| 本地服务（Ollama/Strata/llama.cpp） | local-service.js | 已实现未验证（本机无服务可测） | 只探测固定回环端口，不发扫描 |
| Chrome 内置 Translator | runtime.js + offscreen | 已实现未验证 | 需 Chrome 138+；依赖 `Translator` API |
| OPUS-MT 浏览器推理 | runtime.js `provider==='opus'` | **不可用（仅预留）** | 依赖 `src/light/vendor/transformers.web.js` 与 `models/onnx-community/opus-mt-en-zh`，**目录不存在**；`install-opus-runtime.ps1` 从未执行 |
| 多模型市场 / 用户自选模型安装 | — | **不存在** | 无模型清单 JSON、无下载器、无安装状态机、无 OPFS 使用 |
| 模型下载（断点续传、SHA256、多源） | — | **不存在**（插件内） | 仅 PowerShell 脚本有单一硬编码哈希 |
| 双语方向 zh→en | — | **不存在** | 全链路写死 `en→zh`（prompt 与 Translator 语言对、OPUS 模型单向） |
| 推理 Worker / 消息 schema | runtime.js 用 offscreen 页面内嵌 Worker 校验；实际推理在 offscreen 主线程 | 部分 | SW 休眠恢复、取消、超时协议均无 |
| 设置页三引擎切换 | options.html/js | 已实现未验证 | 一键启用轻量翻译、本地自动探测、云端测试 |

## 5. 依赖与许可证

- 运行时无第三方依赖（纯原生 JS + WebExtension API）。
- 可选组件（未安装）：`@huggingface/transformers@3.8.1`（Apache-2.0）、`onnxruntime-web`（MIT）、`onnx-community/opus-mt-en-zh`（仓库标注 CC-BY-4.0，上游 Helsinki-NLP/opus-mt-en-zh 为 Apache-2.0）。
- 许可证：仓库根 `LICENSE` 为 MIT（v2.0.1 上传时补，v2.0.2 原目录没有，已随基线恢复）。

## 6. 测试现状

| 脚本 | 类型 | 结果 | 覆盖 |
|---|---|---|---|
| tools/test-v2.cjs | Node 模拟（stub chrome） | 通过 | 本地协议探测、凭据隔离、标记/URL 保护、分块覆盖、manifest 与 UI ID |
| tools/test-routing.cjs | Node 模拟 | 通过 | 启动、路由、离线偏好、显式回退 |
| tools/test-light-setup.cjs | Node 模拟 | 通过 | 自动选后端、失败拒绝、一键流程、进度 |

- Node v22.22.2，npm 10.9.7；本机 Chrome 与 Edge 均已安装。
- 网络实测：huggingface.co / hf-mirror.com / modelscope.cn / npmmirror / npmjs 均返回 200。
- **未执行过任何真实浏览器加载、真实模型推理、真实云端调用测试**。

## 7. 已知缺陷与风险

1. OPUS 入口指向不存在的 `src/light/vendor/`，`choose()` 静默退回 Chrome 语言包 —— 用户以为装的是 OPUS-MT，实际是 Chrome 内置（违反「不得冒充」要求，重构必须修）。
2. 单向（en→zh）写死，无 zh→en 能力。
3. 引擎配置与站点列表存在 `storage.sync`（含 cloudApiKey！）— 密钥会随 Chrome 同步上传云端，需迁到 `storage.local`。
4. 无 `web_accessible_resources`，没有可放在页面侧的推理 Worker。
5. 缓存命中只靠 SW 内存 Map + IndexedDB 整表覆盖写（4000 条上限），无并发锁。
6. 队列、探测缓存都在 SW 内存，SW 被回收后请求失败且 content 没有重试语义。
7. 没有 requestId / 取消 / 超时；页面离开后后台仍在翻译。
8. `service-worker.js` 里 `resolveLocal` 依赖 30s 探测缓存，本地服务重启后首请求可能误报。
9. 文案与实现不一致：README 写「OPUS-MT 已预留适配代码」，但 `runtime.js` 只有 1 处动态 import，无本地文件缓存管理。
10. `content.js` 的 `viewportRank` 每次扫描全量重排，长页面有性能开销。
11. `sitepacks.js` 有重复键 `gist`（无害但脏）。
12. `test-*.cjs` 是源码级 stub 测试，不加载真实扩展，不能作为「浏览器通过」证据。

## 8. 重构要点（阶段 2 起）

- 新增 `model-catalog.json`（多模型、方向、量化、许可证、SHA256、多源）。
- 新增模型管理内核：下载（Range/断点续传/多源/哈希校验）、OPFS 权重存储、IndexedDB 元数据、安装状态机。
- 新增页面侧推理 Worker（WASM/ONNX），统一适配器接口 `initialize/load/translate/unload/dispose/healthCheck/getCapabilities`。
- 保留现有三引擎与旧功能，新增独立 `plugin-model` 引擎；Chrome 内置/云端/本地服务保持独立标识且不自动回退。
- 修复：密钥存储迁移、OPUS 伪装问题、请求 ID/取消/超时、SW 休眠恢复。
- 逐项跑真实 Chrome/Edge 验证并如实记录「通过 / 失败 / 未执行」。
