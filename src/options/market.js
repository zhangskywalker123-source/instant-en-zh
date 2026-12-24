/*
 * 设置页 — 本地模型市场 UI
 * 只负责展示与发起操作；下载、校验、加载、推理、存储全部在 offscreen 宿主的 model-manager 中完成。
 */
(function () {
  'use strict';

  var PROTO = self.UT_MODEL_PROTOCOL;
  var MSG = self.UT.MSG;
  var SETTINGS_KEY = self.UT.STORAGE_KEYS.SETTINGS;
  var STATUS = PROTO.STATUS;
  var LABEL = PROTO.STATUS_LABEL;

  var root = null;
  var info = null;
  var busy = {};
  var progress = {};   /* model_id -> 最近一次事件 */
  var lastRefresh = 0;
  var refreshTimer = null;

  function api(action, payload) {
    return new Promise(function (resolve) {
      try {
        chrome.runtime.sendMessage({ type: MSG.MODEL_API, action: action, payload: payload || {} }, function (r) {
          if (chrome.runtime.lastError) { resolve({ ok: false, error: chrome.runtime.lastError.message }); return; }
          resolve(r || { ok: false, error: '后台没有响应' });
        });
      } catch (e) { resolve({ ok: false, error: (e && e.message) || String(e) }); }
    });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtBytes(n) {
    if (n == null || isNaN(n)) return '未知';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KiB';
    if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MiB';
    return (n / 1073741824).toFixed(2) + ' GiB';
  }

  function fmtMs(v) {
    if (v == null) return '未测量';
    return v >= 1000 ? (v / 1000).toFixed(2) + ' s' : Math.round(v) + ' ms';
  }

  function dirLabel(pair) {
    if (pair === 'en-zh') return '英 → 中';
    if (pair === 'zh-en') return '中 → 英';
    return String(pair || '');
  }

  function modelOf(id) {
    var list = (info && info.models) || [];
    for (var i = 0; i < list.length; i++) if (list[i].model_id === id) return list[i];
    return null;
  }

  function currentModel() {
    if (!info) return null;
    for (var i = 0; i < info.models.length; i++) if (info.models[i].is_current) return info.models[i];
    return null;
  }

  /* ================= 渲染 ================= */

  function renderSession() {
    var s = info.session || {};
    var cur = currentModel();
    var hw = info.hardware || {};
    var st = info.storage || {};
    var engineLabel = { model: '本地模型（扩展内推理）', light: '轻量离线', local: '本地大模型服务', cloud: '云端 API' };

    var html = '<div class="mk-status">';
    html += '<div class="mk-status-row"><span class="mk-k">当前运行引擎</span><span class="mk-v" id="mkEngine">' + esc(engineLabel[engineLabelKey()] || '未知') + '</span></div>';
    html += '<div class="mk-status-row"><span class="mk-k">当前已加载模型</span><span class="mk-v" id="mkCurrentModel">' +
      (cur ? esc(cur.name) + '（' + esc(dirLabel(cur.language_pairs && cur.language_pairs[0])) + '）' : '无（未启用或空闲已卸载）') + '</span></div>';
    if (cur) {
      var m = cur.metrics || {};
      html += '<div class="mk-status-row"><span class="mk-k">最近自测 / 推理耗时</span><span class="mk-v" id="mkLatency">自测 ' + esc(fmtMs(m.self_test_ms)) +
        ' · 最近一批 ' + esc(fmtMs(m.last_ms)) + (m.last_chars ? '（' + m.last_chars + ' 字符，' + (m.last_chars_per_sec || '?') + ' 字符/秒）' : '') + '</span></div>';
      if (m.self_test_output) html += '<div class="mk-status-row"><span class="mk-k">最近自测输出</span><span class="mk-v">' + esc(m.self_test_output) + '</span></div>';
    }
    html += '<div class="mk-status-row"><span class="mk-k">浏览器内本地推理</span><span class="mk-v" id="mkLocalInfer">' + (s.loaded ? '是（WASM Worker 已加载模型）' : '否（当前未加载本地模型）') + '</span></div>';
    html += '<div class="mk-status-row"><span class="mk-k">设备信息（浏览器公开 API）</span><span class="mk-v">逻辑核心 ' + (hw.hardwareConcurrency != null ? hw.hardwareConcurrency : '未知') +
      ' · 系统内存 ' + (hw.deviceMemory != null ? hw.deviceMemory + ' GB（近似）' : '不可用（浏览器未提供）') + '</span></div>';
    html += '<div class="mk-status-row"><span class="mk-k">存储（OPFS + IndexedDB）</span><span class="mk-v">已用 ' + esc(fmtBytes(st.usage)) + ' / 配额 ' + esc(fmtBytes(st.quota)) +
      ' · 持久化 ' + (st.persisted === true ? '已授予' : st.persisted === false ? '未授予（浏览器可能清理）' : '不可用') + '</span></div>';
    html += '<div class="mk-status-row"><span class="mk-k">模型清单版本</span><span class="mk-v">' + esc(info.catalog_version) + '（' + esc(info.catalog_generated_at) + '）</span></div>';
    html += '</div>';
    return html;
  }

  function engineLabelKey() {
    return (window.__utSettings && window.__utSettings.engine) || 'model';
  }

  function cardHtml(m) {
    var st = m.status;
    var unsupported = m.compatibility_status !== 'supported';
    var p = progress[m.model_id] || {};
    var isBusy = !!busy[m.model_id];
    var html = '<div class="mk-card" data-model="' + esc(m.model_id) + '">';
    html += '<div class="mk-card-head"><div class="mk-name">' + esc(m.name) + ' <span class="mk-id">' + esc(m.model_id) + '</span></div>';
    html += '<span class="mk-badge ' + (unsupported ? 'mk-badge-warn' : (m.is_current ? 'mk-badge-ok' : '')) + '">' + esc(LABEL[st] || st) + '</span></div>';
    html += '<div class="mk-meta">';
    html += '<span>方向：' + esc((m.language_pairs || []).map(dirLabel).join(' / ')) + (m.bidirectional ? '（双向）' : '（单向）') + '</span>';
    html += '<span>格式：' + esc(String(m.model_format || '').toUpperCase()) + '</span>';
    html += '<span>量化：' + esc(m.quantization || '未知') + '</span>';
    html += '<span>下载大小：' + (m.download_size_bytes != null ? esc(fmtBytes(m.download_size_bytes)) + '（' + m.download_size_bytes + ' 字节，来自清单）' : '未知') + '</span>';
    html += '<span>许可：' + esc(m.license || '未声明') + '</span>';
    html += '</div>';
    html += '<div class="mk-desc">' + esc(m.description || '') + '</div>';
    if (unsupported) {
      html += '<div class="mk-reason">不支持原因：' + esc(m.unsupported_reason || '未说明') + '</div>';
    }
    if (m.limitations && m.limitations.length) {
      html += '<ul class="mk-limits">' + m.limitations.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    }
    if (st === STATUS.DOWNLOADING || st === STATUS.VERIFYING || st === STATUS.INITIALIZING || st === STATUS.SELF_TESTING) {
      var pct = p.percent != null ? Math.round(p.percent * 100) : (st === STATUS.VERIFYING || st === STATUS.INITIALIZING || st === STATUS.SELF_TESTING ? null : 0);
      var phaseText = {
        downloading: '下载中' + (p.bytes_total ? '：' + fmtBytes(p.bytes_done) + ' / ' + fmtBytes(p.bytes_total) : '') + (p.file ? ' · ' + p.file : ''),
        verifying: '正在校验文件大小与 SHA256' + (p.file ? ' · ' + p.file : ''),
        initializing: '正在初始化模型' + (p.file ? ' · ' + p.file : ''),
        self_testing: '正在用真实文本做推理自测'
      }[st] || st;
      html += '<div class="mk-progress"><div class="mk-bar"><div class="mk-bar-fill" style="width:' + (pct != null ? pct : 100) + '%"></div></div><div class="mk-progress-text">' + esc(phaseText) + (pct != null ? '（' + pct + '%）' : '') + '</div></div>';
    }
    if (m.last_error) html += '<div class="mk-reason">最近失败原因：' + esc(m.last_error) + '</div>';
    if (m.metrics && m.metrics.load_ms != null) {
      html += '<div class="mk-measured">实测：加载 ' + esc(fmtMs(m.metrics.load_ms)) + ' · 自测 ' + esc(fmtMs(m.metrics.self_test_ms)) + '（本机 Chrome，见测试报告）</div>';
    }

    html += '<div class="mk-actions">';
    if (unsupported) {
      html += '<button class="btn" disabled>当前浏览器不支持</button>';
    } else {
      var dis = isBusy ? ' disabled' : '';
      if (st === STATUS.DOWNLOADING) {
        html += '<button class="btn" data-op="pause"' + dis + '>暂停下载</button>';
      } else if (st === STATUS.NOT_INSTALLED || st === STATUS.PAUSED || st === STATUS.DOWNLOAD_FAILED || st === STATUS.DOWNLOADED) {
        html += '<button class="btn btn-primary" data-op="install"' + dis + '>' + (st === STATUS.PAUSED ? '继续下载并启用' : '下载并启用') + '</button>';
      } else if (PROTO.USABLE.indexOf(st) >= 0 || st === STATUS.INSTALLED || st === STATUS.RUN_FAILED) {
        if (m.is_current) {
          html += '<button class="btn btn-primary" data-op="activate"' + dis + '>重新自测</button>';
        } else {
          html += '<button class="btn ' + (PROTO.USABLE.indexOf(st) >= 0 ? 'btn-primary' : '') + '" data-op="activate"' + dis + '>' + (PROTO.USABLE.indexOf(st) >= 0 ? '启用' : '重试加载并启用') + '</button>';
        }
      }
      if (PROTO.ON_DISK.indexOf(st) >= 0 || st === STATUS.DOWNLOAD_FAILED) {
        html += '<button class="btn" data-op="uninstall"' + dis + '>卸载并删除权重</button>';
      }
    }
    html += '</div>';
    html += '</div>';
    return html;
  }

  function render() {
    if (!root || !info) return;
    var html = renderSession();
    html += '<div class="mk-list">' + info.models.map(cardHtml).join('') + '</div>';
    html += '<p class="mini">模型清单随扩展打包发布，扩展不会下载或执行远程脚本；候选模型中未经浏览器适配的已明确标注为不支持。</p>';
    root.innerHTML = html;
  }

  function paintProgress(ev) {
    var pendingEl = root.querySelector('.mk-card[data-model="' + ev.model_id + '"]');
    if (!pendingEl) return;
    var m = modelOf(ev.model_id);
    if (!m) return;
    m.status = ev.phase;
    paintCard(ev.model_id, ev);
  }

  function paintCard(id, ev) {
    var el = root.querySelector('.mk-card[data-model="' + id + '"]');
    if (!el || !info) return;
    /* 整卡重绘保持结构简单（进度事件已按 250ms 节流） */
    render();
  }

  /* ================= 操作 ================= */

  function setBusy(id, v) { busy[id] = v; render(); }

  function setMsg(text, isBad) {
    var st = document.getElementById('saveStatus');
    if (st) { st.textContent = text; st.classList.toggle('bad', !!isBad); }
  }

  async function applyModelToSettings(model) {
    return new Promise(function (resolve) {
      chrome.storage.sync.get(SETTINGS_KEY, function (res) {
        var s = Object.assign({}, self.UT.DEFAULTS, (res && res[SETTINGS_KEY]) || {});
        s.engine = 'model';
        s.modelId = model.model_id;
        s.direction = (model.language_pairs && model.language_pairs[0]) || 'en-zh';
        chrome.storage.sync.set({ [SETTINGS_KEY]: s }, function () {
          if (chrome.runtime.lastError) { setMsg('切换引擎失败：' + chrome.runtime.lastError.message, true); resolve(false); return; }
          window.__utSettings = s;
          var radio = document.getElementById('engineModel');
          if (radio) radio.checked = true;
          resolve(true);
        });
      });
    });
  }

  async function opInstall(model) {
    setBusy(model.model_id, true);
    progress[model.model_id] = { percent: 0 };
    render();
    setMsg('开始下载 ' + model.name + '（' + fmtBytes(model.download_size_bytes) + '）…');
    var r = await api(PROTO.ACTIONS.INSTALL, { model_id: model.model_id });
    setBusy(model.model_id, false);
    delete progress[model.model_id];
    await refresh();
    if (!r.ok) {
      setMsg('安装失败：' + (r.error || '未知错误'), true);
      return r;
    }
    await applyModelToSettings(model);
    setMsg('已安装并通过真实推理自测：' + model.name + '（自测输出：' + ((r.self_test && r.self_test.output) || '') + '）');
    return r;
  }

  async function opActivate(model) {
    setBusy(model.model_id, true);
    progress[model.model_id] = { percent: 0 };
    render();
    var r = await api(PROTO.ACTIONS.ACTIVATE, { model_id: model.model_id });
    setBusy(model.model_id, false);
    delete progress[model.model_id];
    await refresh();
    if (!r.ok) { setMsg('启用失败：' + (r.error || '未知错误'), true); return r; }
    await applyModelToSettings(model);
    setMsg('已启用并通过真实推理自测：' + model.name);
    return r;
  }

  async function opPause(model) {
    var r = await api(PROTO.ACTIONS.PAUSE, { model_id: model.model_id });
    if (!r.ok) setMsg('暂停失败：' + r.error, true);
    else setMsg('已暂停，保留已下载的部分文件，可稍后继续。');
    setTimeout(refresh, 300);
  }

  async function opUninstall(model) {
    if (!window.confirm('确定卸载「' + model.name + '」并删除已下载的权重文件吗？')) return;
    setBusy(model.model_id, true);
    var r = await api(PROTO.ACTIONS.UNINSTALL, { model_id: model.model_id });
    setBusy(model.model_id, false);
    await refresh();
    if (!r.ok) { setMsg('卸载失败：' + r.error, true); return; }
    setMsg('已卸载并删除权重：' + model.name);
  }

  function onRootClick(e) {
    var btn = e.target && e.target.closest ? e.target.closest('button[data-op]') : null;
    if (!btn) return;
    var card = btn.closest('.mk-card');
    if (!card) return;
    var model = modelOf(card.getAttribute('data-model'));
    if (!model) return;
    var op = btn.getAttribute('data-op');
    if (op === 'install') opInstall(model);
    else if (op === 'activate') opActivate(model);
    else if (op === 'pause') opPause(model);
    else if (op === 'uninstall') opUninstall(model);
  }

  /* ================= 事件与刷新 ================= */

  async function refresh() {
    lastRefresh = Date.now();
    var r = await api(PROTO.ACTIONS.STATUS);
    if (!r.ok) {
      if (root) root.innerHTML = '<p class="mk-reason">读取模型状态失败：' + esc(r.error || '未知错误') + '</p>';
      return;
    }
    delete r.ok;
    info = r;
    render();
  }

  function scheduleRefresh(delay) {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refresh, delay == null ? 250 : delay);
  }

  function init() {
    root = document.getElementById('marketRoot');
    if (!root) return;
    try { chrome.storage.sync.get(SETTINGS_KEY, function (res) { window.__utSettings = Object.assign({}, self.UT.DEFAULTS, (res && res[SETTINGS_KEY]) || {}); render(); }); } catch (e) {}
    root.addEventListener('click', onRootClick);

    chrome.runtime.onMessage.addListener(function (msg) {
      if (!msg || msg.type !== PROTO.EVENT || !msg.event) return;
      var ev = msg.event;
      var m = modelOf(ev.model_id);
      if (!m) return;
      if (ev.phase === STATUS.DOWNLOADING || ev.phase === STATUS.VERIFYING || ev.phase === STATUS.INITIALIZING || ev.phase === STATUS.SELF_TESTING) {
        progress[ev.model_id] = ev;
        m.status = ev.phase;
        /* 进度阶段按 250ms 节流重绘整卡 */
        var now = Date.now();
        if (!m.__paintAt || now - m.__paintAt > 250) { m.__paintAt = now; render(); }
        return;
      }
      /* 终态 / 切换事件：刷新完整状态 */
      var terminal = [STATUS.ENABLED, STATUS.RUN_FAILED, STATUS.DOWNLOAD_FAILED, STATUS.PAUSED, STATUS.IDLE_UNLOADED, STATUS.RUNNING, STATUS.NOT_INSTALLED, STATUS.DOWNLOADED, STATUS.UNINSTALLED, STATUS.INSTALLED];
      if (terminal.indexOf(ev.phase) >= 0) scheduleRefresh(200);
    });

    refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
