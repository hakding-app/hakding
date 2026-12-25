/* 학딩 맞춤 학원 지도·경로 — index.html 맞춤 학원 결과 화면에서만 불러옴 (window.HakMap.mount)
   지도: 카카오맵 키가 코드에 없어 Leaflet 1.9.4 + OpenStreetMap 타일 (채도를 낮춰 마커·경로가 잘 보이게)
   위치: 아파트는 apt_coords.js(단지 좌표표, 같이 불러옴)에서 먼저 찾고, 없을 때와 학원 주소는 Nominatim
   주변 중·고등학교: Overpass · 자차 경로: OSRM 공개 서버
   대중교통: 무료 실시간 API가 없어 직선거리로 어림한 추정치 (화면에 '추정치' 표기)
   좌표·경로는 이 브라우저 localStorage에 캐시해서 같은 곳을 다시 묻지 않음. 서버에는 저장하지 않음 */
(function () {
  "use strict";
  const LF = {
    css: ["https://unpkg.com/leaflet@1.9.4/dist/leaflet.css", "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY="],
    js: ["https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo="]
  };
  const ULSAN = [35.5384, 129.3114];                 // 위치를 하나도 못 찾았을 때 보여 줄 기본 화면 (울산 시내)
  const VIEWBOX = "128.95,35.75,129.50,35.30";       // Nominatim 검색을 울산 범위 안으로 묶음
  const RANK_C = ["#E8756A", "#6FA3D8", "#5CC9A0"];   // 1·2·3순위 원 색
  const C_HOME = "#F2B544", C_CAR = "#9B7BD8", C_BUS = "#E8A558";
  const DAY = 864e5, GEO_TTL = 60 * DAY, MISS_TTL = 7 * DAY, ROUTE_TTL = 14 * DAY;

  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get(k) { try { const o = JSON.parse(localStorage.getItem("hakding_hm_" + k) || "null"); return o && o.e > Date.now() ? o : null; } catch (e) { return null; } },
    set(k, v, ttl) { try { localStorage.setItem("hakding_hm_" + k, JSON.stringify({ v, e: Date.now() + ttl })); } catch (e) {} }
  };
  const hav = (a, b) => {                            // 두 좌표 사이 직선거리(km)
    const R = 6371, r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  const r5 = (m) => Math.max(5, Math.round(m / 5) * 5);
  const fmtKm = (km) => (km < 1 ? Math.round(km * 1000) + "m" : km.toFixed(1) + "km");

  /* ---------- 불러오기 ---------- */
  let lfP = null;
  function loadLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    return lfP || (lfP = new Promise((ok, no) => {
      const l = document.createElement("link"); l.rel = "stylesheet"; l.href = LF.css[0]; l.integrity = LF.css[1]; l.crossOrigin = "";
      document.head.appendChild(l);
      const s = document.createElement("script"); s.src = LF.js[0]; s.integrity = LF.js[1]; s.crossOrigin = "";
      s.onload = () => ok(window.L); s.onerror = () => { lfP = null; s.remove(); no(new Error("leaflet")); };
      document.head.appendChild(s);
    }));
  }
  let aptP = null;
  function loadAptCoords() {                         // 실패해도 null로 끝냄 (그때는 Nominatim으로)
    if (window.HAK_APT) return Promise.resolve(window.HAK_APT);
    return aptP || (aptP = new Promise((ok) => {
      const s = document.createElement("script"); s.src = "apt_coords.js?v=20261225";
      s.onload = () => ok(window.HAK_APT || null); s.onerror = () => { aptP = null; s.remove(); ok(null); };
      document.head.appendChild(s);
    }));
  }
  // 열쇠 규칙은 build_apt_coords.py 의 norm()|dong() 과 같아야 함
  const aptName = (s) => String(s || "").replace(/\([^)]*\)|\s/g, "").replace(/아파트$/, "").toLowerCase();
  function aptLookup(T, name, dong) {                // 이름+동으로 찾고, 동이 안 맞으면 이름이 하나뿐일 때만
    if (!T || !name) return null;
    const n = aptName(name), hit = T[n + "|" + String(dong || "").trim()];
    if (hit) return hit;
    const ks = Object.keys(T).filter((k) => k.slice(0, k.indexOf("|")) === n);
    return ks.length === 1 ? T[ks[0]] : null;
  }
  async function getJSON(url, opt, ms) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms || 9000);
    try { const r = await fetch(url, Object.assign({}, opt, { signal: ac.signal })); if (!r.ok) throw new Error(String(r.status)); return await r.json(); }
    finally { clearTimeout(t); }
  }

  /* ---------- 위치 찾기 (Nominatim: 1초에 1번까지) ---------- */
  let nomQ = Promise.resolve();
  function nominatim(q) {
    const run = nomQ.then(() => getJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=kr&accept-language=ko&bounded=1&viewbox=${VIEWBOX}&q=${encodeURIComponent(q)}`));
    nomQ = run.catch(() => {}).then(() => new Promise((r) => setTimeout(r, 1100)));
    return run;
  }
  async function geocode(qs) {                       // 후보 문구를 차례로 찾아 첫 좌표, 다 못 찾으면 null
    for (const q of qs) {
      if (!q) continue;
      const c = store.get("g:" + q);
      if (c) { if (c.v) return c.v; continue; }
      try {
        const r = await nominatim(q);
        const hit = r && r[0] ? [Number(r[0].lat), Number(r[0].lon)] : 0;
        store.set("g:" + q, hit, hit ? GEO_TTL : MISS_TTL);
        if (hit) return hit;
      } catch (e) { /* 네트워크 실패는 캐시하지 않음 */ }
    }
    return null;
  }
  const cleanAddr = (a) => String(a || "").replace(/\([^)]*\)/g, " ").split(",")[0].replace(/\s\d+층.*$/, "").replace(/\s+/g, " ").trim();
  const withCity = (s) => (s && !/울산/.test(s) ? "울산 " + s : s);
  // '중앙동 학원가'처럼 번지가 없는 주소는 엉뚱한 곳을 찍기 쉬워서, 번지·건물번호가 있을 때만 찾음
  const acadQueries = (a) => { const c = cleanAddr(a.address); return /\d/.test(c) ? [withCity(c)] : []; };

  /* ---------- 주변 중·고등학교 (Overpass) ---------- */
  async function schoolsNear(c, radius) {
    const k = "s:" + c.map((x) => x.toFixed(3)).join(",") + ":" + radius;
    const hit = store.get(k); if (hit) return hit.v;
    const q = `[out:json][timeout:15];nwr["amenity"="school"](around:${radius},${c[0]},${c[1]});out center 120;`;
    const r = await getJSON("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" } }, 16000);
    const seen = new Set();
    const out = (r.elements || []).map((e) => ({
      n: ((e.tags && (e.tags["name:ko"] || e.tags.name)) || "").trim(),
      p: e.lat != null ? [e.lat, e.lon] : e.center ? [e.center.lat, e.center.lon] : null
    })).filter((s) => s.p && /(중학교|고등학교)$/.test(s.n.replace(/\s/g, "")) && !seen.has(s.n) && seen.add(s.n))
      .map((s) => Object.assign(s, { d: hav(c, s.p) })).sort((a, b) => a.d - b.d).slice(0, 30);
    store.set(k, out, GEO_TTL);
    return out;
  }

  /* ---------- 경로 ---------- */
  async function drive(a, b) {                       // 자차: OSRM(막히지 않을 때 기준). 실패하면 직선 1.35배 · 시속 25km 추정
    const k = "r:" + a.concat(b).map((x) => x.toFixed(4)).join(",");
    const hit = store.get(k); if (hit) return hit.v;
    try {
      const r = await getJSON(`https://router.project-osrm.org/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=simplified&geometries=geojson`, null, 10000);
      const rt = r.routes && r.routes[0]; if (!rt) throw new Error("no route");
      // 공개 서버 시간은 신호 대기를 거의 넣지 않아 도심에선 짧게 나옴 → 도심 평균 시속 28km보다 빠르지 않게 보정
      const km = rt.distance / 1000;
      const v = { km, min: Math.max(rt.duration / 60, (km / 28) * 60), line: rt.geometry.coordinates.map(([x, y]) => [y, x]), est: false };
      store.set(k, v, ROUTE_TTL);
      return v;
    } catch (e) {
      const km = hav(a, b) * 1.35;
      return { km, min: (km / 25) * 60, line: null, est: true };
    }
  }
  // 대중교통 추정: 정류장까지 걷기 5분 + 기다림 8분 + 버스(직선 1.4배, 시속 17km) + 내려서 걷기 5분. 900m 안이면 도보
  function transit(a, b) {
    const d = hav(a, b);
    if (d < 0.9) return { walk: true, km: d * 1.25, min: ((d * 1.25) / 4.5) * 60 };
    return { walk: false, km: d * 1.4, min: 18 + ((d * 1.4) / 17) * 60 };
  }
  function curve(a, b, bend) {                       // 두 점 사이 휜 선
    const dx = b[0] - a[0], dy = b[1] - a[1], c = [(a[0] + b[0]) / 2 - dy * bend, (a[1] + b[1]) / 2 + dx * bend];
    return Array.from({ length: 33 }, (_, i) => { const t = i / 32, u = 1 - t; return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]; });
  }

  /* ---------- 화면 ---------- */
  const CSS = `
.hm-card{gap:10px}
.hm-box{position:relative;border-radius:14px;overflow:hidden;border:1px solid var(--line,#E3E8EC)}
.hm-map{height:360px;background:#EEF3EC}
.hm-map .leaflet-tile-pane{filter:saturate(.45) brightness(1.06) contrast(.92)}
.hm-panel{position:absolute;top:10px;left:10px;z-index:500;width:230px;background:rgba(46,58,70,.93);color:#fff;border-radius:12px;padding:12px;font-size:12.5px;box-shadow:0 4px 14px rgba(0,0,0,.18)}
.hm-panel h3{margin:0 0 8px;font-size:13.5px;text-align:center;line-height:1.35}
.hm-panel hr{border:0;border-top:1px solid rgba(255,255,255,.18);margin:8px 0}
.hm-bar{display:flex;align-items:center;gap:6px;margin:6px 0}
.hm-bar span.k{width:52px;flex:none;color:#D5DCE3}
.hm-bar i{display:block;height:22px;border-radius:3px;min-width:6px}
.hm-bar b{white-space:nowrap}
.hm-est{display:inline-block;margin-left:4px;padding:0 5px;border-radius:5px;background:#E8A558;color:#2E3A46;font-size:10.5px;font-weight:800;vertical-align:1px}
.hm-panel p{margin:6px 0 0;color:#C3CCD5;font-size:11px;line-height:1.45}
.hm-pick{display:flex;gap:6px;flex-wrap:wrap}
.hm-pick button{display:flex;align-items:center;gap:6px;border:1px solid var(--line,#E3E8EC);background:#fff;border-radius:999px;padding:6px 11px;font-size:13px;cursor:pointer;max-width:100%}
.hm-pick button i{width:10px;height:10px;border-radius:5px;flex:none}
.hm-pick button.on{border-color:#2E3A46;background:#2E3A46;color:#fff;font-weight:700}
.hm-pick button.off{opacity:.55}
.hm-pick button span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hm-pin{width:74px;height:74px;margin:-37px 0 0 -37px;border-radius:50%;background:var(--c);border:3px solid rgba(255,255,255,.85);box-shadow:0 2px 8px rgba(0,0,0,.2);color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;font-size:11px;line-height:1.25;padding:4px;box-sizing:border-box;text-shadow:0 1px 2px rgba(0,0,0,.25);cursor:pointer}
.hm-pin b{font-size:12.5px}
.hm-pin span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:keep-all}
.hm-pin.sel{border-color:#2E3A46;transform:scale(1.08)}
.hm-pin.home{width:82px;height:82px;margin:-41px 0 0 -41px;color:#3B2C08;text-shadow:none}
.hm-sch{transform:translate(-50%,-130%);white-space:nowrap;background:rgba(255,255,255,.92);border:1px solid #B8C4CF;color:#3C4B59;border-radius:6px;padding:1px 5px;font-size:10.5px;font-weight:700;pointer-events:none}
.hm-arrow{width:0;height:0;margin:-7px 0 0 -7px;border-left:14px solid var(--c);border-top:7px solid transparent;border-bottom:7px solid transparent;transform-origin:7px 7px}
.hm-legend{display:flex;gap:12px;flex-wrap:wrap;font-size:12px;color:var(--ink3,#6B7684)}
.hm-legend i{display:inline-block;width:10px;height:10px;border-radius:5px;margin-right:4px;vertical-align:-1px}
.hm-legend i.ln{width:18px;height:4px;border-radius:2px}
@media (max-width:520px){.hm-map{height:300px}.hm-panel{position:static;width:auto;border-radius:0}.hm-pin{width:62px;height:62px;margin:-31px 0 0 -31px;font-size:10px}.hm-pin.home{width:68px;height:68px;margin:-34px 0 0 -34px}}
@media (min-width:900px){.hm-map{height:440px}}`;
  function injectCss() {
    if (document.getElementById("hm-css")) return;
    const s = document.createElement("style"); s.id = "hm-css"; s.textContent = CSS; document.head.appendChild(s);
  }

  let live = null;                                    // 지금 떠 있는 지도 (다시 그리면 새로 만듦)
  async function mount(el, ctx, st) {
    if (!el) return;
    if (live) { try { live.map.remove(); } catch (e) {} live = null; }
    injectCss();
    const acs = (ctx.academies || []).map((a, i) => Object.assign({}, a, { c: RANK_C[i % RANK_C.length], p: null }));
    el.innerHTML = `
      <div class="row between"><h2>지도로 보기</h2><span class="xs muted hm-st">위치를 찾는 중…</span></div>
      <div class="hm-box"><div class="hm-map" aria-label="우리 아파트와 주변 학교·추천 학원 지도"></div><div class="hm-panel"><h3>경로를 준비하고 있어요</h3></div></div>
      <div class="hm-pick">${acs.map((a) => `<button type="button" data-hm="${esc(a.id)}"><i style="background:${a.c}"></i><span>${a.rank}순위 ${esc(a.name)}</span></button>`).join("")}</div>
      <div class="hm-legend"><span><i style="background:${C_HOME}"></i>우리 아파트</span><span><i style="background:#8DA0B3"></i>주변 중·고등학교</span><span><i class="ln" style="background:${C_CAR}"></i>자차</span><span><i class="ln" style="background:${C_BUS}"></i>대중교통(추정치)</span></div>
      <p class="xs muted">우리 아파트 위치는 공동주택 단지 공개 자료로 만든 좌표표에서 찾아요. 학원 위치·경로는 OpenStreetMap 공개 자료로 찾고, 찾은 좌표는 이 브라우저에만 기억해요. 자차 시간은 도심 평균 속도로 어림했고(하원 시간대 정체 미반영), 대중교통은 실시간 정보가 아닌 어림값이에요.</p>`;
    const $ = (s) => el.querySelector(s), status = (t) => { const s = $(".hm-st"); if (s) s.textContent = t; };
    const panel = $(".hm-panel");

    let L;
    try { L = await loadLeaflet(); } catch (e) {
      $(".hm-box").innerHTML = `<div class="empty" style="padding:28px 12px">지도를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.<br>추천 목록은 아래에서 그대로 볼 수 있어요.</div>`;
      status(""); return;
    }
    if (!el.isConnected) return;
    const map = L.map($(".hm-map"), { zoomControl: false, scrollWheelZoom: false, fadeAnimation: false }).setView(ULSAN, 12);
    L.control.zoom({ position: "topright" }).addTo(map);  // 왼쪽 위는 경로 패널 자리
    const me = { el, map }; live = me;
    const alive = () => live === me && el.isConnected;
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    setTimeout(() => alive() && map.invalidateSize(), 60);

    const pin = (p, cls, color, html, z) => L.marker(p, { icon: L.divIcon({ className: "", html: `<div class="hm-pin ${cls}" style="--c:${color}">${html}</div>`, iconSize: [0, 0] }), zIndexOffset: z || 0, keyboard: false });
    const routeLayer = L.layerGroup().addTo(map);
    const arrow = (line, color) => {                  // 선 끝 화살촉 (메르카토르라 각도는 확대해도 그대로)
      const a = map.project(line[line.length - 3], 15), b = map.project(line[line.length - 1], 15);
      const deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      return L.marker(line[line.length - 1], { icon: L.divIcon({ className: "", html: `<div class="hm-arrow" style="--c:${color};transform:rotate(${deg}deg)"></div>`, iconSize: [0, 0] }), interactive: false, keyboard: false });
    };

    // 1) 우리 아파트 (없으면 동네 중심, 그것도 없으면 울산 시내)
    let home = null, homeKind = "";
    if (ctx.apt) home = aptLookup(await loadAptCoords(), ctx.apt, ctx.aptDong);
    if (home) homeKind = "apt";
    else if (ctx.apt) { home = await geocode([`울산 ${ctx.dong || ""} ${ctx.apt}`.replace(/\s+/g, " "), `울산 ${ctx.apt}`, /아파트$/.test(ctx.apt) ? "" : `울산 ${ctx.apt} 아파트`]); if (home) homeKind = "apt"; }
    if (!home && ctx.dong) { home = await geocode([`울산 ${ctx.dong}`]); if (home) homeKind = "dong"; }
    if (!alive()) return;
    if (home) {
      L.circle(home, { radius: homeKind === "apt" ? 1000 : 1500, color: "#7FA6C9", weight: 1.5, fillColor: "#AFC8DE", fillOpacity: 0.28, interactive: false }).addTo(map);
      pin(home, "home", C_HOME, `<b>${homeKind === "apt" ? "우리 아파트" : "우리 동네"}</b>${homeKind === "dong" ? "<span>대략 위치</span>" : ""}`, 1000).addTo(map);
      map.setView(home, 14);
    }

    // 2) 주변 중·고등학교 (아파트·동네 위치를 알 때만)
    if (home) schoolsNear(home, homeKind === "apt" ? 2000 : 2500).then((list) => {
      if (!alive()) return;
      list.forEach((s, i) => {
        L.circleMarker(s.p, { radius: 5, color: "#fff", weight: 1.5, fillColor: "#8DA0B3", fillOpacity: 1 }).bindTooltip(esc(s.n), { direction: "top" }).addTo(map);
        if (i < 8) L.marker(s.p, { icon: L.divIcon({ className: "", html: `<div class="hm-sch">${esc(s.n)}</div>`, iconSize: [0, 0] }), interactive: false, keyboard: false }).addTo(map);
      });
    }).catch(() => {});

    // 3) 추천 학원 (주소로 찾고, 못 찾으면 지도에서 뺌)
    const fit = () => {
      const pts = acs.filter((a) => a.p).map((a) => a.p).concat(home ? [home] : []);
      if (pts.length > 1) map.fitBounds(pts, { padding: [46, 46], maxZoom: 15 });
      else if (pts.length) map.setView(pts[0], 15);
    };
    for (const a of acs) {
      a.p = await geocode(acadQueries(a));
      if (!alive()) return;
      if (a.p) {
        a.m = pin(a.p, "", a.c, `<b>${a.rank}순위</b><span>${esc(a.name)}</span>`, 500).addTo(map);
        a.m.on("click", () => select(a.id));
      }
    }
    fit();
    const miss = acs.filter((a) => !a.p).length;
    el.querySelectorAll(".hm-pick button").forEach((b) => { const a = acs.find((x) => String(x.id) === b.dataset.hm); if (a && !a.p) { b.classList.add("off"); b.title = "주소로 위치를 찾지 못했어요"; } });
    status(!home && !acs.some((a) => a.p) ? "위치를 찾지 못했어요" : miss ? `위치를 못 찾은 학원 ${miss}곳은 지도에서 뺐어요` : "");

    // 4) 학원 하나 골라 경로
    let token = 0;
    async function select(id) {
      const a = acs.find((x) => String(x.id) === String(id)); if (!a) return;
      st.mapSel = a.id;
      el.querySelectorAll(".hm-pick button").forEach((b) => b.classList.toggle("on", b.dataset.hm === String(a.id)));
      acs.forEach((x) => x.m && x.m.getElement() && x.m.getElement().firstChild.classList.toggle("sel", x === a));
      routeLayer.clearLayers();
      if (!a.p) { panel.innerHTML = `<h3>${esc(a.name)}</h3><p>주소로 위치를 찾지 못해 경로를 그릴 수 없어요. 학원 정보에 도로명 주소(번지까지)를 채워 주시면 지도에 나와요.</p>`; return; }
      if (!home) { panel.innerHTML = `<h3>${esc(a.name)}</h3><p>우리 아파트 위치를 알면 자차·대중교통 시간을 보여 드려요. 내 정보에서 아파트를, 또는 '우리 동네'를 넣어 주세요.</p>`; map.setView(a.p, 15); return; }
      const my = ++token;
      panel.innerHTML = `<h3>우리 ${homeKind === "apt" ? "아파트" : "동네"} → ${esc(a.name)}</h3><p>경로를 계산하고 있어요…</p>`;
      const car = await drive(home, a.p), bus = transit(home, a.p);
      if (my !== token || !alive()) return;
      const carLine = car.line || curve(home, a.p, 0.16), busLine = curve(home, a.p, -0.24);
      L.polyline(busLine, { color: C_BUS, weight: 5, opacity: 0.85, dashArray: "2 9", lineCap: "round", interactive: false }).addTo(routeLayer);
      arrow(busLine, C_BUS).addTo(routeLayer);
      L.polyline(carLine, { color: "#fff", weight: 9, opacity: 0.7, interactive: false }).addTo(routeLayer);
      L.polyline(carLine, { color: C_CAR, weight: 6, opacity: 0.85, dashArray: car.line ? null : "10 8", interactive: false }).addTo(routeLayer);
      arrow(carLine, C_CAR).addTo(routeLayer);
      const carMin = r5(car.min), bLo = r5(bus.min * 0.85), bHi = r5(bus.min * 1.2), max = Math.max(carMin, bHi);
      const w = (m) => Math.round((m / max) * 120);
      panel.innerHTML = `<h3>우리 ${homeKind === "apt" ? "아파트" : "동네"} → ${esc(a.name)}</h3><hr>
        <div class="hm-bar"><span class="k">자차</span><i style="width:${w(carMin)}px;background:${C_CAR}"></i><b>약 ${carMin}분</b>${car.est ? '<span class="hm-est">추정치</span>' : ""}</div>
        <div class="hm-bar"><span class="k">${bus.walk ? "걸어서" : "대중교통"}</span><i style="width:${w(bHi)}px;background:${C_BUS}"></i><b>${bLo === bHi ? "약 " + bHi : bLo + "~" + bHi}분</b><span class="hm-est">추정치</span></div>
        <p>자차 ${fmtKm(car.km)}${car.est ? " (직선거리로 어림)" : " 실제 도로 경로 · 시간은 도심 평균 속도로 보정"} · 하원 시간대엔 더 걸릴 수 있어요.<br>${bus.walk ? "가까워서 걸어가는 시간으로 어림했어요." : "대중교통은 정류장까지 걷기·기다림을 넣어 직선거리로 어림한 값이에요. 실제 노선은 버스 앱에서 확인해 주세요."}</p>`;
      map.fitBounds(L.latLngBounds(carLine.concat(busLine)), { padding: [40, 40], paddingTopLeft: window.innerWidth > 520 ? [250, 40] : [40, 40], maxZoom: 16 });
    }
    el.querySelectorAll(".hm-pick button").forEach((b) => b.addEventListener("click", () => select(b.dataset.hm)));
    const first = acs.find((a) => String(a.id) === String(st.mapSel)) || acs.find((a) => a.p) || acs[0];
    if (first) select(first.id); else panel.innerHTML = `<h3>추천 학원이 없어요</h3>`;
  }

  window.HakMap = { mount };
})();
