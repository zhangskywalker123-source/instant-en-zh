/*
 * 真实 Chrome/Edge 实机测试脚本（CDP）
 *
 * 用法：
 *   node tools/e2e-test.cjs basic                 # 扩展加载、SW、清单、市场状态
 *   node tools/e2e-test.cjs install <model_id>    # 通过真实浏览器下载 + 校验 + 加载 + 自测
 *   node tools/e2e-test.cjs translate <model_id> <direction>
 *   node tools/e2e-test.cjs page <model_id> <direction>   # 网页端到端（需先启动本地 HTTP 夹具服务）
 *   node tools/e2e-test.cjs uninstall <model_id>
 *   node tools/e2e-test.cjs screenshot <path>
 *
 * 环境变量：CHROME_PATH（默认本机 Chrome）、E2E_PORT（默认 9444）、E2E_PROFILE（默认 %TEMP%/ut-e2e-profile）
 * 说明：本脚本只把浏览器真实返回的结果打印为 E2E_RESULT 行，不做任何结果伪造。
 */
'use strict';

const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
/* 说明：Chrome 137+ 官方稳定版已禁用 --load-extension 命令行参数（Chrome 159 实测被忽略），
 * 因此自动化实机测试默认使用仍支持该参数的 Edge（同为 Chromium 内核）；
 * 需要测 Chrome 时请安装 Chrome for Testing，并用 CHROME_PATH 指向其 chrome.exe。 */
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.E2E_PORT || 9444);
const PROFILE = process.env.E2E_PROFILE || path.join(os.tmpdir(), 'ut-e2e-profile-v3');
const FIXTURE_PORT = Number(process.env.FIXTURE_PORT || 8765);
/* E2E_ATTACH_PORT：连接一个已经启动并带 --remote-debugging-port 的 Chrome/Edge 实例（不新起浏览器、不结束它） */
const ATTACH_PORT = process.env.E2E_ATTACH_PORT ? Number(process.env.E2E_ATTACH_PORT) : 0;
const ACTIVE_PORT = ATTACH_PORT || PORT;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function httpJson(method, p) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: ACTIVE_PORT, path: p, method }, (res) => {
      let b = '';
      res.on('data', (d) => (b += d));
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve(b); } });
    });
    req.on('error', reject);
    req.end();
  });
}

async function listTargets() {
  return httpJson('GET', '/json/list');
}

async function launchBrowser() {
  if (ATTACH_PORT) {
    for (let i = 0; i < 40; i++) {
      try {
        const list = await listTargets();
        const sw = list.find((t) => t.type === 'service_worker' && t.url.startsWith('chrome-extension://') && t.url.indexOf('/src/background/service-worker.js') > 0);
        if (sw) return { proc: null, sw };
      } catch (e) { /* retry */ }
      await sleep(500);
    }
    throw new Error('已附加的浏览器里没有找到扩展 service worker');
  }
  fs.mkdirSync(PROFILE, { recursive: true });
  const args = [
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + PROFILE,
    '--no-first-run', '--no-default-browser-check',
    '--disable-features=Translate,msEdgeTranslate',
    '--load-extension=' + ROOT,
    '--disable-extensions-except=' + ROOT,
    '--window-size=1280,960',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    ...(process.env.E2E_OFFLINE === '1' ? ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] : []),
    'about:blank'
  ];
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    await sleep(attempt === 0 ? 0 : 2000);
    const proc = spawn(CHROME, args, { stdio: 'ignore' });
    for (let i = 0; i < 50; i++) {
      try {
        const list = await listTargets();
        const sw = list.find((t) => t.type === 'service_worker' && t.url.startsWith('chrome-extension://') && t.url.indexOf('/src/background/service-worker.js') > 0);
        if (sw) return { proc, sw };
      } catch (e) { /* not up yet */ }
      await sleep(500);
    }
    lastErr = new Error('Chrome 已启动但扩展 service worker 未出现（可能扩展加载失败或旧实例未退出）');
    try { proc.kill(); } catch (e) {}
  }
  throw lastErr;
}

class CDP {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map(); this.events = []; }
  async open() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', (e) => reject(new Error('WS error: ' + (e.message || 'connect failed'))));
    });
    this.ws.addEventListener('message', (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.id && this.pending.has(m.id)) {
        const p = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) p.reject(new Error(m.error.message || JSON.stringify(m.error)));
        else p.resolve(m.result);
      } else if (m.method) {
        this.events.push(m);
      }
    });
    return this;
  }
  send(method, params) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails.exception && (r.exceptionDetails.exception.description || r.exceptionDetails.exception.value);
      throw new Error('page eval error: ' + (d || r.exceptionDetails.text));
    }
    return r.result ? r.result.value : undefined;
  }
  close() { try { this.ws.close(); } catch (e) {} }
}

function out(tag, data) {
  console.log('E2E_RESULT ' + JSON.stringify({ tag, at: new Date().toISOString(), data }));
}

async function cdpFor(list, matchFn) {
  const t = list.filter(matchFn)[0];
  if (!t) return null;
  const c = new CDP(t.webSocketDebuggerUrl);
  await c.open();
  return c;
}

/* ================= 用例 ================= */

async function phaseBasic(sw) {
  const r = await sw.eval(`(async () => {
    const m = chrome.runtime.getManifest();
    const caps = await UT_MODEL_CLIENT.request('getCapabilities', {}).catch(e => ({ error: e.message }));
    const st = await UT_MODEL_CLIENT.request('status', {});
    return {
      version: m.version, name: m.name,
      permissions: m.permissions,
      offscreen: typeof chrome.offscreen,
      protocol: typeof UT_MODEL_PROTOCOL, client: typeof UT_MODEL_CLIENT,
      evalScope: typeof runEngine,
      capabilities: caps,
      catalog_version: st.catalog_version,
      models: (st.models || []).map(x => ({ id: x.model_id, status: x.status, compat: x.compatibility_status, size: x.download_size_bytes, pairs: x.language_pairs, format: x.model_format })),
      session: st.session, storage: st.storage, hardware: st.hardware,
      ua: navigator.userAgent
    };
  })()`);
  out('basic', r);
  return r;
}

async function phaseInstall(sw, modelId) {
  const t0 = Date.now();
  let result;
  try {
    result = await sw.eval(`UT_MODEL_CLIENT.request('install', { model_id: ${JSON.stringify(modelId)} }).then(r => { delete r.statusInfo; return r; })`);
    out('install_ok', { model_id: modelId, elapsed_ms: Date.now() - t0, result });
  } catch (e) {
    result = { error: e.message };
    out('install_error', { model_id: modelId, elapsed_ms: Date.now() - t0, error: e.message });
  }
  return result;
}

async function phaseTranslate(sw, modelId, direction) {
  const samples = (direction === 'zh-en')
    ? [
        '欢迎使用本页面，这是一个本地翻译模型测试。',
        '请打开设置页面，然后点击翻译本页按钮。',
        '这个仓库包含 42 个文件，总大小为 256 MB，支持 https://example.com/docs 链接。',
        '点击“拉取请求”查看代码差异，并确认合并冲突已解决。'
      ]
    : [
        'Hello, welcome to this page. This is a local translation self test.',
        'Click the button to translate this page into Simplified Chinese.',
        'This repository contains 42 files with a total size of 256 MB; see https://example.com/docs for details.',
        'Open the pull request to review the code diff and resolve merge conflicts before merging the branch.',
        'The quick brown fox jumps over the lazy dog while the compiler optimizes the intermediate representation.'
      ];
  const r = await sw.eval(`(async () => {
    const out = [];
    const t0 = performance.now();
    for (const s of ${JSON.stringify(samples)}) {
      const a = performance.now();
      const res = await UT_MODEL_CLIENT.translate([s], ${JSON.stringify(modelId)}, '', ${JSON.stringify(direction)});
      out.push({ src: s, dst: res[0], ms: Math.round(performance.now() - a) });
    }
    const st = await UT_MODEL_CLIENT.request('status', {});
    const cur = (st.models || []).filter(m => m.model_id === ${JSON.stringify(modelId)})[0] || {};
    return { direction: ${JSON.stringify(direction)}, model_id: ${JSON.stringify(modelId)}, total_ms: Math.round(performance.now() - t0), items: out, status: cur.status, metrics: cur.metrics, session: st.session };
  })()`);
  out('translate', r);
  return r;
}

async function waitPageStatus(sw, tabId, predicate, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const st = await sw.eval(`chrome.tabs.sendMessage(${tabId}, { type: 'ut:pageStatus' }).catch(e => ({ error: e.message }))`);
    if (st && predicate(st)) return st;
    await sleep(500);
  }
  return sw.eval(`chrome.tabs.sendMessage(${tabId}, { type: 'ut:pageStatus' }).catch(e => ({ error: e.message }))`);
}

async function phasePage(sw, modelId, direction) {
  const file = direction === 'zh-en' ? 'zh-article.html' : 'en-article.html';
  const url = 'http://127.0.0.1:' + FIXTURE_PORT + '/' + file;
  const settings = await sw.eval(`(async () => {
    const k = UT.STORAGE_KEYS.SETTINGS;
    const cur = (await chrome.storage.sync.get(k))[k] || {};
    const next = Object.assign({}, UT.DEFAULTS, cur, { enabled: true, engine: 'model', modelId: ${JSON.stringify(modelId)}, direction: ${JSON.stringify(direction)}, displayMode: 'replace', autoTranslate: false, observeDynamic: true, batchSize: 4 });
    next.cloudApiKey = ''; next.fallbackToCloud = false;
    await chrome.storage.sync.set({ [k]: next });
    return next;
  })()`);
  await sw.eval(`(() => { self.__utEvents = []; if (!self.__utEvBound) { self.__utEvBound = true; chrome.runtime.onMessage.addListener(function (m) { if (m && m.type === 'ut:modelEvent') { self.__utEvents.push({ at: Date.now(), phase: m.event.phase, model: m.event.model_id, err: m.event.error || '' }); } }); } return true; })()`);
  const tab = await sw.eval(`chrome.tabs.create({ url: ${JSON.stringify(url)}, active: true })`);
  await sleep(2500);
  const before = await pageText(url);
  /* 确认本地模型处于加载过程会被使用的状态 */
  const cmd = await sw.eval(`chrome.tabs.sendMessage(${tab.id}, { type: 'ut:pageCommand', command: 'translate' }).catch(e => ({ error: e.message }))`);
  const finalStatus = await waitPageStatus(sw, tab.id, (s) => s && s.ok && s.total > 0 && s.queued === 0 && (s.done + s.failed) >= s.total && !s.active, 180000);
  await sleep(800);
  const after = await pageText(url);

  /* 动态内容：追加段落并等待自动翻译 */
  const marker = direction === 'zh-en' ? '动态加载的内容：新增段落应当自动翻译。' : 'Dynamically inserted paragraph should be translated automatically.';
  await sw.eval(`(async () => { const list = await chrome.tabs.query({ url: ${JSON.stringify(url)} }); return list && list[0] ? list[0].id : null; })()`);
  const pageC = await cdpFor(await listTargets(), (t) => t.type === 'page' && t.url === url);
  let dynamic = { marker, translated: false, dynText: '' };
  if (pageC) {
    try {
      await pageC.eval(`(() => { const p = document.createElement('p'); p.id = 'ut-dyn'; p.textContent = ${JSON.stringify(marker)}; const host = document.querySelector('article') || document.body; host.appendChild(p); return true; })()`);
      const t0 = Date.now();
      while (Date.now() - t0 < 30000) {
        await sleep(1000);
        const cur = await pageC.eval(`(document.getElementById('ut-dyn')||{}).textContent||''`);
        if (cur && cur !== marker) { dynamic = { marker, translated: true, dynText: cur, waited_ms: Date.now() - t0 }; break; }
      }
      if (!dynamic.translated) {
        dynamic.dynText = await pageC.eval(`(document.getElementById('ut-dyn')||{}).textContent||''`);
        dynamic.pageStatus = await sw.eval(`chrome.tabs.sendMessage(${tab.id}, { type: 'ut:pageStatus' }).catch(e => ({ error: e.message }))`);
      }
    } finally { pageC.close(); }
  }

  /* 还原 */
  await sw.eval(`chrome.tabs.sendMessage(${tab.id}, { type: 'ut:pageCommand', command: 'restore' }).catch(()=>{})`);
  await sleep(600);
  const afterRestore = await pageText(url);

  const progress = await sw.eval(`(async () => {
    const st = await UT_MODEL_CLIENT.request('status', {});
    const cur = (st.models || []).filter(m => m.model_id === ${JSON.stringify(modelId)})[0] || {};
    return { status: cur.status, metrics: cur.metrics, session: st.session };
  })()`);

  const events = await sw.eval(`self.__utEvents || []`).catch(() => []);
  return { url, cmd, settingsSummary: { engine: settings.engine, modelId: settings.modelId, direction: settings.direction }, before, after, dynamic, afterRestore, finalStatus, progress, events };
}

async function pageText(url) {
  const list = await listTargets();
  const c = await cdpFor(list, (t) => t.type === 'page' && t.url === url);
  if (!c) return null;
  try { return await c.eval(`document.body.innerText`); } finally { c.close(); }
}

async function phasePageDynamic(sw, modelId, direction) {
  const file = direction === 'zh-en' ? 'zh-article.html' : 'en-article.html';
  const url = 'http://127.0.0.1:' + FIXTURE_PORT + '/' + file;
  const list = await listTargets();
  const c = await cdpFor(list, (t) => t.type === 'page' && t.url === url);
  if (!c) return { error: 'page target not found' };
  try {
    const marker = direction === 'zh-en' ? '动态加载的内容：新增段落应当自动翻译。' : 'Dynamically inserted paragraph should be translated automatically.';
    await c.eval(`(() => { const p = document.createElement('p'); p.id='dyn'; p.textContent=${JSON.stringify(marker)}; document.querySelector('article') ? document.querySelector('article').appendChild(p) : document.body.appendChild(p); return true; })()`);
    await sleep(6000);
    const text = await c.eval(`document.body.innerText`);
    const dynText = await c.eval(`(document.getElementById('dyn')||{}).textContent||''`);
    return { marker, dynText, translatedInPage: text.includes(dynText) && dynText !== marker, sample: text.slice(-600) };
  } finally { c.close(); }
}

async function phaseScreenshot(sw, outPath) {
  const list = await listTargets();
  const c = await cdpFor(list, (t) => t.type === 'page');
  if (!c) return { error: 'no page target' };
  try {
    const r = await c.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outPath, Buffer.from(r.data, 'base64'));
    return { saved: outPath, bytes: fs.statSync(outPath).size };
  } finally { c.close(); }
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] || 'basic';
  const { proc, sw: swTarget } = await launchBrowser();
  const sw = new CDP(swTarget.webSocketDebuggerUrl);
  await sw.open();
  try {
    if (cmd === 'basic') {
      out('target', { type: swTarget.type, url: swTarget.url });
      await phaseBasic(sw);
    } else if (cmd === 'install') {
      await phaseInstall(sw, args[1]);
    } else if (cmd === 'translate') {
      await phaseTranslate(sw, args[1], args[2] || 'en-zh');
    } else if (cmd === 'page') {
      out('page', await phasePage(sw, args[1], args[2] || 'en-zh'));
    } else if (cmd === 'page-dynamic') {
      out('page_dynamic', await phasePageDynamic(sw, args[1], args[2] || 'en-zh'));
    } else if (cmd === 'uninstall') {
      out('uninstall', await sw.eval(`UT_MODEL_CLIENT.request('uninstall', { model_id: ${JSON.stringify(args[1])} }).then(r => { delete r.statusInfo; return r; })`));
    } else if (cmd === 'status') {
      out('status', await sw.eval(`UT_MODEL_CLIENT.request('status', {})`));
    } else if (cmd === 'screenshot') {
      out('screenshot', await phaseScreenshot(sw, args[1]));
    } else if (cmd === 'eval') {
      out('eval', await sw.eval(args[1]));
    } else if (cmd === 'marketui') {
      const extId = new URL(swTarget.url).host;
      const t = await httpJson('PUT', '/json/new?' + encodeURIComponent('chrome-extension://' + extId + '/src/options/options.html'));
      const c = new CDP(t.webSocketDebuggerUrl);
      await c.open();
      await sleep(3000);
      try {
        const summary = await c.eval(`(() => {
          const cards = Array.from(document.querySelectorAll('#marketRoot .mk-card')).map(function (el) {
            return {
              id: el.getAttribute('data-model'),
              badge: (el.querySelector('.mk-badge') || {}).textContent || '',
              buttons: Array.from(el.querySelectorAll('button')).map(function (b) { return b.textContent + (b.disabled ? '[disabled]' : ''); }).join(' , ')
            };
          });
          return {
            title: document.title,
            engineModel: !!(document.getElementById('engineModel') && document.getElementById('engineModel').checked),
            sessionText: (document.querySelector('.mk-status') || {}).innerText || '',
            cards: cards,
            errorText: (document.querySelector('.mk-reason') || {}).textContent || ''
          };
        })()`);
        const shot = await c.send('Page.captureScreenshot', { format: 'png' });
        const shotPath = args[1] || path.join(ROOT, 'docs', 'options-market.png');
        fs.writeFileSync(shotPath, Buffer.from(shot.data, 'base64'));
        out('marketui', { summary: summary, screenshot: shotPath, bytes: fs.statSync(shotPath).size });
      } finally { c.close(); httpJson('GET', '/json/close/' + t.id).catch(() => {}); }
    } else if (cmd === 'pageeval') {
      const t = await httpJson('PUT', '/json/new?' + encodeURIComponent(args[1]));
      const c = new CDP(t.webSocketDebuggerUrl);
      await c.open();
      await sleep(1200);
      try { out('pageeval', await c.eval(args[2])); } finally { c.close(); httpJson('GET', '/json/close/' + t.id).catch(() => {}); }
    } else {
      throw new Error('未知命令: ' + cmd);
    }
  } catch (e) {
    out('fatal', { cmd, error: e.message, stack: (e.stack || '').split('\n').slice(0, 4).join(' | ') });
    process.exitCode = 1;
  } finally {
    sw.close();
    if (proc) { try { proc.kill(); } catch (e) {} await sleep(1500); }
  }
}

main();
