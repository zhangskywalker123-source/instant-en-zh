/*
 * 即时英译中 — 渲染层
 *
 * 两种显示方式：
 *   replace   —— 纯中文替换。原文存进节点属性，悬停可看，随时可完整还原。
 *   bilingual —— 中英对照。原文一字不动，在原文块后面追加译文。
 *
 * 两者都完整记录改动，还原时能精确回到原样，不留痕迹。
 */
(function (root) {
  'use strict';

  var CFG = root.UT;
  if (!CFG) return;

  var MARK_OPEN = '\u27E6';   /* ⟦ */
  var MARK_CLOSE = '\u27E7';  /* ⟧ */

  var mode = 'replace';
  var showOriginal = true;
  var hideTranslation = false;

  /* 改动记录 */
  var nodeRecords = [];      /* {node, original, translated} */
  var attrRecords = [];      /* {el, name, original, translated} */
  var insertedNodes = [];    /* 双语模式插入的节点 */
  var hostInserted = new WeakMap();
  var dirtyEls = new Set();

  var tipEl = null;
  var hoverTimer = null;

  function markRegex() {
    return new RegExp(MARK_OPEN + '\\s*\\d+\\s*' + MARK_CLOSE, 'g');
  }

  function stripMarks(s) {
    return String(s == null ? '' : s).replace(markRegex(), '').trim();
  }

  /* ================= 占位符解析 ================= */

  function parseMarked(translated, expected) {
    var re = markRegex();
    var pos = [];
    var m;
    while ((m = re.exec(translated)) !== null) {
      pos.push({ head: m.index, tail: m.index + m[0].length, idx: parseInt(m[0].replace(/\D/g, ''), 10) });
    }
    if (pos.length !== expected) return null;

    var out = new Array(expected);
    for (var i = 0; i < pos.length; i++) {
      var end = (i + 1 < pos.length) ? pos[i + 1].head : translated.length;
      if (pos[i].idx < 0 || pos[i].idx >= expected) return null;
      out[pos[i].idx] = translated.slice(pos[i].tail, end).trim();
    }
    for (var j = 0; j < expected; j++) {
      if (out[j] === undefined) return null;
    }
    return out;
  }

  /* ================= 原文属性（供悬停查看） ================= */

  function markOriginals() {
    dirtyEls.forEach(function (el) {
      if (!el.isConnected) return;
      var parts = [];
      var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
      var n;
      while ((n = walker.nextNode())) {
        if (n.__utOriginal) parts.push(n.__utOriginal);
      }
      if (parts.length) {
        try { el.setAttribute('data-ut-orig', parts.join('\n')); } catch (e) { /* ignore */ }
      }
    });
    dirtyEls.clear();
  }

  /* ================= 纯替换 ================= */

  function setNodeText(node, value, original) {
    if (!node || !node.isConnected) return;
    if (node.nodeValue === value) { node.__utDone = true; return; }
    node.__utOriginal = original;
    node.__utDone = true;
    node.nodeValue = value;
    nodeRecords.push({ node: node, original: original, translated: value });
    if (node.parentElement) dirtyEls.add(node.parentElement);
  }

  function commitReplacement(unit, translated) {
    var nodes = unit.nodes.filter(function (n) { return n.isConnected; });
    if (!nodes.length || !translated) return 0;

    var value = String(translated).trim();
    if (!value) return 0;

    if (nodes.length === 1) {
      setNodeText(nodes[0], stripMarks(value), nodes[0].nodeValue);
      return 1;
    }

    var parsed = parseMarked(value, nodes.length);
    if (parsed) {
      for (var i = 0; i < nodes.length; i++) {
        setNodeText(nodes[i], parsed[i], nodes[i].nodeValue);
      }
      return nodes.length;
    }

    /* 占位符被模型破坏：整段译文放第一个节点，其余清空，绝不破坏页面结构 */
    var clean = stripMarks(value);
    for (var k = 0; k < nodes.length; k++) {
      setNodeText(nodes[k], k === 0 ? clean : '', nodes[k].nodeValue);
    }
    return nodes.length;
  }

  /* ================= 中英对照 ================= */

  function commitBilingual(unit, translated) {
    var host = unit.host;
    if (!host || !host.isConnected) return 0;

    var value = stripMarks(translated);
    if (!value) return 0;

    var block = root.UT_SEGMENTER ? root.UT_SEGMENTER.isBlockish(host) : true;
    var tag = block ? 'DIV' : 'SPAN';

    var container = hostInserted.get(host);
    if (!container || !container.isConnected) {
      container = document.createElement(tag);
      container.className = 'ut-trans' + (block ? '' : ' ut-trans-inline');
      container.setAttribute('data-ut-ignore', '1');
      container.setAttribute('lang', 'zh-CN');
      try {
        if (host.parentNode) {
          host.parentNode.insertBefore(container, host.nextSibling);
        } else {
          host.appendChild(container);
        }
      } catch (e) {
        return 0;
      }
      hostInserted.set(host, container);
      insertedNodes.push(container);
    }

    var line = document.createElement('div');
    line.className = 'ut-trans-line';
    line.textContent = value;
    container.appendChild(line);

    unit.nodes.forEach(function (n) { n.__utDone = true; });
    return 1;
  }

  /* ================= 属性文案 ================= */

  /*
   * placeholder / title / aria-label / 按钮 value 这些不在文本节点上，
   * 但同样是用户看得见的英文（搜索框提示语就是 placeholder）。
   */
  function clearAttrFlags(el, name) {
    if (el.__utAttrQueued) {
      try { delete el.__utAttrQueued[name]; } catch (e) { /* ignore */ }
    }
  }

  function commitAttribute(unit, translated) {
    var el = unit.host;
    var name = unit.attr;
    if (!el || !el.isConnected || !name) return 0;

    var value = stripMarks(String(translated == null ? '' : translated)).trim();
    clearAttrFlags(el, name);
    if (!value) return 0;

    var original = el.getAttribute(name);
    if (original === null) return 0;
    if (original === value) return 0;

    try {
      el.setAttribute(name, value);
    } catch (e) {
      return 0;
    }

    el.__utAttrDone = el.__utAttrDone || {};
    el.__utAttrDone[name] = true;

    attrRecords.push({ el: el, name: name, original: original, translated: value });

    /* 悬停也能看英文原句；已有文本原文时不覆盖 */
    if (!el.hasAttribute('data-ut-orig') && !el.hasAttribute('data-ut-aorig')) {
      try { el.setAttribute('data-ut-aorig', original); } catch (e2) { /* ignore */ }
    }
    return 1;
  }

  function markSkipped(unit) {
    if (!unit) return;
    if (unit.isAttr) {
      var el = unit.host;
      var name = unit.attr;
      if (el) {
        clearAttrFlags(el, name);
        el.__utAttrDone = el.__utAttrDone || {};
        el.__utAttrDone[name] = true;
      }
      return;
    }
    if (unit.nodes) {
      unit.nodes.forEach(function (n) { n.__utDone = true; });
    }
  }

  /* ================= 统一入口 ================= */

  function commit(unit, translated) {
    if (!unit) return 0;
    if (unit.isAttr) return commitAttribute(unit, translated);
    if (!unit.nodes) return 0;
    if (mode === 'bilingual') return commitBilingual(unit, translated);
    return commitReplacement(unit, translated);
  }

  /* ================= 显示 / 隐藏译文 ================= */

  function setHideTranslation(hide) {
    hideTranslation = !!hide;
    var i;

    if (hide) {
      for (i = 0; i < nodeRecords.length; i++) {
        var r = nodeRecords[i];
        if (r.node && r.node.isConnected) r.node.nodeValue = r.original;
      }
      for (i = 0; i < attrRecords.length; i++) {
        var a = attrRecords[i];
        if (a.el && a.el.isConnected) {
          try { a.el.setAttribute(a.name, a.original); } catch (e) { /* ignore */ }
        }
      }
    } else {
      for (i = 0; i < nodeRecords.length; i++) {
        var r2 = nodeRecords[i];
        if (r2.node && r2.node.isConnected) r2.node.nodeValue = r2.translated;
      }
      for (i = 0; i < attrRecords.length; i++) {
        var a2 = attrRecords[i];
        if (a2.el && a2.el.isConnected) {
          try { a2.el.setAttribute(a2.name, a2.translated); } catch (e2) { /* ignore */ }
        }
      }
    }

    if (tipEl) tipEl.classList.remove('ut-on');
  }

  function isTranslationHidden() {
    return hideTranslation;
  }

  /* ================= 悬停查看原文 ================= */

  function ensureTip() {
    if (tipEl && tipEl.isConnected) return tipEl;
    tipEl = document.createElement('div');
    tipEl.className = 'ut-tip';
    tipEl.setAttribute('data-ut-ignore', '1');
    document.documentElement.appendChild(tipEl);
    return tipEl;
  }

  function showTip(el, text) {
    var tip = ensureTip();
    tip.textContent = '';
    var label = document.createElement('span');
    label.className = 'ut-tip-label';
    label.textContent = '英文原句';
    tip.appendChild(label);
    tip.appendChild(document.createTextNode(text));
    tip.classList.add('ut-on');

    var r = el.getBoundingClientRect();
    var tw = tip.offsetWidth;
    var th = tip.offsetHeight;
    var x = Math.min(Math.max(8, r.left), Math.max(8, window.innerWidth - tw - 8));
    var y = r.bottom + 8;
    if (y + th > window.innerHeight - 8) y = Math.max(8, r.top - th - 8);
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }

  function hideTip() {
    if (tipEl) tipEl.classList.remove('ut-on');
  }

  var hoverBound = false;
  function bindHover() {
    if (hoverBound) return;
    hoverBound = true;

    document.addEventListener('mouseover', function (e) {
      if (!showOriginal || hideTranslation) { hideTip(); return; }
      var t = e.target;
      if (!t || t.nodeType !== 1) return;
      var el = null;
      try { el = t.closest ? t.closest('[data-ut-orig],[data-ut-aorig]') : null; } catch (err) { el = null; }
      if (!el) { hideTip(); return; }
      var orig = el.getAttribute('data-ut-orig') || el.getAttribute('data-ut-aorig');
      if (!orig) { hideTip(); return; }
      if (hoverTimer) clearTimeout(hoverTimer);
      hoverTimer = setTimeout(function () { showTip(el, orig); }, 180);
    }, true);

    document.addEventListener('mouseout', function (e) {
      var t = e.target;
      if (!t || t.nodeType !== 1) return;
      var el = null;
      try { el = t.closest ? t.closest('[data-ut-orig],[data-ut-aorig]') : null; } catch (err) { el = null; }
      if (!el) return;
      if (hoverTimer) clearTimeout(hoverTimer);
      hideTip();
    }, true);

    window.addEventListener('scroll', hideTip, true);
    window.addEventListener('resize', hideTip, true);
  }

  /* ================= 还原 ================= */

  function restore() {
    var i, r;

    for (i = nodeRecords.length; i-- > 0;) {
      r = nodeRecords[i];
      if (r.node && r.node.isConnected) {
        r.node.nodeValue = r.original;
        r.node.__utDone = false;
        r.node.__utOriginal = null;
      }
    }
    nodeRecords = [];

    for (i = attrRecords.length; i-- > 0;) {
      var a = attrRecords[i];
      if (a.el) {
        try { a.el.setAttribute(a.name, a.original); } catch (e) { /* ignore */ }
        if (a.el.__utAttrDone) {
          try { delete a.el.__utAttrDone[a.name]; } catch (e2) { /* ignore */ }
        }
      }
    }
    attrRecords = [];

    for (var j = 0; j < insertedNodes.length; j++) {
      var n = insertedNodes[j];
      if (n && n.parentNode) {
        try { n.parentNode.removeChild(n); } catch (e3) { /* ignore */ }
      }
    }
    insertedNodes = [];
    hostInserted = new WeakMap();
    dirtyEls.clear();
    // Clear queue/done flags from canceled, skipped and bilingual units as well.
    if(document.body){
      const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      let n=document.body;
      do { if(n.nodeType===1){delete n.__utQueued;delete n.__utAttrQueued;delete n.__utAttrDone;}
           else {delete n.__utDone;delete n.__utOriginal;} } while((n=walker.nextNode()));
    }

    document.querySelectorAll('[data-ut-orig]').forEach(function (el) {
      el.removeAttribute('data-ut-orig');
    });
    document.querySelectorAll('[data-ut-aorig]').forEach(function (el) {
      el.removeAttribute('data-ut-aorig');
    });

    hideTranslation = false;
    hideTip();
  }

  /* ================= 配置 ================= */

  function configure(opts) {
    if (opts.displayMode) mode = opts.displayMode === 'bilingual' ? 'bilingual' : 'replace';
    if (typeof opts.showOriginalOnHover === 'boolean') showOriginal = opts.showOriginalOnHover;
  }

  function stats() {
    return {
      replaced: nodeRecords.length,
      attributes: attrRecords.length,
      inserted: insertedNodes.length,
      mode: mode,
      hidden: hideTranslation
    };
  }

  root.UT_RENDERER = {
    configure: configure,
    commit: commit,
    commitReplacement: commitReplacement,
    commitBilingual: commitBilingual,
    commitAttribute: commitAttribute,
    markOriginals: markOriginals,
    markSkipped: markSkipped,
    bindHover: bindHover,
    setHideTranslation: setHideTranslation,
    isTranslationHidden: isTranslationHidden,
    restore: restore,
    stats: stats,
    stripMarks: stripMarks
  };
})(typeof self !== 'undefined' ? self : globalThis);
