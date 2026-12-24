/*
 * 即时英译中 — 内容脚本主调度
 *
 * 运行在每一个 http/https 页面上，但默认什么都不做：
 *   · 站点在白名单里  → 打开就自动翻译
 *   · 其他站点        → 完全静默，等你点图标 / 按快捷键 / 用右键菜单
 *
 * 翻译分两层：界面词先过本地词典（瞬间、离线），剩下交给 AI。
 * 队列按「视口内优先」排序，长页面不用等整页翻完就能读。
 */
(function () {
  'use strict';

  var G = typeof self !== 'undefined' ? self : globalThis;
  var UT = G.UT;
  if (!UT || !UT.MSG) return;
  if (G.__UT_ACTIVE__) return;
  G.__UT_ACTIVE__ = true;

  var MSG = UT.MSG;
  var CMD = UT.CMD;
  var SETTINGS_KEY = UT.STORAGE_KEYS.SETTINGS;
  var SEG = G.UT_SEGMENTER;
  var DICT = G.UT_DICT;
  var R = G.UT_RENDERER;

  if (!SEG || !DICT || !R) return;

  var settings = Object.assign({}, UT.DEFAULTS);
  var pack = null;
  var host = location.hostname;

  var queue = [];
  var inflight = 0;
  var pumpTimer = null;
  var scanTimer = null;
  var pendingScanRoots = [];
  var observer = null;
  var observerTimer = null;
  var pendingObserveRoots = new Set();
  var active = false;
  var totalUnits = 0;
  var doneUnits = 0;
  var failedUnits = 0;
  var errorShown = false;
  var currentUrl = location.href;
  var floatBall = null;
  var dragging = false;
  var titleOriginal = null;

  /* ================= 工具 ================= */

  function send(msg) {
    return new Promise(function (resolve) {
      try {
        chrome.runtime.sendMessage(msg, function (resp) {
          if (chrome.runtime.lastError) { resolve(null); return; }
          resolve(resp || null);
        });
      } catch (e) {
        resolve(null);
      }
    });
  }

  function limits() {
    var zhToEn = settings.direction === 'zh-en';
    return {
      minTextLength: settings.minTextLength,
      maxTextLength: settings.maxTextLength,
      autoSkipChinese: zhToEn ? false : settings.autoSkipChinese
    };
  }

  /* 统一出口：带上当前站点的术语表，让 AI 译法与本页词典保持一致 */
  function requestTranslation(texts) {
    return send({
      type: MSG.TRANSLATE,
      texts: texts,
      glossary: pack ? DICT.glossaryString(pack) : ''
    });
  }

  function safeClosest(el, sel) {
    try { return el.closest ? el.closest(sel) : null; } catch (e) { return null; }
  }

  /* ================= 队列 ================= */

  function viewportRank(unit) {
    try {
      var r = unit.host.getBoundingClientRect();
      var vh = window.innerHeight || 800;
      if (r.top < vh && r.bottom > 0) return 0;
      if (r.top >= vh) return 1;
      return 2;
    } catch (e) {
      return 1;
    }
  }

  function enqueue(units) {
    if (!units.length) return;
    for (var i = 0; i < units.length; i++) {
      queue.push(units[i]);
    }
    totalUnits += units.length;
    queue.sort(function (a, b) { return viewportRank(a) - viewportRank(b); });
    schedulePump(90);
    reportProgress();
  }

  function schedulePump(delay) {
    if (pumpTimer) return;
    pumpTimer = setTimeout(function () {
      pumpTimer = null;
      pump();
    }, delay || 90);
  }

  var generation = 0;
  function pump() {
    if (!active) return;
    if (inflight > 0) return;
    if (!queue.length) {
      if (totalUnits > 0 && doneUnits + failedUnits >= totalUnits) reportProgress(true);
      return;
    }

    var size = Math.max(1, Math.min(20, settings.batchSize || 6));
    var batch = queue.splice(0, size);
    var thisGeneration=generation;
    var texts = batch.map(function (b) {
      if(b.isAttr||!b.nodes||b.nodes.length<2)return b.text;
      return b.nodes.map(function(n,i){return '⟦'+i+'⟧'+n.nodeValue;}).join('');
    });

    inflight++;
    setBallBusy(true);

    requestTranslation(texts).then(function (resp) {
      if(thisGeneration!==generation)return;
      if (!resp || resp.error) throw new Error(resp?.error || '翻译后台未响应');
      var list = resp.translations;
      if (!Array.isArray(list) || list.length !== batch.length || list.some(t=>typeof t!=='string'||!t.trim())) throw new Error('翻译后台未返回完整结果');
      for (var i = 0; i < batch.length; i++) {
        var t = list[i];
        if (t.trim() !== texts[i].trim() && R.commit(batch[i], t)) {
          doneUnits++;
        } else {
          R.markSkipped(batch[i]);
          failedUnits++;
        }
        if(!batch[i].isAttr)batch[i].host.__utQueued=false;
      }
      errorShown = false;
    }).catch(function (err) {
      if(thisGeneration!==generation)return;
      for (var j = 0; j < batch.length; j++) {
        var item = batch[j];
        if (!item.__retried) {
          item.__retried = true;
          if (item.isAttr) {
            /* 保留已入队标记，避免被重复收集；成功后由渲染层清除 */
            item.host.__utAttrQueued = item.host.__utAttrQueued || {};
            item.host.__utAttrQueued[item.attr] = true;
          } else {
            item.host.__utQueued = false;
          }
          queue.push(item);
        } else {
          R.markSkipped(item);
          if(!item.isAttr)item.host.__utQueued=false;
            failedUnits++;
        }
      }
      if (!errorShown) {
        errorShown = true;
        toast('翻译失败：' + (err && err.message ? err.message : '未知错误'), true);
      }
    }).then(function () {
      if(thisGeneration!==generation)return;
      inflight--;
      setBallBusy(false);
      R.markOriginals();
      reportProgress();
      if (queue.length) schedulePump(40);
      else if (doneUnits + failedUnits >= totalUnits) reportProgress(true);
    });
  }

  function reportProgress(finished) {
    send({
      type: MSG.PAGE_PROGRESS,
      done: doneUnits,
      failed: failedUnits,
      total: totalUnits,
      finished: !!finished
    });
  }

  /* ================= 扫描 ================= */

  function scan(target) {
    if (!active) return;
    var rootEl = (target && target.nodeType === 1 && target.isConnected) ? target : document.body;
    if (!rootEl) return;

    var units;
    try {
      units = SEG.collect(rootEl, limits());
    } catch (e) {
      console.warn('[UT] 分块失败', e);
      units = [];
    }

    /* 属性上的文案：搜索框提示语、按钮 value、悬停提示、图标按钮说明 */
    var attrs = [];
    try {
      attrs = SEG.collectAttrs ? SEG.collectAttrs(rootEl, limits()) : [];
    } catch (e2) {
      attrs = [];
    }

    var rest = [];
    var hits = 0;
    var i, u, hit;

    for (i = 0; i < units.length; i++) {
      u = units[i];
      if (u.host.__utQueued) continue;

      hit = DICT.translateUI(u.text, pack);
      if (hit && hit !== u.text) {
        R.commit({ host: u.host, nodes: u.nodes, text: u.text }, hit);
        hits++;
        doneUnits++;
        totalUnits++;
      } else {
        u.host.__utQueued = true;
        rest.push(u);
      }
    }

    for (i = 0; i < attrs.length; i++) {
      var au = attrs[i];

      hit = DICT.translateUI(au.text, pack);
      if (hit && hit !== au.text) {
        R.commit(au, hit);
        hits++;
        doneUnits++;
        totalUnits++;
        continue;
      }

      /* 只有较短的属性文案才送 AI，长的那类基本是给读屏软件看的说明 */
      if (au.length <= 160) {
        au.host.__utAttrQueued = au.host.__utAttrQueued || {};
        au.host.__utAttrQueued[au.attr] = true;
        rest.push(au);
      } else {
        R.markSkipped(au);
      }
    }

    if (hits) {
      R.markOriginals();
      reportProgress();
    }
    if (rest.length) enqueue(rest);
  }

  function scheduleScan(rootEl) {
    if (rootEl && rootEl.nodeType === 1) pendingScanRoots.push(rootEl);
    if (scanTimer) return;
    scanTimer = setTimeout(function () {
      scanTimer = null;
      var roots = pendingScanRoots;
      pendingScanRoots = [];

      /* 只保留最外层的根，避免同一子树被反复扫描 */
      var finalRoots = [];
      for (var i = 0; i < roots.length; i++) {
        var r = roots[i];
        if (!r.isConnected) continue;
        var contained = false;
        for (var j = 0; j < roots.length; j++) {
          if (i !== j && roots[j].isConnected && roots[j].contains && roots[j].contains(r)) {
            contained = true;
            break;
          }
        }
        if (!contained) finalRoots.push(r);
      }

      for (var k = 0; k < finalRoots.length; k++) {
        var fr = finalRoots[k];
        if (!fr || !fr.isConnected) continue;
        /* SEG.collect 只遍历容器的子节点：动态新增的叶子元素本身不会被收集，
           因此改扫它的父节点（已入队/已翻译的节点会被 __utQueued 跳过）。 */
        if (fr !== document.body && fr.parentElement) fr = fr.parentElement;
        scan(fr);
      }
    }, 150);
  }

  /* ================= 动态内容 ================= */

  function setupObserver() {
    if (observer || !settings.observeDynamic) return;
    observer = new MutationObserver(function (records) {
      if (!active) return;

      for (var i = 0; i < records.length; i++) {
        var m = records[i];

        if (m.type === 'characterData') {
          var n = m.target;
          if (n && !n.__utDone && n.parentElement) pendingObserveRoots.add(n.parentElement);
          continue;
        }

        var added = m.addedNodes;
        for (var j = 0; j < added.length; j++) {
          var a = added[j];
          if (a.nodeType === 1) {
            if (a.hasAttribute && a.hasAttribute('data-ut-ignore')) continue;
            if (safeClosest(a, UT.SKIP_SELECTORS)) continue;
            pendingObserveRoots.add(a);
          } else if (a.nodeType === 3 && a.parentElement && !a.__utDone) {
            pendingObserveRoots.add(a.parentElement);
          }
        }
      }

      if (!pendingObserveRoots.size) return;
      if (observerTimer) return;

      observerTimer = setTimeout(function () {
        observerTimer = null;
        var roots = Array.from(pendingObserveRoots);
        pendingObserveRoots.clear();
        for (var k = 0; k < roots.length; k++) {
          if (roots[k].isConnected) scheduleScan(roots[k]);
        }
      }, 320);
    });

    try {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true
      });
    } catch (e) { /* ignore */ }
  }

  function teardownObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (observerTimer) {
      clearTimeout(observerTimer);
      observerTimer = null;
    }
    pendingObserveRoots.clear();
  }

  /* ================= 页面标题 ================= */

  function translateTitle() {
    if (!settings.translateTitles) return;
    var t = document.title;
    if (!t || !/[A-Za-z]{3,}/.test(t)) return;
    if (SEG.isMostlyChinese(t)) return;
    if (titleOriginal !== null) return;

    var titleGeneration=generation;
    requestTranslation([t]).then(function (resp) {
      if(titleGeneration!==generation)return;
      var out = resp && resp.translations && resp.translations[0];
      if (out && out.trim() && active) {
        titleOriginal = document.title;
        document.title = out.trim();
      }
    });
  }

  /* ================= 悬浮球 ================= */

  function createBall() {
    if (floatBall && floatBall.isConnected) return;

    floatBall = document.createElement('div');
    floatBall.className = 'ut-float';
    floatBall.setAttribute('data-ut-ignore', '1');
    floatBall.title = '点击翻译 / 还原本页（可拖动）';
    floatBall.innerHTML = '<span class="ut-float-icon">译</span><span class="ut-float-spin"></span>';

    var sx = 0, sy = 0, ox = 0, oy = 0;

    floatBall.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      dragging = false;
      sx = e.clientX; sy = e.clientY;
      var r = floatBall.getBoundingClientRect();
      ox = r.left; oy = r.top;

      function move(ev) {
        var dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (!dragging && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) dragging = true;
        if (!dragging) return;
        var nx = Math.min(Math.max(6, ox + dx), window.innerWidth - 48);
        var ny = Math.min(Math.max(6, oy + dy), window.innerHeight - 48);
        floatBall.style.left = nx + 'px';
        floatBall.style.top = ny + 'px';
        floatBall.style.right = 'auto';
        floatBall.style.bottom = 'auto';
      }

      function up() {
        document.removeEventListener('mousemove', move, true);
        document.removeEventListener('mouseup', up, true);
        if (dragging) {
          try {
            localStorage.setItem('ut_ball_pos', JSON.stringify({
              left: floatBall.style.left, top: floatBall.style.top
            }));
          } catch (err) { /* ignore */ }
        }
      }

      document.addEventListener('mousemove', move, true);
      document.addEventListener('mouseup', up, true);
    });

    floatBall.addEventListener('click', function (e) {
      if (dragging) { e.preventDefault(); e.stopPropagation(); return; }
      if (active) doRestore();
      else doTranslate();
    }, true);

    try {
      var saved = localStorage.getItem('ut_ball_pos');
      if (saved) {
        var p = JSON.parse(saved);
        if (p && p.left && p.top) {
          floatBall.style.left = p.left;
          floatBall.style.top = p.top;
          floatBall.style.right = 'auto';
          floatBall.style.bottom = 'auto';
        }
      }
    } catch (err) { /* ignore */ }

    document.documentElement.appendChild(floatBall);
  }

  function removeBall() {
    if (floatBall && floatBall.parentNode) floatBall.parentNode.removeChild(floatBall);
    floatBall = null;
  }

  function setBallBusy(busy) {
    if (floatBall) floatBall.classList.toggle('ut-busy', !!busy);
  }

  /* ================= 轻提示 ================= */

  var toastEl = null;
  var toastTimer = null;

  function toast(text, isError) {
    if (!toastEl || !toastEl.isConnected) {
      toastEl = document.createElement('div');
      toastEl.className = 'ut-toast';
      toastEl.setAttribute('data-ut-ignore', '1');
      document.documentElement.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.classList.toggle('ut-toast-error', !!isError);
    toastEl.classList.add('ut-on');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      if (toastEl) toastEl.classList.remove('ut-on');
    }, isError ? 7000 : 2600);
  }

  /* ================= 生命周期 ================= */

  function doTranslate() {
    if (active) return;
    active = true;
    totalUnits = 0;
    doneUnits = 0;
    failedUnits = 0;
    queue = [];
    errorShown = false;
    pendingScanRoots = [];

    R.bindHover();
    if (settings.floatBall) createBall();
    setBallBusy(true);

    scan(document.body);
    setupObserver();
    translateTitle();
    reportProgress();

    setTimeout(function () { setBallBusy(false); }, 500);
  }

  function doRestore() {
    generation++;
    active = false;
    queue = [];
    inflight = 0;
    totalUnits = 0;
    doneUnits = 0;
    failedUnits = 0;

    teardownObserver();
    SEG.resetCaches();
    R.restore();

    if (titleOriginal !== null) {
      document.title = titleOriginal;
      titleOriginal = null;
    }

    removeBall();
    reportProgress(true);
  }

  function toggle() {
    if (active) doRestore();
    else doTranslate();
  }

  function toggleOriginal() {
    if (!active) return;
    var hidden = R.isTranslationHidden();
    R.setHideTranslation(!hidden);
    toast(hidden ? '已切回中文' : '已切回英文原文');
  }

  /* ================= 设置 ================= */

  function loadSettings() {
    return new Promise(function (resolve) {
      try {
        chrome.storage.sync.get(SETTINGS_KEY, function (res) {
          if (!chrome.runtime.lastError && res && res[SETTINGS_KEY]) {
            settings = Object.assign({}, UT.DEFAULTS, res[SETTINGS_KEY]);
          }
          resolve();
        });
      } catch (e) {
        resolve();
      }
    });
  }

  function applySettings() {
    pack = DICT.getPack(host);
    if (SEG.setSourceLang) SEG.setSourceLang(settings.direction === 'zh-en' ? 'zh' : 'en');
    R.configure(settings);
  }

  function watchSettings() {
    try {
      chrome.storage.onChanged.addListener(function (changes, area) {
        if (area !== 'sync' || !changes[SETTINGS_KEY]) return;
        var oldEngine=settings.engine,oldProvider=settings.lightProvider;
        settings = Object.assign({}, UT.DEFAULTS, changes[SETTINGS_KEY].newValue || {});
        applySettings();

        if (!settings.enabled) { doRestore(); return; }
        if(active&&(oldEngine!==settings.engine||oldProvider!==settings.lightProvider)){doRestore();doTranslate();return;}

        var blocked = UT.listMatches(host, settings.blockedList);
        var auto = settings.autoTranslate && UT.listMatches(host, settings.siteList);
        if (!blocked && auto && !active) doTranslate();

        if (settings.floatBall) { if (active) createBall(); }
        else removeBall();
      });
    } catch (e) { /* ignore */ }
  }

  function watchCommands() {
    try {
      chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
        if (!msg || !msg.type) return;

        if (msg.type === MSG.PAGE_COMMAND) {
          var cmd = msg.command;
          if (cmd === CMD.TRANSLATE) doTranslate();
          else if (cmd === CMD.RESTORE) doRestore();
          else if (cmd === CMD.TOGGLE) toggle();
          else if (cmd === CMD.TOGGLE_ORIGINAL) toggleOriginal();
          else if (cmd === CMD.RETRANSLATE) { doRestore(); setTimeout(doTranslate, 80); }
          sendResponse({ ok: true });
          return;
        }

        if (msg.type === MSG.SHOW_TOAST) {
          toast(msg.text || '', !!msg.isError);
          sendResponse({ ok: true });
          return;
        }

        if (msg.type === MSG.PAGE_STATUS) {
          sendResponse({
            ok: true,
            active: active,
            done: doneUnits,
              failed: failedUnits,
            total: totalUnits,
              queued: queue.length + inflight,
            inSiteList: UT.listMatches(host, settings.siteList),
            blocked: UT.listMatches(host, settings.blockedList),
            host: host,
            stats: R.stats()
          });
          return;
        }
      });
    } catch (e) { /* ignore */ }
  }

  function setupNavigation() {
    ['turbo:load', 'pjax:end'].forEach(function (ev) {
      document.addEventListener(ev, function () {
        if (!active) return;
        SEG.resetCaches();
        setTimeout(function () { scan(document.body); }, 150);
      });
    });

    setInterval(function () {
      if (location.href === currentUrl) return;
      currentUrl = location.href;
      if (!active) return;
      SEG.resetCaches();
      setTimeout(function () { scan(document.body); }, 280);
    }, 800);
  }

  /* ================= 启动 ================= */

  function boot() {
    loadSettings().then(function () {
      watchCommands();
      watchSettings();
      setupNavigation();

      if (!settings.enabled) return;

      applySettings();

      /* 黑名单站点保持沉默；手动命令仍然可用 */
      if (UT.listMatches(host, settings.blockedList)) return;

      var auto = settings.autoTranslate && UT.listMatches(host, settings.siteList);
      if (auto) doTranslate();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
