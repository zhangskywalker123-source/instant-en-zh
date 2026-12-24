/*
 * 即时英译中 — 启发式分块引擎
 *
 * 通用网页没有稳定的 CSS 选择器可用，所以这里靠「计算样式 + 结构」自动识别正文块：
 *   1. 递归下降，遇到「内部还有块级子元素」的容器就继续往下钻
 *   2. 遇到「只含行内子元素」的元素 —— 它就是一个翻译单元，整体翻译
 *   3. 容器自己还挂着直接文本时（<div>标题<p>正文</p></div>），把那部分文本单独成一个单元
 *
 * 这样做的好处：整句送给 AI，链接、加粗、斜体等内联格式都能靠占位符保留下来，
 * 而不是把 DOM 切成一堆碎片分别翻译（那正是浏览器自带翻译难读的原因）。
 */
(function (root) {
  'use strict';

  var CFG = root.UT;
  if (!CFG) return;

  var SKIP_TAGS = CFG.SKIP_TAGS;
  var INLINE_TAGS = CFG.INLINE_TAGS;
  var BLOCK_DISPLAYS = CFG.BLOCK_DISPLAYS;
  var SKIP_SELECTORS = CFG.SKIP_SELECTORS;

  /* 一次扫描内缓存计算样式，避免对同一元素反复求值 */
  var displayCache = new WeakMap();
  var visibilityCache = new WeakMap();

  /* ================= 样式探测 ================= */

  function displayOf(el) {
    var d = displayCache.get(el);
    if (d !== undefined) return d;
    d = '';
    try {
      var cs = window.getComputedStyle(el);
      d = cs ? (cs.display || '') : '';
    } catch (e) {
      d = '';
    }
    displayCache.set(el, d);
    return d;
  }

  function isBlockish(el) {
    var tag = el.tagName;
    /* 标签自身的语义最可靠，优先于计算样式 —— 避免取不到样式时判断漂移 */
    if (CFG.BLOCK_TAGS[tag]) return true;
    if (INLINE_TAGS[tag]) return false;

    var d = displayOf(el);
    if (!d) return false;
    return BLOCK_DISPLAYS[d] === 1;
  }

  function isVisible(el) {
    var cached = visibilityCache.get(el);
    if (cached !== undefined) return cached;

    var result = true;
    try {
      if (typeof el.checkVisibility === 'function') {
        result = el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
      } else {
        if (displayOf(el) === 'none') {
          result = false;
        } else {
          var node = el;
          while (node && node.nodeType === 1) {
            if (displayOf(node) === 'none') { result = false; break; }
            node = node.parentElement;
          }
        }
      }
    } catch (e) {
      result = true;
    }

    visibilityCache.set(el, result);
    return result;
  }

  /* ================= 噪音判定 ================= */

  function isSkippedElement(el) {
    var tag = el.tagName;
    if (SKIP_TAGS[tag]) return true;
    if (el.hasAttribute('data-ut-ignore')) return true;
    try {
      if (el.getAttribute('aria-hidden') === 'true') return true;
      if (el.isContentEditable) return true;
      var cls = el.className;
      if (typeof cls === 'string' && cls) {
        if (/\but-(trans|orig|float|tip|toast)\b/.test(cls)) return true;
        if (/\b(CodeMirror|cm-editor|monaco-editor|ace_editor|blob-code|highlight)\b/.test(cls)) return true;
      }
    } catch (e) { /* ignore */ }
    return false;
  }

  /* 源语言：'en' 英译中（找拉丁字母），'zh' 中译英（找汉字） */
  var SOURCE_LANG = 'en';
  function setSourceLang(lang) {
    SOURCE_LANG = lang === 'zh' ? 'zh' : 'en';
  }

  function hasLetters(s) {
    return SOURCE_LANG === 'zh'
      ? /[\u4e00-\u9fff\u3400-\u4dbf]/.test(s)
      : /[A-Za-z]/.test(s);
  }

  function isMostlyChinese(s) {
    var cn = (s.match(/[\u4e00-\u9fff\u3400-\u4dbf\u3000-\u303f\uff01-\uff60]/g) || []).length;
    if (!cn) return false;
    var en = (s.match(/[A-Za-z]/g) || []).length;
    if (!en) return true;
    return cn / (cn + en) > 0.5;
  }

  /* 明显不该翻译的短内容：URL、邮箱、路径、hash、变量名、纯数字符号 */
  function isNoise(s) {
    var t = s.trim();
    if (!t) return true;
    if (!hasLetters(t)) return true;

    var words = t.split(/\s+/);
    if (words.length === 1) {
      var w = words[0];
      if (/^(https?:\/\/|www\.|mailto:|ftp:\/\/)/i.test(w)) return true;
      if (/^[\w.+-]+@[\w-]+\.[A-Za-z]{2,}$/.test(w)) return true;
      if (/^[0-9a-f]{7,64}$/i.test(w)) return true;
      if (/^v?\d+(\.\d+)*([-+][\w.]+)?$/.test(w)) return true;
      if (w.indexOf('/') >= 0 || w.indexOf('\\') >= 0) return true;
      if (/^[A-Za-z0-9_$.-]+$/.test(w) && /[_$]|\.[A-Za-z]|[a-z][A-Z]/.test(w)) return true;
    }
    if (SOURCE_LANG === 'zh') {
      if (!/[\u4e00-\u9fff]/.test(t)) return true;
      return false;
    }
    if (!/[A-Za-z]{2,}/.test(t)) return true;
    return false;
  }

  /* ================= 文本节点采集 ================= */

  function collectTextNodes(el) {
    var res = [];
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        var p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (SKIP_TAGS[p.tagName]) return NodeFilter.FILTER_REJECT;
        if (!hasLetters(node.nodeValue || '')) return NodeFilter.FILTER_REJECT;
        if (p.closest && p.closest(SKIP_SELECTORS)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var n;
    while ((n = walker.nextNode())) res.push(n);
    return res;
  }

  function directTextNodes(el) {
    var res = [];
    for (var i = 0; i < el.childNodes.length; i++) {
      var n = el.childNodes[i];
      if (n.nodeType === 3 && hasLetters(n.nodeValue || '')) res.push(n);
    }
    return res;
  }

  /*
   * 判断「一排同类型的行内元素」是否应该拆开。
   *
   * 场景：<nav><a>Code</a><a>Issues</a></nav>
   *   —— 每个链接是一个独立的界面项，必须拆开，否则本地方言词典（按整段匹配）
   *      完全失效，整排导航被迫走 AI，又慢又不准。
   *
   * 反例：<p>See <a>docs</a> and <a>FAQ</a> for more</p>
   *   —— 行内元素是嵌在句子里的，拆开会把句子切碎，必须保持整句。
   *
   * 区分依据：容器自己是否挂着直接文本。挂着就直接说明是句子，不拆。
   */
  function hasRepeatedInlineChildren(el) {
    var kids = el.children;
    if (kids.length < 2) return false;

    for (var d = 0; d < el.childNodes.length; d++) {
      var n = el.childNodes[d];
      if (n.nodeType === 3 && /\S/.test(n.nodeValue || '')) return false;
    }

    var count = {};
    for (var i = 0; i < kids.length; i++) {
      var tag = kids[i].tagName;
      if (!INLINE_TAGS[tag]) return false;
      count[tag] = (count[tag] || 0) + 1;
    }
    for (var k in count) {
      if (Object.prototype.hasOwnProperty.call(count, k) && count[k] >= 2) return true;
    }
    return false;
  }

  /* ================= 单元构造 ================= */

  function buildUnit(el, presetNodes, limits) {
    var nodes = presetNodes || collectTextNodes(el);
    if (!nodes.length) return null;

    var kept = [];
    var total = 0;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var v = n.nodeValue;
      if (!v || !/\S/.test(v)) continue;
      if (n.__utDone) continue;
      total += v.trim().length;
      kept.push(n);
    }
    if (!kept.length) return null;
    if (total < limits.minTextLength) return null;
    /* 超长块不翻，避免上下文被截断导致译文失真 */
    if (total > limits.maxTextLength) return null;

    var joined = kept.map(function (n) { return n.nodeValue.trim(); }).join(' ');

    if (limits.autoSkipChinese && isMostlyChinese(joined)) return null;
    if (isNoise(joined)) return null;

    return { host: el, nodes: kept, text: joined, length: total };
  }

  /* ================= 主入口 ================= */

  function collect(root, limits) {
    var out = [];
    var MAX_DEPTH = 42;
    var MAX_UNITS = 4000;

    function walk(el, depth) {
      if (depth > MAX_DEPTH) return;
      if (out.length >= MAX_UNITS) return;

      var kids = el.children;
      for (var i = 0; i < kids.length; i++) {
        var c = kids[i];
        if (out.length >= MAX_UNITS) return;
        if (!c.isConnected) continue;
        if (isSkippedElement(c)) continue;
        if (!isVisible(c)) continue;

        var hasBlockChild = false;
        var cc = c.children;
        for (var j = 0; j < cc.length; j++) {
          var k = cc[j];
          if (isSkippedElement(k)) continue;
          if (isBlockish(k)) { hasBlockChild = true; break; }
        }

        if (hasBlockChild || hasRepeatedInlineChildren(c)) {
          /* 容器自己挂着的直接文本，单独成一个单元 */
          var direct = directTextNodes(c);
          if (direct.length) {
            var du = buildUnit(c, direct, limits);
            if (du) out.push(du);
          }
          walk(c, depth + 1);
        } else {
          var u = buildUnit(c, null, limits);
          if (u) out.push(u);
        }
      }
    }

    if (!root || root.nodeType !== 1) return out;
    walk(root, 0);
    return out;
  }

  /* 清空缓存（页面结构大改后调用） */
  function resetCaches() {
    displayCache = new WeakMap();
    visibilityCache = new WeakMap();
  }

  /* ================= 属性上的文案 ================= */

  /*
   * 有些英文根本不在文本节点里，而是写在属性上：
   *   placeholder —— 搜索框里的提示语，用户直接看得见
   *   value       —— input 型按钮的文案，也是直接可见的
   *   title       —— 鼠标悬停提示
   *   aria-label  —— 无文字图标按钮的说明
   *   alt         —— 图片替代文字
   *
   * 之前只遍历文本节点，这些全都漏掉了，是「界面还有英文残留」的主要原因之一。
   */
  var ATTR_NAMES = ['aria-label', 'title', 'placeholder', 'alt'];

  /*
   * 属性收集用的跳过判定，和文本遍历不一样：
   * 这里必须放行 input / textarea / img / select，
   * 因为它们的 placeholder、value、alt 正是要翻译的东西。
   */
  var ATTR_SKIP_TAGS = {
    SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, LINK: 1, META: 1,
    SVG: 1, MATH: 1, CODE: 1, PRE: 1, KBD: 1, SAMP: 1, VAR: 1,
    CANVAS: 1, IFRAME: 1, FRAME: 1, OBJECT: 1, EMBED: 1,
    VIDEO: 1, AUDIO: 1, SOURCE: 1, TRACK: 1, MAP: 1, AREA: 1, PICTURE: 1
  };

  function isAttrSkipped(el) {
    if (ATTR_SKIP_TAGS[el.tagName]) return true;
    if (el.hasAttribute && el.hasAttribute('data-ut-ignore')) return true;
    try {
      if (el.getAttribute('aria-hidden') === 'true') return true;
      var cls = el.className;
      if (typeof cls === 'string' && cls) {
        if (/\but-(trans|orig|float|tip|toast)\b/.test(cls)) return true;
        if (/\b(CodeMirror|cm-editor|monaco-editor|ace_editor)\b/.test(cls)) return true;
      }
    } catch (e) { /* ignore */ }
    try {
      if (el.closest && el.closest(SKIP_SELECTORS)) return true;
    } catch (e2) { /* ignore */ }
    return false;
  }

  function attrNoise(v) {
    var t = String(v == null ? '' : v).trim();
    if (!t) return true;
    if (!/[A-Za-z]{2,}/.test(t)) return true;
    if (/^(https?:\/\/|www\.|mailto:|ftp:\/\/)/i.test(t)) return true;
    if (t.length > 400) return true;

    /* 单个词的路径 / 邮箱 / hash / 版本号 / 变量名，一律当噪音 */
    if (!/\s/.test(t)) {
      if (/^[\w.+-]+@[\w-]+\.[A-Za-z]{2,}$/.test(t)) return true;
      if (/^[0-9a-f]{7,64}$/i.test(t)) return true;
      if (/^v?\d+(\.\d+)*([-+][\w.]+)?$/.test(t)) return true;
      if (t.indexOf('/') >= 0 || t.indexOf('\\') >= 0) return true;
      if (/^[A-Za-z0-9_$.-]+$/.test(t) && /[_$]|\.[A-Za-z]|[a-z][A-Z]/.test(t)) return true;
    }
    return false;
  }

  /* input 型按钮的文案写在 value 上 */
  function valueAttrName(el) {
    if (el.tagName !== 'INPUT') return null;
    var t = (el.getAttribute('type') || 'text').toLowerCase();
    if (t === 'submit' || t === 'button' || t === 'reset') return 'value';
    return null;
  }

  function collectAttrs(root, limits) {
    var out = [];
    if (!root || root.nodeType !== 1) return out;

    var els = [];
    if (root.matches) {
      try {
        if (root.matches('[aria-label],[title],[placeholder],[alt],input[type=submit],input[type=button],input[type=reset]')) {
          els.push(root);
        }
      } catch (e) { /* ignore */ }
    }

    var found = null;
    try {
      found = root.querySelectorAll(
        '[aria-label],[title],[placeholder],[alt],input[type=submit],input[type=button],input[type=reset]'
      );
    } catch (e) {
      found = null;
    }
    if (found) {
      for (var i = 0; i < found.length && els.length < 3000; i++) els.push(found[i]);
    }

    for (var j = 0; j < els.length; j++) {
      if (out.length >= 1200) break;
      var el = els[j];
      if (!el.isConnected) continue;
      if (isAttrSkipped(el)) continue;
      if (!isVisible(el)) continue;

      var names = ATTR_NAMES.slice();
      var vn = valueAttrName(el);
      if (vn) names.push(vn);

      for (var k = 0; k < names.length; k++) {
        var name = names[k];
        if (!el.hasAttribute(name)) continue;
        if (el.__utAttrDone && el.__utAttrDone[name]) continue;
        if (el.__utAttrQueued && el.__utAttrQueued[name]) continue;

        var v = el.getAttribute(name);
        if (attrNoise(v)) continue;
        if (limits.autoSkipChinese && isMostlyChinese(v)) continue;

        var text = String(v).trim();
        out.push({
          host: el,
          attr: name,
          text: text,
          nodes: [],
          isAttr: true,
          length: text.length
        });
      }
    }

    return out;
  }

  root.UT_SEGMENTER = {
    collect: collect,
    collectAttrs: collectAttrs,
    isBlockish: isBlockish,
    isVisible: isVisible,
    isMostlyChinese: isMostlyChinese,
    setSourceLang: setSourceLang,
    resetCaches: resetCaches
  };
})(typeof self !== 'undefined' ? self : globalThis);
