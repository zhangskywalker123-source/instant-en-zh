/*
 * 本地模型市场静态/单元检查（不启动浏览器，不需要网络）。
 * 真实浏览器下载/推理测试见 tools/e2e-test.cjs 与 docs/test-report.md。
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const catalog = JSON.parse(read('src/models/catalog.json'));

/* 1. Manifest / 打包完整性 */
assert.equal(manifest.manifest_version, 3);
assert.ok(manifest.permissions.includes('unlimitedStorage'), '需要 unlimitedStorage 存放大模型权重');
assert.ok(manifest.permissions.includes('offscreen'), '需要 offscreen 托管推理宿主');
assert.equal(manifest.background.service_worker, 'src/background/service-worker.js');
assert.equal(manifest.content_security_policy.extension_pages, "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';");
for (const f of ['src/models/protocol.js', 'src/models/model-manager.js', 'src/models/infer-worker.js', 'src/background/model-client.js',
  'src/light/vendor/transformers.min.js', 'src/light/vendor/transformers-LICENSE', 'src/light/vendor/onnxruntime-LICENSE',
  'src/light/vendor/ort-wasm-simd-threaded.jsep.wasm', 'src/light/offscreen.html']) {
  assert.ok(fs.existsSync(path.join(ROOT, f)), '缺少文件 ' + f);
}
const worker = read('src/models/infer-worker.js');
assert.ok(worker.includes("../light/vendor/transformers.min.js"), 'Worker 必须引用随包打包的运行时');
assert.ok(!/import\s+.*https?:\/\//.test(worker), 'Worker 不得从远程 import 可执行脚本');
assert.ok(read('src/light/vendor/transformers.min.js').length > 100000, 'vendor 运行时为空');
/* 清单中不允许出现可执行脚本字段 */
for (const m of catalog.models) {
  const s = JSON.stringify(m);
  assert.ok(!/\.(js|mjs|wasm)\b["']?\s*:/i.test(s) || !m.files.some((f) => /\.(js|mjs|wasm)$/i.test(f.path)), '清单文件不得包含可执行脚本: ' + m.model_id);
}

/* 2. 清单结构 */
const ids = new Set();
for (const m of catalog.models) {
  assert.ok(m.model_id && !ids.has(m.model_id), 'model_id 必须唯一');
  ids.add(m.model_id);
  for (const k of ['name', 'version', 'publisher', 'description', 'language_pairs', 'model_format', 'architecture', 'license', 'license_url', 'model_card_url', 'minimum_recommendation', 'compatibility_status', 'test_status', 'limitations']) {
    assert.ok(m[k] !== undefined && m[k] !== null && m[k] !== '', m.model_id + ' 缺字段 ' + k);
  }
  assert.ok(Array.isArray(m.language_pairs) && m.language_pairs.length >= 1);
  assert.ok(m.language_pairs.every((p) => p === 'en-zh' || p === 'zh-en'));
  if (m.compatibility_status === 'supported') {
    assert.equal(m.runtime_adapter_id, 'transformers-js-marian');
    assert.ok(m.files.length >= 9, m.model_id + ' 文件清单不完整');
    let total = 0;
    for (const f of m.files) {
      assert.ok(/^[\w./-]+$/.test(f.path) && !f.path.includes('..') && !f.path.startsWith('/'), '非法路径 ' + f.path);
      assert.ok(Number.isInteger(f.size) && f.size > 0);
      assert.ok(/^[0-9a-f]{64}$/.test(f.sha256), 'sha256 格式错误 ' + f.path);
      total += f.size;
    }
    assert.equal(m.download_size_bytes, total, 'download_size_bytes 必须等于真实文件清单合计');
    assert.ok(m.download_mirrors.length >= 2, '需要至少国内/国外两个源');
    assert.ok(m.download_mirrors.every((x) => x.template.startsWith('https://')));
    for (const f of m.files) assert.ok(!f.path.endsWith('.js') && !f.path.endsWith('.wasm') && !f.path.endsWith('.mjs'));
  } else {
    assert.equal(m.compatibility_status, 'unsupported');
    assert.equal(m.runtime_adapter_id, null);
    assert.ok(m.unsupported_reason && m.unsupported_reason.length > 10, m.model_id + ' 必须写明不支持原因');
    assert.equal(m.test_status, 'not_run');
  }
}
assert.ok(catalog.models.some((m) => m.model_id === 'opus-mt-en-zh-q8'));
assert.ok(catalog.models.some((m) => m.model_id === 'opus-mt-zh-en-q8'));
assert.ok(catalog.models.some((m) => m.compatibility_status === 'unsupported'));
assert.equal(catalog.signature_policy.remote_update, 'disabled-by-default');

/* 3. 状态机 / 协议常量 */
const sandbox = { self: {}, globalThis: {} };
sandbox.self = sandbox; sandbox.globalThis = sandbox;
vm.runInNewContext(read('src/models/protocol.js'), sandbox, { filename: 'protocol.js' });
const P = sandbox.UT_MODEL_PROTOCOL;
for (const k of ['NOT_INSTALLED', 'DOWNLOADING', 'PAUSED', 'DOWNLOAD_FAILED', 'VERIFYING', 'DOWNLOADED', 'INITIALIZING', 'SELF_TESTING', 'INSTALLED', 'ENABLED', 'RUNNING', 'IDLE_UNLOADED', 'RUN_FAILED', 'UNSUPPORTED']) {
  assert.ok(P.STATUS[k] && P.STATUS_LABEL[P.STATUS[k]], '缺少状态或中文标签: ' + k);
}
assert.deepEqual(P.USABLE, ['enabled', 'running', 'idle_unloaded']);
assert.equal(P.TARGET, 'ut-model-host');

/* 4. 设置页与弹窗接线 */
const optionsHtml = read('src/options/options.html');
for (const id of ['engineModel', 'marketSection', 'marketRoot']) assert.ok(optionsHtml.includes('id="' + id + '"'), 'options.html 缺少 ' + id);
assert.ok(optionsHtml.includes('src="market.js"'));
assert.ok(read('src/options/market.js').includes("PROTO.ACTIONS.INSTALL"));
assert.ok(read('src/popup/popup.html').includes('value="model"'));
const sw = read('src/background/service-worker.js');
assert.ok(sw.includes("model:(t,st,g)=>UT_MODEL_CLIENT.translate"));
assert.ok(sw.includes("msg.type === MSG.MODEL_API"));
assert.ok(sw.includes("senderUrl.indexOf(chrome.runtime.getURL('')) !== 0"), '必须拒绝网页内容脚本调用模型 API');
/* 未授权绝不自动回退云端：model 引擎的备用策略独立于 fallbackToCloud */
assert.ok(sw.includes("const backup=engine==='light'?"), '回退逻辑保持显式');
const cfg = read('src/shared/config.js');
assert.ok(cfg.includes("engine: 'light'"));
assert.ok(cfg.includes("modelIdleSeconds: 120"));

/* 5. 清单签名校验：未配置公钥时必须拒绝（直接执行 model-manager 中的函数片段） */
const mm = read('src/models/model-manager.js');
const fnMatch = mm.match(/async function verifySignedCatalog[\s\S]*?\n  \}/);
assert.ok(fnMatch, '未找到 verifySignedCatalog');
const helperMatch = mm.match(/function b64ToBytes[\s\S]*?\n  \}/);
const ctx = { crypto: globalThis.crypto, atob: globalThis.atob, TextEncoder: globalThis.TextEncoder, Uint8Array };
vm.runInNewContext(helperMatch[0] + '\n' + fnMatch[0] + '\nthis.verifySignedCatalog = verifySignedCatalog;', ctx);
ctx.verifySignedCatalog('{}', 'AAAA', null).then(
  () => { console.error('FAIL: 未配置公钥却通过验签'); process.exit(1); },
  (e) => { assert.ok(/未配置固定公钥/.test(e.message)); console.log('PASS: model catalog structure, packaging, state machine, wiring, signature policy'); }
);
