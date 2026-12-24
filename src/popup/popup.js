/*
 * 即时英译中 — 弹窗逻辑
 */
(function () {
  'use strict';

  var G = typeof self !== 'undefined' ? self : globalThis;
  var UT = G.UT;
  var DEFAULTS = UT.DEFAULTS;
  var MSG = UT.MSG;
  var CMD = UT.CMD;
  var SETTINGS_KEY = UT.STORAGE_KEYS.SETTINGS;

  var tab = null;
  var host = '';
  var settings = Object.assign({}, DEFAULTS);
  var pageActive = false;
  var lightSetupNeeded=false,lightStatusToken=0;

  function $(id) { return document.getElementById(id); }

  function setStatus(html, warn) {
    var el = $('status');
    el.innerHTML = html;
    el.classList.toggle('warn', !!warn);
  }

  function save() {
    return new Promise(function (resolve) {
      chrome.storage.sync.set({ [SETTINGS_KEY]: settings }, function () { resolve(); });
    });
  }

  function sendToTab(msg) {
    return new Promise(function (resolve) {
      if (!tab || !tab.id) { resolve(null); return; }
      try {
        chrome.tabs.sendMessage(tab.id, msg, function (resp) {
          if (chrome.runtime.lastError) { resolve(null); return; }
          resolve(resp || null);
        });
      } catch (e) { resolve(null); }
    });
  }

  function refreshStatus() {
    var inList = UT.listMatches(host, settings.siteList);
    var blocked = UT.listMatches(host, settings.blockedList);

    $('siteAuto').checked = inList;
    $('siteBlock').checked = blocked;

    if (!tab || !UT.isHttpUrl(tab.url)) {
      setStatus('当前不是网页，无法翻译。', true);
      $('btnToggle').disabled = true;
      $('btnOriginal').disabled = true;
      return;
    }

    $('btnToggle').disabled = false;

    sendToTab({ type: MSG.PAGE_STATUS }).then(function (resp) {
      if (!resp || !resp.ok) {
        pageActive = false;
        $('btnToggle').textContent = '翻译本页';
        $('btnOriginal').disabled = true;
        if (!settings.enabled) {
          setStatus('面具已关闭，页面显示英文原文。');
        } else {
          setStatus('这个页面还没启动翻译。<br>点「翻译本页」即可，或刷新页面。');
        }
        return;
      }

      pageActive = !!resp.active;
      $('btnToggle').textContent = pageActive ? '还原本页' : '翻译本页';
      $('btnOriginal').disabled = !pageActive;

      if (!settings.enabled) {
        setStatus('已关闭，页面显示英文原文。');
        return;
      }
      if (!resp.active) {
        setStatus(inList
          ? '已加入自动翻译，刷新页面即生效。'
          : '这个页面尚未翻译。点上方按钮开始。');
        return;
      }

      var pending = (resp.queued || 0);
      var done = resp.done || 0;
      var total = resp.total || 0;
      if (pending) {
        setStatus('正在翻译… 已完成 <b>' + done + '</b> / <b>' + total + '</b> 段。');
      } else if (resp.failed) {
        setStatus('本页已翻译 <b>' + done + '</b> 段，<b>' + resp.failed + '</b> 段失败或未产生译文。还原后重试。', true);
      } else if (total) {
        setStatus('本页已翻译 <b>' + done + '</b> 段内容。');
      } else {
        setStatus('本页没有需要翻译的英文内容。');
      }
    });
  }

  function refreshLightQuick(){
    const token=++lightStatusToken;
    const enabled=settings.engine==='light';
    const isModel=settings.engine==='model';
    $('lightQuick').hidden=!(enabled||isModel);
    $('btnLightQuick').hidden=true;
    lightSetupNeeded=false;
    if(isModel){
      $('lightQuickStatus').textContent='正在读取本地模型状态…';
      chrome.runtime.sendMessage({type:MSG.MODEL_API,action:'status',payload:{}},r=>{
        if(token!==lightStatusToken)return;
        if(chrome.runtime.lastError||!r?.ok){$('lightQuickStatus').textContent='请在设置页检查本地模型状态。';return;}
        const cur=(r.models||[]).filter(m=>m.is_current)[0];
        const want=(r.models||[]).filter(m=>m.model_id===settings.modelId)[0];
        if(cur){const m=cur.metrics||{}; $('lightQuickStatus').textContent='本地模型：'+cur.name+'（运行中'+(m.last_ms!=null?'，最近 '+m.last_ms+' ms':'')+'）';}
        else if(want) $('lightQuickStatus').textContent='本地模型：'+want.name+'（已启用/空闲未加载，翻译时自动加载）';
        else $('lightQuickStatus').textContent='尚未在设置页的模型市场下载并启用本地模型。';
      });
      return;
    }
    if(!enabled)return;
    $('lightQuickStatus').textContent='正在检查轻量模式…';
    chrome.runtime.sendMessage({type:MSG.LIGHT_STATUS,provider:settings.lightProvider||'auto'},r=>{
      if(token!==lightStatusToken)return;
      if(chrome.runtime.lastError||!r?.ok){
        $('lightQuickStatus').textContent='请在设置中检查轻量翻译配置。';
        $('btnLightQuick').hidden=false;
        return;
      }
      if(r.ready||r.active){
        $('lightQuickStatus').textContent=r.active?'轻量模型已启动':'此前试译通过 · 当前未运行，将按需启动';
      }else{
        lightSetupNeeded=true;
        $('lightQuickStatus').textContent='首次使用需配置本地语言包（仅一次）。';
        $('btnLightQuick').hidden=false;
      }
    });
  }
  function openLightSetup(){
    chrome.runtime.openOptionsPage();window.close();
  }

  /* ================= 事件 ================= */

  function bind() {
    $('btnLightQuick').addEventListener('click',openLightSetup);
    $('enabled').addEventListener('change', function () {
      settings.enabled = $('enabled').checked;
      save().then(function () {
        setTimeout(refreshStatus, 320);
      });
    });

    $('engine').addEventListener('change', function () {
      settings.engine = $('engine').value;
      save().then(refreshLightQuick);
    });

    $('displayMode').addEventListener('change', function () {
      settings.displayMode = $('displayMode').value;
      save().then(function () {
        /* 显示方式变了，重翻一遍才看得到效果 */
        if (pageActive) {
          sendToTab({ type: MSG.PAGE_COMMAND, command: CMD.RETRANSLATE });
          setTimeout(refreshStatus, 900);
        }
      });
    });

    $('siteAuto').addEventListener('change', function () {
      var want = $('siteAuto').checked;
      toggleSite('siteList', want);
    });

    $('siteBlock').addEventListener('change', function () {
      var want = $('siteBlock').checked;
      toggleSite('blockedList', want);
    });

    $('btnToggle').addEventListener('click', function () {
      if(!pageActive&&settings.engine==='light'&&lightSetupNeeded){openLightSetup();return;}
      var btn = $('btnToggle');
      btn.disabled = true;
      sendToTab({ type: MSG.PAGE_COMMAND, command: pageActive ? CMD.RESTORE : CMD.TRANSLATE }).then(function (resp) {
        btn.disabled = false;
        if (!resp) {
          setStatus('这个页面还没启动翻译。<br>刷新一下页面再试。', true);
          return;
        }
        setTimeout(refreshStatus, 500);
      });
    });

    $('btnOriginal').addEventListener('click', function () {
      sendToTab({ type: MSG.PAGE_COMMAND, command: CMD.TOGGLE_ORIGINAL });
    });

    $('btnOptions').addEventListener('click', function () {
      chrome.runtime.openOptionsPage();
      window.close();
    });

    $('btnShortcuts').addEventListener('click', function () {
      try {
        chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
      } catch (e) { /* ignore */ }
      window.close();
    });
  }

  function toggleSite(listName, want) {
    var list = Array.isArray(settings[listName]) ? settings[listName].slice() : [];
    var idx = list.indexOf(host);
    var otherName = listName === 'siteList' ? 'blockedList' : 'siteList';
    var other = Array.isArray(settings[otherName]) ? settings[otherName].slice() : [];

    if (want && idx < 0) {
      list.push(host);
      var oi = other.indexOf(host);
      if (oi >= 0) other.splice(oi, 1);
    } else if (!want && idx >= 0) {
      list.splice(idx, 1);
    }

    settings[listName] = list;
    settings[otherName] = other;

    save().then(function () {
      $('siteAuto').checked = UT.listMatches(host, settings.siteList);
      $('siteBlock').checked = UT.listMatches(host, settings.blockedList);
      refreshStatus();
    });
  }

  /* ================= 启动 ================= */

  chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
    tab = tabs && tabs[0];
    try {
      host = tab && tab.url ? new URL(tab.url).hostname : '';
    } catch (e) {
      host = '';
    }

    $('siteHost').textContent = host || '（无法识别当前站点）';

    chrome.storage.sync.get(SETTINGS_KEY, function (res) {
      settings = Object.assign({}, DEFAULTS, (res && res[SETTINGS_KEY]) || {});
      $('enabled').checked = !!settings.enabled;
      $('engine').value = ['light','model','local','cloud'].includes(settings.engine) ? settings.engine : 'light';
      $('displayMode').value = settings.displayMode === 'bilingual' ? 'bilingual' : 'replace';

      bind();
      refreshStatus();
      refreshLightQuick();
    });
  });
})();
