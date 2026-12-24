# 构建、打包与安装说明（v3.0.0）

## 1. 可复现构建

扩展本身是纯源码（无编译步骤）；「构建」= 准备随包运行时 + 打包 ZIP。

### 1.1 运行时（已随仓库提交，一般无需重做）

```powershell
# 在任意空目录：
npm install --ignore-scripts --no-audit --no-fund --registry=https://registry.npmmirror.com/ "@huggingface/transformers@3.8.1"
# 依赖：@huggingface/transformers 3.8.1（Apache-2.0）+ onnxruntime-web 1.22.0-dev.20250409-89f8206ba4（MIT）
# 复制到扩展：
#   node_modules/@huggingface/transformers/dist/transformers.min.js   -> src/light/vendor/
#   node_modules/@huggingface/transformers/LICENSE                     -> src/light/vendor/transformers-LICENSE
#   node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.{mjs,wasm} -> src/light/vendor/
#   node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.{mjs,wasm}      -> src/light/vendor/（备用）
#   package-lock.json                                                  -> src/light/vendor/dependency-lock.json
```
注意：`dist/transformers.web.js` 依赖未打包的裸模块 `onnxruntime-common` / `onnxruntime-web`，不能在扩展里直接 import；必须使用已打包的 `dist/transformers.min.js`（本仓库已切换）。

### 1.2 模型清单

`src/models/catalog.json` 的 `files[].size` 与 `sha256` 取自 Hugging Face API（LFS 文件为 `lfs.sha256`，小文件为下载后本地 SHA-256），`revision` 固定到 commit。重新生成时可参考 `tools` 外的构建脚本流程：拉 `https://huggingface.co/api/models/<repo>?blobs=true`，核对 `sha` 与 `cardData.license`。不手工估算体积。

### 1.3 打包

```bash
node tools/build-zip.cjs
# 输出：dist/即时英译中_v3.0.0.zip（manifest.json 位于 ZIP 根目录）
```
ZIP 内容：`manifest.json`、`src/`（含 `src/models/catalog.json`、`src/light/vendor/` 运行时）、`icons/`、`README.md`、`INSTALL.html`、`LICENSE`。不包含 `tools/`、`docs/`、`models/`。

## 2. 安装

1. 解压 ZIP 到固定目录。
2. Edge 打开 `edge://extensions/`，或 Chrome 打开 `chrome://extensions/`，启用「开发人员模式」。
3. 点「加载解压缩的扩展」，选择解压后含 `manifest.json` 的目录。
4. 打开扩展设置页 → 引擎选择「本地模型」→ 在「本地模型市场」点目标模型的「下载并启用」，等待 下载 → 校验 → 初始化 → 自测 通过。
5. 在网页上点扩展图标「翻译本页」或 `Alt+Shift+T`。

## 3. 测试

```bash
# 静态/模拟（Node 22）：
node tools/test-v2.cjs && node tools/test-routing.cjs && node tools/test-light-setup.cjs && node tools/test-v3-model.cjs

# 实机（CDP）：默认用 Edge；Chrome 137+ 官方稳定版禁用 --load-extension
python -m http.server 8765 --bind 127.0.0.1 --directory tools/fixtures &
node tools/e2e-test.cjs basic
node tools/e2e-test.cjs install opus-mt-en-zh-q8
node tools/e2e-test.cjs translate opus-mt-en-zh-q8 en-zh
node tools/e2e-test.cjs page opus-mt-en-zh-q8 en-zh
node tools/e2e-test.cjs page opus-mt-zh-en-q8 zh-en
node tools/e2e-test.cjs marketui docs/options-market.png
# 离线测试：加 E2E_OFFLINE=1（宿主 DNS 全部屏蔽，仅保留 127.0.0.1）
```
测试脚本每次启动使用独立临时 profile（`%TEMP%\ut-e2e-profile-v3`），不会动用户的浏览器配置；可用 `E2E_PROFILE`、`E2E_PORT`、`CHROME_PATH` 覆盖。

## 4. 平台说明

- 测试机：Windows，8 逻辑核心，`navigator.deviceMemory` 16GB，无独立 GPU 依赖（WASM CPU 单线程）。
- Edge 159.0.4402.78 完成全部实机用例；Chrome 159.0.8154.113 上用 `Extensions.loadUnpacked` 加载扩展并以 `E2E_ATTACH_PORT=<调试端口>` 附加模式完成全部功能复测（结果见 `docs/test-report.md` §G）。`E2E_ATTACH_PORT` 模式不会启动/结束浏览器，需要先用 `--remote-debugging-port` 启动一个 Chrome/Edge 并加载扩展。Chrome 官方稳定版已移除 `--load-extension`，若要走命令行加载可改用 Chrome for Testing 并设置 `CHROME_PATH`。
