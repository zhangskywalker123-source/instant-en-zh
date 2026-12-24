/*
 * 即时英译中 — background service worker
 *
 * 职责：
 *   1. 代理翻译请求（绕过页面跨域限制）
 *   2. 双引擎调度：本地 Ollama 优先，失败自动切云端 OpenAI 兼容接口
 *   3. 翻译缓存（内存一级 + storage.local 持久化）
 *   4. 右键菜单、快捷键、工具栏进度徽标
 *   5. 对未注入内容脚本的旧标签页按需注入
 */

importScripts('../shared/config.js', '../shared/light-provider.js', '../models/protocol.js', 'local-service.js', 'light-client.js', 'model-client.js');

var UT = self.UT;
var DEFAULTS = UT.DEFAULTS;
var MSG = UT.MSG;
var CMD = UT.CMD;
var STORAGE_KEYS = UT.STORAGE_KEYS;

var CACHE_KEY = STORAGE_KEYS.CACHE;
var CACHE_LIMIT = 4000;
var MEM_CACHE = new Map();
var cacheLoading = null;
var persistTimer = null;

var CONTENT_FILES = [
  'src/shared/config.js',
  'src/content/segmenter.js',
  'src/content/sitepacks.js',
  'src/content/renderer.js',
  'src/content/content.js'
];
var CONTENT_CSS = ['src/content/styles.css'];

/* ================= 基础工具 ================= */

function hashKey(str) {
  var h = 5381;
  for (var i = 0; i < str.length; i++) {
    h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36) + ':' + str.length.toString(36);
}

function getSettings() {
  return new Promise(function (resolve) {
    try {
      chrome.storage.sync.get(STORAGE_KEYS.SETTINGS, function (res) {
        if (chrome.runtime.lastError) { resolve(Object.assign({}, DEFAULTS)); return; }
        var s = res && res[STORAGE_KEYS.SETTINGS];
        resolve(Object.assign({}, DEFAULTS, (s && typeof s === 'object') ? s : {}));
      });
    } catch (e) {
      resolve(Object.assign({}, DEFAULTS));
    }
  });
}

function saveSettings(s) {
  return new Promise(function (resolve) {
    try {
      chrome.storage.sync.set({ [STORAGE_KEYS.SETTINGS]: s }, function () { resolve(true); });
    } catch (e) { resolve(false); }
  });
}

/* ================= 缓存 ================= */

function openCache(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('ut-translations-v2',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('cache');
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
}
async function cacheRead(){
  const db=await openCache();
  return new Promise((resolve,reject)=>{
    const req=db.transaction('cache','readonly').objectStore('cache').get('entries');
    req.onsuccess=()=>{db.close();resolve(req.result||[]);};req.onerror=()=>{db.close();reject(req.error);};
  });
}
async function cacheWrite(entries){
  const db=await openCache();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('cache','readwrite');tx.objectStore('cache').put(entries,'entries');
    tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>{db.close();reject(tx.error);};
  });
}
function ensureCache(){
  if(!cacheLoading)cacheLoading=cacheRead().then(entries=>{for(const [k,v] of entries)MEM_CACHE.set(k,v);}).catch(()=>{});
  return cacheLoading;
}
function persistCache(){
  while(MEM_CACHE.size>CACHE_LIMIT)MEM_CACHE.delete(MEM_CACHE.keys().next().value);
  return cacheWrite([...MEM_CACHE]).catch(()=>{});
}
async function clearCache(){
  await ensureCache();MEM_CACHE.clear();await persistCache();
}
/* ================= Prompt ================= */

var BASE_SYSTEM = [
  '你是一名专业的英文到简体中文翻译，擅长技术文档、新闻、产品界面的翻译。',
  '',
  '铁律（必须全部遵守）：',
  '1. 只输出译文本身。不要解释，不要加引号，不要加「译文：」之类的前缀。',
  '2. 保留原文中的代码、命令、文件名、变量名、URL、邮箱、版本号、专有名词的大小写与形态，',
  '   一律不翻译、不改写。',
  '3. 保留 Markdown 格式标记（**、`、#、-、[]() 等）。',
  '4. 保留原文中的数字、日期、百分比，不得改动。',
  '5. 译文要通顺自然，符合中文表达习惯，不要逐字硬译。',
  '6. 原文若本身就是中文，原样返回；若是纯代码或报错信息，保持英文原样。',
  '7. 保持原文语气：说明书要准确，评论要口语，营销文案要有感染力。'
].join('\n');

var TECH_GLOSSARY = [
  'repository=仓库', 'issue=议题', 'pull request=拉取请求', 'commit=提交', 'branch=分支',
  'merge=合并', 'rebase=变基', 'fork=复刻', 'clone=克隆', 'star=星标', 'release=发行版',
  'tag=标签', 'milestone=里程碑', 'merge conflict=合并冲突', 'diff=差异', 'patch=补丁',
  'blame=追溯', 'workflow=工作流', 'dependency=依赖', 'license=许可证', 'contributor=贡献者',
  'maintainer=维护者', 'reviewer=评审者', 'upstream=上游', 'deploy=部署', 'environment=环境',
  'secret=密钥', 'token=令牌', 'webhook=网络钩子', 'deprecated=已弃用', 'runtime=运行时',
  'framework=框架', 'library=库', 'interface=接口', 'endpoint=端点', 'payload=请求体',
  'callback=回调', 'middleware=中间件', 'cache=缓存', 'thread=线程', 'process=进程',
  'garbage collection=垃圾回收', 'compiler=编译器', 'interpreter=解释器', 'migration=迁移'
].join('；');

var BASE_SYSTEM_ZH2EN = [
  'You are a professional Simplified-Chinese to English translator, skilled in technical docs, news and product UI.',
  '',
  'Rules (must follow all):',
  '1. Output only the translation itself. No explanations, quotes or prefixes.',
  '2. Keep code, commands, file names, variables, URLs, e-mails, version numbers and proper nouns unchanged.',
  '3. Keep Markdown markup (**, `, #, -, []() etc.) intact.',
  '4. Keep numbers, dates and percentages unchanged.',
  '5. Translate naturally into fluent English; do not translate word-by-word.',
  '6. If the source is already English, return it as is.',
  '7. Match the original tone.'
].join('\n');

function buildMessages(texts, glossary, noThink, direction) {
  var toEnglish = direction === 'zh-en';
  var sys = toEnglish ? BASE_SYSTEM_ZH2EN : BASE_SYSTEM;
  var extra = TECH_GLOSSARY + (glossary ? '；' + glossary : '');
  sys += (toEnglish ? '\n\n参考术语表（原文为中文时忽略英文键）：' : '\n\n术语统一按下表译法（出现时严格采用）：') + extra;

  var user;
  var target = toEnglish ? '英文' : '简体中文';
  var sourceName = toEnglish ? '中文' : '英文';
  if (texts.length === 1) {
    user = '把下面这段内容翻译成' + target + '：\n\n' + texts[0];
  } else {
    user = [
      '下面是一个 JSON 数组，每项是一条待翻译的' + sourceName + '内容。',
      '请逐条翻译成' + target + '，然后只输出一个 JSON 数组，元素个数与顺序必须完全一致。',
      '不要输出 markdown 代码块标记，不要输出任何额外说明。',
      '',
      JSON.stringify(texts)
    ].join('\n');
  }

  return [
    { role: 'system', content: sys },
    { role: 'user', content: noThink ? (user + '\n/no_think') : user }
  ];
}

/* ================= 输出解析 ================= */

function cleanOutput(raw) {
  var t = String(raw == null ? '' : raw).trim();
  t = t.replace(/<think[\s\S]*?<\/think>/gi, '').trim();
  var open = t.lastIndexOf('<think');
  var close = t.lastIndexOf('</think');
  if (open > close) t = t.slice(0, open).trim();
  t = t.replace(/^```(?:json|JSON)?\s*/, '').replace(/\s*```$/, '').trim();
  return t;
}

function tryParseJSON(s) {
  try { return JSON.parse(s); } catch (e) { return undefined; }
}

function parseArrayOutput(raw, expected) {
  var t = cleanOutput(raw);
  var arr = tryParseJSON(t);
  if (!Array.isArray(arr)) {
    var i = t.indexOf('[');
    var j = t.lastIndexOf(']');
    if (i >= 0 && j > i) arr = tryParseJSON(t.slice(i, j + 1));
  }
  if (!Array.isArray(arr) || arr.length !== expected) return null;
  return arr.map(function (x) {
    if (typeof x === 'string') return x;
    if (x == null) return '';
    return String(x);
  });
}

function normalizeOutput(raw, texts) {
  var t = cleanOutput(raw);
  if (!t) return null;
  if (texts.length === 1) return [t];
  return parseArrayOutput(t, texts.length);
}

/* ================= 本地 Ollama 跨域放行 ================= */

/*
 * Ollama 默认会拒绝携带 chrome-extension:// Origin 的请求（返回 HTTP 403），
 * 这是它防跨站访问的保护。官方解法是让用户设置 OLLAMA_ORIGINS 环境变量并重启
 * 服务 —— 但要求用户去改系统环境变量、还得重启，门槛太高。
 *
 * 这里改用 declarativeNetRequest 动态规则，在请求发出前把 Origin 头删掉。
 * Ollama 收不到 Origin 就不会做 CORS 检查，直接放行。
 * 规则只作用于用户配置的那一个本地地址，不影响其他任何请求。
 */
var ORIGIN_RULE_ID = 1001;

function syncOriginRule(baseUrl) {
  var dnr = chrome.declarativeNetRequest;
  if (!dnr || !dnr.updateDynamicRules) return Promise.resolve(false);

  var rule = UT.buildOriginRule(baseUrl || DEFAULTS.localBaseUrl, ORIGIN_RULE_ID);
  if (!rule) return Promise.resolve(false);
  rule.condition.initiatorDomains = [chrome.runtime.id];
  try { var origin = new URL(normalizeOllamaBase(baseUrl || DEFAULTS.localBaseUrl)).origin; rule.condition.urlFilter = '|' + origin + '/api/'; } catch (_) { return Promise.resolve(false); }

  return new Promise(function (resolve) {
    try {
      dnr.updateDynamicRules({
        removeRuleIds: [ORIGIN_RULE_ID],
        addRules: [rule]
      }, function () {
        if (chrome.runtime.lastError) { resolve(false); return; }
        resolve(true);
      });
    } catch (e) {
      resolve(false);
    }
  });
}

/* ================= 引擎：本地 Ollama ================= */

function joinUrl(base, path) {
  var b = String(base || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(b)) b = 'http://' + b;
  return b + path;
}

/* 地址规范化统一放在 config.js，content/options 也共用同一份逻辑 */
function normalizeOllamaBase(base) {
  return UT.normalizeOllamaBase(base);
}

var localProbeCache=null;
async function resolveLocal(s){
  const base=UT_LOCAL.baseOf(s.localBaseUrl||DEFAULTS.localBaseUrl);
  const key=s.localApiKey||'';
  const identity=base+'|'+key+'|'+s.localAutoDetect;
  if(localProbeCache&&localProbeCache.identity===identity&&Date.now()-localProbeCache.at<30000)return localProbeCache.service;
  await syncOriginRule(base);
  let service;
  try{service=await UT_LOCAL.probe(base,key);if(!service.models.length||(service.protocol==='ollama'&&service.loadedKnown&&!service.models.some(m=>m.loaded)&&!s.localModel))throw Error('暂无已加载模型');}catch(e){
    if(!s.localAutoDetect)throw Error('本地服务连接失败：'+e.message);
    const found=await UT_LOCAL.discover(base,key);
    service=found.find(x=>x.models.some(m=>m.loaded))||found.find(x=>x.models.length&&x.protocol==='openai')||found.find(x=>x.models.length&&!x.loadedKnown);
    if(!service)throw Error('未发现本地推理服务，请启动 Strata、llama.cpp、Ollama 或填写服务地址');
  }
  localProbeCache={identity,at:Date.now(),service};
  return service;
}
async function callLocal(texts,s,glossary){
  const service=await resolveLocal(s);
  const model=UT_LOCAL.selectModel(service,s.localModel);
  const key=service.base===UT_LOCAL.baseOf(s.localBaseUrl||DEFAULTS.localBaseUrl)?(s.localApiKey||''):'';
  const native=service.protocol==='ollama';
  const body=native?{model,messages:buildMessages(texts,glossary,true,s.direction||'en-zh'),stream:false,think:false,options:{temperature:0.2,num_predict:4096}}:
    {model,messages:buildMessages(texts,glossary,false,s.direction||'en-zh'),temperature:0.2,stream:false};
  let data;
  try{data=await UT_LOCAL.json(service.base+(native?'/api/chat':'/v1/chat/completions'),key,Number(s.localTimeoutMs)||60000,body);}
  catch(e){localProbeCache=null;throw Error('本地模型请求失败：'+service.base+' '+e.message);}
  const content=native?(data.message?.content||data.response):data.choices?.[0]?.message?.content;
  if(!content)throw Error('本地服务没有返回译文');
  const out=normalizeOutput(content,texts);
  if(!out)throw Error('本地模型返回格式错误，请减少批量条数');
  return out;
}
async function listLocalModels(baseUrl,key=''){
  await syncOriginRule(baseUrl);
  return (await UT_LOCAL.probe(baseUrl,key)).models;
}
/* ================= 引擎：云端 OpenAI 兼容 ================= */

async function callCloud(texts, s, glossary) {
  var key = (s.cloudApiKey || '').trim();
  if (!key) throw new Error('还没有填写云端 API 密钥');

  var base = String(s.cloudBaseUrl || DEFAULTS.cloudBaseUrl).trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) base = 'https://' + base;
  if (!/\/chat\/completions$/.test(base)) base += '/chat/completions';

  var timeout = Number(s.cloudTimeoutMs) || DEFAULTS.cloudTimeoutMs;
  var ctrl = new AbortController();
  var timer = setTimeout(function () { ctrl.abort(); }, timeout);

  var resp;
  try {
    resp = await fetch(base, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key
      },
      body: JSON.stringify({
        model: s.cloudModel || DEFAULTS.cloudModel,
        messages: buildMessages(texts, glossary, false, s.direction || 'en-zh'),
        temperature: 0.2,
        stream: false
      }),
      signal: ctrl.signal
    });
  } catch (e) {
    clearTimeout(timer);
    if (e && e.name === 'AbortError') throw new Error('云端接口响应超时');
    throw new Error('连不上云端接口，请检查接口地址与网络');
  }
  clearTimeout(timer);

  if (!resp.ok) {
    var body = '';
    try { body = await resp.text(); } catch (e2) { body = ''; }
    var hint = resp.status === 401 ? '（密钥无效或已过期）'
      : (resp.status === 402 ? '（余额不足）'
        : (resp.status === 404 ? '（接口地址或模型名不对）' : ''));
    throw new Error('云端接口 HTTP ' + resp.status + hint + (body ? '：' + body.slice(0, 160) : ''));
  }

  var data = null;
  try { data = await resp.json(); } catch (e3) { data = null; }
  var content = data && data.choices && data.choices[0] &&
    data.choices[0].message && data.choices[0].message.content;
  if (!content) throw new Error('云端接口没有返回内容');
  return normalizeOutput(content, texts);
}

/* ================= 双引擎调度（串行，避免压垮本地显存） ================= */

var chain = Promise.resolve();

function enqueue(task) {
  var run = chain.then(task, task);
  chain = run.then(function () {}, function () {});
  return run;
}

async function runEngine(texts,s,glossary){
  const engine=s.engine||'light';
  const handlers={local:callLocal,cloud:callCloud,light:(t,st,g)=>UT_LIGHT.translate(t,st.lightProvider||'auto',g),
    model:(t,st,g)=>UT_MODEL_CLIENT.translate(t,st.modelId||'',g,st.direction||'en-zh',{idleSeconds:st.modelIdleSeconds})};
  const validate=r=>Array.isArray(r)&&r.length===texts.length&&r.every(x=>typeof x==='string'&&x.trim());
  const primary=handlers[engine];
  if(!primary)throw Error('未知翻译引擎');
  try{
    const r=await primary(texts,s,glossary);
    if(!validate(r))throw Error('引擎没有返回完整译文');
    return r;
  }catch(e){
    const backup=engine==='light'?(s.lightFallback||'none'):(s.fallbackToCloud?(engine==='local'?'cloud':'local'):'none');
    if(!handlers[backup]||backup===engine||(backup==='cloud'&&!s.cloudApiKey))throw e;
    const r=await handlers[backup](texts,s,glossary);
    if(!validate(r))throw Error('备用翻译失败');
    r.usedFallback=true;
    return r;
  }
}
/* ================= 主翻译入口 ================= */

async function translateTexts(texts, s, glossary) {
  await ensureCache();

  var resolvedLight=s.engine==='light'?await UT_LIGHT_PROVIDER.resolve(s.lightProvider||'auto'):'';
  var cacheContext=JSON.stringify([s.engine,resolvedLight,s.localBaseUrl,s.localModel,s.cloudBaseUrl,s.cloudModel,s.modelId||'',s.direction||'en-zh',glossary,'dict-v2']);
  if(s.engine==='local'){try{const service=await resolveLocal(s);cacheContext+=JSON.stringify([service.base,UT_LOCAL.selectModel(service,s.localModel)]);}catch(e){}}
  const ctxBytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(cacheContext));
  const ctxKey=Array.from(new Uint8Array(ctxBytes),b=>b.toString(16).padStart(2,'0')).join('');
  function keyFor(t){return ctxKey+'|'+t;}
  var out = new Array(texts.length);
  var miss = [];
  var missIdx = [];

  for (var i = 0; i < texts.length; i++) {
    var t = typeof texts[i] === 'string' ? texts[i] : '';
    if (!t) { out[i] = ''; continue; }
    var k = keyFor(t);
    if (MEM_CACHE.has(k)) {
      out[i] = MEM_CACHE.get(k);
    } else {
      miss.push(t);
      missIdx.push(i);
    }
  }

  if (miss.length) {
    var res = await runEngine(miss, resolvedLight?{...s,lightProvider:resolvedLight}:s, glossary);
    for (var j = 0; j < miss.length; j++) {
      var v = res && typeof res[j] === 'string' ? res[j].trim() : '';
      if (v) {
        out[missIdx[j]] = v;
        if(!res.usedFallback && v!==miss[j]) MEM_CACHE.set(keyFor(miss[j]), v);
      } else {
        out[missIdx[j]] = miss[j];
      }
    }
    await persistCache();
  }

  return out;
}

/* ================= 标签页通信 ================= */

function injectContent(tabId) {
  var jobs = [];
  try {
    jobs.push(chrome.scripting.insertCSS({ target: { tabId: tabId }, files: CONTENT_CSS }));
  } catch (e) { /* ignore */ }
  try {
    jobs.push(chrome.scripting.executeScript({ target: { tabId: tabId }, files: CONTENT_FILES }));
  } catch (e) { /* ignore */ }
  return Promise.all(jobs.map(function (p) {
    return Promise.resolve(p).catch(function () { return null; });
  }));
}

function sendToTab(tabId, msg) {
  return new Promise(function (resolve) {
    try {
      chrome.tabs.sendMessage(tabId, msg, function (resp) {
        if (chrome.runtime.lastError) {
          /* 内容脚本还没注入（比如页面是装扩展之前打开的），补一次 */
          injectContent(tabId).then(function () {
            setTimeout(function () {
              try {
                chrome.tabs.sendMessage(tabId, msg, function (r2) {
                  if (chrome.runtime.lastError) { resolve(null); return; }
                  resolve(r2 || null);
                });
              } catch (e) { resolve(null); }
            }, 80);
          });
          return;
        }
        resolve(resp || null);
      });
    } catch (e) {
      resolve(null);
    }
  });
}

function activeTab() {
  return new Promise(function (resolve) {
    try {
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        resolve(tabs && tabs[0] ? tabs[0] : null);
      });
    } catch (e) { resolve(null); }
  });
}

/* ================= 徽标进度 ================= */

var badgeTimers = {};

function setBadge(tabId, text, color) {
  if (!tabId) return;
  try {
    chrome.action.setBadgeText({ tabId: tabId, text: text || '' });
    if (color) chrome.action.setBadgeBackgroundColor({ tabId: tabId, color: color });
  } catch (e) { /* ignore */ }
}

function clearBadgeLater(tabId, delay) {
  if (badgeTimers[tabId]) clearTimeout(badgeTimers[tabId]);
  badgeTimers[tabId] = setTimeout(function () {
    delete badgeTimers[tabId];
    setBadge(tabId, '');
  }, delay || 3000);
}

/* ================= 站点规则切换 ================= */

function toggleInList(host, listName) {
  return getSettings().then(function (s) {
    var list = Array.isArray(s[listName]) ? s[listName].slice() : [];
    var other = listName === 'siteList' ? 'blockedList' : 'siteList';
    var otherList = Array.isArray(s[other]) ? s[other].slice() : [];

    var idx = list.indexOf(host);
    var added;
    if (idx >= 0) {
      list.splice(idx, 1);
      added = false;
    } else {
      list.push(host);
      added = true;
      /* 两个名单互斥，避免规则打架 */
      var oi = otherList.indexOf(host);
      if (oi >= 0) otherList.splice(oi, 1);
      s[other] = otherList;
    }
    s[listName] = list;
    return saveSettings(s).then(function () {
      return { added: added, list: list };
    });
  });
}

/* ================= 右键菜单 ================= */

var MENU = {
  PAGE: 'ut-page-toggle',
  SEL: 'ut-sel',
  AUTO: 'ut-site-auto',
  BLOCK: 'ut-site-block',
  OPEN_OPTIONS: 'ut-open-options'
};

function buildMenus() {
  try {
    chrome.contextMenus.removeAll(function () {
      chrome.contextMenus.create({
        id: MENU.PAGE,
        title: '翻译 / 还原本页面',
        contexts: ['page', 'frame']
      });
      chrome.contextMenus.create({
        id: MENU.SEL,
        title: '翻译选中的文字',
        contexts: ['selection']
      });
      chrome.contextMenus.create({ id: 'ut-sep1', type: 'separator', contexts: ['page'] });
      chrome.contextMenus.create({
        id: MENU.AUTO,
        title: '打开此网站时自动翻译',
        contexts: ['page']
      });
      chrome.contextMenus.create({
        id: MENU.BLOCK,
        title: '永不自动翻译此网站',
        contexts: ['page']
      });
      chrome.contextMenus.create({ id: 'ut-sep2', type: 'separator', contexts: ['page'] });
      chrome.contextMenus.create({
        id: MENU.OPEN_OPTIONS,
        title: '打开设置',
        contexts: ['page']
      });
    });
  } catch (e) { /* ignore */ }
}

chrome.contextMenus.onClicked.addListener(function (info, tab) {
  if (!tab || !tab.id) return;

  if (info.menuItemId === MENU.PAGE) {
    sendToTab(tab.id, { type: MSG.PAGE_COMMAND, command: CMD.TOGGLE }).then(function (resp) {
      if (!resp) setBadge(tab.id, '刷新', '#cf222e');
      clearBadgeLater(tab.id, 2500);
    });
    return;
  }

  if (info.menuItemId === MENU.SEL) {
    var text = (info.selectionText || '').trim();
    if (!text) return;
    setBadge(tab.id, '译', '#1f6feb');
    getSettings().then(function (s) {
      return enqueue(function(){return translateTexts([text], s, '');});
    }).then(function (res) {
      var out = (res && res[0]) || '';
      sendToTab(tab.id, {
        type: MSG.SHOW_TOAST,
        text: out || '没有得到译文'
      });
      clearBadgeLater(tab.id, 1200);
    }).catch(function (err) {
      sendToTab(tab.id, {
        type: MSG.SHOW_TOAST,
        text: '翻译失败：' + (err && err.message ? err.message : '未知错误'),
        isError: true
      });
      clearBadgeLater(tab.id, 1200);
    });
    return;
  }

  if (info.menuItemId === MENU.AUTO || info.menuItemId === MENU.BLOCK) {
    var host = '';
    try { host = new URL(tab.url).hostname; } catch (e) { host = ''; }
    if (!host) return;

    var listName = info.menuItemId === MENU.AUTO ? 'siteList' : 'blockedList';
    toggleInList(host, listName).then(function (r) {
      sendToTab(tab.id, {
        type: MSG.SHOW_TOAST,
        text: (r.added ? '已加入' : '已移出') +
          (listName === 'siteList' ? '「自动翻译」' : '「永不自动翻译」') + '：' + host
      });
    });
    return;
  }

  if (info.menuItemId === MENU.OPEN_OPTIONS) {
    try { chrome.runtime.openOptionsPage(); } catch (e) { /* ignore */ }
  }
});

/* ================= 快捷键 ================= */

chrome.commands.onCommand.addListener(function (command) {
  if (command !== 'toggle-translate' && command !== 'toggle-original') return;
  var cmd = command === 'toggle-original' ? CMD.TOGGLE_ORIGINAL : CMD.TOGGLE;

  activeTab().then(function (tab) {
    if (!tab || !tab.id) return;
    if (!UT.isHttpUrl(tab.url)) return;
    sendToTab(tab.id, { type: MSG.PAGE_COMMAND, command: cmd }).then(function (resp) {
      if (!resp) setBadge(tab.id, '刷新', '#cf222e');
      clearBadgeLater(tab.id, 2500);
    });
  });
});

/* ================= 消息入口 ================= */

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || !msg.type) return;

  var senderTabId = sender && sender.tab ? sender.tab.id : null;

  if (msg.type === MSG.TRANSLATE) {
    var texts = Array.isArray(msg.texts) ? msg.texts : [];
    if (!texts.length) { sendResponse({ translations: [] }); return; }

    getSettings().then(function (s) {
        if (!s.enabled) { sendResponse({ error: '翻译已禁用' }); return; }
      return enqueue(function () { return translateTexts(texts, s, msg.glossary || ''); })
        .then(function (translations) { sendResponse({ translations: translations }); })
        .catch(function (err) {
          sendResponse({ error: (err && err.message) ? err.message : '翻译失败' });
        });
    }).catch(function (err) {
      sendResponse({ error: (err && err.message) ? err.message : '翻译失败' });
    });

    return true;
  }

  if (msg.type === MSG.PAGE_PROGRESS) {
    if (!senderTabId) { sendResponse({ ok: false }); return; }
      if (msg.finished && msg.failed) {
        setBadge(senderTabId, '!', '#b42318');
      } else if (msg.finished) {
      setBadge(senderTabId, '✓', '#1a7f37');
      clearBadgeLater(senderTabId, 2600);
    } else if (msg.total) {
      setBadge(senderTabId, msg.done + '/' + msg.total, '#1f6feb');
    } else {
      setBadge(senderTabId, '译', '#1f6feb');
    }
    sendResponse({ ok: true });
    return;
  }

  if (msg.type === MSG.TOGGLE_SITE) {
    var host = msg.host || '';
    var listName2 = msg.listName === 'blockedList' ? 'blockedList' : 'siteList';
    if (!host) { sendResponse({ ok: false, error: '缺少站点' }); return; }
    toggleInList(host, listName2).then(function (r) {
      sendResponse({ ok: true, added: r.added, list: r.list });
    }).catch(function (err) {
      sendResponse({ ok: false, error: err.message || '操作失败' });
    });
    return true;
  }

  if (msg.type === MSG.LIST_LOCAL_MODELS) {
    listLocalModels(msg.baseUrl,msg.localApiKey||'').then(function (models) {
      sendResponse({ ok: true, models: models });
    }).catch(function (err) {
      sendResponse({ ok: false, error: err.message || '获取模型列表失败' });
    });
    return true;
  }

  if (msg.type === MSG.DISCOVER_LOCAL) {
    getSettings().then(async s=>{
      const base=msg.baseUrl||s.localBaseUrl;
      await syncOriginRule(base);
      return UT_LOCAL.discover(base,msg.localApiKey ?? s.localApiKey ?? '');
    }).then(services=>sendResponse({ok:true,services}),e=>sendResponse({ok:false,error:e.message}));
    return true;
  }
  if(msg.type===MSG.LIGHT_STATUS||msg.type===MSG.LIGHT_RELEASE||msg.type===MSG.LIGHT_PREPARE){
    // Setup/release requests may only come from trusted extension pages.
    if(msg.type!==MSG.LIGHT_STATUS && !sender?.url?.startsWith(chrome.runtime.getURL(''))){sendResponse({ok:false,error:'请在插件设置页操作'});return;}
    (msg.type===MSG.LIGHT_RELEASE?UT_LIGHT.release():msg.type===MSG.LIGHT_PREPARE?enqueue(()=>UT_LIGHT.prepare(msg.provider||'auto')):UT_LIGHT.status(msg.provider||'auto'))
      .then(r=>sendResponse({ok:true,...r}),e=>sendResponse({ok:false,error:e.message}));
    return true;
  }
  if (msg.type === MSG.MODEL_API) {
    /* 模型市场操作只接受扩展自身页面（设置页/弹窗）发起；网页内容脚本（sender.url 是网页地址）不能调用 */
    var senderUrl = (sender && sender.url) || '';
    if (sender && sender.tab && senderUrl.indexOf(chrome.runtime.getURL('')) !== 0) {
      sendResponse({ ok: false, error: '请在扩展设置页操作本地模型' });
      return;
    }
    UT_MODEL_CLIENT.request(msg.action, msg.payload || {})
      .then(function (r) { sendResponse(r); })
      .catch(function (err) { sendResponse({ ok: false, error: (err && err.message) ? err.message : String(err) }); });
    return true;
  }

  if (msg.type === MSG.TEST_CONNECTION) {
    getSettings().then(s=>{
      const target=msg.target==='cloud'?callCloud:msg.target==='light'?(t,st,g)=>UT_LIGHT.translate(t,st.lightProvider||'auto',g):callLocal;
      return enqueue(()=>target(['Hello, welcome to this page.'],s,''));
    }).then(r=>sendResponse({ok:true,sample:r[0]}),e=>sendResponse({ok:false,error:e.message}));
    return true;
  }

  if (msg.type === MSG.CLEAR_CACHE) {
    clearCache().then(function () { sendResponse({ ok: true }); });
    return true;
  }

  if (msg.type === MSG.CACHE_STATS) {
    ensureCache().then(function () {
      sendResponse({ ok: true, count: MEM_CACHE.size });
    });
    return true;
  }

  if (msg.type === MSG.GET_SETTINGS) {
    getSettings().then(function (s) { sendResponse({ ok: true, settings: s }); });
    return true;
  }
});

/* ================= 生命周期 ================= */

function bootstrap() {
  buildMenus();
  getSettings().then(function (s) {
    /* 启动即同步跨域放行规则，保证本地引擎开箱可用 */
    syncOriginRule(s.localBaseUrl);
    if(s.localAutoDetect && s.engine==='local') resolveLocal(s).catch(()=>{});
  });
}

chrome.runtime.onInstalled.addListener(function () {
  bootstrap();
});

chrome.runtime.onStartup.addListener(function () {
  bootstrap();
});

/* 用户改了本地地址，放行规则要跟着换 */
try {
  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== 'sync' || !changes[STORAGE_KEYS.SETTINGS]) return;
    var nv = changes[STORAGE_KEYS.SETTINGS].newValue;
    if (nv) { localProbeCache=null; syncOriginRule(nv.localBaseUrl); }
  });
} catch (e) { /* ignore */ }

bootstrap();
