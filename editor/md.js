/* 학딩 편집기 — 마크다운 층 (HK.md)
 * 글 파일(머리말 + 학딩 마크다운) ↔ 편집 캔버스 HTML 변환.
 * 블로그 빌드(scripts/build_blog.py, python-markdown: tables·fenced_code·attr_list·md_in_html·sane_lists)가
 * 그대로 읽을 수 있는 마크다운만 내보낸다. 필요한 전역: jsyaml, marked, TurndownService.
 */
(function () {
  "use strict";
  var HK = window.HK = window.HK || {};

  var SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  var KEY_ORDER = ["title", "slug", "status", "date", "updated", "category", "home", "description", "tags",
    "thumbnail", "thumbnail_alt", "series", "source", "redirect_from"];
  var CTA = {
    diag: { title: "우리 아파트는 어느 학교군일까?", label: "내 자리 진단기 카드" }
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  // ---------------------------------------------------------------- 머리말

  // PyYAML(YAML 1.1)은 yes/no/on/off 를 참·거짓으로 읽으므로, 이런 글자는 따옴표로 감싸 내보낸다
  var dumpSchema = null;
  function getDumpSchema() {
    if (dumpSchema) return dumpSchema;
    var yaml11Words = new jsyaml.Type("tag:yaml.org,2002:hk-yaml11-word", {
      kind: "scalar",
      resolve: function (d) { return d !== null && /^(?:y|Y|yes|Yes|YES|n|N|no|No|NO|on|On|ON|off|Off|OFF)$/.test(d); },
      construct: function (d) { return d; }
    });
    try { dumpSchema = jsyaml.JSON_SCHEMA.extend({ implicit: [yaml11Words] }); }
    catch (e) { dumpSchema = jsyaml.JSON_SCHEMA; }
    return dumpSchema;
  }

  function parse(text) {
    var t = String(text == null ? "" : text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    var m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*\n?([\s\S]*)$/.exec(t);
    if (!m) return { meta: {}, body: t };
    var meta = jsyaml.load(m[1], { schema: jsyaml.JSON_SCHEMA });
    if (!meta || typeof meta !== "object" || Array.isArray(meta)) meta = {};
    return { meta: meta, body: m[2].replace(/^\n+/, "") };
  }

  function ymd(d) {
    function p(n) { return (n < 10 ? "0" : "") + n; }
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  function serialize(meta, body) {
    meta = meta || {};
    var out = {}, k;
    function put(key) {
      var v = meta[key];
      if (v === undefined || typeof v === "function") return;
      if (v instanceof Date) v = ymd(v);
      out[key] = v;
    }
    KEY_ORDER.forEach(function (key) { if (Object.prototype.hasOwnProperty.call(meta, key)) put(key); });
    for (k in meta) if (Object.prototype.hasOwnProperty.call(meta, k) && !(k in out)) put(k);
    var y = Object.keys(out).length
      ? jsyaml.dump(out, { schema: getDumpSchema(), lineWidth: -1, noRefs: true })
      : "";
    return "---\n" + y + "---\n\n" + String(body == null ? "" : body).replace(/\s+$/, "") + "\n";
  }

  // ---------------------------------------------------------------- 마크다운 → 캔버스 HTML

  var mk = null;
  function getMarked() {
    if (mk) return mk;
    mk = new marked.Marked({ gfm: true, breaks: false });
    mk.use({
      // python-markdown 과 맞춤: ~ 취소선 없음, 맨 주소 자동 링크 없음
      tokenizer: {
        del: function () { return undefined; },
        url: function () { return undefined; }
      },
      extensions: [{
        // python-markdown 처럼 **굵게** 를 앞뒤 글자와 상관없이 인식 (예: **'학딩'**에, **성취평가(A~E)**와)
        name: "hkStrong",
        level: "inline",
        start: function (src) { var i = src.indexOf("**"); return i < 0 ? undefined : i; },
        tokenizer: function (src) {
          var m = /^\*\*(?!\*)([\s\S]+?)\*\*/.exec(src);
          if (m && /\S/.test(m[1])) {
            return { type: "hkStrong", raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]) };
          }
        },
        renderer: function (t) { return "<strong>" + this.parser.parseInline(t.tokens) + "</strong>"; }
      }]
    });
    return mk;
  }

  function ctaHtml(name) {
    var c = CTA[name];
    var md = "{{ cta " + name + " }}";
    return '<div class="hk-cta" contenteditable="false" data-md="' + esc(md) + '">' +
      "<b>" + esc(c ? c.title : md) + "</b><span>" + esc(c ? c.label : "안내 카드") + "</span></div>";
  }

  var NOTE_RE = /^> \\?\[!note\\?\][ \t]*(.*)\n((?:>.*\n?)*)/gm;
  var CTA_LINE_RE = /^[ \t]*\\?\{\\?\{\s*cta\s+([\w-]+)\s*\\?\}\\?\}[ \t]*$/gm;
  var ALIGN_CLASS = { C: "ta-center", R: "ta-right" };

  // 코드 블록(```) 바깥에만 fn 적용
  function outsideFences(src, fn) {
    var parts = src.split(/(^```[^\n]*\n[\s\S]*?^```[ \t]*$)/m);
    for (var i = 0; i < parts.length; i += 2) parts[i] = fn(parts[i]);
    return parts.join("");
  }

  function toHtml(body) {
    var src = String(body == null ? "" : body).replace(/\r\n?/g, "\n");
    // 편집기(Sveltia)가 남긴 \*\* · \~ 되돌림 (build_blog.py 와 같음)
    src = src.replace(/\\\*\\\*/g, "**").replace(/\\~/g, "~");
    if (!/\n$/.test(src)) src += "\n";

    var blocks = [];
    function ph(html) { blocks.push(html); return "\n\nHKBLOCK" + (blocks.length - 1) + "X\n\n"; }

    src = outsideFences(src, function (s) {
      s = s.replace(NOTE_RE, function (_, title, rest) {
        var inner = rest.replace(/\n$/, "").split("\n").map(function (l) { return l.replace(/^> ?/, ""); }).join("\n");
        title = title.trim();
        return ph('<div class="hk-note"><p class="hk-note-title">' +
          (title ? getMarked().parseInline(title) : "<br>") + "</p>" + toHtml(inner) + "</div>");
      });
      s = s.replace(CTA_LINE_RE, function (_, name) { return ph(ctaHtml(name)); });
      // 정렬: 소제목 끝 {: .ta-center } / 문단 다음 줄 {: .ta-center }
      s = s.replace(/^(#{1,6}[ \t].*?)[ \t]*\{:\s*\.(ta-center|ta-right)\s*\}[ \t]*$/gm, function (_, h, c) {
        return h + " HKALIGN" + (c === "ta-center" ? "C" : "R") + "X";
      });
      s = s.replace(/([^\n])\n[ \t]*\{:\s*\.(ta-center|ta-right)\s*\}[ \t]*(?=\n|$)/g, function (_, ch, c) {
        return ch + " HKALIGN" + (c === "ta-center" ? "C" : "R") + "X";
      });
      return s;
    });

    var html = getMarked().parse(src);
    html = html.replace(/<p>HKBLOCK(\d+)X<\/p>\n?/g, function (_, i) { return blocks[+i]; });
    html = html.replace(/HKBLOCK(\d+)X/g, function (_, i) { return blocks[+i]; });

    var box = document.createElement("div");
    box.innerHTML = html;

    // 안전: 스크립트·on* 속성 제거
    Array.prototype.forEach.call(box.querySelectorAll("script"), function (n) { n.parentNode.removeChild(n); });
    Array.prototype.forEach.call(box.querySelectorAll("*"), function (n) {
      for (var i = n.attributes.length - 1; i >= 0; i--) {
        if (/^on/i.test(n.attributes[i].name)) n.removeAttribute(n.attributes[i].name);
      }
    });

    // 그림 파일 이름만 → /blog/images/
    Array.prototype.forEach.call(box.querySelectorAll("img"), function (img) {
      var s = img.getAttribute("src") || "";
      if (s && !/^(?:https?:|\/|data:|blob:)/i.test(s)) {
        var f = s;
        try { f = decodeURI(s); } catch (e) {}
        img.setAttribute("data-file", f);
        img.setAttribute("src", "/blog/images/" + s);
      }
    });

    // 체크리스트 (- ☐ / - ☑)
    Array.prototype.forEach.call(box.querySelectorAll("ul"), function (ul) {
      var lis = Array.prototype.filter.call(ul.children, function (c) { return c.nodeName === "LI"; });
      if (!lis.length || !lis.every(function (li) { return /^\s*[☐☑]/.test(li.textContent); })) return;
      ul.classList.add("hk-check");
      lis.forEach(function (li) {
        var tn = firstText(li);
        var checked = /^\s*☑/.test(li.textContent);
        if (tn) tn.nodeValue = tn.nodeValue.replace(/^\s*[☐☑][ \t\u00A0]?/, "");
        li.setAttribute("data-checked", checked ? "true" : "false");
      });
    });

    // 정렬 표시 → class
    var walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT, null, false), tn, hits = [];
    while ((tn = walker.nextNode())) if (tn.nodeValue.indexOf("HKALIGN") >= 0) hits.push(tn);
    hits.forEach(function (t) {
      var m = /HKALIGN([CR])X/.exec(t.nodeValue);
      t.nodeValue = t.nodeValue.replace(/[ \t]*HKALIGN[CR]X/g, "");
      var el = t.parentNode;
      while (el && el !== box && !/^(P|H[1-6]|LI|TD|TH|DIV)$/.test(el.nodeName)) el = el.parentNode;
      if (el && el !== box && m) el.classList.add(ALIGN_CLASS[m[1]]);
    });

    return box.innerHTML;
  }

  function firstText(el) {
    var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null, false), n;
    while ((n = w.nextNode())) if (n.nodeValue.replace(/\s/g, "") !== "") return n;
    return null;
  }

  // ---------------------------------------------------------------- 캔버스 HTML → 마크다운

  function rgbToHex(c) {
    c = String(c || "").trim().toLowerCase();
    var m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(c);
    if (m) {
      return "#" + [m[1], m[2], m[3]].map(function (x) {
        var h = Math.max(0, Math.min(255, +x)).toString(16);
        return h.length < 2 ? "0" + h : h;
      }).join("");
    }
    m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(c);
    if (m) {
      var h = m[1];
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      return "#" + h;
    }
    return "";
  }

  function alignOf(node) {
    if (!node || node.nodeType !== 1) return "";
    if (node.classList.contains("ta-center")) return "ta-center";
    if (node.classList.contains("ta-right")) return "ta-right";
    var a = (node.style && node.style.textAlign) || node.getAttribute("align") || "";
    a = a.toLowerCase();
    if (a === "center") return "ta-center";
    if (a === "right" || a === "end") return "ta-right";
    return "";
  }

  function isCheckLi(node) {
    var p = node.parentNode;
    return node.nodeName === "LI" && p && p.nodeName === "UL" && p.classList.contains("hk-check");
  }

  function indentItem(content) {
    return content.replace(/^\n+/, "").replace(/\n+$/, "\n").replace(/\n/gm, "\n    ");
  }

  var svc = null;
  function getService() {
    if (svc) return svc;
    svc = new TurndownService({
      headingStyle: "atx",
      bulletListMarker: "-",
      codeBlockStyle: "fenced",
      fence: "```",
      emDelimiter: "*",
      strongDelimiter: "**",
      hr: "---",
      linkStyle: "inlined"
    });
    // 이스케이프 최소화: 줄 머리에서 제목·목록·인용으로 오인될 것만
    svc.escape = function (s) {
      return s
        .replace(/^(#{1,6})(?=[ \t]|$)/, "\\$1")
        .replace(/^(\d+)\.(?=[ \t])/, "$1\\.")
        .replace(/^([-+])(?=[ \t])/, "\\$1")
        .replace(/^>/, "\\>")
        .replace(/&(?=#?[a-zA-Z0-9]+;)/g, "&amp;")
        .replace(/<(?=[a-zA-Z\/!?])/g, "&lt;");
    };
    var md = function (html) { return svc.turndown(html); };

    // 나중에 넣은 규칙이 먼저 적용된다 (turndown addRule = 맨 앞에 추가)
    svc.remove(["script", "style"]);

    svc.addRule("hkHeading", {
      filter: ["h1", "h2", "h3", "h4", "h5", "h6"],
      replacement: function (content, node) {
        var lv = Math.max(2, +node.nodeName.charAt(1));
        var a = alignOf(node);
        content = content.replace(/\s*\n\s*/g, " ").trim();
        if (!content) return "\n\n";
        return "\n\n" + new Array(lv + 1).join("#") + " " + content + (a ? " {: ." + a + " }" : "") + "\n\n";
      }
    });

    svc.addRule("hkParagraph", {
      filter: function (node) {
        return node.nodeName === "P" || (node.nodeName === "DIV" && !!alignOf(node) && !node.className.match(/hk-/));
      },
      replacement: function (content, node) {
        var a = alignOf(node);
        content = content.replace(/^\s+|\s+$/g, "");
        if (!content) return "\n\n";
        return "\n\n" + content + (a ? "\n{: ." + a + " }" : "") + "\n\n";
      }
    });

    svc.addRule("hkListItem", {
      filter: "li",
      replacement: function (content, node) {
        var prefix = "- ";
        var parent = node.parentNode;
        if (parent && parent.nodeName === "OL") {
          var start = parent.getAttribute("start");
          var index = Array.prototype.indexOf.call(parent.children, node);
          prefix = (start ? Number(start) + index : index + 1) + ". ";
        }
        content = indentItem(content);
        return prefix + content + (node.nextSibling && !/\n$/.test(content) ? "\n" : "");
      }
    });

    svc.addRule("hkCheckItem", {
      filter: function (node) { return isCheckLi(node); },
      replacement: function (content, node) {
        var checked = node.getAttribute("data-checked") === "true";
        content = indentItem(content.replace(/^\s*[☐☑]\s*/, ""));
        return "- " + (checked ? "☑ " : "☐ ") + content + (node.nextSibling && !/\n$/.test(content) ? "\n" : "");
      }
    });

    svc.addRule("hkImage", {
      filter: "img",
      replacement: function (content, node) {
        var file = node.getAttribute("data-file") || "";
        var src = file || node.getAttribute("src") || "";
        if (!file) {
          var m = /^(?:https?:\/\/(?:www\.)?hakding\.com)?\/blog\/images\/([^?#]+)$/.exec(src);
          if (m) { src = m[1]; try { src = decodeURI(src); } catch (e) {} }
        }
        if (!src || /^(?:data|blob):/i.test(src)) return "";
        // 빌드는 ![설명](파일) 의 설명에 ] 가 있으면 /blog/images/ 를 못 붙이므로 대괄호는 소괄호로
        var alt = (node.getAttribute("alt") || "").replace(/\s+/g, " ").trim().replace(/\[/g, "(").replace(/\]/g, ")");
        var title = (node.getAttribute("title") || "").replace(/\s+/g, " ").trim().replace(/"/g, "'");
        var out = "![" + alt + "](" + src.replace(/ /g, "%20") + (title ? ' "' + title + '"' : "") + ")";
        // 그림은 혼자 한 문단이어야 블로그에서 그림 상자(figure)가 된다
        var p = node.parentNode;
        if (p && /^(P|DIV)$/.test(p.nodeName) && p.textContent.replace(/\s/g, "") !== "") return "\n\n" + out + "\n\n";
        if (p && /^(P|DIV)$/.test(p.nodeName) && p.querySelectorAll("img").length > 1) return "\n\n" + out + "\n\n";
        return out;
      }
    });

    svc.addRule("hkDel", {
      filter: ["del", "s", "strike"],
      replacement: function (content) { return content.trim() ? "<del>" + content + "</del>" : content; }
    });
    svc.addRule("hkUnderline", {
      filter: ["u", "ins"],
      replacement: function (content) { return content.trim() ? "<u>" + content + "</u>" : content; }
    });
    svc.addRule("hkMark", {
      filter: "mark",
      replacement: function (content) { return content.trim() ? "<mark>" + content + "</mark>" : content; }
    });
    svc.addRule("hkSpan", {
      filter: function (node) {
        if (node.nodeName === "FONT") return true;
        if (node.nodeName !== "SPAN" || !node.style) return false;
        return !!(node.style.color || node.style.backgroundColor || node.style.fontWeight ||
          node.style.fontStyle || node.style.textDecorationLine || node.style.textDecoration);
      },
      replacement: function (content, node) {
        if (!content.trim()) return content;
        var st = node.style || {};
        var out = content;
        var fw = String(st.fontWeight || "");
        if (fw === "bold" || +fw >= 600) out = "**" + out + "**";
        if (st.fontStyle === "italic") out = "*" + out + "*";
        var deco = String(st.textDecorationLine || st.textDecoration || "");
        if (/line-through/.test(deco)) out = "<del>" + out + "</del>";
        if (/underline/.test(deco)) out = "<u>" + out + "</u>";
        var bg = st.backgroundColor && !/^(transparent|rgba\(0,\s*0,\s*0,\s*0\))$/i.test(st.backgroundColor);
        if (bg) out = "<mark>" + out + "</mark>";
        var color = rgbToHex(node.nodeName === "FONT" ? node.getAttribute("color") || st.color : st.color);
        if (color) out = '<span style="color:' + color + '">' + out + "</span>";
        return out;
      }
    });

    svc.addRule("hkCta", {
      filter: function (node) { return node.nodeName === "DIV" && node.classList.contains("hk-cta"); },
      replacement: function (content, node) {
        var m = /\{\{\s*cta\s+([\w-]+)\s*\}\}/.exec(node.getAttribute("data-md") || "");
        return m ? "\n\n{{ cta " + m[1] + " }}\n\n" : "\n\n";
      }
    });

    svc.addRule("hkNote", {
      filter: function (node) { return node.nodeName === "DIV" && node.classList.contains("hk-note"); },
      replacement: function (content, node) {
        var titleEl = null, i;
        for (i = 0; i < node.children.length; i++) {
          if (node.children[i].classList.contains("hk-note-title")) { titleEl = node.children[i]; break; }
        }
        var title = titleEl ? md(titleEl.innerHTML).replace(/\s*\n\s*/g, " ").trim() : "";
        var clone = node.cloneNode(true);
        if (titleEl) clone.removeChild(clone.children[i]);
        var inner = md(clone.innerHTML).replace(/^\s+|\s+$/g, "");
        var lines = inner ? inner.split("\n").map(function (l) { return l ? "> " + l : ">"; }) : [];
        return "\n\n> [!note]" + (title ? " " + title : "") + "\n" + lines.join("\n") + "\n\n";
      }
    });

    svc.addRule("hkTablePart", {
      filter: ["thead", "tbody", "tfoot", "tr", "th", "td", "caption", "colgroup", "col"],
      replacement: function (content) { return content; }
    });
    svc.addRule("hkTable", {
      filter: "table",
      replacement: function (content, node) {
        var rows = Array.prototype.slice.call(node.rows || []);
        if (!rows.length) return "\n\n";
        function cellMd(c) {
          var s = md(c.innerHTML).replace(/^\s+|\s+$/g, "");
          s = s.replace(/[ \t]*\n+[ \t]*/g, "<br>").replace(/\|/g, "\\|");
          return s || " ";
        }
        var head = rows[0], width = 0;
        rows.forEach(function (r) { width = Math.max(width, r.cells.length); });
        function line(r) {
          var cells = Array.prototype.map.call(r.cells, cellMd);
          while (cells.length < width) cells.push(" ");
          return "| " + cells.join(" | ") + " |";
        }
        var seps = [];
        for (var i = 0; i < width; i++) {
          var a = head.cells[i] ? alignOf(head.cells[i]) : "";
          seps.push(a === "ta-center" ? ":---:" : a === "ta-right" ? "---:" : "---");
        }
        var out = [line(head), "| " + seps.join(" | ") + " |"];
        rows.slice(1).forEach(function (r) { out.push(line(r)); });
        return "\n\n" + out.join("\n") + "\n\n";
      }
    });

    // 화면 전용 도우미(사진 설명 입력 등)는 버림
    svc.addRule("hkUiOnly", {
      filter: function (node) {
        return node.nodeType === 1 && (node.hasAttribute("data-hk-ui") || node.classList.contains("hk-ui"));
      },
      replacement: function () { return ""; }
    });
    return svc;
  }

  function toMarkdown(html) {
    var box;
    if (html && html.nodeType === 1) box = html.cloneNode(true);
    else { box = document.createElement("div"); box.innerHTML = String(html == null ? "" : html); }
    var out = getService().turndown(box);
    out = out
      .replace(/\u00A0/g, " ")
      .replace(/[\u200B\uFEFF]/g, "")
      .replace(/[ \t]+$/gm, function (sp) { return sp.length >= 2 ? "  " : ""; })
      .replace(/\n{3,}/g, "\n\n")
      .replace(/\n\n {1,3}(?=[^ ])/g, "\n\n")
      .replace(/^\n+/, "")
      .replace(/\s+$/, "");
    return out;
  }

  // ---------------------------------------------------------------- 글 주소·요약

  function slugify(title, date) {
    var words = (String(title || "").toLowerCase().match(/[a-z0-9]+/g) || []);
    if (words.length >= 3) {
      var s = "";
      for (var i = 0; i < words.length; i++) {
        var next = s ? s + "-" + words[i] : words[i];
        if (next.length > 60 && s) break;
        s = next;
      }
      s = s.slice(0, 60).replace(/-+$/, "");
      if (SLUG_RE.test(s)) return s;
    }
    var d = date instanceof Date ? date : new Date();
    var now = new Date();
    var ds = typeof date === "string" && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10).replace(/-/g, "") : ymd(d).replace(/-/g, "");
    function p(n) { return (n < 10 ? "0" : "") + n; }
    var hm = date instanceof Date ? p(date.getHours()) + p(date.getMinutes()) : p(now.getHours()) + p(now.getMinutes());
    return "post-" + ds + "-" + hm;
  }

  function plainText(body) {
    var s = String(body || "").replace(/\r\n?/g, "\n").replace(/\\\*\\\*/g, "**").replace(/\\~/g, "~");
    s = s.replace(/^```[\s\S]*?^```[ \t]*$/gm, "");
    var paras = [];
    s.split(/\n{2,}/).forEach(function (blk) {
      var lines = blk.split("\n").filter(function (l) {
        return !/^\s*(#{1,6}\s|\{\{|!\[|\||\{:|---\s*$|> \\?\[!note)/.test(l);
      }).map(function (l) {
        return l.replace(/^\s*>\s?/, "").replace(/^\s*(?:[-*+]|\d+\.)\s+/, "").replace(/^[☐☑]\s*/, "");
      });
      var t = lines.join(" ")
        .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/<[^>]+>/g, "")
        .replace(/\{\{[^}]*\}\}/g, "")
        .replace(/\*\*|__|\*|`/g, "")
        .replace(/\\([\\`*_{}\[\]()#+\-.!>|~])/g, "$1")
        .replace(/\s+/g, " ").trim();
      if (t) paras.push(t);
    });
    return paras.join(" ");
  }

  function summarize(body, n) {
    n = n || 150;
    var text = plainText(body);
    if (!text) return "";
    if (text.length <= n) return text;
    // 문장 끝 = 마침표·물음표·느낌표 뒤에 빈칸(또는 끝). "25.5명" 같은 숫자는 자르지 않음
    var sentences = [], re = /[\s\S]*?[.?!。]+["'”’)]*(?=\s|$)\s*/g, m, last = 0;
    while ((m = re.exec(text)) && m[0]) { sentences.push(m[0]); last = re.lastIndex; }
    if (last < text.length) sentences.push(text.slice(last));
    var out = "";
    for (var i = 0; i < sentences.length; i++) {
      var next = out + sentences[i];
      if (next.trim().length > n) break;
      out = next;
    }
    out = out.trim();
    if (out.length >= 70) return out;
    var cut = text.slice(0, n - 1);
    var sp = cut.lastIndexOf(" ");
    if (sp > n * 0.6) cut = cut.slice(0, sp);
    return cut.replace(/[\s,·]+$/, "") + "…";
  }

  HK.md = {
    parse: parse,
    serialize: serialize,
    toHtml: toHtml,
    toMarkdown: toMarkdown,
    slugify: slugify,
    summarize: summarize,
    SLUG_RE: SLUG_RE,
    KEY_ORDER: KEY_ORDER,
    CTA: CTA,
    ctaHtml: ctaHtml,
    plainText: plainText
  };
})();
