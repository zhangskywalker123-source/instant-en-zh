/*
 * service worker 侧的本地模型客户端：
 *   - 按需创建/复用 offscreen 宿主（模型管理 + WASM 推理 Worker 都在那里，避免 SW 休眠丢状态）
 *   - 统一的消息封装：request(action, payload) -> {ok:true, ...}
 */
(function (root) {
  'use strict';

  var PROTO = root.UT_MODEL_PROTOCOL;
  var OFFSCREEN_PATH = 'src/light/offscreen.html';
  var creating = null;

  async function hostExists() {
    if (!chrome.offscreen) return false;
    try {
      if (chrome.runtime.getContexts) {
        var ctx = await chrome.runtime.getContexts({
          contextTypes: ['OFFSCREEN_DOCUMENT'],
          documentUrls: [chrome.runtime.getURL(OFFSCREEN_PATH)]
        });
        return ctx.length > 0;
      }
      if (chrome.offscreen.hasDocument) return await chrome.offscreen.hasDocument();
    } catch (e) { /* 降级 */ }
    return false;
  }

  async function ensureHost() {
    if (!chrome.offscreen) throw new Error('当前浏览器不支持扩展后台页面（offscreen），无法运行本地模型');
    if (creating) return creating;
    if (await hostExists()) return;
    creating = chrome.offscreen.createDocument({
      url: OFFSCREEN_PATH,
      reasons: ['WORKERS'],
      justification: 'Host the local translation model download manager, OPFS storage and WASM inference worker without blocking web pages.'
    }).catch(async function (e) {
      if (await hostExists()) return; /* 与轻量翻译同时创建时的竞争 */
      throw e;
    }).finally(function () { creating = null; });
    await creating;
  }

  async function request(action, payload) {
    await ensureHost();
    var r;
    try {
      r = await chrome.runtime.sendMessage({ target: PROTO.TARGET, action: action, payload: payload || {} });
    } catch (e) {
      throw new Error('本地模型后台没有响应：' + ((e && e.message) || e));
    }
    if (!r || !r.ok) throw new Error((r && r.error) || '本地模型后台没有响应');
    return r;
  }

  async function translate(texts, modelId, glossary, direction, opts) {
    var payload = {
      texts: texts, model_id: modelId || '', glossary: glossary || '', direction: direction || 'en-zh'
    };
    if (opts && opts.idleSeconds != null) payload.idle_seconds = opts.idleSeconds;
    var r = await request(PROTO.ACTIONS.TRANSLATE, payload);
    var out = r.translations;
    if (!Array.isArray(out) || out.length !== texts.length || out.some(function (t) { return typeof t !== 'string' || !t.trim(); })) {
      throw new Error('本地模型没有返回完整译文');
    }
    return out;
  }

  root.UT_MODEL_CLIENT = { request: request, translate: translate, ensureHost: ensureHost, hostExists: hostExists };
})(typeof self !== 'undefined' ? self : globalThis);
