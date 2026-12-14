/* 학딩 편집기 — 저장 층 (HK.store)
 * GitHub 저장소(content/posts)를 읽고 쓰고, 기기 안 자동 임시 보관을 맡는다.
 * hakding.com 이 아니거나 ?demo=1 이면 demo 모드: 모든 저장이 이 브라우저(localStorage)에만 된다.
 * 토큰은 화면·콘솔·주소창에 절대 내보내지 않는다 (오류 메시지에도 넣지 않음).
 * 필요한 전역: HK.md (md.js), jsyaml.
 */
(function () {
  "use strict";
  var HK = window.HK = window.HK || {};

  var REPO = "hakding-app/hakding";
  var BRANCH = "main";
  var AUTH_BASE = "https://hakding-cms-auth.igkim82.workers.dev";
  var AUTH_ORIGIN = new URL(AUTH_BASE).origin;
  var API = "https://api.github.com";
  var POSTS_DIR = "content/posts";
  var IMAGES_DIR = "content/posts/images";
  var K_TOKEN = "hakding-editor.token";
  var K_USER = "hakding-editor.user";
  var K_SKIP_SVELTIA = "hakding-editor.skip-sveltia";
  var K_DEMO = "hakding-editor.demo";
  var K_AUTOSAVE = "hakding-editor.autosave.";
  var K_SVELTIA = "sveltia-cms.user";
  var DEFAULT_CATEGORIES = [
    { key: "middle-school", name: "중학교 배정·학군" },
    { key: "high-school", name: "고교 내신·입시제도" },
    { key: "academy", name: "학원 고르기" },
    { key: "elementary", name: "초등 학부모 실전" }
  ];

  var host = location.hostname;
  var demoParam = /(?:^|[?&])demo=1(?:&|$)/.test(location.search.replace(/^\?/, ""));
  var mode = (demoParam || (host !== "hakding.com" && host !== "www.hakding.com")) ? "demo" : "github";

  var store = HK.store = {
    mode: mode,
    REPO: REPO,
    BRANCH: BRANCH,
    AUTH_BASE: AUTH_BASE,
    onAuthLost: function () {}
  };

  // ---------------------------------------------------------------- 작은 도구

  function ls(op, key, val) {
    try {
      if (op === "get") return localStorage.getItem(key);
      if (op === "set") { localStorage.setItem(key, val); return true; }
      if (op === "del") { localStorage.removeItem(key); return true; }
    } catch (e) {}
    return op === "get" ? null : false;
  }

  function fail(message, code, status) {
    var e = new Error(message);
    if (code) e.code = code;
    if (status) e.status = status;
    return e;
  }

  // 비가역 지문 (토큰 원문은 남기지 않음)
  function fingerprint(s) {
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36) + "." + s.length;
  }

  function encPath(p) { return String(p).split("/").map(encodeURIComponent).join("/"); }

  // UTF-8 ↔ base64 (한글 안전)
  function bytesToB64(bytes) {
    var bin = "", CH = 0x8000;
    for (var i = 0; i < bytes.length; i += CH) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    }
    return btoa(bin);
  }
  function utf8ToB64(str) { return bytesToB64(new TextEncoder().encode(String(str))); }
  function b64ToUtf8(b64) {
    var bin = atob(String(b64 || "").replace(/\s/g, ""));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  }
  store._b64 = { encode: utf8ToB64, decode: b64ToUtf8, fromBytes: bytesToB64 };

  // 병렬 n개씩
  function pool(items, n, fn) {
    var out = new Array(items.length), i = 0;
    function worker() {
      if (i >= items.length) return Promise.resolve();
      var k = i++;
      return Promise.resolve().then(function () { return fn(items[k], k); })
        .then(function (r) { out[k] = r; }, function (e) { out[k] = { error: e }; })
        .then(worker);
    }
    var ws = [];
    for (var w = 0; w < Math.min(n, items.length); w++) ws.push(worker());
    return Promise.all(ws).then(function () { return out; });
  }

  // ---------------------------------------------------------------- 로그인

  var memUser = null;
  var demoLoggedIn = true;
  try { memUser = JSON.parse(ls("get", K_USER) || "null"); } catch (e) { memUser = null; }

  function sveltiaToken() {
    var raw = ls("get", K_SVELTIA);
    if (!raw) return "";
    try {
      var t = (JSON.parse(raw) || {}).token || "";
      if (!t || ls("get", K_SKIP_SVELTIA) === fingerprint(t)) return "";
      return t;
    } catch (e) { return ""; }
  }
  function getToken() { return ls("get", K_TOKEN) || sveltiaToken(); }

  function clearAuth() {
    var own = ls("get", K_TOKEN);
    if (own) ls("del", K_TOKEN);
    else {
      var sv = sveltiaToken();
      if (sv) ls("set", K_SKIP_SVELTIA, fingerprint(sv)); // 만료된 /admin 토큰은 다시 쓰지 않음
    }
    ls("del", K_USER);
    memUser = null;
  }

  store.isLoggedIn = function () {
    if (mode === "demo") return demoLoggedIn;
    return !!getToken();
  };

  store.user = function () {
    if (mode === "demo") return demoLoggedIn ? { login: "demo", name: "데모", avatar: "" } : null;
    return getToken() ? memUser : null;
  };

  store.logout = function () {
    if (mode === "demo") { demoLoggedIn = false; return; }
    ls("del", K_TOKEN);
    ls("del", K_USER);
    var sv = sveltiaToken();
    if (sv) ls("set", K_SKIP_SVELTIA, fingerprint(sv));
    memUser = null;
    postsCache = null;
  };

  function fetchUser() {
    return api("GET", "/user").then(function (u) {
      memUser = { login: u.login, name: u.name || u.login, avatar: u.avatar_url || "" };
      ls("set", K_USER, JSON.stringify(memUser));
      return memUser;
    });
  }

  // 저장된 토큰이 아직 살아 있는지 확인하고 사용자 정보를 돌려줌 (없으면 null)
  store.whoami = function () {
    if (mode === "demo") return Promise.resolve(store.user());
    if (!getToken()) return Promise.resolve(null);
    return fetchUser().catch(function (e) {
      if (e.code === "auth") return null;
      throw e;
    });
  };

  var pendingLogin = null;
  store.login = function () {
    if (mode === "demo") { demoLoggedIn = true; return Promise.resolve(store.user()); }
    if (pendingLogin) pendingLogin.cancel(fail("새 로그인 창을 열었어요", "superseded"));
    return new Promise(function (resolve, reject) {
      var url = AUTH_BASE + "/auth?provider=github&site_id=" + encodeURIComponent(location.hostname) +
        "&scope=" + encodeURIComponent("repo,user");
      var popup = window.open(url, "hk-auth", "width=600,height=720");
      if (!popup) { reject(fail("팝업이 막혔어요. 이 사이트의 팝업을 허용해 주세요", "popup")); return; }
      var done = false;
      var timer = setTimeout(function () { finish(fail("로그인 시간이 지났어요. 다시 시도해 주세요", "timeout")); }, 10 * 60 * 1000);
      function finish(err, user) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        window.removeEventListener("message", onMsg);
        pendingLogin = null;
        if (err) reject(err); else resolve(user);
      }
      function onMsg(e) {
        if (e.origin !== AUTH_ORIGIN || typeof e.data !== "string") return;
        if (e.data === "authorizing:github") {
          if (e.source) e.source.postMessage("authorizing:github", e.origin);
          return;
        }
        var m = /^authorization:github:(success|error):([\s\S]*)$/.exec(e.data);
        if (!m) return;
        var payload = {};
        try { payload = JSON.parse(m[2]) || {}; } catch (x) { payload = {}; }
        if (m[1] === "success" && payload.token) {
          ls("set", K_TOKEN, payload.token);
          ls("del", K_SKIP_SVELTIA);
          payload = null;
          postsCache = null;
          fetchUser().then(function (u) { finish(null, u); }, function (x) { finish(x); });
        } else {
          finish(fail(payload.message || "로그인에 실패했어요", "denied"));
        }
      }
      window.addEventListener("message", onMsg);
      pendingLogin = { cancel: function (err) { finish(err); } };
    });
  };

  // ---------------------------------------------------------------- GitHub API

  function api(method, path, body) {
    var token = getToken();
    if (!token) return Promise.reject(fail("로그인이 필요해요", "auth", 401));
    var headers = { "Authorization": "token " + token, "Accept": "application/vnd.github+json" };
    var init = { method: method, headers: headers, cache: "no-store" };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    token = null;
    return fetch(API + path, init).then(function (res) {
      return res.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
        if (res.ok) return data;
        if (res.status === 401) {
          clearAuth();
          try { store.onAuthLost(); } catch (e) {}
          throw fail("로그인이 만료됐어요. 다시 로그인해 주세요", "auth", 401);
        }
        var msg = (data && data.message) || ("GitHub 오류 " + res.status);
        var code = res.status === 404 ? "notfound" : res.status === 403 ? "forbidden" : "http";
        throw fail(msg, code, res.status);
      });
    }, function () {
      throw fail("인터넷 연결을 확인해 주세요", "network");
    });
  }
  store._api = function (method, path, body) { return api(method, path, body); };

  function contentsUrl(path) {
    return "/repos/" + REPO + "/contents/" + encPath(path);
  }

  function getFile(path) {
    return api("GET", contentsUrl(path) + "?ref=" + BRANCH).then(function (d) {
      if (!d || Array.isArray(d)) throw fail("파일이 아니에요: " + path, "notfile");
      if (d.encoding === "base64" && d.content != null && d.content !== "") {
        return { path: d.path, sha: d.sha, text: b64ToUtf8(d.content) };
      }
      // 1MB 넘는 파일은 contents 에 내용이 없음 → blob 으로
      return api("GET", "/repos/" + REPO + "/git/blobs/" + d.sha).then(function (b) {
        return { path: d.path, sha: d.sha, text: b64ToUtf8(b.content) };
      });
    });
  }

  function putFile(path, b64, sha, message) {
    var body = { message: message, content: b64, branch: BRANCH };
    if (sha) body.sha = sha;
    return api("PUT", contentsUrl(path), body);
  }

  // ---------------------------------------------------------------- 글 목록·읽기·저장

  var postsCache = null;
  var metaBySha = {};

  function summaryOf(path, sha, text) {
    var meta = {};
    try { meta = HK.md.parse(text).meta || {}; } catch (e) { meta = {}; }
    function s(v) { return v == null ? "" : String(v); }
    return {
      path: path,
      file: path.split("/").pop(),
      sha: sha,
      title: s(meta.title) || path.split("/").pop(),
      slug: s(meta.slug),
      status: s(meta.status) || "draft",
      date: s(meta.date),
      updated: s(meta.updated),
      category: s(meta.category),
      home: s(meta.home) || "none"
    };
  }

  function byDateDesc(a, b) {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return a.path < b.path ? 1 : -1;
  }

  store.listPosts = function (refresh) {
    if (postsCache && !refresh) return Promise.resolve(postsCache.slice());
    if (mode === "demo") {
      var map = demoMap();
      postsCache = Object.keys(map).filter(function (p) { return /\.md$/.test(p); }).map(function (p) {
        return summaryOf(p, demoSha(map[p]), map[p]);
      }).sort(byDateDesc);
      return Promise.resolve(postsCache.slice());
    }
    return api("GET", contentsUrl(POSTS_DIR) + "?ref=" + BRANCH).then(function (list) {
      var files = (list || []).filter(function (f) { return f.type === "file" && /\.md$/i.test(f.name); });
      return pool(files, 6, function (f) {
        if (metaBySha[f.sha]) return metaBySha[f.sha];
        // 내용이 같으면 sha 가 같으므로 blob 은 sha 로 받아 캐시
        return api("GET", "/repos/" + REPO + "/git/blobs/" + f.sha).then(function (b) {
          var item = summaryOf(f.path, f.sha, b64ToUtf8(b.content));
          metaBySha[f.sha] = item;
          return item;
        });
      }).then(function (items) {
        var authErr = null;
        items = items.filter(function (it) {
          if (it && it.error) { if (it.error.code === "auth") authErr = it.error; return false; }
          return !!it;
        });
        if (authErr) throw authErr;
        postsCache = items.sort(byDateDesc);
        return postsCache.slice();
      });
    });
  };

  store.loadPost = function (path) {
    path = normPostPath(path);
    if (mode === "demo") {
      var map = demoMap();
      if (!(path in map)) return Promise.reject(fail("글을 찾지 못했어요: " + path, "notfound", 404));
      return Promise.resolve({ path: path, sha: demoSha(map[path]), text: map[path] });
    }
    return getFile(path).then(function (f) { return { path: f.path, sha: f.sha, text: f.text }; });
  };

  // "2027-01-19-x" · "2027-01-19-x.md" · "content/posts/2027-01-19-x.md" 모두 받음
  function normPostPath(p) {
    p = String(p || "").replace(/^\/+/, "");
    if (p.indexOf("/") < 0) p = POSTS_DIR + "/" + p;
    if (!/\.md$/i.test(p)) p += ".md";
    return p;
  }
  store.postPath = normPostPath;

  function updateCache(path, sha, text) {
    if (!postsCache) return;
    var item = summaryOf(path, sha, text);
    metaBySha[sha] = item;
    var i;
    for (i = 0; i < postsCache.length; i++) if (postsCache[i].path === path) break;
    postsCache[i] = item;
    postsCache.sort(byDateDesc);
  }

  store.savePost = function (opt) {
    opt = opt || {};
    var path = normPostPath(opt.path);
    var text = String(opt.text == null ? "" : opt.text);
    var message = opt.message || ("글 저장: " + path.split("/").pop());
    if (!/^content\/posts\/[^\/]+\.md$/.test(path)) return Promise.reject(fail("글 경로가 올바르지 않아요: " + path, "path"));

    if (mode === "demo") {
      var map = demoMap();
      if (!opt.sha && (path in map)) return Promise.reject(fail("같은 이름의 글이 이미 있어요", "exists", 422));
      if (opt.sha && (path in map) && demoSha(map[path]) !== opt.sha) {
        return Promise.reject(fail("다른 곳에서 먼저 고친 글이에요", "conflict", 409));
      }
      map[path] = text;
      if (!demoSave(map)) return Promise.reject(fail("브라우저 저장 공간이 부족해요", "quota"));
      var sha = demoSha(text);
      updateCache(path, sha, text);
      return Promise.resolve({ path: path, sha: sha });
    }

    var check = opt.sha ? Promise.resolve() : api("GET", contentsUrl(path) + "?ref=" + BRANCH).then(function () {
      throw fail("같은 이름의 글이 이미 있어요", "exists", 422);
    }, function (e) {
      if (e.code === "notfound") return;
      throw e;
    });
    return check.then(function () {
      return putFile(path, utf8ToB64(text), opt.sha, message);
    }).then(function (res) {
      var sha = res && res.content && res.content.sha;
      updateCache(path, sha, text);
      return { path: path, sha: sha };
    }, function (e) {
      if (e.status === 409 || e.status === 422) {
        if (!opt.sha) throw fail("같은 이름의 글이 이미 있어요", "exists", e.status);
        throw fail("다른 곳에서 먼저 고친 글이에요. 새로 불러온 뒤 다시 저장해 주세요", "conflict", e.status);
      }
      throw e;
    });
  };

  // ---------------------------------------------------------------- 사진

  var MAX_W = 1600, MAX_BYTES = 1.5 * 1024 * 1024;

  function stamp() {
    var d = new Date();
    function p(n) { return (n < 10 ? "0" : "") + n; }
    var rnd = Math.random().toString(36).slice(2, 6);
    while (rnd.length < 4) rnd += "0";
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) +
      p(d.getSeconds()) + "-" + rnd;
  }

  function extOf(file) {
    var t = (file.type || "").toLowerCase();
    var m = /\.([a-z0-9]+)$/i.exec(file.name || "");
    var e = m ? m[1].toLowerCase() : "";
    if (t === "image/jpeg" || e === "jpeg") return "jpg";
    if (t === "image/png") return "png";
    if (t === "image/gif") return "gif";
    if (t === "image/webp") return "webp";
    return e || "jpg";
  }

  function loadImage(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () { resolve({ img: img, url: url }); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(fail("사진을 읽지 못했어요", "image")); };
      img.src = url;
    });
  }

  // 가로 1600px 넘거나 1.5MB 넘으면 줄여서 JPEG 0.85 (움직이는 GIF 는 그대로)
  function prepareImage(file) {
    var ext = extOf(file);
    if (ext === "gif" || ext === "svg") return Promise.resolve({ blob: file, ext: ext });
    return loadImage(file).then(function (r) {
      var w = r.img.naturalWidth, h = r.img.naturalHeight;
      if (w <= MAX_W && file.size <= MAX_BYTES) { URL.revokeObjectURL(r.url); return { blob: file, ext: ext }; }
      var scale = Math.min(1, MAX_W / w);
      var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
      var canvas = document.createElement("canvas");
      canvas.width = cw; canvas.height = ch;
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, cw, ch);
      ctx.drawImage(r.img, 0, 0, cw, ch);
      URL.revokeObjectURL(r.url);
      return new Promise(function (resolve, reject) {
        canvas.toBlob(function (b) {
          if (b) resolve({ blob: b, ext: "jpg" }); else reject(fail("사진을 줄이지 못했어요", "image"));
        }, "image/jpeg", 0.85);
      });
    });
  }

  function readAsDataURL(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fail("사진을 읽지 못했어요", "image")); };
      fr.readAsDataURL(blob);
    });
  }

  store.uploadImage = function (file) {
    if (!file || !/^image\//.test(file.type || "")) return Promise.reject(fail("사진 파일만 올릴 수 있어요", "type"));
    return prepareImage(file).then(function (r) {
      var name = (stamp() + "." + r.ext).toLowerCase();
      var url = "/blog/images/" + name;
      if (mode === "demo") {
        return readAsDataURL(r.blob).then(function (d) { return { file: name, url: url, previewUrl: d }; });
      }
      return r.blob.arrayBuffer().then(function (buf) {
        return putFile(IMAGES_DIR + "/" + name, bytesToB64(new Uint8Array(buf)), null, "사진 올림: " + name);
      }).then(function () {
        return { file: name, url: url, previewUrl: URL.createObjectURL(r.blob) };
      });
    });
  };

  // ---------------------------------------------------------------- 카테고리

  store.loadCategories = function () {
    var fallback = DEFAULT_CATEGORIES.map(function (c) { return { key: c.key, name: c.name }; });
    if (mode === "demo") return Promise.resolve(fallback);
    return getFile("content/categories.yml").then(function (f) {
      var list = jsyaml.load(f.text, { schema: jsyaml.JSON_SCHEMA });
      if (!Array.isArray(list)) return fallback;
      var out = list.filter(function (c) { return c && c.key; }).map(function (c) {
        return { key: String(c.key), name: String(c.name || c.key) };
      });
      return out.length ? out : fallback;
    }).catch(function (e) {
      if (e && e.code === "auth") throw e;
      return fallback;
    });
  };

  // ---------------------------------------------------------------- 기기 안 자동 임시 보관

  store.local = {
    save: function (key, data) {
      try {
        var d = {};
        for (var k in data) if (Object.prototype.hasOwnProperty.call(data, k)) d[k] = data[k];
        if (!d.savedAt) d.savedAt = Date.now();
        localStorage.setItem(K_AUTOSAVE + (key || "new"), JSON.stringify(d));
        return true;
      } catch (e) { return false; }
    },
    load: function (key) {
      try {
        var raw = localStorage.getItem(K_AUTOSAVE + (key || "new"));
        return raw ? JSON.parse(raw) : null;
      } catch (e) { return null; }
    },
    remove: function (key) {
      try { localStorage.removeItem(K_AUTOSAVE + (key || "new")); } catch (e) {}
    },
    // [{key, title, savedAt, data}] 최근 것부터
    list: function () {
      var out = [];
      try {
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (!k || k.indexOf(K_AUTOSAVE) !== 0) continue;
          var d = null;
          try { d = JSON.parse(localStorage.getItem(k)); } catch (e) { d = null; }
          if (!d) continue;
          out.push({ key: k.slice(K_AUTOSAVE.length), title: d.title || "", savedAt: d.savedAt || 0, data: d });
        }
      } catch (e) {}
      out.sort(function (a, b) { return (b.savedAt > a.savedAt) ? 1 : (b.savedAt < a.savedAt ? -1 : 0); });
      return out;
    }
  };

  // ---------------------------------------------------------------- demo 저장소

  function demoSha(text) { return "demo-" + fingerprint(String(text)); }

  function demoSeed() {
    var D = HK.md;
    var today = new Date();
    function ymd(d) {
      function p(n) { return (n < 10 ? "0" : "") + n; }
      return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
    }
    var t1 = ymd(today), t0 = ymd(new Date(today.getTime() - 7 * 864e5));
    var map = {};
    map[POSTS_DIR + "/" + t0 + "-demo-ulsan-middle-school-guide.md"] = D.serialize({
      title: "데모 — 울산 중학교 배정, 초5 부모가 미리 볼 것",
      slug: "demo-ulsan-middle-school-guide",
      status: "published",
      date: t0,
      updated: "",
      category: "middle-school",
      home: "none",
      description: "데모 글이에요. 표와 메모 상자, 진단기 카드가 편집기에서 어떻게 보이는지 확인해 보세요. 실제 사이트에는 올라가지 않아요.",
      tags: ["데모", "울산중학교배정"],
      thumbnail: "",
      thumbnail_alt: "",
      series: null,
      source: "editor"
    }, [
      "요즘 **초5 부모님**들이 가장 많이 묻는 건 \"우리 아파트는 어느 학교군이에요?\"예요.",
      "",
      "## 바뀐 점 세 가지",
      "",
      "- 지원 기준이 **주민등록상 사는 곳**으로 바뀌었어요",
      "- 지망은 **딱 2곳**이에요",
      "- 고를 수 있는 학교는 학교군 안뿐이에요",
      "",
      "## 학교군별로 보면",
      "",
      "| 학교군 | 초5 | 자리 |",
      "| --- | --- | --- |",
      "| 가 학교군 | 1,931~1,968명 | 1,885명 |",
      "| 나 학교군 | 454~491명 | 401명 |",
      "",
      "> [!note] 추정이에요",
      "> 제도와 학급 수가 그대로라는 가정의 추정이에요.",
      "",
      "{{ cta diag }}",
      "",
      "### 체크리스트",
      "",
      "- ☐ 우리 아파트 학교군 확인",
      "- ☑ 배정 일정 달력에 적기"
    ].join("\n"));
    map[POSTS_DIR + "/" + t1 + "-demo-draft-academy-questions.md"] = D.serialize({
      title: "데모 초안 — 학원 상담 때 물어볼 질문",
      slug: "demo-draft-academy-questions",
      status: "draft",
      date: t1,
      updated: "",
      category: "academy",
      home: "none",
      description: "쓰다 만 데모 초안이에요. 임시저장 글 목록에서 열어 이어서 써 보세요.",
      tags: ["데모"],
      thumbnail: "",
      thumbnail_alt: "",
      series: null,
      source: "editor"
    }, "상담 가기 전에 이 질문들만 적어 가세요.\n\n## 꼭 물어볼 것\n\n1. 한 반 인원은 몇 명인가요?\n2. 레벨은 무엇으로 나누나요?");
    return map;
  }

  function demoMap() {
    var raw = ls("get", K_DEMO), map = null;
    try { map = raw ? JSON.parse(raw) : null; } catch (e) { map = null; }
    if (!map || typeof map !== "object") {
      map = demoSeed();
      demoSave(map);
    }
    return map;
  }
  function demoSave(map) { return ls("set", K_DEMO, JSON.stringify(map)); }
  store.demoReset = function () { ls("del", K_DEMO); postsCache = null; };
})();
