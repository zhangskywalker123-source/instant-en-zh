/*
 * 即时英译中 — 共享配置、常量与站点规则
 * content script 与 service worker 共用（后者用 importScripts 加载）。
 */
(function (root) {
  'use strict';

  var DEFAULTS = {
    /* 总开关与自动翻译 */
    enabled: true,
    autoTranslate: true,        /* 白名单站点是否自动翻译 */

    /* 引擎：'local' = 本地 Ollama，'cloud' = 云端 OpenAI 兼容 */
    engine: 'light',
    localAutoDetect: true,
    localApiKey: '',
    lightFallback: 'none',
    lightProvider: 'auto',
    fallbackToCloud: false,

    /* 本地模型市场（扩展内 WASM 推理） */
    modelId: '',                /* 当前启用的本地模型 model_id */
    direction: 'en-zh',         /* 'en-zh' 英译中 / 'zh-en' 中译英（与所选模型方向一致） */
    modelIdleSeconds: 120,      /* 空闲自动卸载秒数；0 = 不自动卸载 */

    /* 本地 Ollama */
    localBaseUrl: 'http://127.0.0.1:11434',
    localModel: '',
    localTimeoutMs: 60000,

    /* 云端 */
    cloudBaseUrl: 'https://api.deepseek.com/v1',
    cloudApiKey: '',
    cloudModel: 'deepseek-v4-flash',
    cloudTimeoutMs: 45000,

    /* 显示 */
    displayMode: 'replace',     /* 'replace' = 纯中文替换，'bilingual' = 中英对照 */
    showOriginalOnHover: true,
    floatBall: false,           /* 页面右下角悬浮球 */

    /* 站点规则 */
    siteList: [],               /* 自动翻译的站点 */
    blockedList: [],            /* 永不翻译的站点 */

    /* 翻译范围 */
    translateTitles: true,      /* 一并翻译网页标题 */
    autoSkipChinese: true,      /* 内容已是中文的段落自动跳过 */
    observeDynamic: true,       /* 跟随动态加载内容 */

    /* 性能 */
    batchSize: 6,
    maxTextLength: 5000,
    minTextLength: 2
  };

  /* 消息类型 */
  var MSG = {
    TRANSLATE: 'ut:translate',
    GET_SETTINGS: 'ut:getSettings',
    PAGE_COMMAND: 'ut:pageCommand',       /* popup/后台 -> content */
    PAGE_STATUS: 'ut:pageStatus',
    PAGE_PROGRESS: 'ut:pageProgress',     /* content -> 后台（更新 badge） */
    SHOW_TOAST: 'ut:showToast',           /* 后台 -> content（划词翻译结果） */
    TRANSLATE_SELECTION: 'ut:translateSelection',
    SETTINGS_CHANGED: 'ut:settingsChanged',
    TOGGLE_SITE: 'ut:toggleSite',
    TEST_CONNECTION: 'ut:testConnection',
    LIST_LOCAL_MODELS: 'ut:listLocalModels',
    DISCOVER_LOCAL: 'ut:discoverLocal',
    LIGHT_STATUS: 'ut:lightStatus',
    LIGHT_PREPARE: 'ut:lightPrepare',
    LIGHT_RELEASE: 'ut:lightRelease',
    CLEAR_CACHE: 'ut:clearCache',
    CACHE_STATS: 'ut:cacheStats',
    MODEL_API: 'ut:modelApi'
  };

  var STORAGE_KEYS = {
    SETTINGS: 'ut_settings',
    CACHE: 'ut_cache_v2'
  };

  /* 页面命令 */
  var CMD = {
    TRANSLATE: 'translate',
    RESTORE: 'restore',
    TOGGLE: 'toggle',
    TOGGLE_ORIGINAL: 'toggleOriginal',
    RETRANSLATE: 'retranslate'
  };

  /* 绝对不进入的标签（用于文本遍历）。
     OPTION / OPTGROUP 不在此列 —— 下拉框的选项文字是用户直接看得见的英文。 */
  var SKIP_TAGS = {
    SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, LINK: 1, META: 1,
    CODE: 1, PRE: 1, KBD: 1, SAMP: 1, VAR: 1,
    TEXTAREA: 1, INPUT: 1,
    SVG: 1, MATH: 1, CANVAS: 1, IFRAME: 1, FRAME: 1, OBJECT: 1, EMBED: 1,
    VIDEO: 1, AUDIO: 1, IMG: 1, PICTURE: 1, SOURCE: 1, TRACK: 1, MAP: 1, AREA: 1
  };

  /* 明确的行内元素：即使里面有文本，也不单独成块 */
  var INLINE_TAGS = {
    A: 1, SPAN: 1, B: 1, I: 1, EM: 1, STRONG: 1, U: 1, S: 1, SMALL: 1,
    SUB: 1, SUP: 1, ABBR: 1, CITE: 1, Q: 1, MARK: 1, TIME: 1, LABEL: 1,
    BDI: 1, BDO: 1, DFN: 1, DATA: 1, DEL: 1, INS: 1, FONT: 1, BIG: 1, TT: 1,
    RUBY: 1, RT: 1, RP: 1, WBR: 1, BR: 1
  };

  /* 明确的块级元素 */
  var BLOCK_TAGS = {
    DIV: 1, P: 1, LI: 1, UL: 1, OL: 1, DL: 1, DT: 1, DD: 1,
    H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, HGROUP: 1,
    SECTION: 1, ARTICLE: 1, ASIDE: 1, HEADER: 1, FOOTER: 1, MAIN: 1, NAV: 1,
    BLOCKQUOTE: 1, FIGURE: 1, FIGCAPTION: 1, ADDRESS: 1, TD: 1, TH: 1,
    TABLE: 1, THEAD: 1, TBODY: 1, TFOOT: 1, TR: 1, CAPTION: 1, COLGROUP: 1,
    FORM: 1, FIELDSET: 1, DETAILS: 1, SUMMARY: 1, DIALOG: 1, HR: 1,
    BUTTON: 1, LEGEND: 1, OUTPUT: 1, PROGRESS: 1, METER: 1,
    OPTION: 1, OPTGROUP: 1
  };

  /* 计算样式为这些值也算块级（现代前端大量用 div + flex/grid） */
  var BLOCK_DISPLAYS = {
    'block': 1, 'flow-root': 1, 'flex': 1, 'grid': 1, 'list-item': 1,
    'table': 1, 'table-row': 1, 'table-cell': 1, 'table-caption': 1,
    'table-row-group': 1, 'table-header-group': 1, 'table-footer-group': 1,
    'inline-block': 0, 'inline': 0, 'inline-flex': 0, 'inline-grid': 0,
    'contents': 0, 'none': 0
  };

  /* 绝不触碰的容器 */
  var SKIP_SELECTORS = [
    '[data-ut-ignore]',
    '.ut-trans', '.ut-orig', '.ut-float', '.ut-tip', '.ut-toast',
    '[contenteditable="true"]',
    '.CodeMirror', '.cm-editor', '.monaco-editor', '.ace_editor',
    '.highlight', '.blob-code', '.blob-num',
    '.ut-noscript'
  ].join(',');

  /* 站点增强包匹配的域名（命中则启用对应词典层） */
  var SITE_PACKS = [
    { id: 'github', hosts: ['github.com', 'gist.github.com'] }
  ];

  /* 推荐一键添加的站点 */
  var RECOMMENDED_SITES = [
    { host: 'github.com', label: 'GitHub', note: '代码托管，术语词典已内置' },
    { host: 'stackoverflow.com', label: 'Stack Overflow', note: '技术问答' },
    { host: 'developer.mozilla.org', label: 'MDN 文档', note: 'Web 技术文档' },
    { host: 'docs.python.org', label: 'Python 文档', note: '官方文档' },
    { host: 'news.ycombinator.com', label: 'Hacker News', note: '技术资讯' },
    { host: 'arxiv.org', label: 'arXiv', note: '论文预印本' },
    { host: 'medium.com', label: 'Medium', note: '技术博客' }
  ];

  /* ================= 站点规则匹配 ================= */

  function hostMatches(host, pattern) {
    host = String(host || '').toLowerCase().replace(/\.$/, '');
    pattern = String(pattern || '').trim().toLowerCase();
    if (!host || !pattern) return false;
    if (pattern === '*' || pattern === '<all_urls>') return true;

    pattern = pattern.replace(/^https?:\/\//, '').replace(/[/?#].*$/, '');
    pattern = pattern.replace(/^\*\./, '');
    if (!pattern) return false;

    if (pattern.indexOf('*') === -1) {
      return host === pattern || host.lastIndexOf('.' + pattern) === host.length - pattern.length - 1;
    }

    var rx = new RegExp('^' + pattern.split('*').map(function (s) {
      return s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    }).join('.*') + '$');
    return rx.test(host);
  }

  function listMatches(host, list) {
    if (!Array.isArray(list)) return false;
    for (var i = 0; i < list.length; i++) {
      if (hostMatches(host, list[i])) return true;
    }
    return false;
  }

  function isHttpUrl(u) {
    return /^https?:\/\//i.test(String(u || ''));
  }

  function packForHost(host) {
    for (var i = 0; i < SITE_PACKS.length; i++) {
      var p = SITE_PACKS[i];
      for (var j = 0; j < p.hosts.length; j++) {
        if (hostMatches(host, p.hosts[j])) return p.id;
      }
    }
    return null;
  }

  /*
   * 规范化本地 Ollama 地址。
   *
   * 很多人会从别处抄来 OpenAI 兼容写法的地址（结尾带 /v1），或者干脆把完整
   * 接口路径填进来。本地引擎走 Ollama 原生接口，这里统一剥掉多余后缀，
   * 避免拼出 /v1/api/chat 这种不存在的路径（会返回 404）。
   */
  function normalizeOllamaBase(base) {
    var b = String(base || '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(b)) b = 'http://' + b;

    b = b.replace(/\/api\/chat$/i, '');
    b = b.replace(/\/api\/tags$/i, '');
    b = b.replace(/\/v1\/chat\/completions$/i, '');
    b = b.replace(/\/chat\/completions$/i, '');
    b = b.replace(/\/v1$/i, '');
    b = b.replace(/\/api$/i, '');
    b = b.replace(/\/+$/, '');

    return b;
  }

  /*
   * 构造「删掉 Origin 请求头」的 declarativeNetRequest 规则。
   *
   * 背景：Ollama 会拒绝携带 chrome-extension:// Origin 的请求（HTTP 403）。
   * 删掉 Origin 之后它就不再走 CORS 校验，直接放行。
   * 规则只匹配用户配置的那一个本地地址，不影响其他任何请求。
   */
  function buildOriginRule(baseUrl, ruleId) {
    var base = normalizeOllamaBase(baseUrl);
    var host = '';
    try {
      host = new URL(base).host;
    } catch (e) {
      host = '';
    }
    if (!host) return null;

    return {
      id: ruleId,
      priority: 1,
      condition: {
        urlFilter: '||' + host + '/',
        resourceTypes: ['xmlhttprequest']
      },
      action: {
        type: 'modifyHeaders',
        requestHeaders: [{ header: 'origin', operation: 'remove' }]
      }
    };
  }

  /* ================= 本地模型名自动对齐 =================
   *
   * 常见翻车：设置里的模型名与 Ollama 实际安装的不一致
   * （默认值、中文叫法、漏冒号），每条翻译都 404，正文整片留白。
   * 对齐规则：完全一致 → 用原名；归一化后互相包含 → 自动纠正；
   * 名单里只有一个模型 → 直接用它。
   */
  function normModelName(x) {
    return String(x || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
  }

  function pickLocalModel(requested, models) {
    if (!models || !models.length) return requested;
    var names = models.map(function (m) { return (m && m.name) ? m.name : m; });
    if (names.indexOf(requested) >= 0) return requested;

    var req = normModelName(requested);
    if (req) {
      for (var i = 0; i < names.length; i++) {
        var n = normModelName(names[i]);
        if (n === req || n.indexOf(req) >= 0 || req.indexOf(n) >= 0) return names[i];
      }
    }
    /* 只有一个模型时，填错名字也直接用 */
    if (names.length === 1) return names[0];
    return requested;
  }

  var API = {
    DEFAULTS: DEFAULTS,
    MSG: MSG,
    CMD: CMD,
    STORAGE_KEYS: STORAGE_KEYS,
    SKIP_TAGS: SKIP_TAGS,
    INLINE_TAGS: INLINE_TAGS,
    BLOCK_TAGS: BLOCK_TAGS,
    BLOCK_DISPLAYS: BLOCK_DISPLAYS,
    SKIP_SELECTORS: SKIP_SELECTORS,
    SITE_PACKS: SITE_PACKS,
    RECOMMENDED_SITES: RECOMMENDED_SITES,
    hostMatches: hostMatches,
    listMatches: listMatches,
    isHttpUrl: isHttpUrl,
    packForHost: packForHost,
    normalizeOllamaBase: normalizeOllamaBase,
    buildOriginRule: buildOriginRule,
    normModelName: normModelName,
    pickLocalModel: pickLocalModel
  };

  root.UT = Object.assign(root.UT || {}, API);
  if (typeof globalThis !== 'undefined') globalThis.UT = root.UT;
})(typeof self !== 'undefined' ? self : globalThis);
