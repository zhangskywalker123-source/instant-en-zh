# 后续新增模型接入指南（v3.0.0）

扩展只执行随包代码；模型清单只是数据。新增模型分两类：

## A. 复用现有适配器（无需改代码，只更新清单）

适用：Transformers.js 3.8.1 支持、且仓库里有与 `transformers-js-marian` 约定一致的 ONNX 文件（`onnx/encoder_model_quantized.onnx` + `onnx/decoder_model_merged_quantized.onnx`，`dtype=q8`）。

1. 核实仓库的**权重许可证**（`cardData.license`）与上游权重许可证；不要把代码仓库许可证当权重许可证。
2. 拉取 Hugging Face API `https://huggingface.co/api/models/<repo>?blobs=true`，记录 commit `sha`、每个文件 `size` 与 `lfs.sha256`（非 LFS 小文件需自行下载计算 SHA-256）。
3. 在 `src/models/catalog.json` 增加条目（复制现有 opus 条目），字段要求：
   `model_id`（唯一、仅 `[a-z0-9-]`）、`name`、`version`、`publisher`、`description`、`language_pairs`（`en-zh` / `zh-en`，单向模型只写一个）、`bidirectional:false`、`model_format:'onnx'`、`runtime_adapter_id:'transformers-js-marian'`、`architecture`、`quantization`、`source_repo`、`revision`、`files[]`、`download_size_bytes`（= files 合计）、`download_mirrors[]`（至少 hf-mirror + huggingface 两个 https 模板）、`license`、`license_url`、`model_card_url`、`minimum_recommendation`、`compatibility_status:'supported'`、`test_status:'pending'`、`last_verified:null`、`limitations[]`。
4. 在设置页模型市场确认能下载、校验、加载、自测；通过后把 `test_status` 改为 `verified` 并填写 `last_verified`、`measured_latency`，同步更新 `docs/model-compatibility.md`。
5. 运行 `node tools/test-v3-model.cjs`。

## B. 需要新适配器（必须发新版本代码）

1. 在 `src/models/infer-worker.js` 增加适配器分支（或新的 Worker 文件），保持统一接口：`load / translate / unload / dispose / healthCheck / getCapabilities`。
2. 在 `catalog.json` 用新的 `runtime_adapter_id` 标识；扩展只按 ID 查找随包适配器，不加载任何远程脚本。
3. 新增运行时依赖必须随包放进 `src/light/vendor/` 并在 `docs/licenses.md` 登记许可证。
4. 新模型必须先在**真实浏览器**验证：下载→SHA-256→加载→双向/单向自测→网页端到端；无法验证的只能标 `compatibility_status:'unsupported'` 并写 `unsupported_reason`，UI 不提供安装按钮。
5. 8GB CPU-only 是目标设备，但必须在真机复测后才能把 `minimum_recommendation` 写成 8GB 可运行。

## 当前明确不支持的格式

- **GGUF**：需要 llama.cpp/wllama 类适配器；未集成前一律 `unsupported`。
- **CTranslate2 `model.bin`**：浏览器无运行时；未集成前一律 `unsupported`。
- **仅 safetensors**：未转换为 ONNX 前不可用。

## 清单远程更新与签名

- 默认 `signature_policy.remote_update = disabled-by-default`，只信任随包清单。
- 远程更新需：生成 Ed25519 密钥对 → 将公钥（JWK）写入 `catalog.signature_policy.pinned_public_key_jwk` → 发布 `catalog.json` 与 base64 签名 → 调用模型宿主 `verifySignedCatalog(text, signatureB64, publicKeyJwk)` 验签通过后才替换本地缓存；验签失败或无公钥一律拒绝，并保留上一份有效清单。
- 远程清单同样只允许声明数据文件与已有 `runtime_adapter_id`，不允许出现任何脚本字段（清单 schema 中不存在脚本位置）。
