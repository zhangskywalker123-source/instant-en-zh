# 依赖与许可证清单（v3.0.0）

## 随扩展打包的可执行运行时（`src/light/vendor/`）

| 组件 | 版本 | 来源 | 许可证 | 说明 |
|---|---|---|---|---|
| `@huggingface/transformers`（`transformers.min.js`） | 3.8.1 | npm（npmmirror 安装，`dependency-lock.json` 记录依赖树） | Apache-2.0（`transformers-LICENSE`） | 浏览器端推理框架（bundled ESM，内含下项） |
| `onnxruntime-web`（打包在 `transformers.min.js` 内 + 独立 WASM 文件） | 1.22.0-dev.20250409-89f8206ba4（随 transformers 3.8.1 锁定） | npm | MIT（`onnxruntime-LICENSE`） | WASM 推理后端；独立文件 `ort-wasm-simd-threaded(.jsep).{mjs,wasm}` 共约 33 MB |

`src/light/vendor/` 文件清单（34,621,204 字节）：
`transformers.min.js`、`transformers-LICENSE`、`onnxruntime-LICENSE`、`dependency-lock.json`、`ort-wasm-simd-threaded.jsep.mjs`、`ort-wasm-simd-threaded.jsep.wasm`、`ort-wasm-simd-threaded.mjs`、`ort-wasm-simd-threaded.wasm`。

## 运行时下载的模型权重（不随扩展打包，由用户点击下载到本机 OPFS）

| 模型 | 文件数 | 下载体积 | 许可证 |
|---|---|---|---|
| `opus-mt-en-zh-q8`（onnx-community/opus-mt-en-zh @ 4dc37afc…） | 10 | 255,907,815 B | ONNX 转换仓库标注 CC-BY-4.0；上游 Helsinki-NLP/opus-mt-en-zh 标注 Apache-2.0。再分发/商用前请自行复核两者条款与归属要求。 |
| `opus-mt-zh-en-q8`（onnx-community/opus-mt-zh-en @ 8e3032eb…） | 10 | 255,908,371 B | 同上 |

## 项目自身代码

- `LICENSE`：MIT（Copyright (c) 2026 zhangskywalker123-source）。

## 未纳入 / 不再依赖

- 旧 `tools/install-opus-runtime.ps1` 仍保留用于开发参考；v3 已随包自带 transformers 运行时，普通用户不需要执行任何 PowerShell/node 脚本。
- 不依赖 Python / Node.js / Ollama / Strata 等外部进程（这些仅作为原有可选引擎，由用户自行运行的服务提供）。
