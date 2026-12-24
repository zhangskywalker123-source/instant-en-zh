# 即时英译中 v3.0.0 — 架构设计（阶段 2）

## 1. 总览

```
┌──────────────────────────── 网页（content scripts，隔离世界） ────────────────────────────┐
│ config.js  segmenter.js  sitepacks.js  renderer.js  content.js                          │
│ 扫描/分块 → 视口排序队列 → requestTranslation(texts, glossary)                            │
└──────────────────────────────────────┬──────────────────────────────────────────────────┘
                                       │ chrome.runtime.sendMessage {type:'ut:translate'}
┌──────────────────────────────────────▼──────────────────────────────────────────────────┐
│ background service worker（src/background/）                                              │
│  service-worker.js  ── onMessage 路由 / enqueue 串行 / 缓存(IndexedDB) / 菜单 / 徽标       │
│    ├─ local-service.js  本地 HTTP 服务探测与调用（Ollama / OpenAI 兼容）                    │
│    ├─ light-client.js   轻量引擎（Chrome Translator / OPUS）→ offscreen                    │
│    └─ model-client.js   本地模型引擎 → offscreen 的 ut-model-host 请求封装                   │
│  UT_MODEL_API（options/popup → SW）→ model-client.request(action, payload)                 │
└──────────────────────────────────────┬──────────────────────────────────────────────────┘
                                       │ runtime.sendMessage {target:'ut-model-host', action, payload}
┌──────────────────────────────────────▼──────────────────────────────────────────────────┐
│ offscreen 文档（src/light/offscreen.html；仅 chrome.runtime API，DOM + OPFS 可用）          │
│  models/protocol.js  models/model-manager.js（下载/校验/OPFS/IDB/状态机/推理调度）          │
│  light/runtime.js  light/offscreen.js（轻量引擎 + 消息分发）                               │
│      │ Worker 消息 {id, action, ...}                                                       │
│  ┌───▼─────────────────────────────────────────────────────────────────────────────────┐  │
│  │ src/models/infer-worker.js（module worker）                                          │  │
│  │  transformers.min.js 3.8.1（bundled ESM，含 onnxruntime-web）+ WASM（q8）              │  │
│  │  fetch 拦截：https://ut-model.local/<model_id>/<path> → OPFS ut-models/<model_id>/...  │  │
│  └────────────────────────────────────────────────────────────────────────────────────┘  │
│  OPFS: ut-models/<model_id>/<相对路径>     IndexedDB: ut-models-v1/models                   │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

设置页 `src/options/`：`options.js`（原有设置）+ `market.js`（模型市场 UI，只通过 `ut:modelApi` 调 SW）。

## 2. 消息协议

### 2.1 页面 ↔ SW（原有）
`ut:translate`、`ut:pageCommand`、`ut:pageStatus`、`ut:pageProgress`、`ut:getSettings` 等不变。

### 2.2 设置页/弹窗 → SW（新增）
```json
{ "type": "ut:modelApi", "action": "status|install|pause|uninstall|activate|deactivate|selftest|translate", "payload": { } }
→ { "ok": true, ...结果 } | { "ok": false, "error": "..." }
```
SW 拒绝 `sender.tab` 存在的来源（网页内容脚本不能操作模型）。

### 2.3 SW → offscreen 宿主
```json
{ "target": "ut-model-host", "action": "status|install|pause|uninstall|activate|deactivate|translate|selftest|verifyCatalogSignature|getCapabilities", "payload": { } }
```
`offscreen.js` 校验 `sender.id === chrome.runtime.id && !sender.tab` 后交给 `UT_MODEL_MANAGER.handle`。

### 2.4 offscreen → 所有扩展页面（事件）
```json
{ "type": "ut:modelEvent", "event": {
  "model_id": "opus-mt-en-zh-q8",
  "phase": "downloading|verifying|initializing|self_testing|enabled|running|idle_unloaded|download_failed|run_failed|paused|...",
  "percent": 0.42, "bytes_done": 1048576, "bytes_total": 255907815,
  "file": "onnx/encoder_model_quantized.onnx", "error": "" } }
```
下载/初始化进度按 250ms 节流。

### 2.5 offscreen ↔ 推理 Worker
请求 `{id, action:'load'|'translate'|'unload'|'dispose'|'healthCheck'|'getCapabilities', ...}`；
响应 `{id, ok:true, data}` / `{id, ok:false, error}`；进度 `{id, type:'progress', progress:0..1, file}`。
超时：加载 300s、批量翻译 240s、卸载 30s、健康检查 4s。Worker error 时拒绝所有 pending 请求并重建。

## 3. 数据结构

### 3.1 模型清单 `src/models/catalog.json`
字段：`model_id, name, version, publisher, description, language_pairs, bidirectional, model_format, runtime_adapter_id, architecture, quantization, source_repo, revision, files[{path,size,sha256}], download_size_bytes, estimated_disk_size_bytes, download_mirrors[{id,label,template}], license, license_url, model_card_url, measured_memory, measured_latency, minimum_recommendation, compatibility_status, test_status, last_verified, limitations[], unsupported_reason?`。
`runtime_adapter_id` 只能是随扩展打包的适配器（当前 `transformers-js-marian`）；清单不含任何可执行脚本或远程脚本 URL。

### 3.2 安装记录（IndexedDB `ut-models-v1/models`）
`{ model_id, status, installed, installed_at, verified_at, enabled_at, metrics{load_ms,self_test_ms,self_test_output,self_test_sample,self_test_at,last_ms,last_chars,last_at,last_chars_per_sec}, last_error, download?, updated_at }`

### 3.3 权重（OPFS）
`ut-models/<model_id>/<相对路径>`，例如 `ut-models/opus-mt-en-zh-q8/onnx/encoder_model_quantized.onnx`。

### 3.4 状态机
`not_installed → downloading → verifying → downloaded → initializing → self_testing → enabled → (translate) running → (idle) idle_unloaded → (next translate) initializing → running`
失败分支：`downloading → paused`（保留断点文件）→ 继续下载；`* → download_failed / run_failed`（保留旧模型/旧引擎，记录 `last_error`）。
`unsupported` 只由清单 `compatibility_status !== 'supported'` 决定，不提供安装。

## 4. 下载与存储策略

- 多源：`hf-mirror.com` 优先，`huggingface.co` 备用；逐文件逐源最多 3 次重试；以真实 GET（含 Range）结果为准，不拿 HEAD 成功当可下载。
- 断点续传：以 OPFS 中目标文件已有字节数为断点，发 `Range: bytes=N-`，`206` 追加写入（`createWritable({keepExistingData:true}).seek(N)`），`200` 则重置重下。
- 完整性：逐文件核对字节数 + SHA-256（`crypto.subtle.digest`）；不匹配则删除该文件并报 `SHA256 校验失败`。
- 存储：权重放 OPFS；元数据/状态放 IndexedDB；`navigator.storage.persist()` 尝试持久化并在 UI 展示是否授予；任何时刻展示 `estimate()` 的已用/配额。
- 安全：`model_id` 来自内置清单（校验后路径只做 OPFS 相对路径拼接）；不执行清单中的任何脚本/模板；`revision` 固定到 commit。

## 5. 推理与内存

- 仅在专用 Worker 跑 WASM 推理；`dtype:'q8'`、`device:'wasm'`、`numThreads:1`（无跨源隔离时 SharedArrayBuffer 不可用）。
- 同一时刻只加载一个 pipeline；切换模型先 `unload`（`pipe.dispose()`）再 `load`；新模型自测失败自动尝试恢复上一个已启用模型。
- 空闲卸载：`settings.modelIdleSeconds`（默认 120，0=不卸载）由 SW 随翻译请求带给宿主；卸载后状态 `idle_unloaded`，下次翻译自动从 OPFS 重载。
- 峰值内存：浏览器不暴露 Worker 内内存；只能记录可观测项（设备 `deviceMemory`、`hardwareConcurrency`、存储配额），其余标“不可用”。

## 6. 清单更新与信任

- 扩展默认只信随包 `src/models/catalog.json`。
- `catalog.signature_policy.remote_update = disabled-by-default`；`verifySignedCatalog(text, signatureB64, publicKeyJwk)` 已实现 Ed25519 验签（WebCrypto），未配置固定公钥时拒绝远程清单；远程 JSON 永远只作为数据，不含可执行内容。
- 新增适配器必须改扩展代码并重新发版；清单只能引用已存在的 `runtime_adapter_id`。

## 7. 风险清单

| 风险 | 影响 | 处置 |
|---|---|---|
| 8GB 设备内存峰值可能吃紧 | 加载 246MB 权重 + WASM 运行时，可能触发 OOM | 单模型运行、空闲卸载、q8 量化；未在真实 8GB 机实测（测试报告标未执行） |
| WASM 单线程速度 | 长页面翻译慢（约 100–200 字符/秒） | 批大小可调、可见区优先；后续可在跨源隔离下开多线程/WebGPU |
| OPUS-MT 译文质量 | 140M 模型对长句/术语译文较生硬（实测可见） | 如实标注；清单可扩展更强模型，Chrome 内置/云端/本地大模型仍可选 |
| 浏览器清理存储 | OPFS 数据可能被回收 | 申请持久化并展示状态；可重新下载 |
| SW 休眠 | 队列在 SW 内存，休眠丢队列 | 推理状态放 offscreen；SW 重启后重新 ensureHost；未做请求级持久化队列（已知限制） |
| 旧 OPUS 轻量路径 | `src/light/runtime.js` 的 OPUS 分支需要 `models/` 目录 | 已修正 vendor 文件名；未随包附带模型时仍回退 Chrome 语言包并明确标识 |
