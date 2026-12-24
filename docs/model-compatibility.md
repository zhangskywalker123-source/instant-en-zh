# 模型兼容性矩阵（v3.0.0）

核实日期：2026-12-24。来源：Hugging Face API（仓库实际文件清单与卡片声明），非按参数量估算。

| 模型 | 方向 | 格式 / 量化 | 真实体积（文件清单合计） | 许可证（权重仓库声明） | 适配器 | 浏览器状态 | 实测 |
|---|---|---|---|---|---|---|---|
| `opus-mt-en-zh-q8`<br>OPUS-MT 英译中 | en→zh（单向） | ONNX int8 (q8)<br>encoder_model_quantized 52,875,078 B<br>decoder_model_merged_quantized 193,290,224 B | 255,907,815 B（约 244.0 MiB） | onnx-community 仓库标注 **CC-BY-4.0**；上游 Helsinki-NLP/opus-mt-en-zh 为 **Apache-2.0** | `transformers-js-marian`（随包） | 支持 | **通过**：Edge 159 真实下载/校验/加载/自测/网页翻译（见 test-report.md） |
| `opus-mt-zh-en-q8`<br>OPUS-MT 中译英 | zh→en（单向） | ONNX int8 (q8)<br>encoder 52,875,078 B<br>decoder_model_merged 193,290,224 B | 255,908,371 B（约 244.0 MiB） | 同上（onnx-community 标注 CC-BY-4.0；上游 Helsinki-NLP 为 Apache-2.0） | `transformers-js-marian`（随包） | 支持 | **通过**：Edge 159 真实下载/校验/加载/自测/中文网页翻译 |
| `qingyi-mt-140m`<br>QingYi-MT 140M | 声称多语 | **CTranslate2**（仅 `model.bin` 141,899,552 B + spm，无 ONNX） | 0（不下载） | MIT（仓库标注） | 无 | **当前浏览器不支持** | 未测试（无浏览器可执行权重格式） |
| `hy-mt3-1.8b-q4_k_m`<br>HY-MT3 1.8B | 声称多语 | **GGUF** Q4_K_M（1,348,432,160 B） | 0（不下载） | Apache-2.0（仓库标注） | 无 | **当前浏览器不支持**（未集成 GGUF 适配器；8GB CPU-only 峰值不可控） | 未测试 |
| `hy-mt1.5-1.8b-q4_k_m`<br>HY-MT1.5 1.8B | 声称多语 | **GGUF** Q4_K_M（1,133,080,512 B） | 0（不下载） | 仓库 cardData 未声明，仓库内有 License.txt **待复核** | 无 | **当前浏览器不支持 / 待审核** | 未测试 |

## 核实依据

- `onnx-community/opus-mt-en-zh` revision `4dc37afc6deb160f4c9048260d48019ee497658e`，license 字段 `cc-by-4.0`；`onnx-community/opus-mt-zh-en` revision `8e3032ebeebbacda779fe95efa64c03b962f83f3`，license 字段 `cc-by-4.0`。
- `maximeIci/QingYi-MT-140M`：文件仅含 `model.bin`、`spm.model`、`shared_vocabulary.json`、`config.json`、`model.py`、`export_ct2.py`，无任何 `.onnx` 文件。
- `tencent/Hy-MT3-1.8B-GGUF`：`Hy-MT3-1.8B-Q4_K_M.gguf` 1,348,432,160 B；`tencent/HY-MT1.5-1.8B-GGUF`：`HY-MT1.5-1.8B-Q4_K_M.gguf` 1,133,080,512 B。
- 所有清单内文件的 `size` 与 `sha256` 保存在 `src/models/catalog.json`，下载后逐文件核对。

## 方向说明

- OPUS-MT 两个方向是**两个独立模型**，不是同一个模型双向。安装 `opus-mt-en-zh-q8` 只能英译中；要中译英必须再安装 `opus-mt-zh-en-q8`（或改用其它引擎）。
- 切换模型 = 卸载旧模型 → 加载新模型；切换方向时设置页会把 `settings.direction` 同步改为模型支持的方向。

## 已知质量限制

- OPUS-MT 140M 属于小模型：简单句较准确，复杂句/技术术语可能出现生硬直译（例如 `pull request`、`commit` 常被直译）。实测译文原文见 `docs/test-report.md`。
- 术语表（GitHub 词典）仅做精确词替换保护，不保证模型对整句术语的一致性。
- 如需更好的译文质量：可继续使用现有云端 API / 本地大模型服务引擎，或等待后续新增适配器的更强 ONNX 模型。
