/* 학딩 블로그 글쓰기 화면 (팀 A) — 네이버 스마트에디터 ONE 모양.
   데이터는 window.HK.md(변환) · window.HK.store(저장소·로그인)만 거친다. 토큰은 여기서 다루지 않는다. */
(function () {
  'use strict';
  if (window.top !== window.self) { try { window.top.location.href = location.href; } catch (e) {} return; }

  var HK = window.HK || {};
  var md = HK.md, store = HK.store;
  var params = new URLSearchParams(location.search);

  function $(id) { return document.getElementById(id); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function elOf(n) { return !n ? null : (n.nodeType === 1 ? n : n.parentElement); }
  function closestIn(n, sel) { var e = elOf(n); e = e && e.closest(sel); return e && el.canvas.contains(e) ? e : null; }
  function unwrap(node) { var p = node.parentNode; if (!p) return; while (node.firstChild) p.insertBefore(node.firstChild, node); p.removeChild(node); }
  function remove(node) { if (node && node.parentNode) node.parentNode.removeChild(node); }
  function make(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function newP() { var p = document.createElement('p'); p.appendChild(document.createElement('br')); return p; }
  function msgOf(err) { return (err && (err.message || err.code)) ? String(err.message || err.code) : String(err || '알 수 없는 오류'); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(d) { d = d || new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function todayKST() { return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10); }
  function fmtDate(s) { return s ? String(s).slice(0, 10).replace(/-/g, '.') : ''; }
  function fmtStamp(v) { var d = new Date(v); return isNaN(d) ? '' : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + hhmm(d); }
  function clone(o) { return JSON.parse(JSON.stringify(o || {})); }
  function svgIcon(id) { return '<svg class="ic" aria-hidden="true"><use href="#' + id + '"/></svg>'; }

  var el = {
    title: $('title'), canvas: $('canvas'), paper: $('paper'), saveState: $('saveState'),
    draftCount: $('draftCount'), pub: $('pubPanel'), pubBackdrop: $('pubBackdrop'), btnPublish: $('btnPublish'),
    toast: $('toast'), fileIn: $('fileIn'), plusBtn: $('plusBtn'), plusMenu: $('plusMenu'),
    loginLayer: $('loginLayer'), draftsLayer: $('draftsLayer'), postList: $('postList'),
    restoreBar: $('restoreBar'), restoreText: $('restoreText')
  };

  var SLUG_RE = (md && md.SLUG_RE) || /^[a-z0-9]+(-[a-z0-9]+)*$/;
  var COLORS = [
    ['', '기본색'], ['#b4572b', '학딩 주황'], ['#e03131', '빨강'], ['#f08c00', '주황'],
    ['#2f9e44', '초록'], ['#1971c2', '파랑'], ['#7048e8', '보라'], ['#868e96', '회색']
  ];
  var CTA_HTML = '<b>우리 아파트는 어느 학교군일까?</b><span>내 자리 진단기 카드</span>';

  var S = {
    started: false, path: null, sha: null, meta: null, origStatus: null, origSlug: '', isNew: true,
    dirty: false, seq: 0, busy: false, timer: 0, savedRange: null, posts: [], postsLoaded: false,
    cats: [], tab: 'draft', previews: {}, restoreData: null
  };

  /* ---------- 상태 표시 ---------- */
  function setState(text, warn) { el.saveState.textContent = text || ''; el.saveState.classList.toggle('warn', !!warn); }
  function statusLabel() { return S.isNew ? '새 글' : (S.origStatus === 'published' ? '공개 글 고치는 중' : '임시저장 글'); }
  var toastTimer = 0;
  function toast(msg, opt) {
    opt = opt || {};
    var t = el.toast; t.textContent = ''; t.appendChild(make('span', '', msg));
    if (opt.link) { var a = make('a', '', opt.link.text); a.href = opt.link.href; a.target = '_blank'; a.rel = 'noopener'; t.appendChild(a); }
    t.classList.toggle('err', !!opt.err); t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, opt.link || opt.err ? 8000 : 3500);
  }

  /* ---------- 문서 상태 ---------- */
  function titleVal() { return el.title.value.replace(/\s+/g, ' ').trim(); }
  function growTitle() { el.title.style.height = 'auto'; el.title.style.height = el.title.scrollHeight + 'px'; }
  function isCanvasEmpty() {
    return !el.canvas.textContent.trim() && !el.canvas.querySelector('img,hr,table,.hk-cta,figure,.uploading,ul,ol,blockquote,.hk-note');
  }
  function updateEmpty() { el.canvas.classList.toggle('is-empty', isCanvasEmpty()); }
  function localKey() { return S.path || 'new'; }
  function setDirty(v) { S.dirty = v; if (!v) clearTimeout(S.timer); }
  function markDirty() {
    S.seq++; S.dirty = true; setState('저장 안 됨', true);
    clearTimeout(S.timer); S.timer = setTimeout(autosave, 3000);
  }
  function localSnapshot() {
    var m = clone(S.meta); m.title = titleVal();
    return { title: el.title.value, html: cleanClone(true).innerHTML, meta: m, sha: S.sha, savedAt: Date.now() };
  }
  function autosave() {
    clearTimeout(S.timer);
    if (!S.meta || !S.dirty) return;
    try { store.local.save(localKey(), localSnapshot()); setState('이 기기에 보관 ' + hhmm(), true); } catch (e) {}
  }
  function localRemove(key) { try { store.local.remove(key); } catch (e) {} }
  function localLoad(key) { try { return store.local.load(key); } catch (e) { return null; } }

  function setDoc(title, html) {
    el.title.value = title || ''; growTitle();
    el.canvas.innerHTML = html && String(html).trim() ? html : '<p><br></p>';
    decorate(el.canvas); ensureBlocks(); updateEmpty(); syncToolbar(); hidePlus();
  }
  function firstCat() { return S.cats.length ? S.cats[0].key : ''; }
  function fileOf(path) { return String(path || '').split('/').pop(); }
  function updateUrl(file) {
    var q = new URLSearchParams();
    if (file) q.set('file', file.replace(/\.md$/i, ''));
    if (params.get('demo')) q.set('demo', params.get('demo'));
    var s = q.toString();
    try { history.replaceState(null, '', location.pathname + (s ? '?' + s : '')); } catch (e) {}
    var slug = S.meta && S.meta.slug;
    $('lnkPreview').href = '/_preview/' + (slug ? '?p=' + encodeURIComponent(slug) : '');
  }

  function newPost() {
    S.path = null; S.sha = null; S.isNew = true; S.origStatus = null; S.origSlug = '';
    S.meta = { title: '', slug: '', status: 'draft', date: todayKST(), updated: '', category: firstCat(), home: 'none',
      description: '', tags: [], thumbnail: '', thumbnail_alt: '', source: 'manual' };
    setDoc('', ''); setDirty(false); setState(statusLabel()); updateUrl(null);
    offerRestore('new', null);
    el.title.focus();
  }

  function openFile(file) {
    file = String(file || '').split(/[\\/]/).pop();
    if (!/\.md$/i.test(file)) file += '.md';
    if (!/^[^\\/]+\.md$/.test(file) || file.indexOf('..') >= 0) { toast('글 파일 이름이 이상해요: ' + file, { err: true }); newPost(); return Promise.resolve(); }
    var path = 'content/posts/' + file;
    setState('글을 불러오는 중…');
    return store.loadPost(path).then(function (r) {
      var parsed = md.parse(r.text || '');
      var meta = parsed.meta && typeof parsed.meta === 'object' ? parsed.meta : {};
      if (!Array.isArray(meta.tags)) meta.tags = meta.tags ? [String(meta.tags)] : [];
      S.path = r.path || path; S.sha = r.sha; S.isNew = false; S.meta = meta;
      S.origStatus = meta.status || 'draft'; S.origSlug = meta.slug || '';
      setDoc(meta.title || '', md.toHtml(parsed.body || ''));
      setDirty(false); setState(statusLabel()); updateUrl(file);
      offerRestore(S.path, r.sha);
    }).catch(function (err) {
      setState('');
      toast('글을 열지 못했어요: ' + msgOf(err), { err: true });
      if (!S.meta) newPost();
    });
  }

  /* 기기 보관본 이어쓰기 */
  function offerRestore(key, sha) {
    el.restoreBar.hidden = true; S.restoreData = null;
    var data = localLoad(key);
    if (!data || typeof data !== 'object' || data.html == null) return;
    if ((data.title || '') === el.title.value && data.html === cleanClone(true).innerHTML) { localRemove(key); return; }
    S.restoreData = { key: key, data: data };
    el.restoreText.textContent = '이어서 쓰던 내용이 있어요' + (data.savedAt ? ' (' + fmtStamp(data.savedAt) + ' 이 기기에 보관)' : '') +
      ' — 불러올까요?' + (sha && data.sha && data.sha !== sha ? ' 그 뒤에 저장소 글이 바뀌었으니 비교해 보세요.' : '');
    el.restoreBar.hidden = false;
  }
  function doRestore() {
    var r = S.restoreData; if (!r) return;
    var keepSha = S.sha;
    setDoc(r.data.title || '', r.data.html || '');
    if (r.data.meta && typeof r.data.meta === 'object') {
      S.meta = r.data.meta;
      if (!Array.isArray(S.meta.tags)) S.meta.tags = [];
    }
    S.sha = keepSha;
    el.restoreBar.hidden = true; S.restoreData = null;
    markDirty(); toast('이어서 쓰던 내용을 불러왔어요');
  }
  function dropRestore() {
    var r = S.restoreData; if (r) localRemove(r.key);
    el.restoreBar.hidden = true; S.restoreData = null;
  }

  /* ---------- 캔버스 꾸밈(사진 상자·카드 지우기 버튼) ---------- */
  function delBtn(cls, label) {
    var b = make('button', cls); b.type = 'button'; b.setAttribute('data-ui', '1'); b.setAttribute('data-hk-ui', '1');
    b.setAttribute('aria-label', label); b.title = label; b.innerHTML = svgIcon('i-x'); return b;
  }
  function uiInput(cls, ph, val, label) {
    var i = make('input', cls); i.type = 'text'; i.placeholder = ph; i.value = val || ''; i.setAttribute('data-ui', '1'); i.setAttribute('data-hk-ui', '1');
    i.setAttribute('aria-label', label); i.setAttribute('maxlength', '200'); return i;
  }
  function makeFigure(img) {
    var fig = make('figure', 'hk-img'); fig.setAttribute('contenteditable', 'false');
    var file = img.getAttribute('data-file');
    if (file && S.previews[file]) img.setAttribute('src', S.previews[file]);
    fig.appendChild(img);
    fig.appendChild(uiInput('hk-alt', '사진 설명(필수) — 무엇이 보이는지 적어 주세요', img.getAttribute('alt'), '사진 설명(대체 텍스트, 필수)'));
    fig.appendChild(uiInput('hk-cap', '사진 아래 캡션(선택)', img.getAttribute('title'), '사진 캡션(선택)'));
    fig.appendChild(delBtn('hk-img-del', '사진 지우기'));
    return fig;
  }
  function wrapImage(img) {
    var p = img.parentNode;
    if (p === el.canvas) { el.canvas.replaceChild(makeFigure(img), img); return; }
    if (p && p.nodeName === 'P' && p.parentNode === el.canvas) {
      var rest = p.textContent.trim() || p.querySelectorAll('img').length > 1;
      if (!rest) { el.canvas.replaceChild(makeFigure(img), p); return; }
      el.canvas.insertBefore(makeFigure(img), p.nextSibling);
    }
    /* 표·메모 안 사진은 그대로 둔다(발행 검사는 alt 속성으로) */
  }
  function decorate(root) {
    qsa('img', root).forEach(function (img) { if (!img.closest('figure.hk-img')) wrapImage(img); });
    qsa('.hk-cta', root).forEach(function (c) {
      c.setAttribute('contenteditable', 'false');
      if (!c.querySelector('.hk-cta-del')) c.appendChild(delBtn('hk-cta-del', '진단기 카드 지우기'));
    });
    qsa('ul.hk-check > li', root).forEach(function (li) { if (li.getAttribute('data-checked') !== 'true') li.setAttribute('data-checked', 'false'); });
  }
  function ensureBlocks() {
    var c = el.canvas;
    if (!c.firstElementChild && !c.textContent.trim()) { c.innerHTML = '<p><br></p>'; return; }
    var last = c.lastElementChild;
    if (last && /^(FIGURE|TABLE|HR|DIV|UL|OL|BLOCKQUOTE)$/.test(last.nodeName)) c.appendChild(newP());
  }
  /* 캔버스 바로 밑에 생긴 맨 글자 → <p> */
  function fixTopLevelText() {
    var sel = window.getSelection(), r = sel.rangeCount ? sel.getRangeAt(0) : null;
    Array.prototype.slice.call(el.canvas.childNodes).forEach(function (n) {
      if (n.nodeType === 3 && n.nodeValue.trim()) {
        var keep = r && r.startContainer === n ? r.startOffset : -1;
        var p = document.createElement('p'); el.canvas.insertBefore(p, n); p.appendChild(n);
        if (keep >= 0) { var nr = document.createRange(); nr.setStart(n, Math.min(keep, n.length)); nr.collapse(true); sel.removeAllRanges(); sel.addRange(nr); }
      } else if (n.nodeType === 1 && n.nodeName === 'DIV' && !n.className) {
        var p2 = document.createElement('p'); el.canvas.insertBefore(p2, n);
        while (n.firstChild) p2.appendChild(n.firstChild); remove(n);
      }
    });
  }

  /* ---------- 색 ---------- */
  var cctx = null;
  function toHex(c) {
    if (!c) return '';
    try {
      cctx = cctx || document.createElement('canvas').getContext('2d');
      cctx.fillStyle = '#000'; cctx.fillStyle = String(c);
      var v = cctx.fillStyle;
      if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
      var m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(v);
      if (m && (m[4] == null || +m[4] > 0)) return '#' + [m[1], m[2], m[3]].map(function (x) { return pad16(+x); }).join('');
    } catch (e) {}
    return '';
  }
  function pad16(n) { var s = n.toString(16); return s.length < 2 ? '0' + s : s; }
  function isAchromatic(hex) {
    var r = parseInt(hex.substr(1, 2), 16), g = parseInt(hex.substr(3, 2), 16), b = parseInt(hex.substr(5, 2), 16);
    return Math.max(r, g, b) - Math.min(r, g, b) <= 18;
  }
  /* 살아 있는 캔버스: 노드는 그대로 두고 style만 color:#hex 로 */
  function fixColorSpans(root) {
    qsa('[style]', root).forEach(function (s) {
      var c = s.style.color;
      if (c) { var h = toHex(c); if (h) s.setAttribute('style', 'color:' + h); }
    });
  }

  /* ---------- 저장용 정리 ---------- */
  var KEEP_CLASS = /^(hk-note|hk-note-title|hk-check|hk-cta|ta-center|ta-right)$/;
  function cleanClone(forLocal) {
    var box = el.canvas.cloneNode(true);
    qsa('figure.hk-img', box).forEach(function (f) {
      var img = f.querySelector('img');
      if (!img) { remove(f); return; }
      var file = img.getAttribute('data-file');
      var im = document.createElement('img');
      var src = img.getAttribute('src') || '';
      im.setAttribute('src', file ? '/blog/images/' + file : src);
      if (file) im.setAttribute('data-file', file);
      im.setAttribute('alt', img.getAttribute('alt') || '');
      if (img.getAttribute('title')) im.setAttribute('title', img.getAttribute('title'));
      var p = document.createElement('p'); p.appendChild(im);
      f.parentNode.replaceChild(p, f);
    });
    qsa('.uploading,[data-ui],[data-hk-ui],.hk-ui', box).forEach(remove);
    qsa('font', box).forEach(function (f) {
      var h = toHex(f.getAttribute('color'));
      if (h) { var s = document.createElement('span'); s.setAttribute('style', 'color:' + h); f.parentNode.insertBefore(s, f); while (f.firstChild) s.appendChild(f.firstChild); remove(f); }
      else unwrap(f);
    });
    /* <b style="color:…"> 처럼 다른 태그에 붙은 색 → 안쪽 <span style="color:#hex"> */
    qsa('[style]', box).forEach(function (e) {
      if (e.nodeName === 'SPAN' || !e.style.color) return;
      var h = toHex(e.style.color); if (!h) return;
      var sp = document.createElement('span'); sp.setAttribute('style', 'color:' + h);
      while (e.firstChild) sp.appendChild(e.firstChild);
      e.appendChild(sp);
    });
    qsa('span', box).forEach(function (s) {
      var h = toHex(s.style && s.style.color);
      if (h) s.setAttribute('style', 'color:' + h); else unwrap(s);
    });
    qsa('*', box).forEach(function (e) {
      if (e.nodeName !== 'SPAN') e.removeAttribute('style');
      e.removeAttribute('id'); e.removeAttribute('dir');
      if (!e.classList.contains('hk-cta')) e.removeAttribute('contenteditable');
      if (e.hasAttribute('class')) {
        var keep = Array.prototype.filter.call(e.classList, function (c) { return KEEP_CLASS.test(c); });
        if (keep.length) e.className = keep.join(' '); else e.removeAttribute('class');
      }
    });
    qsa('b,strong,i,em,u,s,strike,del,mark,span,a', box).forEach(function (e) {
      if (!e.textContent && !e.querySelector('img,br')) remove(e);
    });
    Array.prototype.slice.call(box.childNodes).forEach(function (n) {
      if (n.nodeType === 3) {
        if (n.nodeValue.trim()) { var p = document.createElement('p'); box.insertBefore(p, n); p.appendChild(n); } else remove(n);
      } else if (n.nodeType === 1 && n.nodeName === 'DIV' && !/hk-(note|cta)/.test(n.className)) {
        var p2 = document.createElement('p'); box.insertBefore(p2, n); while (n.firstChild) p2.appendChild(n.firstChild); remove(n);
      } else if (n.nodeType === 1 && n.nodeName === 'BR') remove(n);
      else if (n.nodeType === 8) remove(n);
    });
    if (!forLocal) {
      while (box.lastElementChild && box.lastElementChild.nodeName === 'P' && !box.lastElementChild.textContent.trim() && !box.lastElementChild.querySelector('img')) remove(box.lastElementChild);
    }
    return box;
  }
  function currentBody() { return md.toMarkdown(cleanClone(false).innerHTML); }

  /* ---------- 선택 영역 ---------- */
  function rangeInCanvas() {
    var sel = window.getSelection();
    if (!sel.rangeCount) return null;
    var r = sel.getRangeAt(0);
    return el.canvas.contains(r.commonAncestorContainer) ? r : null;
  }
  function getRange() { return rangeInCanvas() || S.savedRange; }
  function restoreRange() {
    var r = rangeInCanvas();
    if (r && document.activeElement === el.canvas) return r;
    try { el.canvas.focus({ preventScroll: true }); } catch (e) { el.canvas.focus(); }
    var sel = window.getSelection();
    if (S.savedRange && el.canvas.contains(S.savedRange.startContainer)) { sel.removeAllRanges(); sel.addRange(S.savedRange); }
    else if (!rangeInCanvas()) { var nr = document.createRange(); nr.selectNodeContents(el.canvas); nr.collapse(false); sel.removeAllRanges(); sel.addRange(nr); }
    return rangeInCanvas();
  }
  function caretAt(node, atEnd) {
    var sel = window.getSelection(), r = document.createRange();
    r.selectNodeContents(node); r.collapse(!atEnd);
    sel.removeAllRanges(); sel.addRange(r);
    S.savedRange = r.cloneRange();
  }
  function topBlock(n) {
    while (n && n.parentNode !== el.canvas) n = n.parentNode;
    return n && n.parentNode === el.canvas ? n : null;
  }
  function currentBlock() { var r = getRange(); return r ? topBlock(r.startContainer) : null; }
  function topBlocksInRange(r) {
    var a = topBlock(r.startContainer), b = topBlock(r.endContainer), out = [];
    if (!a) return out;
    for (var n = a; n; n = n.nextSibling) { if (n.nodeType === 1) out.push(n); if (n === b) break; }
    return out;
  }
  function isEmptyBlock(b) { return b && !b.textContent.trim() && !b.querySelector('img,hr,table,input,.hk-cta'); }

  function insertBlocks(nodes, focus) {
    restoreRange();
    var blk = currentBlock();
    var parent = el.canvas, ref = null;
    if (blk && blk.nodeName === 'P' && isEmptyBlock(blk)) { ref = blk; }
    else if (blk) { ref = blk.nextSibling; }
    nodes.forEach(function (n) { parent.insertBefore(n, ref); });
    var last = nodes[nodes.length - 1];
    var next = last.nextElementSibling;
    if (!next || next.nodeName !== 'P') { next = newP(); parent.insertBefore(next, last.nextSibling); }
    decorate(el.canvas);
    if (focus) caretAt(focus, false); else caretAt(next, false);
    markDirty(); updateEmpty(); syncToolbar(); hidePlus();
  }

  /* ---------- 서식 명령 ---------- */
  function exec(cmd, val) {
    restoreRange();
    try { document.execCommand('styleWithCSS', false, false); } catch (e) {}
    document.execCommand(cmd, false, val == null ? null : val);
    afterCmd();
  }
  function afterCmd() { fixColorSpans(el.canvas); fixTopLevelText(); decorate(el.canvas); markDirty(); updateEmpty(); syncToolbar(); }

  function setColor(hex) {
    var r = restoreRange();
    if (!r || r.collapsed) { toast('색을 바꿀 글자를 먼저 골라 주세요'); return; }
    $('colorBar').style.background = hex || '#1c1917';
    if (!hex) {
      qsa('span[style],font', el.canvas).forEach(function (s) { if (r.intersectsNode(s)) unwrap(s); });
      afterCmd(); return;
    }
    try { document.execCommand('styleWithCSS', false, true); } catch (e) {}
    document.execCommand('foreColor', false, hex);
    try { document.execCommand('styleWithCSS', false, false); } catch (e) {}
    qsa('font[color]', el.canvas).forEach(function (f) {
      var s = document.createElement('span'); s.setAttribute('style', 'color:' + (toHex(f.getAttribute('color')) || hex));
      f.parentNode.insertBefore(s, f); while (f.firstChild) s.appendChild(f.firstChild); remove(f);
    });
    afterCmd();
  }

  function wrapRangeText(r, tag) {
    var root = r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentNode : r.commonAncestorContainer;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), nodes = [];
    while (w.nextNode()) {
      var n = w.currentNode;
      if (!n.nodeValue.length || !r.intersectsNode(n)) continue;
      var pe = n.parentElement;
      if (!pe || pe.closest('[contenteditable="false"]') || /^(UL|OL|TABLE|TBODY|THEAD|TR)$/.test(pe.nodeName)) continue;
      nodes.push(n);
    }
    var sc = r.startContainer, so = r.startOffset, ec = r.endContainer, eo = r.endOffset;
    var first = null, last = null;
    nodes.forEach(function (n) {
      var s = n === sc ? so : 0, e = n === ec ? eo : n.nodeValue.length;
      if (s >= e) return;
      if (e < n.nodeValue.length) n.splitText(e);
      if (s > 0) n = n.splitText(s);
      var x = document.createElement(tag); n.parentNode.insertBefore(x, n); x.appendChild(n);
      first = first || x; last = x;
    });
    if (first) {
      var nr = document.createRange(); nr.setStartBefore(first); nr.setEndAfter(last);
      var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(nr); S.savedRange = nr.cloneRange();
    }
  }
  function toggleMark() {
    var r = restoreRange();
    if (!r) return;
    var inside = closestIn(r.startContainer, 'mark');
    var marks = qsa('mark', el.canvas).filter(function (m) { return r.intersectsNode(m); });
    if (inside && marks.indexOf(inside) < 0) marks.push(inside);
    if (marks.length) { marks.forEach(unwrap); afterCmd(); return; }
    if (r.collapsed) { toast('형광펜을 칠할 글자를 먼저 골라 주세요'); return; }
    wrapRangeText(r, 'mark'); afterCmd();
  }
  function clearFormat() {
    var r = restoreRange(); if (!r) return;
    document.execCommand('removeFormat', false, null);
    r = rangeInCanvas() || r;
    qsa('mark,del,s,strike,u,span[style],font', el.canvas).forEach(function (m) { if (r.intersectsNode(m)) unwrap(m); });
    afterCmd();
  }
  function setBlock(tag) {
    exec('formatBlock', '<' + tag + '>');
  }
  function setAlign(dir) {
    var r = restoreRange(); if (!r) return;
    var ps = qsa('p', el.canvas).filter(function (p) {
      return r.intersectsNode(p) && !p.closest('.hk-note,blockquote,li,td,th,figure');
    });
    if (!ps.length) {
      var b = currentBlock();
      if (b && /^(H2|H3)$/.test(b.nodeName)) { toast('정렬은 본문 문단에만 쓸 수 있어요'); return; }
      document.execCommand('formatBlock', false, '<p>');
      r = rangeInCanvas(); var p = r && closestIn(r.startContainer, 'p'); if (p) ps = [p];
    }
    ps.forEach(function (p) {
      p.classList.remove('ta-center', 'ta-right');
      if (dir === 'center') p.classList.add('ta-center');
      if (dir === 'right') p.classList.add('ta-right');
      if (!p.className) p.removeAttribute('class');
    });
    afterCmd();
  }

  /* ---------- 넣기 명령 ---------- */
  function insertHr() { insertBlocks([document.createElement('hr')]); }
  function toggleQuote() {
    var r = restoreRange(); if (!r) return;
    var bq = closestIn(r.startContainer, 'blockquote');
    if (bq) {
      var firstMoved = null;
      Array.prototype.slice.call(bq.childNodes).forEach(function (n) {
        var x = n;
        if (n.nodeType === 3) { if (!n.nodeValue.trim()) { remove(n); return; } x = document.createElement('p'); x.appendChild(n); }
        bq.parentNode.insertBefore(x, bq); firstMoved = firstMoved || x;
      });
      remove(bq); if (firstMoved) caretAt(firstMoved, true);
      afterCmd(); return;
    }
    var blocks = topBlocksInRange(r).filter(function (b) { return /^(P|H2|H3|UL|OL)$/.test(b.nodeName); });
    if (blocks.length && !(blocks.length === 1 && isEmptyBlock(blocks[0]))) {
      var q = document.createElement('blockquote');
      blocks[0].parentNode.insertBefore(q, blocks[0]);
      blocks.forEach(function (b) {
        if (/^H[23]$/.test(b.nodeName)) { var p = document.createElement('p'); while (b.firstChild) p.appendChild(b.firstChild); remove(b); b = p; }
        q.appendChild(b);
      });
      if (!q.nextElementSibling) q.parentNode.appendChild(newP());
      caretAt(q.lastElementChild || q, true); afterCmd(); return;
    }
    var nq = document.createElement('blockquote'), np = newP(); nq.appendChild(np);
    insertBlocks([nq], np);
  }
  function insertNote(titleText) {
    var r = restoreRange();
    var note = make('div', 'hk-note');
    note.appendChild(make('p', 'hk-note-title', titleText));
    var blk = r ? topBlock(r.startContainer) : null;
    if (blk && blk.nodeName === 'P' && !isEmptyBlock(blk) && !blk.querySelector('img')) {
      blk.parentNode.insertBefore(note, blk); note.appendChild(blk);
      if (!note.nextElementSibling) note.parentNode.appendChild(newP());
      caretAt(blk, true); afterCmd(); return;
    }
    var body = newP(); note.appendChild(body);
    insertBlocks([note], body);
  }
  function insertTable() {
    var t = document.createElement('table'), th = document.createElement('thead'), tb = document.createElement('tbody');
    var hr = document.createElement('tr');
    ['항목', '내용', '메모'].forEach(function (h) { hr.appendChild(make('th', '', h)); });
    th.appendChild(hr);
    for (var i = 0; i < 2; i++) {
      var tr = document.createElement('tr');
      for (var j = 0; j < 3; j++) { var td = document.createElement('td'); td.appendChild(document.createElement('br')); tr.appendChild(td); }
      tb.appendChild(tr);
    }
    t.appendChild(th); t.appendChild(tb);
    insertBlocks([t], tb.querySelector('td'));
  }
  function toggleCheck() {
    var r = restoreRange(); if (!r) return;
    var ul = closestIn(r.startContainer, 'ul');
    if (ul) {
      if (ul.classList.contains('hk-check')) { ul.classList.remove('hk-check'); qsa('li', ul).forEach(function (li) { li.removeAttribute('data-checked'); }); if (!ul.className) ul.removeAttribute('class'); }
      else { ul.classList.add('hk-check'); }
      afterCmd(); return;
    }
    var blocks = topBlocksInRange(r).filter(function (b) { return b.nodeName === 'P' && !b.querySelector('img'); });
    var list = make('ul', 'hk-check');
    if (blocks.length && !(blocks.length === 1 && isEmptyBlock(blocks[0]))) {
      blocks[0].parentNode.insertBefore(list, blocks[0]);
      blocks.forEach(function (b) { var li = document.createElement('li'); li.setAttribute('data-checked', 'false'); while (b.firstChild) li.appendChild(b.firstChild); list.appendChild(li); remove(b); });
      if (!list.nextElementSibling) list.parentNode.appendChild(newP());
      caretAt(list.lastElementChild, true); afterCmd(); return;
    }
    var li = document.createElement('li'); li.setAttribute('data-checked', 'false'); li.appendChild(document.createElement('br'));
    list.appendChild(li); insertBlocks([list], li);
  }
  function insertCta() {
    var c;
    if (typeof md.ctaHtml === 'function') {
      var t = document.createElement('div'); t.innerHTML = md.ctaHtml('diag'); c = t.firstElementChild;
    }
    if (!c) { c = make('div', 'hk-cta'); c.setAttribute('data-md', '{{ cta diag }}'); c.innerHTML = CTA_HTML; }
    c.setAttribute('contenteditable', 'false');
    insertBlocks([c]);
  }
  function insertLink() {
    var r = getRange();
    var a = r ? closestIn(r.startContainer, 'a') : null;
    var url = window.prompt('연결할 주소를 넣어 주세요. (비우면 링크를 없애요)', a ? a.getAttribute('href') : 'https://');
    if (url === null) { restoreRange(); return; }
    r = restoreRange(); url = url.trim();
    if (!url || url === 'https://') { if (a) unwrap(a); else document.execCommand('unlink', false, null); afterCmd(); return; }
    if (!/^(https?:\/\/|\/|#|mailto:)/i.test(url)) url = 'https://' + url;
    if (a) a.setAttribute('href', url);
    else if (!r || r.collapsed) {
      var na = make('a', '', url); na.setAttribute('href', url);
      if (r) { r.insertNode(na); var after = document.createRange(); after.setStartAfter(na); after.collapse(true); var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(after); }
    } else document.execCommand('createLink', false, url);
    qsa('a', el.canvas).forEach(function (x) { x.removeAttribute('target'); });
    afterCmd();
  }
  function pickPhoto() { S.savedRange = getRange() ? getRange().cloneRange() : S.savedRange; el.fileIn.value = ''; el.fileIn.click(); }
  function insertImages(files) {
    files = Array.prototype.slice.call(files || []).filter(function (f) { return /^image\//.test(f.type); });
    if (!files.length) return;
    var holders = files.map(function (f) {
      var d = make('div', 'uploading', '사진 올리는 중… ' + (f.name || '')); d.setAttribute('contenteditable', 'false'); d.setAttribute('data-hk-ui', '1'); return d;
    });
    insertBlocks(holders);
    files.forEach(function (f, i) {
      store.uploadImage(f).then(function (res) {
        var img = document.createElement('img');
        img.setAttribute('src', res.previewUrl || res.url);
        img.setAttribute('data-file', res.file);
        img.setAttribute('alt', '');
        if (res.previewUrl) S.previews[res.file] = res.previewUrl;
        var fig = makeFigure(img);
        if (holders[i].parentNode) holders[i].parentNode.replaceChild(fig, holders[i]); else el.canvas.appendChild(fig);
        if (i === 0) { var a = fig.querySelector('.hk-alt'); a.classList.add('need'); a.focus(); }
        markDirty(); updateEmpty();
      }).catch(function (err) {
        remove(holders[i]); updateEmpty();
        toast('사진을 올리지 못했어요: ' + msgOf(err), { err: true });
      });
    });
  }

  function runCmd(cmd) {
    closePops();
    switch (cmd) {
      case 'photo': pickPhoto(); break;
      case 'hr': insertHr(); break;
      case 'quote': toggleQuote(); break;
      case 'note': insertNote('출처와 한계'); break;
      case 'note-guess': insertNote('추정이에요'); break;
      case 'link': insertLink(); break;
      case 'table': insertTable(); break;
      case 'check': toggleCheck(); break;
      case 'cta': insertCta(); break;
      case 'mark': toggleMark(); break;
      case 'clear': clearFormat(); break;
    }
  }

  /* ---------- 툴바 상태 ---------- */
  function syncToolbar() {
    var r = rangeInCanvas();
    qsa('[data-exec]').forEach(function (b) {
      var on = false; if (r) { try { on = document.queryCommandState(b.getAttribute('data-exec')); } catch (e) {} }
      b.classList.toggle('on', !!on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var h = r ? closestIn(r.startContainer, 'h2,h3') : null;
    $('blockLabel').textContent = h ? (h.nodeName === 'H2' ? '소제목' : '작은 소제목') : '본문';
    var p = r ? closestIn(r.startContainer, 'p') : null;
    var dir = p && p.classList.contains('ta-center') ? 'center' : p && p.classList.contains('ta-right') ? 'right' : 'left';
    qsa('[data-align]').forEach(function (b) { var on = !!r && b.getAttribute('data-align') === dir; b.classList.toggle('on', on && dir !== 'left'); });
    var mk = r ? closestIn(r.startContainer, 'mark') : null;
    qsa('[data-cmd="mark"]', $('tbFormat')).forEach(function (b) { b.classList.toggle('on', !!mk); });
  }

  /* ---------- + 버튼 ---------- */
  function hidePlus() { el.plusBtn.hidden = true; el.plusMenu.hidden = true; }
  function positionPlus() {
    var r = rangeInCanvas();
    if (!r || !r.collapsed || window.innerWidth <= 720) { el.plusBtn.hidden = true; return; }
    var b = topBlock(r.startContainer);
    if (!b || b.nodeName !== 'P' || !isEmptyBlock(b)) { el.plusBtn.hidden = true; return; }
    var pr = el.paper.getBoundingClientRect(), br = b.getBoundingClientRect();
    el.plusBtn.style.top = Math.round(br.top - pr.top + (br.height - 34) / 2) + 'px';
    el.plusBtn.hidden = false;
  }

  /* ---------- 팝오버 ---------- */
  var openPopId = null;
  function closePops() {
    qsa('.pop').forEach(function (p) { p.hidden = true; });
    qsa('[aria-expanded="true"]').forEach(function (b) { if (b !== el.btnPublish) b.setAttribute('aria-expanded', 'false'); });
    openPopId = null;
  }
  function togglePop(id, anchor) {
    var pop = $(id); if (!pop) return;
    var wasOpen = openPopId === id;
    closePops();
    if (wasOpen) return;
    var rc = anchor.getBoundingClientRect();
    pop.hidden = false;
    pop.style.position = 'fixed';
    pop.style.top = Math.round(rc.bottom + 4) + 'px';
    var w = pop.offsetWidth, left = id === 'moreMenu' ? rc.right - w : rc.left;
    pop.style.left = Math.max(8, Math.min(left, window.innerWidth - w - 8)) + 'px';
    pop.style.right = 'auto';
    anchor.setAttribute('aria-expanded', 'true');
    openPopId = id;
  }
  function buildPalette() {
    var pal = $('colorPop');
    COLORS.forEach(function (c) {
      var b = make('button', c[0] ? '' : 'none'); b.type = 'button'; b.setAttribute('role', 'menuitem');
      b.setAttribute('data-color', c[0]); b.title = c[1]; b.setAttribute('aria-label', '글자색 ' + c[1]);
      if (c[0]) b.style.background = c[0];
      pal.appendChild(b);
    });
    pal.appendChild(make('p', 'pal-label', '학딩 주황 = 블로그 포인트색'));
  }

  /* ---------- 붙여넣기 정리 ---------- */
  var DROP_TAGS = /^(SCRIPT|STYLE|META|LINK|TITLE|HEAD|IFRAME|OBJECT|EMBED|NOSCRIPT|TEMPLATE|SVG|CANVAS|VIDEO|AUDIO|FORM|INPUT|BUTTON|SELECT|TEXTAREA|MATH)$/;
  var MAP = { P: 'p', BR: 'br', H1: 'h2', H2: 'h2', H3: 'h3', H4: 'h3', H5: 'h3', H6: 'h3', UL: 'ul', OL: 'ol', LI: 'li', BLOCKQUOTE: 'blockquote',
    A: 'a', B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', S: 's', STRIKE: 's', DEL: 's', MARK: 'mark', TABLE: 'table', THEAD: 'thead',
    TBODY: 'tbody', TFOOT: 'tbody', TR: 'tr', TH: 'th', TD: 'td', HR: 'hr', PRE: 'pre', CODE: 'code', SPAN: 'span', FONT: 'span',
    DIV: 'div', SECTION: 'div', ARTICLE: 'div', HEADER: 'div', FOOTER: 'div', MAIN: 'div', ASIDE: 'div', FIGURE: 'div', CENTER: 'div',
    FIGCAPTION: 'p', CAPTION: 'p', DT: 'p', DD: 'p', IMG: 'img' };
  var BLOCKISH = /^(P|DIV|H[1-6]|UL|OL|LI|TABLE|BLOCKQUOTE|PRE|SECTION|ARTICLE|HEADER|FOOTER|MAIN|ASIDE|FIGURE|HR|DL)$/;
  function hasBlockChild(n) { for (var c = n.firstElementChild; c; c = c.nextElementSibling) if (BLOCKISH.test(c.nodeName)) return true; return false; }
  function sanitize(html, hk) {
    var doc = new DOMParser().parseFromString('<!doctype html><body>' + html + '</body>', 'text/html');
    var out = document.createElement('div'), st = { img: 0 };
    walk(doc.body, out, !!hk, st);
    return { html: out.innerHTML, droppedImages: st.img };
  }
  function walk(src, dst, hk, st) {
    for (var n = src.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) { dst.appendChild(document.createTextNode(n.nodeValue.replace(/ /g, ' '))); continue; }
      if (n.nodeType !== 1) continue;
      var tag = n.nodeName.toUpperCase();
      if (DROP_TAGS.test(tag)) continue;
      var t = MAP[tag];
      if (!t) { walk(n, dst, hk, st); continue; }
      var style = n.getAttribute('style') || '';
      var cls = (n.getAttribute('class') || '').split(/\s+/).filter(function (c) { return hk ? KEEP_CLASS.test(c) : /^ta-(center|right)$/.test(c); });
      if (t === 'img') {
        var f = n.getAttribute('data-file');
        if (hk && f) { var im = document.createElement('img'); im.setAttribute('src', '/blog/images/' + f); im.setAttribute('data-file', f); im.setAttribute('alt', n.getAttribute('alt') || ''); if (n.getAttribute('title')) im.setAttribute('title', n.getAttribute('title')); dst.appendChild(im); }
        else st.img++;
        continue;
      }
      if (t === 'div') {
        if (hk && cls.indexOf('hk-cta') >= 0) {
          var c = make('div', 'hk-cta'); c.setAttribute('contenteditable', 'false');
          c.setAttribute('data-md', n.getAttribute('data-md') || '{{ cta diag }}'); c.innerHTML = CTA_HTML; dst.appendChild(c); continue;
        }
        if (hk && cls.indexOf('hk-note') >= 0) { var nt = make('div', 'hk-note'); dst.appendChild(nt); walk(n, nt, hk, st); continue; }
        if (hasBlockChild(n) || dst.nodeName === 'P') { walk(n, dst, hk, st); continue; }
        t = 'p';
      }
      if (t === 'span') {
        var wrap = dst;
        var add = function (tg) { var e = document.createElement(tg); wrap.appendChild(e); wrap = e; return e; };
        var col = tag === 'FONT' ? n.getAttribute('color') : (/(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(style) || [])[1];
        var hx = col ? toHex(col.trim()) : '';
        if (hx && !(!hk && isAchromatic(hx))) add('span').setAttribute('style', 'color:' + hx);
        if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(style)) add('b');
        if (/font-style\s*:\s*italic/i.test(style)) add('i');
        if (/text-decoration[^;]*underline/i.test(style)) add('u');
        if (/text-decoration[^;]*line-through/i.test(style)) add('s');
        if (/background(-color)?\s*:\s*(yellow|#ff0|#ffff00|rgb\(255,\s*255,\s*0\))/i.test(style)) add('mark');
        walk(n, wrap, hk, st); continue;
      }
      if (t === 'b' && /font-weight\s*:\s*(normal|[1-4]00)/i.test(style)) { walk(n, dst, hk, st); continue; }
      if ((t === 'p' || /^h[23]$/.test(t)) && /^(P|H2|H3|LI|TD|TH)$/.test(dst.nodeName)) { walk(n, dst, hk, st); if (t === 'p' && n.nextSibling) dst.appendChild(document.createElement('br')); continue; }
      var e = document.createElement(t);
      if (t === 'a') {
        var href = (n.getAttribute('href') || '').trim();
        if (!/^(https?:|\/|#|mailto:)/i.test(href)) { walk(n, dst, hk, st); continue; }
        e.setAttribute('href', href);
      }
      if (cls.length && /^(p|ul|li)$/.test(t)) e.className = cls.join(' ');
      if (t === 'li' && hk && n.hasAttribute('data-checked')) e.setAttribute('data-checked', n.getAttribute('data-checked') === 'true' ? 'true' : 'false');
      dst.appendChild(e);
      if (t !== 'br' && t !== 'hr') walk(n, e, hk, st);
    }
  }
  function escHtml(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function looksLikeMarkdown(t) { return /^(#{2,3} |[-*] |\d+\. |> |\|.*\|\s*$|!\[|---\s*$|\{\{ cta )/m.test(t); }
  function onPaste(e) {
    if (e.target.closest && e.target.closest('input')) return;
    var cd = e.clipboardData; if (!cd) return;
    var files = Array.prototype.slice.call(cd.files || []).filter(function (f) { return /^image\//.test(f.type); });
    var html = cd.getData('text/html'), text = cd.getData('text/plain');
    if (files.length && !text) { e.preventDefault(); S.savedRange = getRange(); insertImages(files); return; }
    e.preventDefault();
    var out = '', dropped = 0;
    if (html && html.trim()) { var s = sanitize(html, false); out = s.html; dropped = s.droppedImages; }
    else if (text) {
      if (looksLikeMarkdown(text) && text.split('\n').length > 1) {
        var body = text.replace(/^---\n[\s\S]*?\n---\n/, '');
        var s2 = sanitize(md.toHtml(body), true); out = s2.html; dropped = s2.droppedImages;
      } else if (text.indexOf('\n') < 0) { restoreRange(); document.execCommand('insertText', false, text); afterCmd(); return; }
      else {
        out = text.replace(/\r/g, '').split('\n').filter(function (l) { return l.trim(); }).map(function (l) { return '<p>' + escHtml(l) + '</p>'; }).join('');
      }
    }
    if (!out) { if (files.length) { S.savedRange = getRange(); insertImages(files); } return; }
    restoreRange();
    document.execCommand('insertHTML', false, out);
    afterCmd();
    if (files.length) insertImages(files);
    else if (dropped) toast('붙여넣은 글 속 사진 ' + dropped + '장은 빠졌어요 — [사진]으로 올려 주세요');
  }
  function onDrop(e) {
    var files = e.dataTransfer && e.dataTransfer.files;
    if (!files || !files.length) return;
    e.preventDefault();
    var r = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
    if (r && el.canvas.contains(r.startContainer)) S.savedRange = r;
    insertImages(files);
  }

  /* ---------- 키보드 ---------- */
  function onCanvasKey(e) {
    var t = e.target;
    if (t && t.classList && (t.classList.contains('hk-alt') || t.classList.contains('hk-cap'))) {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (t.classList.contains('hk-alt')) { var cap = t.parentNode.querySelector('.hk-cap'); if (cap) { cap.focus(); return; } }
        var fig = t.closest('figure'), nx = fig.nextElementSibling;
        if (!nx || nx.nodeName !== 'P') { nx = newP(); fig.parentNode.insertBefore(nx, fig.nextSibling); }
        el.canvas.focus(); caretAt(nx, false);
      }
      return;
    }
    var mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && !e.altKey) {
      var k = e.key.toLowerCase();
      if (k === 'b') { e.preventDefault(); exec('bold'); return; }
      if (k === 'i') { e.preventDefault(); exec('italic'); return; }
      if (k === 'u') { e.preventDefault(); exec('underline'); return; }
    }
    if (e.key === 'Tab') {
      var r = rangeInCanvas(), cell = r && closestIn(r.startContainer, 'td,th');
      if (cell) {
        e.preventDefault();
        var table = cell.closest('table'), cells = qsa('th,td', table), i = cells.indexOf(cell) + (e.shiftKey ? -1 : 1);
        if (i >= cells.length) {
          var lastRow = table.querySelector('tr:last-child'), nr = document.createElement('tr');
          for (var j = 0; j < lastRow.children.length; j++) { var td = document.createElement('td'); td.appendChild(document.createElement('br')); nr.appendChild(td); }
          (table.tBodies[0] || table).appendChild(nr); cells = qsa('th,td', table); markDirty();
        }
        if (i >= 0) caretAt(cells[i], true);
      }
    }
  }

  /* ---------- 발행 패널 ---------- */
  function radio(name) { var x = document.querySelector('input[name="' + name + '"]:checked'); return x ? x.value : ''; }
  function setRadio(name, v) { qsa('input[name="' + name + '"]').forEach(function (x) { x.checked = x.value === v; }); }
  function fillCats() {
    var sel = $('pubCat'); sel.textContent = '';
    var keys = S.cats.map(function (c) { return c.key; });
    if (S.meta && S.meta.category && keys.indexOf(S.meta.category) < 0) S.cats = S.cats.concat([{ key: S.meta.category, name: S.meta.category + ' (목록에 없음)' }]);
    S.cats.forEach(function (c) { var o = make('option', '', c.name || c.key); o.value = c.key; sel.appendChild(o); });
    if (S.meta) { if (!S.meta.category) S.meta.category = firstCat(); sel.value = S.meta.category; }
  }
  function uniqueSlug(base) {
    var s = base, i = 2;
    var taken = function (x) { return S.posts.some(function (p) { return p.slug === x && p.path !== S.path; }); };
    while (taken(s) && i < 50) s = base + '-' + (i++);
    return s;
  }
  function autoSlug() { return uniqueSlug(md.slugify(titleVal(), new Date())); }
  function autoDesc() { try { return md.summarize(currentBody(), 150) || ''; } catch (e) { return ''; } }
  function checkSlug() {
    var v = $('pubSlug').value, h = $('slugHint');
    if (!v) { h.textContent = '비어 있어요 — [자동]을 눌러 보세요.'; h.className = 'hint bad'; return false; }
    if (!SLUG_RE.test(v)) { h.textContent = '영문 소문자·숫자를 하이픈(-) 하나로 이어 주세요. 예: ulsan-middle-school'; h.className = 'hint bad'; return false; }
    if (S.posts.some(function (p) { return p.slug === v && p.path !== S.path; })) { h.textContent = '같은 주소의 글이 이미 있어요.'; h.className = 'hint bad'; return false; }
    if (S.origStatus === 'published' && S.origSlug && v !== S.origSlug) { h.textContent = '공개 글 주소를 바꾸면 옛 주소(/posts/' + S.origSlug + '/)로 들어온 링크가 깨질 수 있어요.'; h.className = 'hint bad'; return true; }
    h.textContent = '/posts/' + v + '/ 로 보여요.' + (S.path ? '' : ' 파일: ' + (S.meta.date || todayKST()) + '-' + v + '.md'); h.className = 'hint ok'; return true;
  }
  function descCount() {
    var n = $('pubDesc').value.trim().length, h = $('descHint');
    h.textContent = n + '자 · 70~170자 권장'; h.className = 'hint ' + (n >= 70 && n <= 170 ? 'ok' : n ? 'bad' : '');
  }
  function renderTags() {
    var box = $('tagBox'), inp = $('tagIn');
    qsa('.chip', box).forEach(remove);
    (S.meta.tags || []).forEach(function (t, i) {
      var c = make('span', 'chip'); c.appendChild(make('span', '', '#' + t));
      var x = make('button'); x.type = 'button'; x.setAttribute('aria-label', '태그 ' + t + ' 지우기'); x.title = '지우기'; x.innerHTML = svgIcon('i-x');
      x.addEventListener('click', function () { S.meta.tags.splice(i, 1); renderTags(); markDirty(); });
      c.appendChild(x); box.insertBefore(c, inp);
    });
    inp.placeholder = (S.meta.tags || []).length ? '' : '#태그 입력 (최대 10개)';
  }
  function addTags(raw) {
    var added = false;
    String(raw).split(/[,#\n]/).forEach(function (t) {
      t = t.replace(/\s+/g, '').replace(/^#+/, '').slice(0, 30);
      if (!t) return;
      if (!Array.isArray(S.meta.tags)) S.meta.tags = [];
      if (S.meta.tags.indexOf(t) >= 0) return;
      if (S.meta.tags.length >= 10) { toast('태그는 10개까지예요'); return; }
      S.meta.tags.push(t); added = true;
    });
    if (added) { renderTags(); markDirty(); }
  }
  function whenUI() {
    var wasPub = S.origStatus === 'published' && !S.isNew;
    var later = radio('pubWhen') === 'later';
    $('pubDate').hidden = !later;
    qsa('input[name="pubWhen"]').forEach(function (x) { x.disabled = wasPub && radio('pubStatus') === 'published'; });
    var h = $('whenHint');
    if (wasPub && radio('pubStatus') === 'published') h.textContent = '처음 발행일 ' + fmtDate(S.meta.date) + '은 그대로, 수정일이 오늘(' + fmtDate(todayKST()) + ')로 적혀요.';
    else if (later) h.textContent = '그 날짜가 되면 사이트에 보여요.';
    else h.textContent = radio('pubStatus') === 'published' ? '오늘 날짜(' + fmtDate(todayKST()) + ')로 바로 발행해요.' : '초안은 사이트에 보이지 않아요.';
    $('statusHint').textContent = radio('pubStatus') === 'published' ? '모든 사람이 이 글을 볼 수 있어요.' : '나만 보는 초안이에요 (미리보기에서만 보여요).';
  }
  function openPub() {
    if (!S.meta) return;
    closePops();
    fillCats();
    setRadio('pubStatus', 'published');
    setRadio('pubHome', S.meta.home || 'none');
    if (!S.meta.slug && titleVal()) S.meta.slug = autoSlug();
    $('pubSlug').value = S.meta.slug || '';
    if (!S.meta.description) S.meta.description = autoDesc();
    $('pubDesc').value = S.meta.description || '';
    var today = todayKST();
    var future = S.meta.date && S.meta.date > today && S.origStatus !== 'published';
    setRadio('pubWhen', future ? 'later' : 'now');
    $('pubDate').min = today; $('pubDate').value = future ? S.meta.date : today;
    renderTags(); checkSlug(); descCount(); whenUI();
    $('pubErr').textContent = '';
    if (window.innerWidth > 720) {
      var rc = el.btnPublish.getBoundingClientRect();
      el.pub.style.top = Math.round(rc.bottom + 10) + 'px';
      el.pub.style.right = Math.max(8, Math.round(window.innerWidth - rc.right)) + 'px';
      el.pub.style.setProperty('--ar', Math.round(rc.width / 2 - 6) + 'px');
    } else { el.pub.style.top = ''; el.pub.style.right = ''; }
    el.pub.hidden = false; el.pubBackdrop.hidden = false;
    el.btnPublish.setAttribute('aria-expanded', 'true');
    $('pubCat').focus();
  }
  function closePub() {
    el.pub.hidden = true; el.pubBackdrop.hidden = true; el.btnPublish.setAttribute('aria-expanded', 'false');
  }
  function validate(status, when) {
    var errs = [];
    if (!titleVal()) errs.push('제목을 넣어 주세요.');
    if (!SLUG_RE.test(S.meta.slug || '')) errs.push('글 주소(slug) 규칙을 확인해 주세요.');
    else if (!checkSlug()) errs.push('글 주소를 확인해 주세요.');
    if (!S.meta.category) errs.push('카테고리를 골라 주세요.');
    if (!String(S.meta.description || '').trim()) errs.push('요약 설명을 넣어 주세요.');
    if (el.canvas.querySelector('.uploading')) errs.push('사진을 아직 올리는 중이에요.');
    var noAlt = 0;
    qsa('figure.hk-img', el.canvas).forEach(function (f) {
      var a = f.querySelector('.hk-alt');
      if (a && !a.value.trim()) { noAlt++; a.classList.add('need'); }
    });
    qsa('img', el.canvas).forEach(function (img) { if (!img.closest('figure.hk-img') && !(img.getAttribute('alt') || '').trim()) noAlt++; });
    if (noAlt) errs.push('사진 설명(alt)이 빈 사진이 ' + noAlt + '장 있어요.');
    if (when === 'later' && !/^\d{4}-\d{2}-\d{2}$/.test($('pubDate').value)) errs.push('예약 날짜를 골라 주세요.');
    if (isCanvasEmpty()) errs.push('본문이 비어 있어요.');
    return errs;
  }
  function buildMeta(status) {
    var m = clone(S.meta);
    m.title = titleVal();
    m.status = status;
    if (!Array.isArray(m.tags)) m.tags = [];
    if (m.updated == null) m.updated = '';
    if (S.isNew && !m.source) m.source = 'manual';
    return m;
  }
  function saveToRepo(meta, prefix) {
    var body = currentBody();
    var text = md.serialize(meta, body);
    var wasNew = !S.path;
    var path = S.path || ('content/posts/' + meta.date + '-' + meta.slug + '.md');
    var seq = S.seq;
    S.busy = true; setState('저장 중…');
    var arg = { path: path, text: text, message: prefix + (meta.title || meta.slug) };
    if (S.sha) arg.sha = S.sha;
    return store.savePost(arg).then(function (r) {
      S.busy = false;
      S.path = (r && r.path) || path; S.sha = r && r.sha; S.isNew = false;
      S.meta = meta; S.origStatus = meta.status; S.origSlug = meta.slug;
      if (wasNew) localRemove('new');
      localRemove(S.path);
      if (S.seq === seq) { setDirty(false); setState('저장됨 ' + hhmm()); } else markDirty();
      updateUrl(fileOf(S.path));
      refreshPosts(true);
      return r;
    }, function (err) {
      S.busy = false; setState('저장 못 함', true);
      S.dirty = true; autosave();
      throw err;
    });
  }
  function saveErrText(err) {
    if (err && err.code === 'exists') return '같은 이름의 글 파일이 이미 있어요 — 발행 설정에서 글 주소를 바꿔 주세요.';
    if (err && err.code === 'conflict') return '다른 곳에서 이 글이 먼저 바뀌었어요. 지금 내용은 이 기기에 보관했어요 — 새로고침해서 다시 열어 주세요.';
    if (err && err.code === 'auth') return '로그인이 풀렸어요 — 다시 로그인한 뒤 저장해 주세요. (지금 내용은 이 기기에 보관했어요)';
    if (err && err.code === 'network') return '인터넷 연결을 확인해 주세요. (지금 내용은 이 기기에 보관했어요)';
    return '저장하지 못했어요: ' + msgOf(err) + ' (지금 내용은 이 기기에 보관했어요)';
  }
  function saveDraft() {
    if (!S.meta || S.busy) return;
    closePops();
    if (!titleVal() && isCanvasEmpty()) { toast('저장할 내용이 없어요'); return; }
    if (S.origStatus === 'published' && !S.isNew) {
      S.dirty = true; autosave();
      toast('공개 글은 [발행]으로 반영돼요 — 지금 내용은 이 기기에만 보관했어요');
      return;
    }
    if (el.canvas.querySelector('.uploading')) { toast('사진을 올리는 중이에요. 잠시 뒤 다시 눌러 주세요'); return; }
    if (S.isNew && (!S.meta.slug || !SLUG_RE.test(S.meta.slug))) S.meta.slug = autoSlug();
    if (!S.meta.description) S.meta.description = autoDesc();
    if (!S.meta.category) S.meta.category = firstCat();
    if (!S.meta.date) S.meta.date = todayKST();
    var meta = buildMeta('draft');
    saveToRepo(meta, '글 임시저장: ').then(function () {
      toast('저장했어요 — 1~2분 뒤 미리보기에 반영돼요', { link: { href: '/_preview/?p=' + encodeURIComponent(meta.slug), text: '미리보기' } });
    }, function (err) { toast(saveErrText(err), { err: true }); });
  }
  function doPublish() {
    if (!S.meta || S.busy) return;
    var status = radio('pubStatus') || 'published', when = radio('pubWhen') || 'now';
    S.meta.slug = $('pubSlug').value.trim(); S.meta.description = $('pubDesc').value.trim();
    S.meta.category = $('pubCat').value; S.meta.home = radio('pubHome') || 'none';
    var errs = validate(status, when);
    if (errs.length) { $('pubErr').textContent = errs.join('\n'); return; }
    $('pubErr').textContent = '';
    var wasPub = S.origStatus === 'published' && !S.isNew;
    if (status === 'published' && !window.confirm('사이트에 바로 공개돼요. 발행할까요?')) return;
    if (status === 'draft' && wasPub && !window.confirm('공개 글을 초안으로 돌리면 사이트에서 내려가요. 계속할까요?')) return;
    var meta = buildMeta(status), today = todayKST();
    if (wasPub && status === 'published') meta.updated = today;
    else if (when === 'later') meta.date = $('pubDate').value;
    else if (status === 'published') meta.date = today;
    var btn = $('btnPubGo'); btn.disabled = true;
    saveToRepo(meta, status === 'published' ? (wasPub ? '글 수정 발행: ' : '글 발행: ') : '글 임시저장: ').then(function () {
      closePub();
      if (status === 'published') {
        var future = meta.date > today;
        toast(future ? '예약 발행했어요 — ' + fmtDate(meta.date) + '에 사이트에 보여요' : '발행했어요 — 1~2분 뒤 사이트에 반영돼요',
          { link: future ? { href: '/_preview/?p=' + encodeURIComponent(meta.slug), text: '미리보기' } : { href: '/posts/' + encodeURIComponent(meta.slug) + '/', text: '글 보기' } });
      } else {
        toast('초안으로 저장했어요 — 1~2분 뒤 미리보기에 반영돼요', { link: { href: '/_preview/?p=' + encodeURIComponent(meta.slug), text: '미리보기' } });
      }
    }, function (err) {
      $('pubErr').textContent = saveErrText(err);
    }).then(function () { btn.disabled = false; });
  }

  /* ---------- 임시저장 글 모달 ---------- */
  function refreshPosts(force) {
    return store.listPosts(!!force).then(function (list) {
      S.posts = Array.isArray(list) ? list : []; S.postsLoaded = true;
      el.draftCount.textContent = S.posts.filter(function (p) { return p.status !== 'published'; }).length;
      if (!el.draftsLayer.hidden) renderList();
    }, function (err) {
      if (!el.draftsLayer.hidden) { el.postList.textContent = ''; el.postList.appendChild(make('li', 'empty', '목록을 받지 못했어요: ' + msgOf(err))); }
    });
  }
  function localEntries() {
    var out = [];
    try {
      (store.local.list() || []).forEach(function (it) {
        var key = typeof it === 'string' ? it : (it && it.key);
        if (!key) return;
        var d = (it && it.data) || localLoad(key);
        if (d) out.push({ key: key, data: d });
      });
    } catch (e) {}
    return out.sort(function (a, b) { return new Date(b.data.savedAt || 0) - new Date(a.data.savedAt || 0); });
  }
  function renderList() {
    var ul = el.postList; ul.textContent = '';
    var locals = localEntries();
    $('tabLocal').hidden = !locals.length;
    if (S.tab === 'local' && !locals.length) S.tab = 'draft';
    qsa('.tab').forEach(function (t) { t.setAttribute('aria-selected', t.getAttribute('data-tab') === S.tab ? 'true' : 'false'); });
    var rows;
    if (S.tab === 'local') {
      rows = locals.map(function (l) {
        return { title: (l.data.title || '').trim() || '(제목 없음)', sub: (l.key === 'new' ? '저장 전 새 글 · ' : fileOf(l.key) + ' · ') + fmtStamp(l.data.savedAt) + ' 보관',
          cur: l.key === localKey(), go: function () { choose(l.key === 'new' ? null : fileOf(l.key)); } };
      });
    } else {
      var want = S.tab === 'published';
      rows = S.posts.filter(function (p) { return (p.status === 'published') === want; }).map(function (p) {
        return { title: p.title || '(제목 없음)', sub: fmtDate(p.date) + (p.updated ? ' · 수정 ' + fmtDate(p.updated) : '') + (want ? '' : ' · ' + (p.file || fileOf(p.path))),
          cur: p.path === S.path, go: function () { choose(p.file || fileOf(p.path)); } };
      });
    }
    $('draftsTotal').textContent = rows.length;
    if (!S.postsLoaded && S.tab !== 'local') { ul.appendChild(make('li', 'empty', '불러오는 중…')); return; }
    if (!rows.length) { ul.appendChild(make('li', 'empty', S.tab === 'published' ? '공개 글이 없어요.' : '임시저장 글이 없어요.')); return; }
    rows.forEach(function (r) {
      var li = document.createElement('li'), b = make('button'); b.type = 'button';
      var t = make('span', 'pl-t', r.title); if (r.cur) t.appendChild(make('span', 'pl-cur', '편집 중'));
      b.appendChild(t); b.appendChild(make('span', 'pl-d', r.sub));
      b.addEventListener('click', r.go);
      li.appendChild(b); ul.appendChild(li);
    });
  }
  function openDrafts() {
    closePops(); closePub();
    el.draftsLayer.hidden = false; renderList();
    refreshPosts(false);
    var f = el.postList.querySelector('button') || $('btnDraftsClose'); f.focus();
  }
  function closeDrafts() { el.draftsLayer.hidden = true; }
  function choose(file) {
    if (S.dirty) {
      if (!window.confirm('저장하지 않은 변경이 있어요. 지금 내용은 이 기기에 보관해 두고 다른 글을 열까요?')) return;
      autosave();
    }
    closeDrafts();
    if (file) openFile(file); else newPost();
  }

  /* ---------- 로그인 ---------- */
  function renderUser(u) {
    u = u || (store.user && store.user());
    var a = $('avatar');
    if (!u) { a.hidden = true; return; }
    a.textContent = ''; a.hidden = false; a.title = (u.name || u.login || '') + (u.login ? ' (@' + u.login + ')' : '');
    a.setAttribute('aria-label', '로그인: ' + a.title);
    if (u.avatar && /^https:\/\//.test(u.avatar)) { var im = document.createElement('img'); im.src = u.avatar; im.alt = ''; a.appendChild(im); }
    else a.textContent = String(u.name || u.login || '?').charAt(0).toUpperCase();
  }
  function showLogin(msg) {
    el.loginLayer.hidden = false; $('loginErr').textContent = msg || '';
    setTimeout(function () { $('btnLogin').focus(); }, 0);
  }
  function doLogin() {
    var b = $('btnLogin'); b.disabled = true; $('loginErr').textContent = '';
    store.login().then(function (u) { start(u); }, function (err) {
      $('loginErr').textContent = '로그인하지 못했어요 — ' + (err && err.code === 'popup' ? '로그인 창이 막혔어요. 이 사이트의 팝업을 허용해 주세요.' : msgOf(err) + ' (팝업이 막혔는지 확인해 주세요)');
    }).then(function () { b.disabled = false; });
  }
  function onAuthLost() {
    S.dirty && autosave();
    showLogin('로그인이 풀렸어요. 다시 로그인하면 이어서 쓸 수 있어요 (쓰던 내용은 이 기기에 보관했어요).');
  }

  function start(u) {
    el.loginLayer.hidden = true;
    renderUser(u);
    $('btnLogout').hidden = store.mode === 'demo';
    if (S.started) { refreshPosts(true); return; }
    S.started = true;
    var catsP = Promise.resolve().then(function () { return store.loadCategories(); }).then(function (c) {
      S.cats = (Array.isArray(c) ? c : []).filter(function (x) { return x && x.key; });
    }, function () { S.cats = []; });
    refreshPosts(false);
    if (typeof store.whoami === 'function' && store.mode !== 'demo') {
      store.whoami().then(function (who) {
        if (who) renderUser(who);
        else showLogin('로그인이 풀렸어요. 다시 로그인해 주세요.');
      }, function () {});
    }
    var file = params.get('file');
    catsP.then(function () {
      if (file && !params.get('new')) return openFile(file);
      newPost();
    }).then(function () {
      fillCats();
      if (params.get('drafts')) openDrafts();
    });
  }

  /* ---------- 이벤트 연결 ---------- */
  function bind() {
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) {}

    /* 툴바·메뉴: 누를 때 본문 선택이 풀리지 않게 */
    qsa('#tbInsert, #tbFormat, .pop, #plusBtn').forEach(function (z) {
      z.addEventListener('mousedown', function (e) { if (!e.target.closest('input,select,textarea')) e.preventDefault(); });
    });
    document.addEventListener('click', function (e) {
      var b = e.target.closest('button,a'); if (!b) return;
      if (b.hasAttribute('data-pop')) { togglePop(b.getAttribute('data-pop'), b); return; }
      if (b.hasAttribute('data-exec')) { closePops(); exec(b.getAttribute('data-exec')); return; }
      if (b.hasAttribute('data-align')) { closePops(); setAlign(b.getAttribute('data-align')); return; }
      if (b.hasAttribute('data-block')) { closePops(); setBlock(b.getAttribute('data-block')); return; }
      if (b.hasAttribute('data-color')) { closePops(); setColor(b.getAttribute('data-color')); return; }
      if (b.hasAttribute('data-cmd') && !el.canvas.contains(b)) { runCmd(b.getAttribute('data-cmd')); return; }
      if (b.hasAttribute('data-act')) {
        closePops();
        var act = b.getAttribute('data-act');
        if (act === 'new') {
          if (S.dirty && !window.confirm(S.isNew ? '쓰던 새 글을 비우고 새로 시작할까요?' : '저장하지 않은 변경이 있어요. 이 기기에 보관해 두고 새 글을 열까요?')) return;
          if (S.isNew) localRemove('new'); else autosave();
          newPost();
        } else if (act === 'logout') {
          if (!window.confirm('로그아웃할까요?')) return;
          if (S.dirty) autosave();
          S.dirty = false; store.logout(); location.reload();
        }
      }
    });
    document.addEventListener('mousedown', function (e) {
      if (openPopId && !e.target.closest('.pop,[data-pop],#btnMore,#plusBtn')) closePops();
    });
    window.addEventListener('resize', function () { closePops(); positionPlus(); });
    $('btnMore').addEventListener('click', function () { togglePop('moreMenu', this); });
    el.plusBtn.addEventListener('click', function () { togglePop('plusMenu', el.plusBtn); });

    /* 저장·발행 */
    $('btnSave').addEventListener('click', saveDraft);
    $('btnDrafts').addEventListener('click', openDrafts);
    el.btnPublish.addEventListener('click', function () { if (el.pub.hidden) openPub(); else closePub(); });
    el.pubBackdrop.addEventListener('click', closePub);
    $('btnPubClose').addEventListener('click', closePub);
    $('btnPubGo').addEventListener('click', doPublish);
    $('pubCat').addEventListener('change', function () { S.meta.category = this.value; markDirty(); });
    qsa('input[name="pubHome"]').forEach(function (x) { x.addEventListener('change', function () { S.meta.home = radio('pubHome'); markDirty(); }); });
    qsa('input[name="pubStatus"],input[name="pubWhen"]').forEach(function (x) { x.addEventListener('change', whenUI); });
    $('pubSlug').addEventListener('input', function () {
      var v = this.value.toLowerCase().replace(/[\s_]+/g, '-');
      if (v !== this.value) this.value = v;
      S.meta.slug = v; checkSlug(); markDirty();
    });
    $('btnSlugAuto').addEventListener('click', function () {
      if (!titleVal()) { toast('제목을 먼저 써 주세요'); return; }
      $('pubSlug').value = S.meta.slug = autoSlug(); checkSlug(); markDirty();
    });
    $('pubDesc').addEventListener('input', function () { S.meta.description = this.value.replace(/\s*\n\s*/g, ' '); descCount(); markDirty(); });
    $('btnDescAuto').addEventListener('click', function () { var d = autoDesc(); if (!d) { toast('본문을 먼저 써 주세요'); return; } $('pubDesc').value = S.meta.description = d; descCount(); markDirty(); });
    var tagIn = $('tagIn');
    $('tagBox').addEventListener('click', function (e) { if (e.target === this) tagIn.focus(); });
    tagIn.addEventListener('keydown', function (e) {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTags(tagIn.value); tagIn.value = ''; }
      else if (e.key === 'Backspace' && !tagIn.value && S.meta.tags && S.meta.tags.length) { S.meta.tags.pop(); renderTags(); markDirty(); }
    });
    tagIn.addEventListener('input', function () { if (/[,，]/.test(tagIn.value)) { addTags(tagIn.value.replace(/，/g, ',')); tagIn.value = ''; } });
    tagIn.addEventListener('blur', function () { if (tagIn.value.trim()) { addTags(tagIn.value); tagIn.value = ''; } });

    /* 모달 */
    $('btnDraftsClose').addEventListener('click', closeDrafts);
    $('btnDraftsRefresh').addEventListener('click', function () { el.postList.textContent = ''; el.postList.appendChild(make('li', 'empty', '불러오는 중…')); refreshPosts(true); });
    el.draftsLayer.addEventListener('mousedown', function (e) { if (e.target === el.draftsLayer) closeDrafts(); });
    qsa('.tab').forEach(function (t) { t.addEventListener('click', function () { S.tab = t.getAttribute('data-tab'); renderList(); }); });

    /* 이어쓰기 띠 */
    $('btnRestore').addEventListener('click', doRestore);
    $('btnRestoreDrop').addEventListener('click', dropRestore);

    /* 로그인 */
    $('btnLogin').addEventListener('click', doLogin);

    /* 사진 파일 */
    el.fileIn.addEventListener('change', function () { insertImages(el.fileIn.files); });

    /* 제목 */
    el.title.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); el.canvas.focus(); var f = el.canvas.firstElementChild; if (f) caretAt(f, false); }
    });
    el.title.addEventListener('input', function () {
      if (/\n/.test(el.title.value)) el.title.value = el.title.value.replace(/\s*\n\s*/g, ' ');
      growTitle(); markDirty();
    });

    /* 본문 */
    el.canvas.addEventListener('input', function (e) {
      var t = e.target;
      if (t && t.classList && t.classList.contains('hk-alt')) {
        var img = t.parentNode.querySelector('img'); if (img) img.setAttribute('alt', t.value.trim());
        if (t.value.trim()) t.classList.remove('need'); markDirty(); return;
      }
      if (t && t.classList && t.classList.contains('hk-cap')) {
        var img2 = t.parentNode.querySelector('img');
        if (img2) { if (t.value.trim()) img2.setAttribute('title', t.value.trim()); else img2.removeAttribute('title'); }
        markDirty(); return;
      }
      fixTopLevelText();
      if (!el.canvas.firstElementChild && !el.canvas.textContent) { el.canvas.innerHTML = '<p><br></p>'; caretAt(el.canvas.firstChild, false); }
      qsa('ul.hk-check > li:not([data-checked])', el.canvas).forEach(function (li) { li.setAttribute('data-checked', 'false'); });
      markDirty(); updateEmpty(); positionPlus();
    });
    el.canvas.addEventListener('keydown', onCanvasKey);
    el.canvas.addEventListener('paste', onPaste);
    el.canvas.addEventListener('drop', onDrop);
    el.canvas.addEventListener('dragover', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) e.preventDefault(); });
    el.canvas.addEventListener('click', function (e) {
      var d = e.target.closest('.hk-img-del,.hk-cta-del');
      if (d) {
        e.preventDefault();
        var box = d.closest('figure.hk-img,.hk-cta'), nx = box.nextElementSibling;
        remove(box); if (!el.canvas.firstElementChild) el.canvas.innerHTML = '<p><br></p>';
        el.canvas.focus(); caretAt(nx && el.canvas.contains(nx) ? nx : el.canvas.lastElementChild, false);
        markDirty(); updateEmpty(); return;
      }
      var li = e.target.closest('ul.hk-check > li');
      if (li && el.canvas.contains(li) && e.clientX - li.getBoundingClientRect().left < 26) {
        li.setAttribute('data-checked', li.getAttribute('data-checked') === 'true' ? 'false' : 'true'); markDirty();
      }
    });
    el.canvas.addEventListener('focus', function () { if (!el.canvas.firstElementChild) { el.canvas.innerHTML = '<p><br></p>'; caretAt(el.canvas.firstChild, false); } });
    document.addEventListener('selectionchange', function () {
      var r = rangeInCanvas();
      if (r) { S.savedRange = r.cloneRange(); syncToolbar(); positionPlus(); }
      else if (!el.plusMenu.hidden) { /* 메뉴 열린 동안 유지 */ }
    });

    /* 전역 단축키 */
    document.addEventListener('keydown', function (e) {
      var mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); saveDraft(); return; }
      if (e.key === 'Escape') {
        if (openPopId) { closePops(); return; }
        if (!el.pub.hidden) { closePub(); el.btnPublish.focus(); return; }
        if (!el.draftsLayer.hidden) { closeDrafts(); return; }
      }
    });
    window.addEventListener('beforeunload', function (e) {
      if (!S.dirty) return;
      autosave();
      e.preventDefault(); e.returnValue = '';
      return '';
    });
  }

  /* ---------- 시작 ---------- */
  function boot() {
    if (!md || !store) {
      document.body.insertAdjacentHTML('afterbegin', '<div class="demo-bar" style="background:#fde2e1;color:#8a1c1c">편집기 부품(md.js · store.js)을 불러오지 못했어요. 새로고침해 보세요.</div>');
      return;
    }
    buildPalette(); bind();
    if (store.mode === 'demo') $('demoBar').hidden = false;
    store.onAuthLost = onAuthLost;
    var logged = false; try { logged = store.isLoggedIn(); } catch (e) {}
    if (logged) start();
    else if (store.mode === 'demo') Promise.resolve(store.login()).then(start, function () { start(); });
    else showLogin();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
