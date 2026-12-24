/*
 * 即时英译中 — 设置页逻辑
 */
(function () {
  'use strict';

  var G = typeof self !== 'undefined' ? self : globalThis;
  var UT = G.UT;
  var DEFAULTS = UT.DEFAULTS;
  var MSG = UT.MSG;
  var SETTINGS_KEY = UT.STORAGE_KEYS.SETTINGS;

  var settings = Object.assign({}, DEFAULTS);

  function $(id) { return document.getElementById(id); }

  /* ================= 表单 <-> 设置 ================= */

  function fillForm(s) {
    $('enabled').checked = !!s.enabled;
    $('autoTranslate').checked = !!s.autoTranslate;

    $(s.engine === 'cloud' ? 'engineCloud' : s.engine === 'local' ? 'engineLocal' : s.engine === 'model' ? 'engineModel' : 'engineLight').checked = true;
    $('localAutoDetect').checked = s.localAutoDetect !== false;
    $('localApiKey').value = s.localApiKey || '';
    $('lightFallback').value = s.lightFallback || 'none';
    $('lightProvider').value = ['auto','chrome','opus'].includes(s.lightProvider) ? s.lightProvider : 'auto';

    $('localBaseUrl').value = s.localBaseUrl || DEFAULTS.localBaseUrl;
    $('localModel').value = s.localModel || DEFAULTS.localModel;
    $('cloudBaseUrl').value = s.cloudBaseUrl || DEFAULTS.cloudBaseUrl;
    $('cloudModel').value = s.cloudModel || DEFAULTS.cloudModel;
    $('cloudApiKey').value = s.cloudApiKey || '';
    $('fallbackToCloud').checked = !!s.fallbackToCloud;

    ($(s.displayMode === 'bilingual' ? 'modeBilingual' : 'modeReplace')).checked = true;
    $('showOriginalOnHover').checked = !!s.showOriginalOnHover;
    $('floatBall').checked = !!s.floatBall;

    $('translateTitles').checked = !!s.translateTitles;
    $('autoSkipChinese').checked = !!s.autoSkipChinese;
    $('observeDynamic').checked = !!s.observeDynamic;

    $('batchSize').value = s.batchSize;
    $('maxTextLength').value = s.maxTextLength;

    highlightEngine();
    renderTags('siteList');
    renderTags('blockedList');
    renderReco();
  }

  function collectForm() {
    var eng = document.querySelector('input[name="engine"]:checked');
    var mode = document.querySelector('input[name="displayMode"]:checked');
    return Object.assign({}, settings, {
      enabled: $('enabled').checked,
      autoTranslate: $('autoTranslate').checked,

      engine: eng ? eng.value : 'light',
      localAutoDetect: $('localAutoDetect').checked,
      localApiKey: $('localApiKey').value.trim(),
      lightFallback: $('lightFallback').value,
      lightProvider: $('lightProvider').value,
      localBaseUrl: $('localBaseUrl').value.trim() || DEFAULTS.localBaseUrl,
      localModel: $('localModel').value.trim() || DEFAULTS.localModel,
      cloudBaseUrl: $('cloudBaseUrl').value.trim() || DEFAULTS.cloudBaseUrl,
      cloudModel: $('cloudModel').value.trim() || DEFAULTS.cloudModel,
      cloudApiKey: $('cloudApiKey').value.trim(),
      fallbackToCloud: $('fallbackToCloud').checked,

      displayMode: mode ? mode.value : 'replace',
      showOriginalOnHover: $('showOriginalOnHover').checked,
      floatBall: $('floatBall').checked,

      translateTitles: $('translateTitles').checked,
      autoSkipChinese: $('autoSkipChinese').checked,
      observeDynamic: $('observeDynamic').checked,

      batchSize: clamp(parseInt($('batchSize').value, 10), 1, 20, DEFAULTS.batchSize),
      maxTextLength: clamp(parseInt($('maxTextLength').value, 10), 500, 20000, DEFAULTS.maxTextLength)
    });
  }

  function clamp(v, min, max, fallback) {
    if (!v || isNaN(v)) return fallback;
    return Math.min(max, Math.max(min, v));
  }

  function highlightEngine() {
    var isLocal = $('engineLocal').checked;
    $('localCard').hidden = !isLocal;
    $('cloudCard').hidden = !$('engineCloud').checked;
    $('lightCard').hidden = !$('engineLight').checked;
    $('backupRow').hidden = $('engineLight').checked;
  }

  /* ================= 保存 ================= */

  function save(showFeedback) {
    settings = collectForm();
    return new Promise(function (resolve) {
      chrome.storage.sync.set({ [SETTINGS_KEY]: settings }, function () {
        if (chrome.runtime.lastError) {
          if (showFeedback) setStatus('保存失败：' + chrome.runtime.lastError.message, true);
          resolve(false);
          return;
        }
        if (showFeedback) setStatus('已保存。已打开的页面会自动生效。', false);
        resolve(true);
      });
    });
  }

  function setStatus(text, isBad) {
    var el = $('saveStatus');
    el.textContent = text;
    el.classList.toggle('bad', !!isBad);
    if (!isBad) setTimeout(function () { el.textContent = ''; }, 3800);
  }

  /* ================= 站点名单 ================= */

  function addSite(listName, value) {
    var v = String(value || '').trim().toLowerCase();
    if (!v) return;
    v = v.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!v) return;
    if (!/^[a-z0-9*][a-z0-9.*-]*$/.test(v)) {
      setStatus('域名格式看起来不对：' + v, true);
      return;
    }

    var list = Array.isArray(settings[listName]) ? settings[listName].slice() : [];
    if (list.indexOf(v) >= 0) return;

    list.push(v);

    /* 白名单与黑名单互斥 */
    var otherName = listName === 'siteList' ? 'blockedList' : 'siteList';
    var other = Array.isArray(settings[otherName]) ? settings[otherName].slice() : [];
    var oi = other.indexOf(v);
    if (oi >= 0) other.splice(oi, 1);

    settings[listName] = list;
    settings[otherName] = other;
    save(false).then(function () {
      renderTags('siteList');
      renderTags('blockedList');
      renderReco();
    });
  }

  function removeSite(listName, value) {
    var list = (Array.isArray(settings[listName]) ? settings[listName] : []).filter(function (x) {
      return x !== value;
    });
    settings[listName] = list;
    save(false).then(function () {
      renderTags('siteList');
      renderTags('blockedList');
      renderReco();
    });
  }

  function renderTags(listName) {
    var box = $(listName === 'siteList' ? 'siteTags' : 'blockTags');
    var list = Array.isArray(settings[listName]) ? settings[listName] : [];
    box.textContent = '';

    if (!list.length) {
      var e = document.createElement('div');
      e.className = 'empty';
      e.textContent = listName === 'siteList' ? '还没有添加任何站点。' : '还没有添加任何站点。';
      box.appendChild(e);
      return;
    }

    list.forEach(function (host) {
      var item = document.createElement('span');
      item.className = 'tag-item';
      item.appendChild(document.createTextNode(host));

      var x = document.createElement('button');
      x.className = 'x';
      x.type = 'button';
      x.textContent = '\u00D7';
      x.title = '移除';
      x.addEventListener('click', function () { removeSite(listName, host); });

      item.appendChild(x);
      box.appendChild(item);
    });
  }

  function renderReco() {
    var box = $('recoList');
    box.textContent = '';
    var list = Array.isArray(settings.siteList) ? settings.siteList : [];

    UT.RECOMMENDED_SITES.forEach(function (r) {
      var b = document.createElement('button');
      b.className = 'reco-item';
      b.type = 'button';
      b.textContent = r.label;
      b.title = r.host + ' — ' + r.note;
      if (list.indexOf(r.host) >= 0) {
        b.disabled = true;
        b.textContent = r.label + ' ✓';
      } else {
        b.addEventListener('click', function () { addSite('siteList', r.host); });
      }
      box.appendChild(b);
    });
  }

  /* ================= 权限 ================= */

  function originPattern(u) {
    try {
      return new URL(u).origin + '/*';
    } catch (e) {
      return null;
    }
  }

  function ensureHostPermission(u) {
    var pattern = originPattern(u);
    if (!pattern) return Promise.resolve(true);
    return new Promise(function (resolve) {
      if (!chrome.permissions || !chrome.permissions.request) { resolve(true); return; }
      chrome.permissions.contains({ origins: [pattern] }, function (has) {
        if (has) { resolve(true); return; }
        chrome.permissions.request({ origins: [pattern] }, function (granted) {
          resolve(!!granted);
        });
      });
    });
  }

  /* ================= 连接测试 ================= */

  function test(target) {
    var resultEl = target === 'cloud' ? $('cloudResult') : $('localResult');
    var btn = target === 'cloud' ? $('btnTestCloud') : $('btnTestLocal');
    var old = btn.textContent;

    btn.disabled = true;
    btn.textContent = '测试中…';
    resultEl.className = 'result';
    resultEl.textContent = '';

    var url = target === 'cloud' ? $('cloudBaseUrl').value.trim() : $('localBaseUrl').value.trim();

    ensureHostPermission(url).then(function (ok) {
      if (!ok) throw new Error('浏览器未授权访问该地址，请求被拦截');
      return save(false);
    }).then(function (saved) {
      if (!saved) throw new Error('设置保存失败');
      return new Promise(function (resolve) {
        chrome.runtime.sendMessage({ type: MSG.TEST_CONNECTION, target: target }, function (resp) {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
            return;
          }
          resolve(resp || { ok: false, error: '没有响应' });
        });
      });
    }).then(function (resp) {
      if (resp.ok) {
        resultEl.className = 'result ok';
        resultEl.textContent = '连接成功！试译结果：' + (resp.sample || '(空)');
      } else {
        resultEl.className = 'result bad';
        resultEl.textContent = '失败：' + (resp.error || '未知错误');
      }
    }).catch(function (err) {
      resultEl.className = 'result bad';
      resultEl.textContent = '失败：' + (err && err.message ? err.message : '未知错误');
    }).then(function () {
      btn.disabled = false;
      btn.textContent = old;
    });
  }

  /* ================= 本机模型 ================= */

  function refreshModels() {
    var btn = $('btnRefreshModels');
    var old = btn.textContent;
    var base = $('localBaseUrl').value.trim() || DEFAULTS.localBaseUrl;

    btn.disabled = true;
    btn.textContent = '读取中…';

    ensureHostPermission(base).then(function () {
      return new Promise(function (resolve) {
        chrome.runtime.sendMessage({ type: MSG.LIST_LOCAL_MODELS, baseUrl: base, localApiKey: $('localApiKey').value.trim() }, function (resp) {
          if (chrome.runtime.lastError) { resolve({ ok: false, error: chrome.runtime.lastError.message }); return; }
          resolve(resp || { ok: false, error: '没有响应' });
        });
      });
    }).then(function (resp) {
      if (!resp.ok) {
        $('localResult').className = 'result bad';
        $('localResult').textContent = '读取模型失败：' + (resp.error || '未知错误');
        return;
      }
      var list = $('modelList');
      list.textContent = '';
      resp.models.forEach(function (m) {
        var o = document.createElement('option');
        o.value = m.name;
        list.appendChild(o);
      });
      $('localResult').className = 'result ok';
      $('localResult').textContent = resp.models.length
        ? '本机共 ' + resp.models.length + ' 个模型，点输入框就能选。'
        : '服务没有报告可用模型，请在对应推理软件中加载模型。';
    }).catch(function (err) {
      $('localResult').className = 'result bad';
      $('localResult').textContent = '读取模型失败：' + (err && err.message ? err.message : '未知错误');
    }).then(function () {
      btn.disabled = false;
      btn.textContent = old;
    });
  }

  /* ================= 缓存 ================= */

  function refreshCacheInfo() {
    chrome.runtime.sendMessage({ type: MSG.CACHE_STATS }, function (resp) {
      if (chrome.runtime.lastError || !resp || !resp.ok) {
        $('cacheInfo').textContent = '读取失败';
        return;
      }
      $('cacheInfo').textContent = resp.count
        ? '已缓存 ' + resp.count + ' 条译文，相同句子不会重复翻译。'
        : '还没有缓存。翻译过的内容会自动存下来。';
    });
  }

  function clearCache() {
    var btn = $('btnClearCache');
    var old = btn.textContent;
    btn.disabled = true;
    btn.textContent = '清理中…';
    chrome.runtime.sendMessage({ type: MSG.CLEAR_CACHE }, function () {
      btn.disabled = false;
      btn.textContent = old;
      refreshCacheInfo();
    });
  }


  var discovered=[];
  function runtimeMessage(msg){
    return new Promise((resolve,reject)=>{
      chrome.runtime.sendMessage(msg,r=>{
        if(chrome.runtime.lastError)return reject(Error(chrome.runtime.lastError.message));
        if(!r?.ok)return reject(Error(r?.error||'没有响应'));
        resolve(r);
      });
    });
  }
  async function discoverServices(){
    const button=$('btnDiscover'),select=$('discoveredServices'),result=$('localResult');
    button.disabled=true;button.textContent='检测中…';
    try{
      const r=await runtimeMessage({type:MSG.DISCOVER_LOCAL,baseUrl:$('localBaseUrl').value.trim(),localApiKey:$('localApiKey').value.trim()});
      discovered=r.services;select.replaceChildren(new Option('请选择检测到的服务',''));
      discovered.forEach((service,i)=>select.append(new Option(service.name+' · '+service.base+' · '+service.models.length+' 个模型',String(i))));
      result.className='result '+(discovered.length?'ok':'bad');
      result.textContent=discovered.length?'发现 '+discovered.length+' 个服务，请选择。':'未检测到服务；启动推理软件或填写自定义地址。';
    }catch(e){result.className='result bad';result.textContent=e.message;}
    finally{button.disabled=false;button.textContent='自动检测服务';}
  }
  function chooseService(){
    if($('discoveredServices').value==='')return;
    const service=discovered[Number($('discoveredServices').value)];if(!service)return;
    if($('localBaseUrl').value.replace(/\/+$/,'')!==service.base)$('localApiKey').value='';
    $('localBaseUrl').value=service.base;
    const list=$('modelList');list.replaceChildren();
    service.models.forEach(m=>list.append(new Option(m.name,m.name)));
    const selected=service.models.find(m=>m.name===$('localModel').value)||service.models.find(m=>m.loaded)||service.models[0];
    $('localModel').value=selected?.name||'';
    $('localResult').className='result ok';
    $('localResult').textContent=service.protocol+' · '+(selected?.name||'请加载模型');
    save(false);
  }
  let availableLightProvider='chrome',lightBusy=false,statusToken=0;
  function lightState(state,label,message){
    $('lightState').dataset.state=state;$('lightState').textContent=label;
    $('lightResult').className='result'+(state==='ready'?' ok':state==='error'?' bad':'');
    $('lightResult').textContent=message;
  }
  function lightProgress(value){
    const bar=$('lightProgress');bar.hidden=false;
    if(Number.isFinite(value))bar.value=Math.round(Math.max(0,Math.min(1,value))*100);
    else bar.removeAttribute('value');
  }
  async function refreshLightStatus(){
    if(lightBusy)return;
    const token=++statusToken,btn=$('btnLightSetup');
    btn.disabled=true;lightState('checking','检测中','正在检查本机翻译组件…');
    try{
      const installed=await UT_LIGHT_PROVIDER.hasOpus();
      if(token!==statusToken)return;
      $('opusOption').hidden=!installed;$('opusOption').disabled=!installed;
      $('opusSourceRow').hidden=!installed;
      if(installed){
        const record=await chrome.storage.local.get('ut_opus_source_v1');
        if(token!==statusToken)return;
        $('opusSource').value=['mirror','official','offline'].includes(record.ut_opus_source_v1)?record.ut_opus_source_v1:'mirror';
      }
      const unavailableSelection=$('lightProvider').value==='opus'&&!installed;
      if(unavailableSelection)$('lightProvider').value='auto';
      availableLightProvider=UT_LIGHT_PROVIDER.choose($('lightProvider').value,installed);
      $('lightBackend').textContent='当前模型：'+UT_LIGHT_PROVIDER.label(availableLightProvider);
      $('lightComponentNote').textContent=installed?'检测到 OPUS-MT 运行库；实际下载及推理需试译验证。':'此安装包未包含 OPUS-MT 运行库，自动使用 Chrome 本地语言包。';
      let actual='available';
      if(availableLightProvider==='chrome')actual=await UT_LIGHT_RUNTIME.chromeStatus();
      const r=await runtimeMessage({type:MSG.LIGHT_STATUS,provider:availableLightProvider});
      if(token!==statusToken||lightBusy)return;
      if(actual==='unavailable'){
        lightState('error','暂不可用','当前浏览器不支持本地翻译，请更新 Chrome，或选择通用本地大模型。');
        btn.textContent='重新检测';return;
      }
      if(r.active){
        lightState('ready','已启动','后台模型已启动，可直接翻译网页。');
        btn.textContent='重新检测并启动';
      }else if(r.ready){
        lightState('checking','曾通过试译','历史试译成功，但当前会话未运行；点击重新验证。');
        btn.textContent='重新检测并启动';
      }else{
        lightState('checking','待启用',unavailableSelection?'已自动替换不可用的 OPUS-MT 选项。点击一次即可配置并启动 Chrome 本地语言包。':'点击一次即可自动完成配置，首次下载可能需要几分钟。');
        btn.textContent='一键启用轻量翻译';
      }
    }catch(e){if(token===statusToken)lightState('error','检查失败','点击重试：'+e.message);}
    finally{if(token===statusToken&&!lightBusy)btn.disabled=false;}
  }
  async function setupLight(){
    if(lightBusy)return;
    lightBusy=true;++statusToken;
    const btn=$('btnLightSetup'),provider=availableLightProvider;
    btn.disabled=true;btn.textContent='正在自动配置…';
    $('lightProvider').disabled=true;$('btnLightRelease').disabled=true;$('opusSource').disabled=true;
    lightProgress();lightState('checking','初始化中','正在检查并初始化 '+UT_LIGHT_PROVIDER.label(provider)+'…');
    try{
      // Chrome may require the same user gesture to begin downloading its language pack.
      if(provider==='opus'){
        await chrome.storage.local.set({ut_opus_source_v1:$('opusSource').value||'mirror'});
        const released=await runtimeMessage({type:MSG.LIGHT_RELEASE});
        if(released.busy)throw Error('后台正在翻译，请稍后重试');
      }
      const pending=UT_LIGHT_RUNTIME.translate(['Hello, welcome to this page.'],provider,'',(n,file)=>{
        lightProgress(n);lightState('checking','下载中',(file?file+' · ':'语言包 · ')+Math.round(Math.max(0,Math.min(1,n))*100)+'%');
      });
      const r=await pending;
      if(!/[\u3400-\u9fff]/.test(r[0]||''))throw Error('试译没有返回中文，请重试。');
      await UT_LIGHT_RUNTIME.release();
      lightProgress();lightState('checking','启动中','模型已准备，正在启动后台翻译并检查实际运行…');
      const ready=await runtimeMessage({type:MSG.LIGHT_PREPARE,provider});
      if(!ready.ready||!ready.active)throw Error('后台未完成启动，请重试。');
      $('engineLight').checked=true;$('enabled').checked=true;highlightEngine();
      // Remove the stale explicit OPUS selection if the runtime is absent.
      if($('lightProvider').value==='opus'&&provider==='chrome')$('lightProvider').value='auto';
      if(!await save(false))throw Error('模型已启动，但设置保存失败，请重试。');
      lightState('ready','已启动','已自动启用，无需其他配置。试译：'+ready.sample);
      btn.textContent='重新检测并启动';
    }catch(e){
      lightState('error','启用失败',e.message+'；可点击重试。');
      btn.textContent='重试一键启用';
    }finally{
      await UT_LIGHT_RUNTIME.release();$('lightProgress').hidden=true;
      $('lightProvider').disabled=false;$('btnLightRelease').disabled=false;$('opusSource').disabled=false;btn.disabled=false;lightBusy=false;
    }
  }
  async function releaseLight(){
    try{
      await UT_LIGHT_RUNTIME.release();
      const r=await runtimeMessage({type:MSG.LIGHT_RELEASE});
      if(r.busy){lightState('checking','翻译中','当前有翻译任务，请完成后再释放。');return;}
      const status=await runtimeMessage({type:MSG.LIGHT_STATUS,provider:availableLightProvider});
      lightState(status.ready?'ready':'checking',status.ready?'已配置':'待启用',status.ready?'已释放模型内存，下次翻译时自动启动。':'已释放会话。点击一键启用开始配置。');
    }catch(e){lightState('error','操作失败',e.message);}
  }

  /* ================= 绑定 ================= */

  function bind() {
    $('btnDiscover').addEventListener('click',discoverServices);
    $('discoveredServices').addEventListener('change',chooseService);
    $('btnLightSetup').addEventListener('click',setupLight);
    $('btnLightRelease').addEventListener('click',releaseLight);
    $('lightProvider').addEventListener('change',refreshLightStatus);
    $('btnSave').addEventListener('click', function () { save(true); });
    $('btnTestLocal').addEventListener('click', function () { test('local'); });
    $('btnTestCloud').addEventListener('click', function () { test('cloud'); });
    $('btnRefreshModels').addEventListener('click', refreshModels);
    $('btnClearCache').addEventListener('click', clearCache);

    $('btnAddSite').addEventListener('click', function () {
      addSite('siteList', $('siteInput').value);
      $('siteInput').value = '';
    });
    $('siteInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        addSite('siteList', $('siteInput').value);
        $('siteInput').value = '';
      }
    });

    $('btnAddBlock').addEventListener('click', function () {
      addSite('blockedList', $('blockInput').value);
      $('blockInput').value = '';
    });
    $('blockInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        addSite('blockedList', $('blockInput').value);
        $('blockInput').value = '';
      }
    });

    document.querySelectorAll('input[name="engine"]').forEach(function (el) {
      el.addEventListener('change', function(){highlightEngine();if($('engineLight').checked)refreshLightStatus();});
    });

    $('lnkShortcuts').addEventListener('click', function (e) {
      e.preventDefault();
      try { chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }); } catch (err) { /* ignore */ }
    });

    /* 改动即暂存，避免忘记点保存 */
    document.querySelectorAll('input, select').forEach(function (el) {
      if(el.id!=='discoveredServices')el.addEventListener('change', function () { save(false); });
    });
  }

  /* ================= 启动 ================= */

  /* 模型市场等其它入口直接改 settings 时，同步到当前表单 */
  try {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'sync' || !changes[SETTINGS_KEY]) return;
      settings = Object.assign({}, DEFAULTS, changes[SETTINGS_KEY].newValue || {});
      fillForm(settings);
    });
  } catch (e) { /* ignore */ }

  chrome.storage.sync.get(SETTINGS_KEY, function (res) {
    settings = Object.assign({}, DEFAULTS, (res && res[SETTINGS_KEY]) || {});
    fillForm(settings);
    bind();
    refreshCacheInfo();
    if(settings.engine==='local' && settings.localAutoDetect) discoverServices();
    refreshLightStatus();
  });
})();
