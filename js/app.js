/* 桃過一劫 demo — map, layers, location profile and the report flow. */
(function () {
  "use strict";
  var K = window.SVGKit;
  var USERS = ["行人", "機車", "汽車", "自行車", "公車乘客"];
  var CATS = ["視線被擋", "號誌時間太短", "待轉區讓人困惑", "標線看不清楚", "沒有人行空間", "車速太快", "違停擋住視線", "大車進出", "路面不平"];
  var STAGES = ["收集中", "已收到", "現勘中", "已排程", "改善中", "已改善"];
  var TIMES = [["上學上班尖峰", 8], ["白天", 13], ["下班尖峰", 18], ["夜間", 22]];
  var SEVERITY = ["感覺不安", "差點發生事故", "曾經擦撞"];
  var PRAISE_OPTS = ["標線變清楚", "號誌時間變長", "人行空間變好", "違停變少", "其他"];
  var COLORS = ["#C46A00", "#1D5C8A", "#2B7A57", "#B23F2C", "#7B4E9E", "#E2B11B"];
  var QUAD = {
    priority: { name: "危險", short: "危險", v: "--q-priority", desc: "事故多，市府已經看得到。" },
    prevent: { name: "潛在危險", short: "潛在", v: "--q-prevent", desc: "事故比附近的路口少，但很多人覺得危險，可以先去看。" },
    calm: { name: "較少人反映", short: "較少", v: "--q-calm", desc: "事故比較少，說危險的人也比較少。不代表安全。" }
  };
  var CARE_TEXT = { many: "很多人關心這裡", some: "有人關心這裡", few: "回報還少：資訊不足，不代表安全" };
  var ROUTE = {
    district: { name: "各區排行", tag: "", desc: function () { return "每個行政區自己的前 " + S.meta.district_quota + " 名，每區名額一樣"; } },
    fast: { name: "急件", tag: "急", desc: function () { return "人數還少，但最近突然變多（每區每月最多 1 件），或有人擦撞並附照片"; } }
  };
  function careText(L) { return L.improved ? "多數人說這裡變好了" : CARE_TEXT[L.care]; }
  function careBadge(L, size) {
    return '<span class="cb care-' + L.care + (L.improved ? " improved" : "") + '" style="width:' + size + "px;height:" + size + "px;font-size:" + Math.max(11, Math.round(size * 0.36)) + 'px">' +
      (L.improved ? "✓" : L.reports.concern) + "</span>";
  }

  var S = { roads: null, locs: [], meta: null, byId: {}, board: null, view: "citizen", layer: "reports", sel: null, me: null, map: null, markers: {}, labels: [] };
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  /* 我的回報：LINE 裡記在這支手機（同一個 LINE 帳號每個路口只計一次）；一般瀏覽器只記在這次瀏覽 */
  var HKEY = "taoguo:history:";
  function histStore() { var TL = window.TaoguoLINE; try { return TL && TL.user ? window.localStorage : window.sessionStorage; } catch (e) { return null; } }
  function histId() { var TL = window.TaoguoLINE; return TL && TL.user ? TL.user.id : "guest"; }
  function myHistory() { if (S.practice) return S.practice.hist; try { var st = histStore(); return st ? JSON.parse(st.getItem(HKEY + histId()) || "[]") : []; } catch (e) { return []; } }
  function saveHistory(list) { if (S.practice) { S.practice.hist = list; return; } try { var st = histStore(); if (st) st.setItem(HKEY + histId(), JSON.stringify(list)); } catch (e) {} }
  function myReport(id, mode) { return myHistory().filter(function (h) { return h.loc === id && (!mode || h.mode === mode); })[0]; }
  /* 完工之後要重新檢查：完工前投過的不算，每個人可以再投一次 */
  function myOpenReport(L, mode) {
    return myHistory().filter(function (h) { return h.loc === L.id && h.mode === mode && (!L.doneAt || h.date > L.doneAt); })[0];
  }
  function mmdd(iso) { var b = window.CityView.state.base, d = b ? new Date(b.asof + "T00:00:00") : new Date(iso);  // Demo 的「今天」固定在資料截止日
    return (d.getMonth() + 1) + "/" + d.getDate(); }
  function myLine(h) { return h.mode === "check" ? "回來檢查：" + (h.result === "ok" ? "變好了" : "還是有問題") : h.mode === "explore" ? "探索：" + (h.result === "ok" ? "還好" : "要注意") : h.mode === "praise" ? "說這裡變好了（" + h.praise + "）" : h.cat + "・" + h.sev; }
  function sum(a) { return a.reduce(function (x, y) { return x + y; }, 0); }
  function fmt(n) { return Number(n).toLocaleString("zh-TW"); }

  /* ---------------- derived values (same rules as data-prep/prepare.py) ---------------- */
  function careOf(L) {
    var c = L.reports.concern;
    return c >= S.meta.report_high_threshold ? "many" : c >= S.meta.report_some_threshold ? "some" : "few";
  }
  function quadOf(L) {
    var hiA = L.real.acc_recent >= S.meta.acc_high_threshold, hiR = L.reports.concern >= S.meta.report_high_threshold;
    return hiA ? "priority" : (hiR ? "prevent" : "calm");
  }
  /* Same template as data-prep/prepare.py, recomputed so it stays true after new reports. */
  function summaryOf(L) {
    if (L.pt) return window.CityView.summary(L);
    var r = L.reports, h = r.hours, s = function (a, b) { return sum(h.slice(a, b)); };
    var bands = [s(6, 10), s(10, 16), s(16, 20), s(20, 24) + s(0, 6)], peak = bands.indexOf(Math.max.apply(null, bands));
    var top = USERS.slice().sort(function (a, b) { return (r.users[b] || 0) - (r.users[a] || 0); })[0];
    var cats = Object.keys(r.categories).filter(function (c) { return r.categories[c] > 0; }).sort(function (a, b) { return r.categories[b] - r.categories[a]; });
    var out = r.concern + " 人回報，" + top + "最多，多半在" + TIMES[peak][0] + "。";
    if (cats.length) {
      var cz = r.causes && r.causes[cats[0]] ? Object.keys(r.causes[cats[0]])[0] : null;
      out += "最常提到的是「" + cats[0] + "」" + (cz ? "（其中 " + r.causes[cats[0]][cz] + " 人說是「" + cz + "」）" : "") +
        (cats[1] ? "，其次是「" + cats[1] + "」" : "") + "。";
    }
    if (r.praise) out += "另有 " + r.praise + " 人表示這裡「變好了」。";
    return out;
  }
  function hasUpdate(L) { return L.timeline.some(function (t) { return t.type === "update"; }); }  // a major fix: opens a new stage
  function wasFixed(L) { return hasUpdate(L) || (L.repairs || []).length > 0; }
  function canPraise(L) { return wasFixed(L) && L.stage !== "已排程" && L.stage !== "改善中"; }  // 正要施工的路口，完工後才開放投票
  /* What the city has done with a case, for citizens: the monthly quota only sends it; every later step is the city's. */
  function progressLabel(L) {
    if (L.improved || L.stage === "已改善" || L.stage === "評估後不改善") return L.improved || L.stage === "已改善" ? "已完成" : L.stage;
    if (L.route === "next") return "下個月優先";
    if (["district", "fast", "direct"].indexOf(L.route) < 0) return "收集中";
    if (["現勘中", "已排程", "改善中"].indexOf(L.stage) >= 0)
      return L.stage + (L.stage === "已排程" && L.schedule ? "（" + (+L.schedule.slice(0, 4)) + " 年 " + (+L.schedule.slice(5)) + " 月）" : "");
    if (L.dispatched) return "已派案：" + L.dispatched.lead;
    return "已送市府・待派案";
  }
  function perMonth(n, months) { return Math.round(n / Math.max(months, 1) * 10) / 10; }
  /* Before/after: compare the last finished stage with the current one, per month (stages differ in length). */
  function compareStages(L) {
    var stages = L.timeline.filter(function (t) { return t.type === "stage"; });
    if (stages.length < 2 || L.doneAt) return null;  // 剛完工還沒有改善後的資料，不下結論
    var prev = stages[stages.length - 2], cur = stages[stages.length - 1];
    var a = perMonth(prev.concern, prev.months), b = perMonth(L.reports.concern, cur.months);
    return { before: a, after: b, better: b <= a * 0.5 };
  }
  /* "Recently rising" (mock): same rule as data-prep/prepare.py rising_of. A place can turn dangerous
     (new shop or school, road works, a new box blocking the view), so a jump matters even when the total is small. */
  function risingOf(L) {
    var R0 = S.meta.rising, c = L.trend.counts, w = R0.window;
    if (c.length < w + R0.before_min) return false;
    var recent = sum(c.slice(-w)), before = c.slice(0, -w);
    return recent >= R0.min && recent / w >= R0.ratio * (sum(before) / before.length);
  }
  function trendNumbers(L) {
    var c = L.trend.counts, w = S.meta.rising.window, before = c.slice(0, -w);
    return { recent: perMonth(sum(c.slice(-w)), w), before: perMonth(sum(before), before.length) };
  }
  function ymAdd(ym, k) {
    var y = +ym.slice(0, 4), m = +ym.slice(5) - 1 + k;
    return (y + Math.floor(m / 12)) + "/" + String(m % 12 + 1).padStart(2, "0");
  }
  var STAGE_ICON = { "現勘中": "🔍", "已排程": "🚧", "改善中": "🚧" };
  function deadTag(L) { var n = L.real.a1_recent; return n ? '<i class="a1b" title="近三年死亡事故 ' + n + ' 件">亡 ' + n + "</i>" : ""; }
  var RISE_TAG = '<i class="rsb" aria-hidden="true">↑</i>';
  /* Monthly reports in the current stage; the last months are highlighted. */
  function trendHTML(L) {
    var c = L.trend.counts, w = S.meta.rising.window, max = Math.max.apply(null, c.concat([1])), n = trendNumbers(L);
    var bars = c.map(function (v, i) {
      return '<span class="tb' + (i >= c.length - w ? " recent" : "") + '" style="height:' + Math.max(2, Math.round(v / max * 44)) + 'px" title="' + ymAdd(L.trend.start, i) + "：" + v + ' 人"></span>';
    }).join("");
    return '<div class="trend" role="img" aria-label="每月回報人數，最近 ' + w + ' 個月每月約 ' + n.recent + ' 人，之前每月約 ' + n.before + ' 人">' + bars + "</div>" +
      '<div class="trend-ax"><span>' + ymAdd(L.trend.start, 0) + "</span><span>最近 " + w + " 個月</span></div>" +
      (L.trend.rising
        ? '<p class="cmp rise">' + RISE_TAG + "最近 " + w + " 個月每月約 <b>" + n.recent + "</b> 人回報，之前每月約 <b>" + n.before + "</b> 人：<b>最近變多</b>。這種路口會列為<b>急件</b>送市府（每區每月最多 1 件）。</p>"
        : '<p class="note">最近 ' + w + " 個月每月約 " + n.recent + " 人，之前每月約 " + n.before + " 人。最近 " + w + " 個月的平均達到之前的 " + S.meta.rising.ratio + " 倍、且至少 " + S.meta.rising.min + " 人，就會標示「最近變多」。</p>");
  }
  function refresh(L) {
    L.care = careOf(L);
    L.improved = L.reports.praise > L.reports.concern;
    if (L.pt) { L.quadrant = quadOf(L); return; }
    L.trend.rising = risingOf(L);
    L.quadrant = quadOf(L);
    if (L.route === "none" && L.care === "many") { L.route = "next"; L.route_reason = "很多人關心，排入下個月的名額。"; }
  }

  /* ---------------- map ---------------- */
  function themeColors() {
    return { bg: K.cssVar("--bg"), ink: K.cssVar("--ink"), surface: K.cssVar("--surface"), asphalt: K.cssVar("--asphalt"),
      asphalt2: K.cssVar("--asphalt-2"), lane: K.cssVar("--lane"), marking: K.cssVar("--marking"), line: K.cssVar("--line") };
  }
  function mapStyle() {
    var c = themeColors();
    var isRoad = ["==", ["get", "kind"], "road"], rank = ["get", "rank"];
    return {
      version: 8,
      sources: { roads: { type: "geojson", data: S.roads } },
      layers: [
        { id: "bg", type: "background", paint: { "background-color": c.bg } },
        { id: "rail", type: "line", source: "roads", filter: ["==", ["get", "kind"], "rail"], paint: { "line-color": c.ink, "line-width": ["interpolate", ["linear"], ["zoom"], 13, 2.5, 17, 6] } },
        { id: "rail-tie", type: "line", source: "roads", filter: ["==", ["get", "kind"], "rail"], paint: { "line-color": c.surface, "line-width": ["interpolate", ["linear"], ["zoom"], 13, 1, 17, 3], "line-dasharray": [2, 2] } },
        { id: "road-minor", type: "line", source: "roads", filter: ["all", isRoad, ["<=", rank, 2]], layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": c.asphalt2, "line-opacity": 0.55, "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 13, 0.6, 16, 3.5, 18, 10] } },
        { id: "road-major", type: "line", source: "roads", filter: ["all", isRoad, [">=", rank, 3]], layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": c.asphalt, "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 13, ["*", 0.6, rank], 16, ["*", 2.4, rank], 18, ["*", 6, rank]] } },
        { id: "road-lane", type: "line", source: "roads", minzoom: 15, filter: ["all", isRoad, [">=", rank, 3]],
          paint: { "line-color": c.lane, "line-opacity": 0.85, "line-width": ["interpolate", ["linear"], ["zoom"], 15, 0.5, 18, 1.4], "line-dasharray": [4, 5] } },
        { id: "road-yellow-a", type: "line", source: "roads", minzoom: 15.5, filter: ["all", isRoad, [">=", rank, 5]],
          paint: { "line-color": c.marking, "line-width": ["interpolate", ["linear"], ["zoom"], 15.5, 0.6, 18, 1.6], "line-offset": ["interpolate", ["linear"], ["zoom"], 15.5, 1.2, 18, 3] } },
        { id: "road-yellow-b", type: "line", source: "roads", minzoom: 15.5, filter: ["all", isRoad, [">=", rank, 5]],
          paint: { "line-color": c.marking, "line-width": ["interpolate", ["linear"], ["zoom"], 15.5, 0.6, 18, 1.6], "line-offset": ["interpolate", ["linear"], ["zoom"], 15.5, -1.2, 18, -3] } }
      ]
    };
  }
  function recolorMap() {
    if (!S.map || !S.map.isStyleLoaded()) return;
    var c = themeColors(), m = S.map;
    m.setPaintProperty("bg", "background-color", c.bg);
    m.setPaintProperty("rail", "line-color", c.ink);
    m.setPaintProperty("rail-tie", "line-color", c.surface);
    m.setPaintProperty("road-minor", "line-color", c.asphalt2);
    m.setPaintProperty("road-major", "line-color", c.asphalt);
    m.setPaintProperty("road-lane", "line-color", c.lane);
    m.setPaintProperty("road-yellow-a", "line-color", c.marking);
    m.setPaintProperty("road-yellow-b", "line-color", c.marking);
  }

  function initMap() {
    var map = new maplibregl.Map({
      container: "map", style: mapStyle(), center: [121.23, 24.87], zoom: 9.6, minZoom: 8, maxZoom: 18.5, attributionControl: false, dragRotate: false, pitchWithRotate: false
    });
    map.touchZoomRotate.disableRotation();
    S.map = map;
    map.on("load", function () {
      addLabels();
      buildMarkers();
      onZoom();
      window.CityView.start().then(function () { applyHash(); autoReport(); document.body.dataset.mapReady = "1"; });
    });
    map.on("zoom", onZoom);
    map.on("zoomend", function () { renderMarkers(); });
    $("zin").addEventListener("click", function () { map.zoomIn(); });
    $("zout").addEventListener("click", function () { map.zoomOut(); });
  }
  /* 學校、醫院附近：不影響名額，市府排先後時往前 */
  function placeTags(L) {
    if (L.pt) { var p = window.CityView.byPid(L.id); return p ? window.CityView.tagsHTML(p) : ""; }
    var t = S.tags && S.tags[L.id]; if (!t) return "";
    return (t[0] ? '<span class="ptag">🏫 ' + esc(t[0]) + "附近</span>" : "") + (t[1] ? '<span class="ptag">🏥 ' + esc(t[1]) + "附近</span>" : "");
  }
  function onZoom() { $("map").classList.toggle("hide-labels", S.map.getZoom() < 13.9); }
  function fitAll(animate) {
    var lons = S.locs.map(function (L) { return L.lon; }), lats = S.locs.map(function (L) { return L.lat; });
    var narrow = window.innerWidth <= 820;
    S.map.fitBounds([[Math.min.apply(null, lons), Math.min.apply(null, lats)], [Math.max.apply(null, lons), Math.max.apply(null, lats)]], {
      padding: narrow ? { top: 110, bottom: window.innerHeight * 0.44 + 30, left: 30, right: 30 } : { top: 110, bottom: 90, left: 40, right: $("scatcard") && !$("scatcard").classList.contains("closed") ? 320 : 70 },
      duration: animate ? 600 : 0, maxZoom: 15.5
    });
  }

  function addLabels() {
    S.roads.features.forEach(function (f) {
      // only the operating station; OSM also lists stations still under construction
      if (f.properties.kind !== "station" || !/中壢/.test(f.properties.name || "")) return;
      var el = document.createElement("div");
      el.className = "stationlabel";
      el.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect x="1" y="1" width="10" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3 6h6" stroke="currentColor" stroke-width="1.6"/></svg>' + esc(f.properties.name.replace(/車站$/, "") + "車站");
      new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat(f.geometry.coordinates).addTo(S.map);
    });
  }

  function buildMarkers() {
    S.locs.forEach(function (L) {
      // MapLibre owns the wrapper's classes and transform; we restyle only the inner button
      var wrap = document.createElement("div");
      var el = document.createElement("button");
      el.type = "button";
      el.dataset.id = L.id;
      // Handle the tap ourselves: the map treats a press as the start of a drag, which can
      // swallow the click on touch screens and inside embedded frames.
      var down = null, lastTap = 0;
      el.addEventListener("pointerdown", function (e) { e.stopPropagation(); down = { x: e.clientX, y: e.clientY }; });
      el.addEventListener("pointerup", function (e) {
        e.stopPropagation();
        if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8) { lastTap = Date.now(); onMarker(L.id); }
        down = null;
      });
      ["mousedown", "touchstart", "dblclick"].forEach(function (t) { el.addEventListener(t, function (e) { e.stopPropagation(); }, { passive: true }); });
      el.addEventListener("click", function (e) { e.stopPropagation(); if (Date.now() - lastTap > 500) onMarker(L.id); }); // keyboard Enter/Space
      wrap.appendChild(el);
      var mk = new maplibregl.Marker({ element: wrap }).setLngLat([L.lon, L.lat]).addTo(S.map);
      S.markers[L.id] = { el: el, wrap: wrap, mk: mk };
    });
    renderMarkers();
  }
  function renderMarkers() {
    var zf = S.map ? Math.max(0.6, Math.min(1, (S.map.getZoom() - 11.6) / 2.8)) : 1;
    S.locs.forEach(function (L) {
      if (!S.markers[L.id]) return; // map not ready yet
      var el = S.markers[L.id].el, sel =S.sel === L.id ? " sel" : "", size, html, cls, label;
      if (S.layer === "accidents") {
        var a = L.real.acc_recent;
        size = Math.round((16 + Math.sqrt(a) * 4.6) * zf);
        cls = "mk acc" + (L.real.level === "high" ? "" : " low");
        html = String(a) + deadTag(L);
        label = L.name + "，近三年事故 " + a + " 件" + (L.real.a1_recent ? "，其中死亡事故 " + L.real.a1_recent + " 件" : "") + "（真實資料）";
      } else if (S.layer === "compare") {
        var q = QUAD[L.quadrant];
        size = 26;
        cls = "mk quad";
        html = q.short + deadTag(L);
        el.style.background = "var(" + q.v + ")";
        el.style.borderColor = "var(--surface)";
        label = L.name + "：" + q.name;
      } else {
        var v = L.reports.concern;
        size = Math.round((24 + Math.sqrt(v) * 5.5) * zf);
        cls = "mk care-" + L.care + (L.improved ? " improved" : "");
        html = '<span class="n">' + (L.improved ? "✓" : v) + "</span>" +
          (ROUTE[L.route] && ROUTE[L.route].tag ? '<i class="rtb">' + ROUTE[L.route].tag + "</i>" : "") +
          (L.trend.rising ? RISE_TAG : "") +
          (myReport(L.id) ? '<i class="mineb" title="你回報過">我</i>' : "") +
          (STAGE_ICON[L.stage] && !L.improved ? '<i class="stb" title="' + L.stage + '">' + STAGE_ICON[L.stage] + "</i>" : "") + (L.doneAt && !myCheck(L) ? '<i class="fixb">剛修好</i>' : deadTag(L));
        label = L.name + "，回報 " + v + " 人（示意資料），" + careText(L) + (L.trend.rising ? "，最近變多" : "") + (L.real.a1_recent ? "，近三年死亡事故 " + L.real.a1_recent + " 件" : "");
      }
      if (S.layer !== "compare") { el.style.background = ""; el.style.borderColor = ""; }
      el.className = cls + sel;
      S.markers[L.id].wrap.style.zIndex = sel ? "5" : "";
      el.style.width = el.style.height = size + "px";
      if (S.layer === "compare") el.style.height = "26px";
      el.innerHTML = html;
      el.setAttribute("aria-label", label);
      el.title = L.name;
    });
    window.CityView.draw();
    renderScatterCard();
  }
  function pulse(id) {
    var el = S.markers[id] && S.markers[id].el;
    if (!el) return;
    el.classList.remove("pulse");
    void el.offsetWidth;
    el.classList.add("pulse");
  }

  function renderLegend() {
    var h;
    if (S.layer === "accidents") {
      h = '<div class="row"><span class="li"><span class="badge real">真實資料</span></span>數字＝近三年（' + S.meta.recent.join("–") + "）路口 35 公尺內事故件數</div>" +
        '<div class="row"><span class="li"><i style="width:12px;height:12px;border-radius:50%;background:var(--ink);display:inline-block"></i>本區前 20%（≥ ' + S.meta.acc_high_threshold + ' 件）</span><span class="li"><i style="width:12px;height:12px;border-radius:50%;border:2px solid var(--ink);display:inline-block"></i>其他</span><span class="li"><i class="a1b static">亡 1</i>近三年死亡事故件數（A1）</span></div>';
    } else if (S.layer === "compare") {
      h = '<div class="row">' + Object.keys(QUAD).map(function (k) {
        return '<span class="li"><i style="width:12px;height:12px;background:var(' + QUAD[k].v + ');display:inline-block;border-radius:2px"></i>' + QUAD[k].name + "</span>";
      }).join("") + '<span class="li"><i class="a1b static">亡 1</i>死亡事故件數</span></div><div class="row">事故（真實）× 回報（示意）</div>';
    } else {
      var sw = function (c, t, txt) { return '<span class="li"><span class="cb care-' + c + '" style="width:18px;height:18px;font-size:10px">' + t + "</span>" + txt + "</span>"; };
      h = '<div class="row">' + sw("many", "", "很多人關心") + sw("some", "", "有人關心") + sw("few", "", "回報還少") + sw("few improved", "✓", "變好了") + "</div>" +
        '<div class="row"><span class="li"><i class="rtb static">急</i>急件</span><span class="li"><i class="rsb static">↑</i>最近變多</span><span class="li"><i class="mineb static">我</i>我回報過</span><span class="li">🔍 現勘中</span><span class="li">🚧 施工中</span><span class="li"><i class="a1b static">亡 1</i>死亡事故（真實）</span><span class="li"><span class="badge mock">示意資料</span></span>數字＝回報人數</div>';
    }
    $("legend").innerHTML = h;
  }

  /* ---------------- scatter: accidents vs reports ----------------
     Both axes are ranks inside the demo area (0 = fewest, 100 = most), so the two can be compared:
     if residents and accident data agree, a point sits on the diagonal. */
  function prOf(v, arr) {
    var lo = arr.filter(function (x) { return x < v; }).length, eq = arr.filter(function (x) { return x === v; }).length;
    return Math.round((lo + (eq - 1) / 2) / Math.max(arr.length - 1, 1) * 100);
  }
  function ranks() {
    var acc = S.locs.map(function (L) { return L.real.acc_recent; }), rep = S.locs.map(function (L) { return L.reports.concern; });
    var out = {};
    S.locs.forEach(function (L) { out[L.id] = { x: prOf(L.real.acc_recent, acc), y: prOf(L.reports.concern, rep) }; });
    return out;
  }
  var GAP = 30;  // more than 30 rank points off the diagonal counts as "the two disagree"
  function scatterSVG(selId) {
    var R0 = ranks(), W = 320, H = 268, l = 34, t = 12, w = W - l - 12, h = H - t - 40;
    var X = function (v) { return l + (4 + v * 0.92) / 100 * w; }, Y = function (v) { return t + h - (4 + v * 0.92) / 100 * h; };
    var diag = function (d) {  // the line y = x + d, clipped to the box
      var x0 = Math.max(0, -d), x1 = Math.min(100, 100 - d);
      return "M" + X(x0) + " " + Y(x0 + d) + "L" + X(x1) + " " + Y(x1 + d);
    };
    var dots = S.locs.slice().sort(function (a, b) { return (a.id === selId) - (b.id === selId); }).map(function (L) {
      var p = R0[L.id], on = L.id === selId, dead = L.real.a1_recent > 0;
      return '<g class="sdot' + (on ? " on" : "") + '" data-id="' + L.id + '" tabindex="0" role="button" aria-label="' + esc(L.name) + "：事故排名 " + p.x + "、回報排名 " + p.y + '">' +
        "<title>" + esc(L.name) + "｜事故 " + L.real.acc_recent + " 件" + (dead ? "（死亡 " + L.real.a1_recent + " 件）" : "") + "・回報 " + L.reports.concern + " 人</title>" +
        (on ? '<circle cx="' + X(p.x) + '" cy="' + Y(p.y) + '" r="12" fill="none" stroke="var(--ink)" stroke-width="2.5"/>' : "") +
        '<circle cx="' + X(p.x) + '" cy="' + Y(p.y) + '" r="' + (on ? 7.5 : 6) + '" fill="var(' + QUAD[L.quadrant].v + ')" stroke="' + (dead ? "#D64541" : "var(--surface)") + '" stroke-width="' + (dead ? 2.5 : 1.5) + '"/>' +
        "</g>";
    }).join("");
    var ang = (Math.atan(h / w) * 180 / Math.PI).toFixed(1);
    return '<svg class="scatter" viewBox="0 0 ' + W + " " + H + '" role="group" aria-label="散布圖：橫軸事故排名，縱軸回報排名">' +
      '<path d="M' + X(0) + " " + Y(GAP) + "L" + X(100 - GAP) + " " + Y(100) + "L" + X(0) + " " + Y(100) + 'Z" fill="var(--q-prevent)" opacity=".12"/>' +
      '<path d="M' + X(GAP) + " " + Y(0) + "L" + X(100) + " " + Y(100 - GAP) + "L" + X(100) + " " + Y(0) + 'Z" fill="var(--q-priority)" opacity=".12"/>' +
      '<rect x="' + l + '" y="' + t + '" width="' + w + '" height="' + h + '" fill="none" stroke="var(--line)"/>' +
      '<path d="' + diag(0) + '" stroke="var(--muted)" stroke-width="1.2"/>' +
      '<path d="' + diag(GAP) + '" stroke="var(--line)" stroke-dasharray="3 3"/><path d="' + diag(-GAP) + '" stroke="var(--line)" stroke-dasharray="3 3"/>' +
      '<text x="' + (l + 6) + '" y="' + (t + 16) + '" class="sl">回報多、事故少</text>' +
      '<text x="' + (l + w - 6) + '" y="' + (t + h - 8) + '" class="sl" text-anchor="end">事故多、回報少</text>' +
      '<text x="' + X(6) + '" y="' + (Y(6) - 5) + '" class="sl mute" transform="rotate(-' + ang + " " + X(6) + " " + (Y(6) - 5) + ')">兩邊一致</text>' +
      '<text x="' + (l + w / 2) + '" y="' + (H - 8) + '" class="sa" text-anchor="middle">事故排名 →（真實）</text>' +
      '<text x="12" y="' + (t + h / 2) + '" class="sa" text-anchor="middle" transform="rotate(-90 12 ' + (t + h / 2) + ')">回報排名 →（示意）</text>' +
      dots + "</svg>";
  }
  /* The one shared scatter: always on the map, every intersection is a dot, the selected one is circled. */
  function renderScatterCard() {
    var body = $("scatbody");
    if (!body || !S.locs.length) return;
    var L = S.sel && S.byId[S.sel], note;
    if (L && !L.pt) {
      var p = ranks()[L.id], d = p.y - p.x;
      note = "<b>" + esc(L.name) + "</b>：事故排第 " + p.x + "、回報排第 " + p.y + "。" +
        (d > GAP ? "回報明顯比事故多，市民先感覺到危險。" : d < -GAP ? "事故明顯比回報多，要問為什麼沒人回報。" : "兩邊差不多一致。");
    } else note = "每個點是一個路口，兩軸是排名（0–100）。左上＝回報多、事故少；右下＝事故多、回報少；紅框＝有死亡事故。點一下看路口。";
    body.innerHTML = scatterSVG(S.sel) + '<p class="scatnote">目前只有中壢火車站周邊 ' + S.locs.length + " 個路口。" + note + "</p>";
    bindScatter(body);
  }
  function scatterHTML(selId) {
    if (selId) {
      var p = ranks()[selId], d = p.y - p.x;
      return '<p class="note">在散布圖上：事故排第 <b>' + p.x + "</b>、回報排第 <b>" + p.y + "</b>（0＝最少，100＝最多）。" +
        (d > GAP ? "回報明顯比事故多，市民先感覺到危險。" : d < -GAP ? "事故明顯比回報多，要問為什麼沒人回報。" : "兩邊差不多一致。") + "</p>";
    }
    var R0 = ranks(), gaps = S.locs.map(function (L) { return { L: L, d: R0[L.id].y - R0[L.id].x }; });
    var list = function (arr, txt) {
      return arr.length ? '<p class="b-label">' + txt + '</p><ol class="board">' + arr.slice(0, 3).map(function (g) {
        return '<li><button class="brow" data-id="' + g.L.id + '">' + careBadge(g.L, 24) + '<span class="nm">' + esc(g.L.name) + '</span><span class="mono v">差 ' + Math.abs(g.d) + "</span></button></li>";
      }).join("") + "</ol>" : "";
    };
    return '<div class="scatwrap"><p class="note">事故和回報落差最大的路口（見地圖上的<b>散布圖</b>）：</p>' +
      list(gaps.filter(function (g) { return g.d > GAP; }).sort(function (a, b) { return b.d - a.d; }), "回報多、事故少") +
      list(gaps.filter(function (g) { return g.d < -GAP; }).sort(function (a, b) { return a.d - b.d; }), "事故多、回報少") + "</div>";
  }
  function bindScatter(root) {
    root.querySelectorAll(".sdot").forEach(function (g) {
      var go = function () { if (S.view === "gov") onMarker(g.dataset.id); else select(g.dataset.id, true); };
      g.addEventListener("click", go);
      g.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
      g.addEventListener("mouseenter", function () { pulse(g.dataset.id); });
    });
  }

  /* ---------------- 我附近: location-based view ----------------
     Reads the phone's GPS (works inside the LINE mini app). Outside the demo area it falls back to Zhongli station. */
  var STATION = { lon: 121.2257, lat: 24.9537, name: "中壢火車站" };
  function distM(a, b) {
    var dx = (a.lon - b.lon) * 111320 * Math.cos(a.lat * Math.PI / 180), dy = (a.lat - b.lat) * 110540;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function circleGeo(c, r) {
    var pts = [];
    for (var i = 0; i <= 64; i++) {
      var a = i / 64 * 2 * Math.PI;
      pts.push([c.lon + r * Math.cos(a) / (111320 * Math.cos(c.lat * Math.PI / 180)), c.lat + r * Math.sin(a) / 110540]);
    }
    return { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Polygon", coordinates: [pts] }, properties: {} },
      { type: "Feature", geometry: { type: "Point", coordinates: [c.lon, c.lat] }, properties: {} }] };
  }
  function drawNearby() {
    var m = S.map, n = S.near;
    if (!m || !m.isStyleLoaded() || !n) return;
    var g = circleGeo(n.c, n.r), ink = K.cssVar("--accent") || "#1D5C8A";
    if (m.getSource("near")) m.getSource("near").setData(g);
    else {
      m.addSource("near", { type: "geojson", data: g });
      m.addLayer({ id: "near-fill", type: "fill", source: "near", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": ink, "fill-opacity": 0.08 } });
      m.addLayer({ id: "near-line", type: "line", source: "near", filter: ["==", ["geometry-type"], "Polygon"], paint: { "line-color": ink, "line-width": 2, "line-dasharray": [2, 1.5] } });
      m.addLayer({ id: "near-me", type: "circle", source: "near", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 7, "circle-color": ink, "circle-stroke-color": "#fff", "circle-stroke-width": 3 } });
    }
    var dLon = n.r / (111320 * Math.cos(n.c.lat * Math.PI / 180)), dLat = n.r / 110540, narrow = window.innerWidth <= 820;
    m.fitBounds([[n.c.lon - dLon, n.c.lat - dLat], [n.c.lon + dLon, n.c.lat + dLat]], {
      padding: narrow ? { top: 90, bottom: window.innerHeight * 0.44 + 20, left: 20, right: 20 } : { top: 70, bottom: 70, left: 60, right: 60 }, duration: 600 });
  }
  function clearNearby() {
    S.near = null;
    var m = S.map;
    if (m && m.getSource && m.getSource("near")) m.getSource("near").setData({ type: "FeatureCollection", features: [] });
  }
  function radiusText(r) { return r >= 1000 ? r / 1000 + " 公里" : r + " 公尺"; }
  function openNearby() {
    S.sel = null;
    S.near = { c: STATION, r: (S.near && S.near.r) || 1000, sort: (S.near && S.near.sort) || "danger", status: "locating", msg: "" };
    renderMarkers();
    renderNearby();
    var fallback = function (msg) { if (!S.near) return; S.near.c = STATION; S.near.status = "demo"; S.near.msg = msg; renderNearby(); drawNearby(); };
    if (!navigator.geolocation) { fallback("這個瀏覽器不能定位，先用中壢火車站示範。"); return; }
    navigator.geolocation.getCurrentPosition(function (pos) {
      if (!S.near) return;
      var c = { lon: pos.coords.longitude, lat: pos.coords.latitude, name: "你的位置" }, b = S.meta.bbox;
      if (window.CityView.locate(c) < 0) { fallback("你目前不在桃園，先用中壢火車站示範。"); return; }
      S.near.wide = c.lon < b[0] || c.lon > b[2] || c.lat < b[1] || c.lat > b[3];
      S.near.c = c; S.near.status = "gps"; S.near.msg = ""; renderNearby(); drawNearby();
    }, function () { fallback("沒有取得定位權限，先用中壢火車站示範。"); }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
  }
  function renderNearby() {
    var n = S.near;
    if (!n) return;
    if (n.wide || !window.CityView.traffic()) { window.CityView.renderNear(n); return; }
    var byDanger = function (a, b) { return b.L.real.a1_recent - a.L.real.a1_recent || b.L.real.acc_recent - a.L.real.acc_recent || a.d - b.d; };
    var inR = S.locs.map(function (L) { return { L: L, d: distM(L, n.c) }; }).filter(function (x) { return x.d <= n.r; }).sort(n.sort === "near" ? function (a, b) { return a.d - b.d; } : byDanger);
    var accMax = Math.max.apply(null, inR.map(function (x) { return x.L.real.acc_recent; }).concat([1])), top = inR.slice().sort(byDanger)[0];
    var acc = sum(inR.map(function (x) { return x.L.real.acc_recent; })), a1 = sum(inR.map(function (x) { return x.L.real.a1_recent; })),
      rep = sum(inR.map(function (x) { return x.L.reports.concern; })),
      worst = inR.slice().sort(function (a, b) { return b.L.reports.concern - a.L.reports.concern; })[0];
    var topCat = function (L) { return Object.keys(L.reports.categories).sort(function (a, b) { return L.reports.categories[b] - L.reports.categories[a]; })[0]; };
    var html = '<button class="back" id="back">← 回到首頁</button>' +
      '<p class="eyebrow">我附近</p><h1 class="ptitle">' + (n.status === "locating" ? "定位中…" : esc(n.c.name) + "附近 " + radiusText(n.r) + "內") + "</h1>" +
      (n.msg ? '<p class="minenote warn">' + esc(n.msg) + "</p>" : "") +
      '<div class="seg nearseg" role="group" aria-label="範圍">' + [500, 1000, 2000].map(function (r) {
        return '<button type="button" data-r="' + r + '" aria-pressed="' + (r === n.r) + '">' + radiusText(r) + "</button>";
      }).join("") + "</div>" +
      '<div class="stats">' +
      '<div class="stat"><b>' + inR.length + "</b><span>個路口</span></div>" +
      '<div class="stat"><b>' + fmt(acc) + '</b><span>近三年事故<br><span class="badge real">真實</span></span></div>' +
      '<div class="stat"><b>' + a1 + '</b><span>死亡事故<br><span class="badge real">真實</span></span></div>' +
      '<div class="stat"><b>' + fmt(rep) + '</b><span>人回報要注意<br><span class="badge mock">示意</span></span></div></div>' +
      (S.types ? '<p class="accnote">範圍內的事故牽涉到：' + VEH_ORDER.map(function (k) { return k + " <b>" + sum(inR.map(function (x) { var t = typesOf(x.L); return t ? t.vehicles[k] || 0 : 0; })) + "</b> 件"; }).join("、") + "（警政署資料）。</p>" : "") +
      (worst ? '<p class="accnote">附近最多人回報的是 <b>' + esc(worst.L.name) + "</b>（" + worst.L.reports.concern + " 人），最常遇到「" + esc(topCat(worst.L)) + "」。</p>" : "") +
      (top && top.L.real.acc_recent ? '<div class="dangertop"><p class="b-label">範圍內最危險的路口</p><button class="brow" data-id="' + top.L.id + '"><span class="nm">' + esc(top.L.name) + deadTag(top.L) + '</span><span class="mono v">事故 ' + top.L.real.acc_recent + " 件</span></button></div>" : "") +
      '<div class="sec"><div class="sec-h"><h3>範圍內的路口</h3><div class="seg sortseg" role="group" aria-label="排序"><button type="button" data-s="danger" aria-pressed="' + (n.sort !== "near") + '">最危險</button><button type="button" data-s="near" aria-pressed="' + (n.sort === "near") + '">最近</button></div></div>' +
      '<p class="note">「最危險」先看近三年死亡事故件數，再看事故總件數（真實資料）。' + (function () { var k = inR.filter(function (x) { return x.L.care === "few" && !x.L.improved && !explored(x.L); }).length; return k ? "範圍內有 <b>" + k + "</b> 個🔍待探索路口。" : ""; })() + '</p>' +
      (inR.length ? '<ol class="board">' + inR.map(function (x) {
        var L = x.L;
        return '<li><button class="brow" data-id="' + L.id + '">' + careBadge(L, 24) + '<span class="nm">' + esc(L.name) + deadTag(L) +
          '<span class="accbar"><i style="width:' + Math.round(L.real.acc_recent / accMax * 100) + '%"></i></span>' +
          '<span class="sub">' + (L.care === "few" && !L.improved && !explored(L) ? '<span class="xtag">待探索</span> ' : "") + QUAD[L.quadrant].name + "・事故 " + L.real.acc_recent + " 件" + (typesOf(L) && typesOf(L).vehicles["行人"] ? "・撞到行人 " + typesOf(L).vehicles["行人"] + " 件" : "") + "・回報 " + L.reports.concern + ' 人</span></span><span class="mono v">' + Math.round(x.d / 10) * 10 + " m</span></button></li>";
      }).join("") + "</ol>" : '<p class="note">這個範圍內沒有示範路口。</p>') + "</div>" + window.CityView.nearOthers(n) +
      '<p class="note">事故＝路口 35 公尺內的 A1、A2 事故（桃園市政府開放資料）；回報為示意資料。定位不會記錄或上傳。</p>';
    $("pin").innerHTML = html;
    $("back").addEventListener("click", function () { renderOverview(); window.CityView.fit(600); });
    $("pin").querySelectorAll(".nearseg button").forEach(function (b) { b.addEventListener("click", function () { S.near.r = +b.dataset.r; renderNearby(); drawNearby(); }); });
    $("pin").querySelectorAll(".sortseg button").forEach(function (b) { b.addEventListener("click", function () { S.near.sort = b.dataset.s; renderNearby(); }); });
    $("pin").querySelectorAll(".brow").forEach(function (b) { b.addEventListener("click", function () { if (b.dataset.pid) window.CityView.open(b.dataset.pid, true); else select(b.dataset.id, true); }); });
    $("panel").classList.add("expanded");
    $("panel").scrollTop = 0;
  }

  /* ---------------- controls ---------------- */
  /* 散布圖是分析工具：切到「兩者對照」（或市府端）才自動打開，其他時候收成地圖上的小按鈕 */
  function setScat(open) {
    var sc = $("scatcard"), st = $("scattoggle");
    if (!sc) return;
    sc.classList.toggle("closed", !open); st.textContent = open ? "收起" : "散布圖"; st.setAttribute("aria-expanded", open);
  }
  function setLayer(layer) {
    var CV = window.CityView;
    if (layer !== "reports" && !CV.traffic()) CV.pickGroup(0);
    S.layer = layer;
    if (layer === "compare" && S.map) fitAll(true);  // 對照只有中壢示範區的 29 個路口
    setScat(layer === "compare" || (S.view === "gov" && window.innerWidth > 820));
    document.querySelectorAll("#layers button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.layer === layer); });
    renderMarkers();
    if (S.view !== "citizen") return;  // 市府端只換地圖，側欄的案件要留著
    if (!S.sel) { if (S.near) renderNearby(); else renderOverview(); }
  }
  /* ---------------- panel: overview ---------------- */
  function renderOverview() {
    S.sel = null;
    clearNearby();
    window.CityView.render();
    renderMarkers();
    showFixToast();
  }
  /* 只看「交通安全」時，首頁多出中壢火車站周邊 29 個路口的完整分析 */
  function trafficHTML() {
    var counts = { priority: 0, prevent: 0, calm: 0 };
    S.locs.forEach(function (L) { counts[L.quadrant]++; });
    var totalReports = sum(S.locs.map(function (L) { return L.reports.concern + L.reports.praise; }));
    var pick = function (q, key) {
      return S.locs.filter(function (L) { return L.quadrant === q; }).sort(function (a, b) { return key(b) - key(a); })[0];
    };
    var picks = [
      pick("prevent", function (L) { return L.reports.concern; }),
      pick("priority", function (L) { return L.reports.concern; }),
      pick("calm", function (L) { return L.reports.praise; })
    ].filter(Boolean);
    return '<div class="demozone"><h2>看得更細：中壢火車站周邊</h2><p class="note">這 ' + S.locs.length + ' 個路口做了完整示範，把市民的回報和真實事故放在一起看。</p><button type="button" class="btn small" id="gozone">地圖移到這裡</button>' +
      '<div class="sec"><div class="sec-h"><h3>三種路口</h3><span class="src">事故（真實）× 回報（示意）</span></div><div class="quadgrid">' +
      ["prevent", "priority", "calm"].map(function (k) {
        var q = QUAD[k];
        return '<button class="qcard" style="--qc:var(' + q.v + ')" data-quad="' + k + '"><b>' + q.name + "</b><span>" + q.desc + "</span><em>" + counts[k] + " 個路口</em></button>";
      }).join("") + "</div>" + "</div>" +
      exploreSecHTML() +
      '<div class="sec"><div class="sec-h"><h3>從這幾個路口看起</h3></div><div class="picks">' +
      picks.map(function (L) {
        return '<button class="pick" data-id="' + L.id + '">' + careBadge(L, 30) + '<span><span class="nm">' + esc(L.name) + '</span><br><span class="sub">' + QUAD[L.quadrant].name + "・回報 " + L.reports.concern + " 人・近三年事故 " + L.real.acc_recent + " 件</span></span></button>";
      }).join("") + "</div></div>" +
      '<details class="deep" id="deep"' + (S.deepOpen ? " open" : "") + '><summary>深入看看：整區數字、最近變多、各區排行</summary>' +
      '<div class="stats">' +
      '<div class="stat"><b>' + fmt(S.meta.accidents_recent) + '</b><span>近三年事故<br><span class="badge real">真實</span></span></div>' +
      '<div class="stat"><b>' + fmt(S.meta.a1_recent) + '</b><span>其中死亡事故<br><span class="badge real">真實</span></span></div>' +
      '<div class="stat"><b>' + fmt(totalReports) + '</b><span>市民回報<br><span class="badge mock">示意</span></span></div></div>' +
      risingHTML() +
      boardHTML() +
      scatterHTML(null) + '</details></div>';
  }
  function bindTraffic() {
    $("gozone").addEventListener("click", function () { fitAll(true); });
    $("pin").querySelectorAll(".demozone .pick, .demozone .brow").forEach(function (b) { b.addEventListener("click", function () { select(b.dataset.id, true); }); });
    $("pin").querySelectorAll(".btabs button").forEach(function (b) { b.addEventListener("click", function () { S.board = b.dataset.d; renderOverview(); }); });
    bindScatter($("pin"));
    $("deep").addEventListener("toggle", function () { S.deepOpen = this.open; });
    $("pin").querySelectorAll(".qcard").forEach(function (b) {
      b.addEventListener("click", function () {
        setLayer("compare");
        S.locs.filter(function (L) { return L.quadrant === b.dataset.quad; }).forEach(function (L) { pulse(L.id); });
      });
    });
  }

  /* ---------------- 剛修好：請市民回來檢查 ----------------
     回報過的人跳提醒（正式版是 LINE 通知），其他人在首頁清單和地圖標記看得到。 */
  function myCheck(L) { return myHistory().filter(function (h) { return h.loc === L.id && L.doneAt && h.date > L.doneAt && (h.mode === "praise" || h.mode === "concern"); })[0]; }
  function iReportedBefore(L) { return myHistory().some(function (h) { return h.loc === L.id && h.mode === "concern" && h.date <= L.doneAt; }); }
  function doneList() { return Object.keys(S.byId).map(function (k) { return S.byId[k]; }).filter(function (L) { return L.doneAt; }); }
  function fixedSecHTML() {
    var list = doneList().sort(function (a, b) { return iReportedBefore(b) - iReportedBefore(a) || (a.doneAt < b.doneAt ? 1 : -1); });
    if (!list.length) return "";
    return '<div class="sec fixed"><div class="sec-h"><h3>🔧 剛修好，請你來看看（' + list.length + '）</h3><span class="badge mock">示意</span></div>' +
      '<p class="note">真的變好了嗎？經過時投一票（+1 點），結果會傳回市府。</p><ol class="board">' + list.map(function (L) {
        return '<li><button class="brow" data-id="' + L.id + '">' + careBadge(L, 24) + '<span class="nm">' + esc(L.name) + '<small class="note">' + (iReportedBefore(L) ? "<b>你回報過</b>・" : "") + "修了：" + esc(L.doneMonth ? L.doneMonth.text : "") + "</small></span>" +
          (myCheck(L) ? '<span class="xtag ok">已檢查</span>' : '<span class="xtag">等你檢查</span>') + "</button></li>";
      }).join("") + "</ol></div>";
  }
  var asked = {};  // 同一次完工只提醒一次
  function hideFixToast() { if ($("fixtoast")) $("fixtoast").remove(); }
  function showFixToast() {
    hideFixToast();
    if (S.practice || S.view === "gov") return;
    var L = doneList().filter(function (x) { return asked[x.id] !== x.doneAt && iReportedBefore(x) && !myCheck(x); })[0];
    if (!L) return;
    var el = document.createElement("div"); el.id = "fixtoast"; el.className = "toast"; el.setAttribute("role", "status");
    el.innerHTML = "<span>🔧 你回報過的 <b>" + esc(L.name) + "</b> 修好了，真的變好了嗎？<br><small>正式版會用 LINE 通知你</small></span>" +
      '<button type="button" class="btn small" id="fix-later">稍後</button><button type="button" class="btn small primary" id="fix-go">去檢查</button>';
    document.body.appendChild(el);
    var close = function () { asked[L.id] = L.doneAt; hideFixToast(); };
    $("fix-later").addEventListener("click", close);
    $("fix-go").addEventListener("click", function () { close(); select(L.id, true); if ($("better")) $("better").scrollIntoView({ block: "center" }); });
  }

  /* ---------------- 待探索路口 + 影響力 ----------------
     待探索＝回報還少（資訊不足）的路口。經過時按一下「還好／要注意」，幫地圖補上資料缺口。
     影響力只算「有用」的貢獻：被別人確認、送到市府、改善完成、回診確認；同一個路口只算一次。 */
  function exploreTargets() {
    return S.locs.filter(function (L) { return L.care === "few" && !L.improved && !L.doneAt; })
      .sort(function (a, b) { return b.real.acc_recent - a.real.acc_recent || (a.id < b.id ? -1 : 1); });  // 事故多但回報少的先看
  }
  function explored(L) { return myHistory().some(function (h) { return h.loc === L.id && (h.mode === "explore" || h.wasFew); }); }
  function doExplore(L, result) {
    L.explore = L.explore || { ok: 0 };
    if (result === "ok") L.explore.ok += 1;
    var hist = myHistory();
    hist.push({ loc: L.id, mode: "explore", result: result, date: new Date().toISOString() });
    saveHistory(hist);
  }
  var IMPACT_RULES = [
    ["confirmed", 1, "別人也說遇到"],
    ["verified", 2, "市府確認真的有問題"],
    ["fixed", 5, "真的改善了"],
    ["checked", 1, "修好後回來檢查"]
  ];
  /* 頭銜＝地方＋專長：點數集中在哪一區（或哪一里）、哪一類，就叫什麼。不寫死，自己長出來。 */
  var SPEC = ["路口守望員", "巡路員", "街道管家"], LV = [3, 8];
  function placeOf(L) { return window.CityView.whereOf(L.id) || { d: L.district, v: "", cat: 0 }; }
  function isFixed(L) { return L.improved || L.stage === "已改善" || hasUpdate(L); }
  function impactOf() {
    var hist = myHistory(), byLoc = {}, got = { explore: 0, confirmed: 0, verified: 0, fixed: 0, checked: 0 }, at = { d: {}, v: {}, cat: {} }, pts = 0;
    hist.forEach(function (h) { (byLoc[h.loc] = byLoc[h.loc] || []).push(h); });
    Object.keys(byLoc).forEach(function (id) {
      var L = S.byId[id], hs = byLoc[id], p = 0, add = function (k, n) { got[k] += 1; p += n; };
      if (!L) return;
      var concern = hs.some(function (h) { return h.mode === "concern"; });
      if (hs.some(function (h) { return h.mode === "explore" || h.wasFew; })) got.explore += 1;
      if (concern && L.reports.concern >= 2) add("confirmed", 1);
      if (concern && (["已排程", "改善中"].indexOf(L.stage) >= 0 || isFixed(L))) add("verified", 2);
      if (concern && isFixed(L)) add("fixed", 5);
      if (hs.some(function (h) { return h.mode === "praise" || h.mode === "check"; }) || myCheck(L)) add("checked", 1);
      if (!p) return;
      var w = placeOf(L); pts += p;
      ["d", "v", "cat"].forEach(function (k) { at[k][w[k]] = (at[k][w[k]] || 0) + p; });
    });
    var most = function (o) { var k = Object.keys(o).sort(function (a, b) { return o[b] - o[a]; })[0]; return { k: k, share: k == null ? 0 : o[k] / pts }; };
    var d = most(at.d), v = most(at.v), c = most(at.cat), name = "", area = "";
    if (d.k) {
      area = d.k.replace(/區$/, "");
      name = c.share >= 0.6 ? SPEC[+c.k] : "守護者";
    }
    var vill = v.k && v.share >= 0.6 ? v.k + name : "", dist = area + name, title = pts >= LV[1] && vill ? vill : pts >= LV[0] ? dist : "路過的人";
    var goal = LV.filter(function (x) { return pts < x; })[0];
    return { pts: pts, got: got, title: title, dist: dist, vill: vill, goal: goal, next: goal ? "再 " + (goal - pts) + " 點" + (goal === LV[0] ? "，就有你自己地方的頭銜" : "，多半在同一個里，就會變成「某某里" + (name || SPEC[0]) + "」") : "", locs: Object.keys(byLoc).length };
  }
  /* 一筆回報走到哪裡：回報 → 有人也遇過 → 送到市府 → 處理中 → 改善完成 → 有人說變好了 */
  function chainHTML(L, h) {
    if (h.mode === "check") return '<ol class="chain"><li class="on">市府說修好了</li><li class="on">' + (h.result === "ok" ? "你說變好了" : "你說還是有問題") + "</li></ol>";
    var sent = ["district", "fast", "next", "direct"].indexOf(L.route) >= 0 || !!L.dispatched, fixed = L.improved || L.stage === "已改善" || hasUpdate(L);
    var steps = h.mode === "explore"
      ? [["探索", true], [h.result === "ok" ? "你說還好" : "你說要注意", true], ["回報累積中", L.care !== "few"]]
      : [["你回報" + (h.rank ? "（第 " + h.rank + " 位）" : ""), true], ["有人也遇到", L.reports.concern >= 2], ["送到市府", sent],
         ["處理中", ["現勘中", "已排程", "改善中", "已改善"].indexOf(L.stage) >= 0 || fixed], ["改善完成", fixed], [L.reports.praise + " 人說變好了", fixed && L.reports.praise > 0]];
    return '<ol class="chain">' + steps.map(function (s) { return '<li class="' + (s[1] ? "on" : "") + '">' + esc(s[0]) + "</li>"; }).join("") + "</ol>";
  }
  function impactHTML() {
    var hist = myHistory();
    if (!hist.length) return "";
    var im = impactOf(), seen = {};
    var rows = hist.slice().reverse().filter(function (h) { if (seen[h.loc] || !S.byId[h.loc]) return false; seen[h.loc] = 1; return true; });
    return '<div class="sec mine"><div class="sec-h"><h3><i class="mineb static">我</i>我的影響力</h3><span class="badge mock">示意</span></div>' +
      '<div class="impact"><div class="imp-top"><b class="mono">' + im.pts + '</b><span>點・<b>' + esc(im.title) + "</b>" +
      (im.next ? "<small>" + esc(im.next) + "</small>" : "") + "</span></div>" +
      '<ul class="imp-rules">' + IMPACT_RULES.map(function (r) {
        return '<li class="' + (im.got[r[0]] ? "on" : "") + '"><span>' + esc(r[2]) + '</span><span class="mono">+' + r[1] + (im.got[r[0]] ? " × " + im.got[r[0]] : "") + "</span></li>";
      }).join("") + "</ul></div>" +
      '<p class="b-label">你的回報走到哪裡</p><ol class="board">' + rows.map(function (h) {
        var L = S.byId[h.loc];
        return '<li><button class="brow mrow" data-id="' + L.id + '">' + careBadge(L, 24) + '<span class="nm">' + esc(L.name) + '<small class="note">' + mmdd(h.date) + " " + esc(myLine(h)) + (h.updates ? "・補充 " + h.updates + " 次" : "") + "</small>" + chainHTML(L, h) + "</span></button></li>";
      }).join("") + "</ol>" +
      '<p class="note">市府處理有進度時，會顯示在這裡；正式版也會用 LINE 通知你。</p></div>';
  }
  function exploreSecHTML() {
    var list = exploreTargets(), done = list.filter(explored).length;
    if (!list.length) return "";
    return '<div class="sec explore"><div class="sec-h"><h3>🔍 待探索路口（' + list.length + '）</h3><span class="badge mock">示意</span></div>' +
      '<p class="note">經過時按一下「還好」或「要注意」就完成探索。事故多的排前面。</p>' +
      '<div class="xprog"><span style="width:' + Math.round(done / list.length * 100) + '%"></span></div><p class="note">你已探索 <b>' + done + "</b> / " + list.length + " 個</p>" +
      '<ol class="board">' + list.slice(0, 5).map(function (L) {
        return '<li><button class="brow" data-id="' + L.id + '">' + careBadge(L, 24) + '<span class="nm">' + esc(L.name) + deadTag(L) + '<small class="note">近三年事故 ' + L.real.acc_recent + " 件・回報 " + L.reports.concern + " 人</small></span>" +
          (explored(L) ? '<span class="xtag ok">已探索</span>' : '<span class="xtag">待探索</span>') + "</button></li>";
      }).join("") + "</ol></div>";
  }
  function exploreCardHTML(L) {
    if (L.care !== "few" || L.improved || L.doneAt) return "";
    var mine = myHistory().filter(function (h) { return h.loc === L.id && h.mode === "explore"; }).pop();
    if (mine) return '<div class="xcard done"><b>🔍 你探索過這裡</b><p>' + mmdd(mine.date) + " 你說「" + (mine.result === "ok" ? "還好" : "要注意") + "」，謝謝你。</p></div>";
    return '<div class="xcard"><b>🔍 待探索：這裡回報還少</b><p>你經過這裡嗎？這次覺得怎麼樣？</p>' +
      '<div class="actions"><button class="btn" id="x-ok">這次還好</button><button class="btn primary" id="x-warn">要注意</button></div>' +
      '<p class="note">正式版要在路口 100 公尺內（手機定位）才能探索，每個路口一次。</p></div>';
  }
  /* ---------------- 我的成就：稱號收集 + 計點規則（不用先回報就看得到） ---------------- */
  function achCardHTML() {
    var im = impactOf();
    var b = myBadge(im), n = badgesOf(im).filter(function (x) { return x.ok; }).length;
    return '<button class="achcard" id="achopen" type="button"><span class="ach-ic">' + badgeSVG(b, 44) + '</span><span class="ach-tx"><span class="ach-k">你的頭銜（留言旁的稱號）</span><b>' + esc(b.name) + "</b>" +
      "<small>" + im.pts + " 點・徽章 " + n + " / " + badgesOf(im).length + "・換頭銜、看怎麼得點 →</small></span></button>";
  }
  function renderAchievements() {
    S.sel = null;
    var im = impactOf();
    var html = '<button class="back" id="back">← 回到首頁</button>' +
      playerCardHTML(im) + titleDemoHTML(im) +
      '<label class="major"><input type="checkbox" id="pub"' + (isPublic() ? " checked" : "") + "> 讓別人看到我的頭銜（沒勾的話，只有你自己看得到）</label>" +
      '<p class="lede">按「回報」不給點，有結果才給。</p>' +
      '<div class="sec"><div class="sec-h"><h3>徽章圖鑑（' + badgesOf(im).filter(function (x) { return x.ok; }).length + " / " + badgesOf(im).length + '）</h3><span class="badge mock">示意</span></div>' +
      '<p class="note">每解鎖一個徽章，就多一個頭銜可以選。「地方頭銜」會跟著你最常關心的地方和類別改名字。</p>' + badgeGridHTML(im) + "</div>" +
      '<div class="sec"><div class="sec-h"><h3>怎麼得到點數</h3></div><table class="rules"><tr><th>做了什麼</th><th>點數</th><th>你目前</th></tr>' +
      IMPACT_RULES.map(function (r) { return "<tr" + (im.got[r[0]] ? ' class="on"' : "") + "><td>" + esc(r[2]) + '</td><td class="mono">+' + r[1] + '</td><td class="mono">' + im.got[r[0]] + " 次</td></tr>"; }).join("") +
      "</table></div>" +
      '<div class="sec"><div class="sec-h"><h3>為什麼亂報拿不到分</h3></div><ul class="plain">' +
      "<li>同一個 LINE 帳號、同一個地方只算一次；再回報只能補充內容。</li>" +
      "<li>一天最多新增 " + window.CityView.maxNew + " 個點。別人放的點，還是可以按「我也遇到」。</li>" +
      "<li>人在現場（100 公尺內）會多一個「在現場」標記，給市府參考。沒有標記也照樣算。</li>" +
      "<li>常亂報的人，要有別人也遇到才算（正式版）。</li></ul></div>" +
      '<div class="sec"><div class="sec-h"><h3>和鄰里一起玩</h3></div><p class="note">正式版會公布各里的探索數，比里不比個人。</p></div>' +
      (myHistory().length ? impactHTML() : '<div class="sec"><p class="note">你還沒有回報或探索。可以先從首頁的「🔍 待探索路口」開始。</p></div>');
    $("pin").innerHTML = html;
    $("back").addEventListener("click", function () { renderOverview(); });
    $("pub").addEventListener("change", function () { setPublic(this.checked); });
    $("pin").querySelectorAll(".brow").forEach(function (b) { b.addEventListener("click", function () { select(b.dataset.id, true); }); });
    $("pin").querySelectorAll("[data-eq]").forEach(function (b) { b.addEventListener("click", function () { setEquipped(b.dataset.eq); var top = $("panel").scrollTop; renderAchievements(); $("panel").scrollTop = top; }); });
    $("panel").classList.add("expanded");
    $("panel").scrollTop = 0;
  }

  /* ---------------- 使用說明：互動練習導覽 ----------------
     按 ? 開始。光圈框出畫面上真正的按鈕，手指提示要點哪裡，由使用者自己點，點對了就自動到下一步。
     全程是「練習模式」：回報、探索、徽章、派案都只在記憶裡，導覽結束後全部還原，不會真的登記。 */
  var SAMPLE = function () {  // 用潛在危險裡回報最多的路口示範
    return S.locs.filter(function (L) { return L.quadrant === "prevent"; }).sort(function (a, b) { return b.reports.concern - a.reports.concern; })[0] || S.locs[0];
  };
  var q = function (sel) { return function () { return document.querySelector(sel); }; };
  /* 每一步需要的畫面不在（例如上一步跳過或沒點到）就自動補好，光圈才找得到按鈕 */
  function needProfile() { var L = SAMPLE(); if (!document.querySelector("#metoo") || S.sel !== L.id) select(L.id, true); }
  function needChat() { needProfile(); if ($("phone").hidden) R.open({ loc: SAMPLE().id, mode: "concern", quick: true }); }
  function trafficHome() { window.CityView.demoArea(); S.layer = "reports"; }
  function needOverview() { if (!window.CityView.traffic()) trafficHome(); if (!$("phone").hidden) R.close(); if (!document.querySelector(".sec.explore") && !document.querySelector("#achopen")) renderOverview(); }
  function needExploreCard() { if (!document.querySelector("#x-ok") && !document.querySelector(".xcard.done")) { var L = exploreTargets()[0]; if (L) select(L.id, true); } }
  function needAch() { if (!document.querySelector(".bgrid")) renderAchievements(); }
  function openRules() { var d = $("rules"); if (d) d.open = true; }
  function needMerged() {  // 還有「可能是同一個」沒確認：先合併，後面才結得了案
    if (!G.cat) return; var L = practiceCase(), o = window.CityView.linksOf(L); if (!o.length) return;
    o.forEach(function (p) { window.CityView.merge(L, p.id); }); if (S.view === "gov") window.GovView.render();
  }
  function toCitizen() { if (S.view !== "citizen" && window.GovView) window.GovView.setView("citizen"); }
  /* 整趟練習固定同一個案件：優先挑還沒派案的 */
  function practiceCase() {
    if (!G.caseId && G.cat) {
      var ps = window.CityView.pool(G.cat).filter(function (L) { return window.GovView.bucketOf(L) === "wait" && !L.dispatched; }).sort(function (a, b) { return !!window.CityView.linksOf(b).length - !!window.CityView.linksOf(a).length || b.reports.concern - a.reports.concern; });
      G.caseId = ps[0].id;
    }
    if (!G.caseId) {
      var cs = S.locs.filter(function (L) { return L.route === "district" && L.district === "中壢區"; }).sort(function (a, b) { return (a.prio || 99) - (b.prio || 99); });
      var c = cs.filter(function (L) { return !L.dispatched && !L.returned; })[0] || cs[0] || SAMPLE();
      G.caseId = c.id;
    }
    return S.byId[G.caseId];
  }
  /* 市府端「點圓圈」用的路口：不在本月名單、潛在危險的優先 */
  function quietSample() {
    var ls = S.locs.filter(function (L) { return !$("case-" + L.id) && !L.improved; });
    var near = ls.filter(function (L) { return L.district === "中壢區"; }); if (near.length) ls = near;
    return ls.filter(function (L) { return L.quadrant === "prevent"; })[0] || ls[0] || SAMPLE();
  }
  function needQuick() { if (!$("quick") && window.GovView) window.GovView.focus(quietSample().id); }
  function firstCase() { var id = practiceCase().id; if (S.view === "gov" && !$("case-" + id) && ["district", "fast", "direct"].indexOf(practiceCase().route) >= 0 && document.querySelector("#pin #track")) window.GovView.show(id); return $("case-" + id); }
  function clickCase(sel) { var b = inCase(sel)(); if (b) b.click(); }
  function needDispatched() { needMerged(); if (!practiceCase().dispatched) clickCase('[data-act="dispatch"]'); }
  function needReturned() { if (practiceCase().returned) return; needDispatched(); clickCase('[data-act="return"]'); }
  function needSched() {
    var L = practiceCase(); if (L.schedule || L.doneMonth) return;
    var d = new Date(window.CityView.state.base.asof + "T00:00:00"); d.setDate(1); d.setMonth(d.getMonth() + 3);
    L.stage = "已排程"; L.schedule = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
    renderMarkers(); if (window.GovView) window.GovView.render();
  }
  function needSchedProfile() { needSched(); toCitizen(); var L = practiceCase(); if (S.sel !== L.id || !document.querySelector(".minenote.prog")) select(L.id, true); }
  function needDoneForm() { needMerged(); if (!practiceCase().doneMonth && !inCase('[id^="c-text-"]')()) clickCase('[data-act="done"]'); }
  function needDone() { var L = practiceCase(); if (!L.doneMonth && window.GovView) window.GovView.complete(L, G.cat ? window.Kinds.list[L.sub].see[0][2] : "改善路口視線", L.owners[0]); }
  function needCaseProfile() { needDone(); toCitizen(); var L = practiceCase(); if (S.sel !== L.id || !document.querySelector("#better")) select(L.id, true); }
  function needVote() { needCaseProfile(); if (!voted() && !$("c-ask")) $("better").click(); }
  function voted() { return !!myCheck(practiceCase()); }
  function needPraiseChat() { needCaseProfile(); if ($("phone").hidden) R.open({ loc: practiceCase().id, mode: "praise" }); }
  var inCase = function (sel) { return function () { var c = firstCase(); return c && c.querySelector(sel); }; };
  /* 三類、兩端都從這裡開始：先選地方，再選類別。固定用中壢區練習，後面的案件才接得上 */
  function zone() { return window.CityView.state.base.districts.map(function (d) { return d.name; }).indexOf("中壢區"); }
  function inZone() { var c = window.CityView.state.scope; return c.length === 1 && c[0].d === zone() && c[0].v < 0; }
  function atHome() { return S.view === "gov" || !!$("c-cats"); }
  function redraw() { if (S.view === "gov") window.GovView.render(); else renderOverview(); }
  function wholeCity() { window.CityView.endReport(); trafficHome(); redraw(); window.CityView.fit(600); }
  function needZone() { if (!inZone() || !atHome()) { homeCat(); redraw(); window.CityView.fit(600); } }
  function needCat() { if (!inZone() || !atHome() || window.CityView.single() !== G.cat) { homeCat(); redraw(); window.CityView.fit(600); } }
  function placeSteps(gov) {
    return [
      { t: "先選地方", b: (gov ? "你負責哪一區，就選哪一區。" : "想看哪裡，就選哪裡。") + "現在是全桃園，<b>從「行政區」選單選「中壢區」</b>。", act: function () { if (inZone()) return; wholeCity(); }, until: inZone, el: q("#c-d") },
      { t: "還可以選得更細", b: gov ? "選「里」，就只看那一個里。負責好幾區的話，按<b>「＋ 加另一個區或里」</b>一起看；按「回全桃園」就重來。" : "選「里」，就只看那一個里。想一次看好幾個地方，按<b>「＋ 加另一個區或里」</b>。也可以直接搜尋路名，或按「📍 我附近」看身邊的。", act: needZone, el: q(".findbox") },
      { t: gov ? "再選你負責的類別" : "再選你關心的事", b: function () { return "一次看一類，地圖才不會太亂。這次練習<b>點「" + catName() + "」</b>。"; }, do: true, act: needZone, el: function () { return document.querySelector('[data-g="' + G.cat + '"]'); } }
    ];
  }
  function filterStep() {
    return { t: "只看你要的", b: function () { return "<b>只看還沒完成的</b>：把修好的先藏起來。<br><b>過去紀錄</b>：找回完工超過 3 個月的。" + (G.cat ? "" : "<br><b>疊上真實事故</b>：看哪些路口常出車禍。"); }, act: needCat, el: q(".chips.refs") };
  }
  function listStep() {
    return { t: "要注意哪幾個", b: function () { return "清單可以換看法：最多人反映、等最久" + (G.cat ? "、修過又壞、修了還有問題" : "") + "。里長、議員可以按最下面的<b>「複製這個範圍的摘要」</b>，貼到 LINE 群組。"; }, act: needCat, el: q("#c-top") };
  }
  var PERF = { t: "修得怎麼樣", b: "收到幾件、修好幾件、多久修好，每個月都看得到。<b>收到一直比修好多</b>，就是案件愈積愈多了。", act: needCat, el: q("#perf") };
  /* 步驟：do＝要使用者點 el；until＝要等到畫面出現某個狀態（例如回報完成）；沒有 do/until 就是說明，按「下一步」 */
  var TOUR = {
    citizen: [
      { t: "來練習一次吧！", b: "接下來你會<b>自己動手</b>：選地方、找路口、回報、探索、收集徽章。<br><b>這是練習模式</b>，結束後會還原。", pick: true,
        act: function () { toCitizen(); trafficHome(); renderOverview(); fitAll(true); } },
    ].concat(placeSteps(false), [filterStep(),
      { t: "這裡怎麼運作", b: "交通安全由我們收集，每月挑出來請市府會勘。點數和避免亂報的規則也寫在這裡，平常收著，想看再點開。", act: function () { needCat(); openRules(); }, el: q("#rules") },
      listStep(),
      { t: "看懂地圖", b: "一個圓圈＝一個路口，數字和大小＝回報人數。紅色「亡 1」是近三年死亡事故件數。", act: function () { needCat(); fitAll(true); }, el: q("#legend") },
      { t: "點這個圓圈", b: "這是「潛在危險」的路口：事故比附近少，但很多人覺得危險。<b>點它</b>打開小檔案。", do: true,
        el: function () { var L = SAMPLE(); return S.markers[L.id] && S.markers[L.id].el; },
        act: function () { var L = SAMPLE(); S.map.easeTo({ center: [L.lon, L.lat], zoom: 15.6, duration: 600, offset: window.CityView.lift() }); }, wait: 750 },
      { act: needProfile, t: "摘要卡", b: "近三年事故、死亡、多少人回報、市府處理到哪，都在這裡。", el: q(".sumcard") },
      { t: "你也遇到？點「我也遇到」", b: "點這個按鈕，會打開回報小幫手。", do: true, el: q("#metoo"), act: needProfile, wait: 700 },
      { act: needChat, t: "在對話裡點選", b: "照小幫手的問題<b>一路點下去</b>，不用打字。", until: function () { return document.querySelector("#chat .done"); }, el: q("#phone") },
      { t: "你是第幾位", b: "送出後會告訴你，你是第幾個回報這裡的人。", el: q("#chat .done") },
      { t: "關掉小幫手", b: "點右上角的 ×。", do: true, el: q("#phone-x") },
      { t: "🔍 去探索一個路口", b: "虛線＝回報還少。<b>點清單裡的第一個</b>。", do: true,
        el: q(".sec.explore .brow"), act: function () { if (!$("phone").hidden) R.close(); trafficHome(); renderOverview(); fitAll(true); } },
      { act: needExploreCard, wait: 700, t: "告訴我們這裡怎麼樣", b: "假裝你剛經過這裡，<b>點「這次還好」</b>就完成探索。", do: true, el: q("#x-ok") },
      { t: "回到首頁", b: "點「← 回到首頁」。", do: true, el: q("#back") },
      { act: needOverview, t: "看你的成就", b: "剛剛的探索解鎖了徽章，可以換<b>頭銜</b>（你的稱號）。按回報不給點，別人也遇到、市府確認、真的改善才給。<b>點這張卡</b>。", do: true, el: q("#achopen") },
      { act: needAch, t: "這是你的頭銜", b: "頭銜就是你在這裡的<b>稱號</b>，會跟在你的留言後面。別人一看就知道你常幫哪裡、常幫什麼。要不要讓別人看到，由你決定。", el: q(".mytitle") },
      { act: needAch, t: "換上新頭銜", b: "剛剛探索完，解鎖了新徽章<b>「尋寶新手」</b>。<b>點「戴上這個頭銜」</b>，換成它。", do: true, el: function () { return document.querySelector('[data-eq="seek1"]') || document.querySelector(".bcard.eq"); } },
      { act: needAch, t: "換好了", b: "留言會變成這樣。之後想換，從首頁的<b>「你的頭銜」</b>進來就可以。", el: q(".mytitle") },
      { t: "進階：切到「兩者對照」", b: "最後看事故和回報有沒有落差。<b>點「兩者對照」</b>。", do: true, el: q('[data-layer="compare"]'), act: function () { trafficHome(); renderOverview(); fitAll(true); } },
      { t: "讀散布圖", b: "每個點是一個路口：<b>左上</b>＝很多人說危險，事故比較少；<b>右下</b>＝事故多，卻少人回報。<b>點左上的任一個點</b>試試。", do: true, el: q("#scatcard .scatter") },
      { t: "練習完成！", b: "你已經走完一次：選地方 → 找路口 → 回報 → 探索 → 收集徽章 → 讀散布圖。<br>隨時按右上角 ? 可以再練習一次。" }
    ]),
    gov: [
      { t: "來練習一次承辦流程", b: "你會<b>自己動手</b>處理一個案件：選範圍、看順序、確認權責、派案進 1999、局處退回、改派、排程、登錄完工，再到市民端檢查。<br><b>這是練習模式</b>，結束後全部還原。", pick: true,
        act: wholeCity }
    ].concat(placeSteps(true), [
      { act: needCat, t: "先看分工", b: "交通安全<b>每月挑選</b>：每區前 3 名，加上急件。同一個路口常牽涉好幾個單位，所以常要會勘。", el: q(".flow") },
      { t: "看懂地圖", b: "一個圓圈＝一個路口，數字和大小＝回報人數。紅色「亡 1」是近三年死亡事故件數。", act: function () { setLayer("reports"); fitAll(true); }, el: q("#legend") },
      { t: "三種看法", b: "<b>市民回報</b>：哪裡讓人害怕。<b>真實事故</b>：哪裡常出事。<b>兩者對照</b>：找出事故比較少、但很多人覺得危險的路口。", el: function () { var b = document.querySelector("[data-layer]"); return b && b.parentNode; } },
      { t: "點這個圓圈", b: "這個路口沒進本月名單，承辦也可以自己點開來看。<b>點它</b>。", do: true,
        el: function () { var L = quietSample(); return S.markers[L.id] && S.markers[L.id].el; },
        act: function () { var L = quietSample(); S.map.easeTo({ center: [L.lon, L.lat], zoom: 15.6, duration: 600, offset: window.CityView.lift() }); }, wait: 750 },
      { t: "路口摘要", b: "回報、事故、AI 摘要都在這裡。覺得要處理，就按「主動列入本月案件」。", act: needQuick, el: q("#quick") },
      { t: "1. 先看全貌：散布圖", b: "一個點就是一個路口。<b>左上</b>＝很多人說危險、事故還少；<b>右下</b>＝常出事、卻少人回報。", act: function () { var k = $("quick"); if (k) k.remove(); fitAll(true); setScat(true); }, el: q("#scatcard") },
      { t: "2. 本月處理順序", b: "① 近三年有死亡事故 ② 急件 ③ 學校、醫院附近 ④ 事故和回報都多的。", el: q(".prio") },
      PERF,
      { t: "3. 讀案件卡", b: "AI 把幾十筆回報濃縮成摘要，列出原因和人數。", el: inCase(".case-ai") },
      { t: "4. 確認權責單位", b: "AI 依對照表建議主責和協辦，可以換主責、加減單位。這次照 AI 建議就好。", el: inCase(".case-owners") },
      { t: "5. 確認派案", b: "<b>點「確認派案」</b>，系統會在 1999 開一張案件。", do: true, el: inCase('[data-act="dispatch"]') },
      { t: "已經進 1999 了", b: "這裡看得到 1999 案號和送出的資料。", el: inCase(".dispatch") },
      { t: "6. 模擬局處退回", b: "局處<b>不用登入這裡</b>，會在原本的 1999 流程退回。Demo 沒有真的接 1999，所以由你模擬：<b>點「模擬：…從 1999 退回」</b>。", do: true, act: needDispatched, el: inCase('[data-act="return"]') },
      { t: "7. 派案窗口：改派", b: "退回理由和建議單位傳回來了。主責選一個，協辦可以勾好幾個，再<b>點「確認改派」</b>。", do: true, act: needReturned, box: inCase(".dispatch"), el: inCase('[data-act="reassign"]') },
      { t: "8. 排定什麼時候改", b: "<b>從選單選「已排程」</b>，寫要改什麼、預計效果和完工月份，再按「更新為已排程」。市民會同步看到。",
        until: function () { var L = practiceCase(); return L.stage === "已排程" && !!L.schedule; }, el: function () { return inCase(".case-area form")() ? inCase(".case-area")() : inCase(".stg")(); } },
      { t: "案件進到「已排程」", b: "這裡看得到預計幾月完工。施工期間，案件就留在這一格。", act: function () { needSched(); if (window.GovView) window.GovView.showTrack("sched"); }, el: q("#track") },
      { t: "換到市民端看", b: "排好之後，市民看到什麼？<b>點「市民端」</b>。", do: true, act: needSched, el: q('#viewseg [data-view="citizen"]') },
      { c: 1, t: "市民看到「已排程」", b: "預計幾月完工、要改什麼、預計效果都看得到。這時候還沒修好，所以<b>還不能投票</b>。", act: needSchedProfile, wait: 700, el: q(".minenote.prog") },
      { c: 1, t: "⏩ 快轉到完工那天", b: "過了幾個月，工程做完了。<b>點「市府端」</b>回去登錄。", do: true, el: q('#viewseg [data-view="gov"]') },
      { t: "9. 登錄完工", b: "工程做完了，<b>點「登錄完工」</b>。", do: true, el: inCase('[data-act="done"]') },
      { t: "寫修了什麼", b: "點一個建議，或自己寫一句（例如「更換燈具」），再按<b>最下面的「登錄完工」</b>。市民會看到這段文字。",
        act: needDoneForm, until: function () { return !!practiceCase().doneMonth; }, el: inCase(".case-area") },
      { t: "10. 案件去哪了？", b: "剛剛這件跑到<b>「已完工」</b>。這一格平常只算今年的，還沒完成的會一直留著。", act: function () { needDone(); if (window.GovView) window.GovView.showTrack("done"); }, el: q("#track") },
      { t: "11. 再換到市民端", b: "修好了，換市民檢查。<b>點「市民端」</b>。", do: true, act: needDone, el: q('#viewseg [data-view="citizen"]') },
      { c: 1, t: "市民看到「修好了」", b: "市府寫了修什麼，現在可以投票了。", act: needCaseProfile, wait: 700, el: q(".sumcard") },
      { c: 1, t: "12. 重新投票", b: "正式版會用 LINE 通知回報過的人回來檢查。<b>點「這裡變好了」</b>。", do: true, act: needCaseProfile, el: q("#better") },
      { c: 1, t: "選哪裡變好了", b: "選一個就完成。市民的檢查結果會回到市府端的「已完工」。", act: function () { if (G.cat) needVote(); else needPraiseChat(); }, until: function () { return G.cat ? voted() : document.querySelector("#chat .done"); }, el: function () { return G.cat ? $("c-ask") : $("phone"); } },
      { c: 1, t: "練習完成！", b: "你已經走完一輪：派案 → 退回改派 → 排程 → 完工 → 市民檢查。隨時按 ? 再練一次。" }
    ])
  };
  /* 道路與設施、環境：同一套步驟，換成各自的問題和圖 */
  var EX = [null, { sub: 1, place: [121.2215, 24.9665] }, { sub: 8, place: [121.2215, 24.9665] }];
  function catName() { return window.CityView.state.base.groups[G.cat].name; }
  function subName() { return window.CityView.state.base.subs[EX[G.cat].sub][1]; }
  function homeCat() {
    var CV = window.CityView, C = CV.state; CV.endReport();
    CV.pickGroup(G.cat); C.open = C.past = false; C.adding = false;
    C.scope = [{ d: C.base.districts.map(function (d) { return d.name; }).indexOf("中壢區"), v: -1 }];
  }
  function gRow() { return document.querySelector("#c-top [data-pid]"); }
  function needPoint() { if (!document.querySelector(".ptcard")) { homeCat(); renderOverview(); var r = gRow(); if (r) r.click(); } }
  function joined() { return !!(S.sel && document.querySelector(".ptcard") && myReport(S.sel, "concern")); }
  function repStep(n) { var r = window.CityView.state.rep; return r && r.sub >= 0 && r.step >= n; }
  function picks() { if (!window.CityView.state.rep) $("report").click(); }
  function mineNew() { return !!(S.sel && S.sel[0] === "M"); }
  var GENERIC = {
    citizen: [
      { t: "來練習一次吧！", b: function () { return "這次練習<b>" + catName() + "</b>：選地方、看別人反映了什麼、說「我也遇到」，再自己放一個點。<br><b>這是練習模式</b>，結束後會還原。"; }, pick: true,
        act: function () { toCitizen(); wholeCity(); } }
    ].concat(placeSteps(false), [
      { t: "再選更細的問題", b: function () { return "只關心其中一種，就點它，例如「" + subName() + "」。再點一次就取消。"; }, act: needCat, el: q("#c-subs") },
      filterStep(),
      { t: "這裡怎麼運作", b: "這一類會轉給 1999 處理（示意），大家在這裡看進度、修好後回來檢查。點數和避免亂報的規則也在這裡，想看再點開。", act: function () { needCat(); openRules(); }, el: q("#rules") },
      { t: "看懂地圖", b: "一個圓圈＝一個地方，越大表示越多人反映；淡色是已經完成。虛線連起來的兩個圓圈，可能是同一個，等市府確認。", el: q("#legend") },
      listStep(),
      { t: "點第一個地方", b: "這是最多人反映、還沒完成的。<b>點它</b>。", do: true, el: gRow, act: function () { if (!gRow()) { homeCat(); renderOverview(); } } },
      { t: "看大家說了什麼", b: "每一類的圖都不一樣：坑洞看大小、路燈看幾盞、噪音看幾點最吵。", act: needPoint, wait: 800, el: q(".sec.viz") },
      { t: "點「我也遇到」", b: "人數會加在同一個地方，不會變成好幾張單。", do: true, act: needPoint, el: q("#c-me") },
      { t: "回答兩題", b: "<b>各選一個，再按「送出」</b>。不用打字，也不會問你是誰。", act: function () { if (!joined() && !$("c-ask")) { needPoint(); if ($("c-me")) $("c-me").click(); } }, until: joined, el: q("#c-ask") },
      { t: "處理到哪裡了", b: "已收到、處理中、已排程、已完成，大家看到的都一樣。", el: q(".psteps") },
      { t: "怎麼認出它", b: "是哪一種、在哪個位置、多大、長什麼樣子。沒有照片的話，你可以幫忙補一張。", el: q("#c-look-sec") },
      { t: "自己放一個點", b: "地圖上沒有的問題，自己放。<b>點「回報」</b>。", do: true, el: q("#report") },
      { t: "選問題", b: function () { return "<b>點「" + subName() + "」</b>。"; }, do: true, act: picks, el: function () { return document.querySelector('[data-s="' + EX[G.cat].sub + '"]'); } },
      { t: "在地圖上點位置", b: "<b>點地圖任何一個地方</b>，會放下大頭針。不用剛好在路口。", wait: 700,
        act: function () { if (!repStep(2)) { picks(); document.querySelector('[data-s="' + EX[G.cat].sub + '"]').click(); } S.map.jumpTo({ center: EX[G.cat].place, zoom: 16 }); },
        until: function () { var r = window.CityView.state.rep; return r && r.at && !!document.querySelector("#c-found button"); }, el: q("#map") },
      { t: "是同一個嗎？", b: "附近有人講過，會由近到遠列出來，附上距離和樣子。很近的選了就算同一件；<b>稍遠的先分開記</b>，市府確認才合併。認不出來就選「不確定」，由市府到現場確認。<b>選一個按鈕</b>往下走。", until: function () { return !!$("c-ask"); }, el: q("#c-found") },
      { t: "回答完，送出", b: "每題<b>選一個，再按「送出」</b>。「長什麼樣子」會公開，「跟市府說的」不公開，都可以不寫。", until: joined, el: q("#c-ask") },
      { t: "你的點上地圖了", b: "之後別人經過，也可以說「我也遇到」。市府一有進度，這裡就會更新。", el: q(".ptcard") },
      { t: "練習完成！", b: "你已經走完一次：選地方 → 看地圖 → 我也遇到 → 自己放點。<br>隨時按右上角 ? 可以換一類再練習。" }
    ]),
    gov: [
      { t: "來練習一次承辦流程", b: function () { return "這次處理<b>" + catName() + "</b>：選範圍、看分工、派案進 1999、局處退回、改派、排程、登錄完工，再到市民端檢查。<br><b>這是練習模式</b>，結束後全部還原。"; }, pick: true,
        act: wholeCity }
    ].concat(placeSteps(true), [
      { act: needCat, t: "先看分工", b: function () { return window.Kinds.flow[G.cat].how; }, el: q(".flow") },
      { t: "怎麼分急不急", b: "只問一件事：<b>放著不管，多久會有人受傷？</b>時限參考臺北市的規定。平常收著，承辦想看再點開。", act: function () { var d = $("levels"); if (d) d.open = true; }, el: q("#levels") },
      { t: "1. 先處理哪一件", b: "今天可能有人受傷的先，再看有沒有超過時限，最後看人數。", act: function () { var d = $("levels"); if (d) d.open = false; }, el: q(".prio") },
      { t: "2. 誰手上有幾件", b: "依主責單位分好了。點一個單位，就只看它的案件。", el: q("#units") },
      PERF,
      { t: "3. 讀案件卡", b: "AI 把大家的回報濃縮成幾句話。", el: inCase(".case-ai") },
      { t: "4. 確認權責單位", b: "市民選的答案會對到單位，AI 先建議主責。可以換主責、加減單位，這次照建議就好。", el: inCase(".case-owners") },
      { t: "是不是同一個？", b: "有市民回報時選了「不確定」。可以合併、分開，或到現場再看；確認之前不能結案。這次<b>點「是同一個，合併」</b>。", do: true, el: inCase("[data-merge]") }
    ], TOUR.gov.slice(-17))
  };
  function steps() { return G.cat ? GENERIC[G.set] : TOUR[G.set]; }
  var G = { cat: 0, set: "citizen", i: 0, timer: null, snap: null, run: 0, miss: 0, heals: 0, caseId: null };
  /* 練習模式：存一份快照，導覽結束後還原；期間的回報紀錄與頭銜只放在記憶裡 */
  function practiceStart() {
    G.snap = { locs: JSON.stringify(S.locs), me: S.me, view: S.view, layer: S.layer, gov: window.GovView.snapshot(), city: window.CityView.snapshot() };
    S.practice = { hist: [], eq: null };  // 從空白紀錄開始，已經回報或探索過的人也能完整練習
  }
  function practiceEnd() {
    if (!G.snap) return;
    JSON.parse(G.snap.locs).forEach(function (o, i) { var L = S.locs[i]; Object.keys(L).forEach(function (k) { delete L[k]; }); Object.keys(o).forEach(function (k) { L[k] = o[k]; }); });
    S.me = G.snap.me; S.practice = null;
    $("phone").hidden = true; R.waitingForPick = false; S.sel = null; S.layer = "reports";
    var snap = G.snap; G.snap = null;
    window.GovView.restore(snap.gov);
    window.GovView.setView(snap.view);
    window.CityView.restore(snap.city);  // 範圍和類別也回到練習前
    if (snap.view === "gov") window.GovView.render(); else renderOverview();
    renderMarkers(); window.CityView.fit(500);
  }
  function openGuide(start) {
    if (!window.CityView.state.on) return;
    G.cat = start ? G.cat : Math.max(0, window.CityView.single());
    G.set = S.view === "gov" ? "gov" : "citizen"; G.i = start || 0; G.run += 1; G.waiting = false; G.caseId = null;
    var el = $("guide");
    if (!el) {
      el = document.createElement("div"); el.id = "guide"; el.className = "tour";
      el.innerHTML = '<div class="t-bk" data-s="t"></div><div class="t-bk" data-s="b"></div><div class="t-bk" data-s="l"></div><div class="t-bk" data-s="r"></div>' +
        '<div class="t-hole" id="t-hole"></div><div class="t-tap" id="t-tap" aria-hidden="true">👆</div><div class="t-flag">練習模式・不會真的送出</div>' +
        '<div class="t-tip" id="t-tip" role="dialog" aria-modal="false" aria-labelledby="guide-t"></div>';
      document.body.appendChild(el);
      // 使用者點到光圈裡的目標：讓原本的功能先跑，再進下一步
      document.addEventListener("click", function (e) {
        if (el.hidden) return;
        var st = steps()[G.i], t = st.do && st.el && st.el();
        if (t && (t === e.target || t.contains(e.target))) nextSoon(650);
      }, true);
    }
    hideFixToast();
    if (!G.snap) practiceStart();
    if (start) homeCat();
    el.hidden = false; runStep();
    clearInterval(G.timer);
    G.timer = setInterval(function () {  // 畫面會重畫，持續追著目標；until 步驟達成就前進
      if (el.hidden) return;
      var st = steps()[G.i];
      if (st.until && st.until()) nextSoon(700);
      else heal(st);
      if (st.until && !G.waiting) {  // 目標換了（例如選「已排程」後跳出表單）就捲過去，送出按鈕才看得到
        var cur = st.el && st.el();
        if (cur && G.seen && cur !== G.seen && $("panel").contains(cur)) cur.scrollIntoView({ block: "center", behavior: "smooth" });
        G.seen = cur;
      }
      place();
    }, 300);
  }
  /* 只在「還是同一次導覽、同一步」時才前進；關掉或已經換步就作廢，重開才不會跳步或卡住 */
  function nextSoon(ms) {
    if (G.waiting) return;
    var run = G.run, i = G.i;
    G.waiting = true;
    setTimeout(function () { if (run !== G.run || i !== G.i) return; G.waiting = false; next(); }, ms);
  }
  /* 要動手的步驟找不到按鈕（例如使用者把視窗關掉）：先補回畫面，還是沒有就往下走 */
  function heal(st) {
    if (!(st.do || st.until) || G.waiting) return;
    var t = st.el && st.el(), r = t && t.getBoundingClientRect();
    if (r && r.width) { G.miss = 0; return; }
    G.miss += 1;
    if (G.miss < 6) return;
    G.miss = 0; G.heals += 1;
    if (st.act && G.heals < 3) runStep(true); else if (st.do) next();
  }
  function next() { var n = steps().length; if (G.i < n - 1) { G.i += 1; runStep(); } }
  function closeGuide() {
    var el = $("guide"); if (el) el.hidden = true;
    clearInterval(G.timer);
    G.run += 1; G.waiting = false; G.caseId = null;
    practiceEnd();
  }
  function runStep(again) {
    var st = steps()[G.i], run = G.run, i = G.i, same = function () { return run === G.run && i === G.i; };
    G.waiting = false; G.seen = null; G.miss = 0; if (!again) G.heals = 0;
    if (G.set === "gov" && !st.c && S.view !== "gov" && window.GovView) window.GovView.setView("gov");
    $("t-tip").classList.add("moving");
    if (st.act) st.act();
    setTimeout(function () {
      if (!same()) return;
      var t = st.el && st.el();
      if (t && t.scrollIntoView) {
        var inP = $("panel").contains(t);
        $("panel").classList.toggle("expanded", inP);  // 手機：目標在地圖上就把資訊欄收起來，不要蓋住
        if (inP) t.scrollIntoView({ block: "center", behavior: "auto" });
      }
      setTimeout(function () { if (!same()) return; drawTip(); place(); $("t-tip").classList.remove("moving"); }, 380);
    }, st.wait || 260);
  }
  function drawTip() {
    var all = steps(), st = all[G.i], last = G.i === all.length - 1, act = st.do || st.until, body = typeof st.b === "function" ? st.b() : st.b;
    $("t-tip").innerHTML = '<div class="ghead"><span class="eyebrow">練習導覽・' + (G.set === "gov" ? "市府端" : "市民端") + "・" + (G.i + 1) + " / " + all.length + '</span><button class="x" id="g-x" type="button" aria-label="結束導覽">×</button></div>' +
      '<h2 id="guide-t">' + (act ? '<span class="t-do">換你</span>' : "") + st.t + '</h2><div class="gbody">' + body + "</div>" +
      (st.pick ? '<p class="b-label">選一類來練習</p><div class="opts t-cats">' + window.CityView.eachGroup(function (g, i) { return '<button type="button" class="opt" data-tc="' + i + '" aria-pressed="' + (G.cat === i) + '">' + g.icon + " " + g.name + "</button>"; }).join("") + "</div>" : "") +
      '<div class="gfoot"><button class="btn" id="g-prev" type="button"' + (G.i ? "" : " disabled") + '>上一步</button>' +
      '<span class="gdots">' + all.map(function (_, k) { return '<i class="gd' + (k === G.i ? " on" : k < G.i ? " done" : "") + '"></i>'; }).join("") + "</span>" +
      (act ? '<button class="btn ghost" id="g-next" type="button">跳過這步</button>' : '<button class="btn primary" id="g-next" type="button">' + (last ? "結束練習" : "下一步") + "</button>") + "</div>";
    $("g-x").addEventListener("click", closeGuide);
    $("t-tip").querySelectorAll("[data-tc]").forEach(function (b) { b.addEventListener("click", function () { G.cat = +b.dataset.tc; G.caseId = null; runStep(); }); });
    $("g-prev").addEventListener("click", function () { G.i = Math.max(0, G.i - 1); runStep(); });
    $("g-next").addEventListener("click", function () { if (last) closeGuide(); else next(); });
  }
  /* 光圈框住目標，四周擋住別的操作（光圈裡可以點）；說明卡放在旁邊放得下的地方 */
  function place() {
    var st = steps()[G.i], btn = st.el && st.el(), t = (st.box && st.box()) || btn, hole = $("t-hole"), tip = $("t-tip"), tap = $("t-tap");
    var W = window.innerWidth, H = window.innerHeight, narrow = W <= 820, pad = 6;
    var r = t && t.getBoundingClientRect ? t.getBoundingClientRect() : null;
    if (r && (r.width === 0 || r.bottom < 0 || r.top > H)) r = null;
    var x = W / 2, y = H / 2, w = 0, h = 0;
    if (r) { x = Math.max(2, r.left - pad); y = Math.max(2, r.top - pad); w = Math.min(W - 2, r.right + pad) - x; h = Math.min(H - 2, r.bottom + pad) - y; }
    hole.style.cssText = "left:" + x + "px;top:" + y + "px;width:" + w + "px;height:" + h + "px";
    hole.classList.toggle("act", !!(st.do || st.until));
    var bk = $("guide").querySelectorAll(".t-bk"), open = !!r;
    // 光圈裡一律保持明亮；不用動手的步驟由光圈本身擋住點擊
    hole.style.pointerEvents = r && !(st.do || st.until) ? "auto" : "none";
    var X = open ? x : W, Y = open ? y : H, Wd = open ? w : 0, Hd = open ? h : 0;
    bk[0].style.cssText = "left:0;top:0;width:" + W + "px;height:" + (open ? Y : H) + "px";
    bk[1].style.cssText = "left:0;top:" + (Y + Hd) + "px;width:" + W + "px;height:" + Math.max(0, H - Y - Hd) + "px";
    bk[2].style.cssText = "left:0;top:" + Y + "px;width:" + X + "px;height:" + Hd + "px";
    bk[3].style.cssText = "left:" + (X + Wd) + "px;top:" + Y + "px;width:" + Math.max(0, W - X - Wd) + "px;height:" + Hd + "px";
    var br = r && st.do && btn ? btn.getBoundingClientRect() : null;  // 光圈可以比按鈕大（box），手指仍指著按鈕
    tap.style.cssText = br ? "left:" + (br.left + br.width / 2 - 12) + "px;top:" + (br.top + Math.min(br.height / 2, 40)) + "px;opacity:1" : "opacity:0";
    var tw = Math.min(360, W - 24), th = tip.offsetHeight || 220, L, T;
    if (narrow || !r) {
      L = (W - tw) / 2;
      T = !r ? (H - th) / 2 : (r.top + r.height / 2 > H / 2 ? 12 : H - th - 12);
    } else if (r.right + 16 + tw < W) { L = r.right + 16; T = r.top; }
    else if (r.left - 16 - tw > 0) { L = r.left - 16 - tw; T = r.top; }
    else { L = Math.min(Math.max(12, r.left), W - tw - 12); T = r.bottom + 14 + th < H ? r.bottom + 14 : Math.max(12, r.top - th - 14); }
    if (!narrow && r && r.width > W * 0.45 && r.height > H * 0.5) { L = r.left + 16; T = H - th - 28; }
    T = Math.min(Math.max(12, T), H - th - 12);
    tip.style.cssText = "width:" + tw + "px;left:" + L + "px;top:" + T + "px";
  }

  /* ---------------- 徽章圖鑑與頭銜 ----------------
     先放 7 個示範徽章，之後可以一直加（通學路守護者、夜間巡守員…）。圖是自己畫的 SVG，不用網路圖片。 */
  function badgesOf(im) {
    return [
      { id: "walker", name: "路過的人", need: "一開始就有", ok: true, color: "#9FC3D9", art: "foot", star: 1 },
      { id: "seek1", name: "尋寶新手", need: "探索 1 個待探索路口", ok: im.got.explore >= 1, color: "#F6C85F", art: "map", star: 1 },
      { id: "place", name: im.pts >= LV[0] ? im.dist : "地方頭銜", need: "累積 " + LV[0] + " 點。例：平鎮路口守望員、中壢巡路員", ok: im.pts >= LV[0], color: "#86C5A9", art: "binoc", star: 2 },
      { id: "seek3", name: "探險家", need: "探索 3 個待探索路口", ok: im.got.explore >= 3, color: "#F29A7E", art: "compass", star: 2 },
      { id: "check", name: "驗收員", need: "修好後回來檢查 3 次", ok: im.got.checked >= 3, color: "#7FA7E3", art: "shield", star: 3 },
      { id: "fixer", name: "改善推手", need: "你回報的地方改善 1 次", ok: im.got.fixed >= 1, color: "#B59BE0", art: "tool", star: 3 },
      { id: "vill", name: im.pts >= LV[1] && im.vill ? im.vill : "里的頭銜", need: "累積 " + LV[1] + " 點，多半在同一個里。例：普仁里巡路員", ok: im.pts >= LV[1] && !!im.vill, color: "#F5A3B5", art: "peach", star: 4 }
    ];
  }
  var FACE = '<circle cx="42" cy="56" r="3" fill="#2D3446"/><circle cx="58" cy="56" r="3" fill="#2D3446"/><path d="M45 63 Q50 67 55 63" stroke="#2D3446" stroke-width="2.4" fill="none" stroke-linecap="round"/><circle cx="36" cy="62" r="3.2" fill="#F59AA8" opacity=".7"/><circle cx="64" cy="62" r="3.2" fill="#F59AA8" opacity=".7"/>';
  var ART = {
    foot: '<ellipse cx="50" cy="58" rx="17" ry="22" fill="#fff"/><circle cx="38" cy="30" r="5" fill="#fff"/><circle cx="48" cy="26" r="5" fill="#fff"/><circle cx="58" cy="28" r="4.5" fill="#fff"/><circle cx="66" cy="34" r="4" fill="#fff"/>' + FACE,
    map: '<path d="M24 32 L40 26 L60 32 L76 26 L76 70 L60 76 L40 70 L24 76 Z" fill="#fff"/><path d="M40 26 V70 M60 32 V76" stroke="#E5D5A8" stroke-width="2"/><path d="M30 64 Q42 40 54 52 T70 38" stroke="#E8735F" stroke-width="2.5" stroke-dasharray="4 3" fill="none"/><path d="M66 34 l8 8 M74 34 l-8 8" stroke="#C8102E" stroke-width="3" stroke-linecap="round"/>',
    binoc: '<rect x="44" y="40" width="12" height="10" rx="3" fill="#2D3446"/><circle cx="36" cy="56" r="14" fill="#fff" stroke="#2D3446" stroke-width="4"/><circle cx="64" cy="56" r="14" fill="#fff" stroke="#2D3446" stroke-width="4"/><circle cx="38" cy="56" r="5" fill="#2D3446"/><circle cx="66" cy="56" r="5" fill="#2D3446"/><circle cx="40" cy="54" r="1.6" fill="#fff"/><circle cx="68" cy="54" r="1.6" fill="#fff"/>',
    compass: '<circle cx="50" cy="52" r="24" fill="#fff" stroke="#2D3446" stroke-width="3"/><path d="M50 32 L56 52 L50 72 L44 52 Z" fill="#C8102E"/><path d="M50 52 L56 52 L50 72 L44 52 Z" fill="#9AA5B1"/><circle cx="50" cy="52" r="3" fill="#2D3446"/><circle cx="50" cy="24" r="4" fill="#2D3446"/>',
    shield: '<path d="M50 22 L74 30 V50 C74 66 62 76 50 80 C38 76 26 66 26 50 V30 Z" fill="#fff"/>' + FACE.replace(/cy="56"/g, 'cy="50"').replace("M45 63 Q50 67 55 63", "M45 57 Q50 61 55 57").replace(/cy="62"/g, 'cy="56"'),
    tool: '<rect x="46" y="38" width="8" height="40" rx="3" fill="#C49A6C"/><path d="M30 30 h40 v12 h-40 z" rx="3" fill="#fff" stroke="#2D3446" stroke-width="3"/><path d="M62 62 l10 -4 l4 10 l-10 4 z" fill="#F6C85F"/><path d="M24 64 l6 2 l2 6 l-6 -2 z" fill="#F6C85F"/>',
    peach: '<path d="M50 80 C22 74 18 44 36 34 C43 30 48 33 50 38 C52 33 57 30 64 34 C82 44 78 74 50 80 Z" fill="#FFD3C2"/><path d="M50 38 C49 52 49 66 50 80" stroke="#F3A890" stroke-width="2" fill="none"/><path d="M50 37 C54 26 62 22 70 24 C66 32 58 36 50 37 Z" fill="#6DBF7B"/><path d="M38 22 l4 -8 l4 6 l4 -8 l4 8 l4 -6 l4 8 z" fill="#F6C85F" stroke="#C9971E" stroke-width="1.5"/>' + FACE.replace(/cy="56"/g, 'cy="58"').replace("M45 63 Q50 67 55 63", "M45 65 Q50 69 55 65").replace(/cy="62"/g, 'cy="64"')
  };
  function badgeSVG(b, size, locked) {
    return '<svg class="bsvg' + (locked ? " locked" : "") + '" viewBox="0 0 100 100" width="' + size + '" height="' + size + '" aria-hidden="true">' +
      '<circle cx="50" cy="50" r="46" fill="' + b.color + '"/><circle cx="50" cy="50" r="46" fill="none" stroke="#fff" stroke-width="4" opacity=".7"/>' +
      '<circle cx="50" cy="50" r="40" fill="none" stroke="#2D3446" stroke-width="1.5" stroke-dasharray="2 4" opacity=".25"/>' + ART[b.art] + "</svg>";
  }
  var EQ_KEY = "taoguo-title-";
  function equippedId() { if (S.practice) return S.practice.eq; try { var st = histStore(); return st ? st.getItem(EQ_KEY + histId()) : null; } catch (e) { return null; } }
  function setEquipped(id) { if (S.practice) { S.practice.eq = id; return; } try { var st = histStore(); if (st) st.setItem(EQ_KEY + histId(), id); } catch (e) {} }
  var PUB_KEY = "taoguo-title-public-";
  function isPublic() { if (S.practice) return !!S.practice.pub; try { var st = histStore(); return !!st && st.getItem(PUB_KEY + histId()) === "1"; } catch (e) { return false; } }
  function setPublic(on) { if (S.practice) { S.practice.pub = on; return; } try { var st = histStore(); if (st) st.setItem(PUB_KEY + histId(), on ? "1" : "0"); } catch (e) {} }
  /* 目前戴的頭銜：自己選的（要已解鎖），沒選就用點數長出來的那個 */
  function myBadge(im) {
    im = im || impactOf();
    var bs = badgesOf(im).filter(function (b) { return b.ok; }), by = function (id) { return bs.filter(function (b) { return b.id === id; })[0]; };
    return by(equippedId()) || by("vill") || by("place") || bs[0];
  }
  function titleChip(b, size) {
    return '<span class="tchip" style="--bc:' + b.color + '">' + badgeSVG(b, size || 16) + esc(b.name) + "</span>";
  }
  /* 示意留言：有些市民選擇公開頭銜，有些沒有（依留言內容固定挑） */
  var DEMO_T = [["中壢路口守望員", "binoc", "#86C5A9"], ["改善推手", "tool", "#B59BE0"], ["普仁里巡路員", "peach", "#F5A3B5"], ["平鎮街道管家", "binoc", "#86C5A9"]];
  function demoChip(text, size) {
    var h = 0; String(text).split("").forEach(function (ch) { h = (h * 31 + ch.charCodeAt(0)) % 997; });
    var t = DEMO_T[h % 9]; return t ? titleChip({ name: t[0], art: t[1], color: t[2] }, size) : "";
  }
  function badgeGridHTML(im) {
    var eq = myBadge(im).id;
    return '<div class="bgrid">' + badgesOf(im).map(function (b) {
      var on = b.ok;
      return '<div class="bcard' + (on ? " on" : "") + (b.id === eq ? " eq" : "") + '">' + badgeSVG(b, 72, !on) + (on ? "" : '<span class="block">🔒</span>') +
        "<b>" + esc(b.name) + '</b><span class="stars">' + "★★★★".slice(0, b.star) + '<i>' + "★★★★".slice(b.star) + "</i></span><small>" + esc(b.need) + "</small>" +
        (on ? (b.id === eq ? '<span class="xtag ok">配戴中</span>' : '<button type="button" class="btn small" data-eq="' + b.id + '">戴上這個頭銜</button>') : '<span class="xtag">未解鎖</span>') + "</div>";
    }).join("") +
      '<div class="bcard soon"><span class="bq">?</span><b>更多徽章</b><small>通學路、夜間、雨天…陸續推出</small><span class="xtag">即將推出</span></div></div>';
  }
  /* 頭銜是什麼：直接給看它出現在留言旁的樣子 */
  function titleDemoHTML(im) {
    var b = myBadge(im), me = S.me || { user: "行人", color: COLORS[1] };
    return '<div class="mytitle"><p class="mt-k">你的頭銜</p><p class="mt-n">' + badgeSVG(b, 40) + "<b>" + esc(b.name) + '</b></p><p>頭銜就是你的<b>稱號</b>，會跟在你的留言後面，像這樣：</p>' +
      '<div class="mt-eg">' + K.avatar(me.user, me.color, 28) + "<div>「早上這裡車開很快。」<br><small>" + esc(me.user) + "</small> " + titleChip(b, 16) + "</div></div>" +
      '<p class="note">想換的話，在下面的徽章圖鑑按「戴上這個頭銜」。</p></div>';
  }
  function playerCardHTML(im) {
    var TL = window.TaoguoLINE || {}, me = S.me || { user: "行人", color: COLORS[1] }, b = myBadge(im);
    var pct = im.goal ? Math.round(im.pts / im.goal * 100) : 100;
    return '<div class="player"><div class="pl-av">' + K.avatar(me.user, me.color, 56) + '<span class="pl-b">' + badgeSVG(b, 34) + "</span></div>" +
      '<div class="pl-tx"><b>' + esc(TL.user ? TL.user.name : "你（示意帳號）") + "</b>" + titleChip(b, 18) +
      '<span class="pl-lv">' + im.pts + " 點</span>" +
      '<span class="xprog"><span style="width:' + pct + '%"></span></span>' +
      "<small>" + (im.next ? esc(im.next) : "頭銜會跟著你最常關心的地方和類別改變") + "</small></div></div>";
  }
  function myHistoryHTML() {
    var list = myHistory().slice().reverse();
    if (!list.length) return "";
    return '<div class="sec mine"><div class="sec-h"><h3><i class="mineb static">我</i>我的回報（' + list.length + '）</h3><span class="badge mock">示意</span></div>' +
      '<ol class="board">' + list.map(function (h) {
        var L = S.byId[h.loc]; if (!L) return "";
        return '<li><button class="brow" data-id="' + L.id + '">' + careBadge(L, 24) + '<span class="nm">' + esc(L.name) + '<br><small class="note">' + mmdd(h.date) + " " + esc(myLine(h)) + (h.updates ? "・補充 " + h.updates + " 次" : "") + '</small></span><span class="rt rt-' + L.route + '">' + esc(progressLabel(L)) + "</span></button></li>";
      }).join("") + '</ol><p class="note">市府處理有進度時，會顯示在這裡；正式版也會用 LINE 通知你。</p></div>';
  }

  function searchLocs(q) {
    q = (q || "").trim().replace(/台/g, "臺");
    if (!q) return [];
    return S.locs.filter(function (L) { return L.name.replace(/台/g, "臺").indexOf(q) >= 0; })
      .sort(function (a, b) { return b.reports.concern - a.reports.concern; }).slice(0, 6);
  }

  /* Places whose reports jumped recently: the ranking counts totals, so a place that is only now turning dangerous would wait. */
  function risingHTML() {
    var rows = S.locs.filter(function (L) { return L.trend.rising && !L.improved; })
      .sort(function (a, b) { return trendNumbers(b).recent - trendNumbers(a).recent; });
    if (!rows.length) return "";
    return '<div class="sec"><div class="sec-h"><h3>' + RISE_TAG + "最近變多</h3><span class=\"badge mock\">示意</span></div>" +
      '<p class="note">回報總數還不多，但最近 ' + S.meta.rising.window + " 個月突然變多。</p>" +
      '<ol class="board">' + rows.map(function (L) {
        var n = trendNumbers(L);
        return '<li><button class="brow" data-id="' + L.id + '">' + careBadge(L, 24) + '<span class="nm">' + esc(L.name) + '</span><span class="mono v">每月 ' + n.before + " → " + n.recent + " 人</span></button></li>";
      }).join("") + "</ol></div>";
  }

  /* Each district keeps its own ranking, so quieter districts are not drowned out. */
  var ROUTE_LABEL = { district: "本月送市府", fast: "急件", next: "下個月優先", none: "收集中" };
  function boardHTML() {
    var dists = Object.keys(S.meta.districts).sort(function (a, b) { return S.meta.districts[b] - S.meta.districts[a]; });
    var d = S.board && dists.indexOf(S.board) >= 0 ? S.board : dists[0];
    var rows = S.locs.filter(function (L) { return L.district === d && !L.improved; })
      .sort(function (a, b) { return b.reports.concern - a.reports.concern; }).slice(0, 5);
    return '<div class="sec"><div class="sec-h"><h3>各區關心排行（本月）</h3><span class="badge mock">示意</span></div>' +
      '<p class="note">每區每月前 ' + S.meta.district_quota + " 名送市府（深藍色），名額滿了的下個月優先。</p>" +
      '<div class="tabs btabs" role="tablist">' + dists.map(function (x) {
        return '<button role="tab" data-d="' + x + '" aria-selected="' + (x === d) + '">' + x + "</button>";
      }).join("") + "</div>" +
      '<ol class="board">' + rows.map(function (L, i) {
        return '<li><button class="brow" data-id="' + L.id + '"><b class="mono">' + (i + 1) + '</b><span class="nm">' + esc(L.name) + (L.trend.rising ? RISE_TAG : "") + '</span><span class="mono v">' + L.reports.concern + ' 人</span><span class="rt rt-' + L.route + '">' + (ROUTE[L.route] && ROUTE[L.route].tag ? '<i class="rtb">' + ROUTE[L.route].tag + "</i>" : "") + esc(progressLabel(L)) + "</span></button></li>";
      }).join("") + "</ol></div>";
  }

  /* ---------------- panel: location profile ---------------- */
  function select(id, fly) {
    if (id[0] !== "L") { window.CityView.open(id, fly); return; }
    if (S.view === "citizen" && !window.CityView.traffic()) window.CityView.pickGroup(0);  // 示範路口都是交通安全
    S.sel = id;
    var L = S.byId[id];
    renderProfile(L);
    renderMarkers();
    if (fly) S.map.easeTo({ center: [L.lon, L.lat], zoom: Math.max(S.map.getZoom(), 15.6), duration: 600, offset: window.CityView.lift() });
    $("panel").classList.add("expanded");
    $("panel").scrollTop = 0;
  }
  function onMarker(id) {
    if (R.waitingForPick) { R.pickLocation(id); return; }
    if (window.CityView.state.rep) { var P = S.byId[id]; window.CityView.setPin({ lng: P.lon, lat: P.lat }); return; }
    if (S.view === "gov" && window.GovView) { window.GovView.focus(id); return; }
    select(id, false);
  }

  function crowdHTML(users, max) {
    var out = "", shown = 0, total = sum(USERS.map(function (u) { return users[u] || 0; }));
    var scale = total > max ? max / total : 1;
    USERS.forEach(function (u) {
      var n = Math.round((users[u] || 0) * scale);
      for (var i = 0; i < n && shown < max; i++, shown++) out += K.mini(K.userColor(u), 20);
    });
    return out;
  }

  /* Specific causes: what the AI would pull out of the text, voice and photos (mock), with the unit in charge. */
  function causesHTML(L, cats) {
    var rows = cats.filter(function (c) { return L.reports.causes && L.reports.causes[c]; }).map(function (c) {
      var cz = L.reports.causes[c];
      return '<div class="cause"><b>' + esc(c) + "</b><ul>" + Object.keys(cz).slice(0, 3).map(function (k) {
        return "<li><span>" + esc(k) + '</span><span class="mono">' + cz[k] + ' 人</span><span class="owner sm">' + esc(ownerOf(c, k)) + "</span></li>";
      }).join("") + "</ul></div>";
    }).join("");
    return rows ? '<div class="causes"><p class="b-label">具體原因（AI 整理）<span class="badge mock">示意</span></p>' + rows + "</div>" : "";
  }
  function ownerOf(cat, cause) { return (S.meta.cause_owner[cat] || {})[cause] || "待確認"; }

  function timelineHTML(L) {
    var cmp = compareStages(L), out = "";
    if (cmp) {
      out += '<p class="cmp ' + (cmp.better ? "good" : "same") + '">改善前每月約 <b>' + cmp.before + "</b> 人回報 → 改善後每月約 <b>" + cmp.after + "</b> 人" +
        (cmp.better ? "：明顯減少" : "：沒有明顯減少，建議再次現勘") + "</p>";
    }
    out += '<ol class="tl">' + L.timeline.map(function (t) {
      if (t.type === "update") {
        return '<li class="tl-upd"><span class="tl-dot"></span><div><b>市府更新　' + esc(t.date.replace(/-/g, "/")) + "</b><p>" + esc(t.text) + '</p><small>' + esc(t.unit) + "</small></div></li>";
      }
      var cur = t.current, n = cur ? L.reports.concern : t.concern, pr = cur ? L.reports.praise : t.praise;
      var period = t.start.replace("-", "/") + "–" + (t.end ? t.end.replace("-", "/") : "現在") + "（" + t.months + " 個月）";
      return '<li class="tl-stage' + (cur ? " cur" : "") + '"><span class="tl-dot"></span><div><b>第 ' + t.n + " 階段" + (cur ? "（目前）" : "") + '</b><small>' + period + "</small>" +
        "<p>" + n + " 人回報要注意" + (pr ? "、" + pr + " 人說變好了" : "") + "，每月約 " + perMonth(n, t.months) + " 人</p>" +
        '<p class="tl-sum' + (cur ? " summary" : "") + '"><b>AI 摘要：</b>' + esc(cur ? summaryOf(L) : t.summary) + "</p></div></li>";
    }).join("") + "</ol>";
    if (!wasFixed(L)) out += '<p class="note">市府還沒有在這個路口登錄完工。</p>';
    return out;
  }

  /* Repair log: when, what was done, which reported problem it addresses. For a city update we can also
     show whether reports about that problem dropped (per month, previous stage vs now) — the city can check the work. */
  function solvedTrend(L, rp, cat) {
    if (rp.kind !== "update") return "";
    var stages = L.timeline.filter(function (t) { return t.type === "stage"; }), k = -1;
    L.timeline.forEach(function (t, i) { if (t.type === "update" && t.date === rp.date) k = i; });
    var prev = L.timeline[k - 1], next = null;
    for (var i = k + 1; i < L.timeline.length; i++) if (L.timeline[i].type === "stage") { next = L.timeline[i]; break; }
    if (!prev || !next || !prev.top || (next.current && L.doneAt)) return "";  // 剛完工先不比較
    var b0 = (prev.top.filter(function (x) { return x[0] === cat; })[0] || [cat, 0])[1];
    var a0 = next.current ? (L.reports.categories[cat] || 0) : ((next.top || []).filter(function (x) { return x[0] === cat; })[0] || [cat, 0])[1];
    var b = perMonth(b0, prev.months), a = perMonth(a0, next.months);
    return '<span class="rtrend ' + (a <= b * 0.5 ? "good" : "same") + '">這個問題每月 ' + b + " → " + a + " 人回報" + (a <= b * 0.5 ? "" : "，沒有明顯減少") + "</span>";
  }
  function repairsHTML(L) {
    var rs = (L.repairs || []).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    if (!rs.length) return '<p class="note">這個路口還沒有維修紀錄。</p>';
    return '<ul class="repairs">' + rs.map(function (rp) {
      return '<li class="rp rp-' + rp.kind + '"><div class="rp-h"><b class="mono">' + esc(rp.date.replace(/-/g, "/")) + "</b><span>完工</span>" +
        '<span class="rp-kind">' + (rp.kind === "update" ? "市府更新・開新階段" : "小修") + '</span><span class="owner sm">' + esc(rp.unit) + "</span></div>" +
        '<ul class="rp-items">' + rp.items.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" +
        rp.solves.map(function (v) {
          return '<p class="rp-solves">處理的問題：<b>' + esc(v.cat) + "</b>（" + esc(v.cause) + "，當時 " + v.n + " 人回報）" + solvedTrend(L, rp, v.cat) + "</p>";
        }).join("") + "</li>";
    }).join("") + "</ul>";
  }

  /* 事故類型與車種：警政署逐案資料（data/accident_types.json），和上面的件數是同一套 35 公尺規則 */
  var VEH_ORDER = ["行人", "機車", "汽車", "自行車", "大型車"];
  function typesOf(L) { return S.types && S.types.locations[L.id]; }
  function typesHTML(L) {
    var t = typesOf(L);
    if (!t || !t.n) return "";
    var kinds = ["車與車", "人與車", "車輛本身"].filter(function (k) { return t.kinds[k]; });
    var vmax = Math.max.apply(null, VEH_ORDER.map(function (k) { return t.vehicles[k] || 0; }).concat([1]));
    return '<div class="sec"><div class="sec-h"><h3>是什麼樣的事故</h3><span class="badge real">真實資料</span></div>' +
      '<p class="accnote">近三年 <b>' + t.n + "</b> 件：" + kinds.map(function (k) { return k + " <b>" + t.kinds[k] + "</b> 件"; }).join("、") +
      (t.deaths ? '，<b class="a1t">死亡 ' + t.deaths + " 人</b>" : "") + "。</p>" +
      '<p class="b-label">牽涉到誰（一件事故可能同時算到兩種）</p><div class="bars">' +
      VEH_ORDER.map(function (k) {
        var v = t.vehicles[k] || 0;
        return '<div class="bar"><div class="lbl"><span>' + k + '</span><div class="track"><div class="fill' + (k === "行人" ? " ped" : "") + '" style="width:' + Math.round(v / vmax * 100) + '%"></div></div></div><span class="v">' + v + "</span></div>";
      }).join("") + "</div>" +
      '<p class="note">撞法前三名：' + Object.keys(t.subs).filter(function (k) { return k !== "其他"; }).slice(0, 3).map(function (k) { return k + " " + t.subs[k]; }).join("、") +
      "。來源：" + esc(S.types.source) + "。</p></div>";
  }
  /* 路口一張摘要卡：這裡多危險、大家遇到什麼、市府處理到哪 */
  function plainVerdict(L) {
    var r = L.reports, cats = Object.keys(r.categories).filter(function (c) { return r.categories[c] > 0; }).sort(function (a, b) { return r.categories[b] - r.categories[a]; });
    var cz = cats[0] && r.causes && r.causes[cats[0]] ? Object.keys(r.causes[cats[0]])[0] : null, t = typesOf(L);
    var lead = L.quadrant === "priority" ? "近三年事故多（本區前 20%）。" : L.quadrant === "prevent" ? "事故還不多，但很多人覺得危險。" : "目前事故和回報都不多。";
    var acc = t && t.n ? "事故大多是" + (t.kinds["車與車"] >= t.n / 2 ? "車與車" : "人與車") + "，最常牽涉" + VEH_ORDER.slice().sort(function (a, b) { return (t.vehicles[b] || 0) - (t.vehicles[a] || 0); })[0] + "。" : "";
    return lead + (cats[0] ? "市民最常遇到「" + cats[0] + "」" + (cz ? "（" + cz + "）" : "") + "。" : "") + acc;
  }
  function summaryCard(L) {
    var dead = L.real.a1_recent;
    var cell = function (v, lbl, badge, cls) { return '<div class="sc' + (cls ? " " + cls : "") + '"><b>' + v + "</b><span>" + lbl + "</span>" + badge + "</div>"; };
    var real = '<span class="badge real">真實</span>', mock = '<span class="badge mock">示意</span>';
    return '<div class="sumcard"><div class="sumgrid">' +
      cell(fmt(L.real.acc_recent), "近三年事故（件）", real) +
      cell(dead, "死亡事故（件）", real, dead ? "dead" : "") +
      cell(L.reports.concern, "人回報要注意", mock) +
      cell(esc(progressLabel(L)), "市府處理進度", mock) +
      '</div><p class="sumtxt">' + esc(plainVerdict(L)) + "</p>" +
      (L.doneAt ? '<p class="sumcmp">🔧 剛完工' + (L.doneMonth ? "：" + esc(L.doneMonth.text) : "") + "。" + (myCheck(L) ? "謝謝你回來檢查，結果已傳回市府。" : "真的變好了嗎？<b>請你在下面投一票</b>。") + "</p>" : "") +
      (L.route === "next" && !L.deferred && L.route_reason ? '<p class="sumwhy">⏳ ' + esc(L.route_reason) + "</p>" : "") +
      (function () { var c = compareStages(L); return c ? '<p class="sumcmp ' + (c.better ? "good" : "same") + '">改善前每月約 <b>' + c.before + "</b> 人回報 → 改善後 <b>" + c.after + "</b> 人" + (c.better ? "：明顯減少" : "：沒有明顯減少，建議再次現勘") + "</p>" : ""; })() + "</div>";
  }
  function renderProfile(L) {
    var r = L.reports, q = QUAD[L.quadrant], stageIdx = STAGES.indexOf(L.stage);
    var cats = Object.keys(r.categories).filter(function (c) { return r.categories[c] > 0; }).sort(function (a, b) { return r.categories[b] - r.categories[a]; }).slice(0, 5);
    var catMax = cats.length ? r.categories[cats[0]] : 1;
    var sevTotal = sum(SEVERITY.map(function (s) { return r.severity[s] || 0; })) || 1;
    var concernC = L.comments.filter(function (c) { return c.tone === "concern"; });
    var praiseC = L.comments.filter(function (c) { return c.tone === "praise"; });
    var accSum = sum(L.real.acc_by_year);
    var html =
      '<button class="back" id="back">' + (S.near ? "← 回到我附近" : "← 回到首頁") + '</button>' +
      (L.deferred && L.route === "next" ? '<p class="minenote warn">⏳ 承辦已排到<b>下個月</b>處理：' + esc(L.deferred.reason) + "。</p>" : "") +
      (STAGE_ICON[L.stage] && !L.improved ? '<p class="minenote prog">' + STAGE_ICON[L.stage] + " 目前進度：<b>" + esc(progressLabel(L)) + "</b>" + (L.plan ? "<br>要改什麼：" + esc(L.plan) : "") + (L.effect ? "<br>預計效果：" + esc(L.effect) : "") + "</p>" : "") +
      (L.decision ? '<p class="minenote">市府回覆（' + esc(L.decision.date) + "）：<b>" + esc(L.decision.title) + "</b><br>" + esc(L.decision.text) + "</p>" : "") +
      (myReport(L.id) ? '<p class="minenote"><i class="mineb static">我</i>你在 ' + mmdd(myReport(L.id).date) + " 回報過這裡：" + esc(myLine(myReport(L.id))) + "。目前進度：" + esc(progressLabel(L)) + "</p>" : "") +
      '<div class="titlerow"><div class="wx">' + careBadge(L, 52) + '</div><div><p class="eyebrow">路口小檔案</p><h1 class="ptitle">' + esc(L.name) + '</h1></div></div>' +
      '<div class="tagsrow"><span class="qtag" style="--qc:var(' + q.v + ');background:var(' + q.v + ')">' + q.name + '</span><span class="stagetag">處理進度：' + esc(progressLabel(L)) + "</span>" + (L.trend.rising ? '<span class="stagetag risetag">' + RISE_TAG + "最近變多</span>" : "") + "</div>" +
      '<p class="wxline">' + careText(L) + "・" + esc(L.district) + "</p>" + (placeTags(L) ? "<p>" + placeTags(L) + "</p>" : "") +

      summaryCard(L) +
      exploreCardHTML(L) +
      '<div class="sec"><div class="sec-h"><h3>有多少人也遇到</h3><span class="badge mock">示意</span></div>' +
      '<div class="big"><b class="mono">' + r.concern + '</b><span>人回報這裡要注意' + (r.praise ? "・" + r.praise + " 人說變好了" : "") + "</span></div>" +
      '<div class="crowd" aria-hidden="true">' + crowdHTML(r.users, 40) + "</div>" +
      '<div class="ulegend">' + USERS.map(function (u) { return '<span><i style="background:' + K.userColor(u) + '"></i>' + u + " " + (r.users[u] || 0) + "</span>"; }).join("") + "</div>" +
      '<div class="actions"><button class="btn primary" id="metoo">' + (canPraise(L) ? "還是有問題" : "我也遇到") + '</button><button class="btn" id="better"' + (canPraise(L) ? "" : ' disabled title="市府更新後才開放"') + '>這裡變好了</button></div>' +
      (canPraise(L) ? "" : '<p class="note">市府登錄完工後才能說「這裡變好了」。</p>') + "</div>" +

      '<div class="sec"><div class="sec-h"><h3>處理進度</h3><span class="badge mock">示意</span></div><ol class="steps">' +
      (stageIdx < 0 ? STAGES.slice(0, 2).concat(["不改善"]) : STAGES).map(function (s, i) { return '<li class="' + (i < (stageIdx < 0 ? 2 : stageIdx) ? "is-done" : i === (stageIdx < 0 ? 2 : stageIdx) ? "is-now" : "") + '"><i></i>' + (s === "已改善" ? "已完成" : s) + "</li>"; }).join("") + "</ol>" +
      (L.schedule && L.stage === "已排程" ? '<p class="accnote">市府預計 <b>' + L.schedule.replace("-", " 年 ").replace(/ 0(\d)$/, " $1") + " 月</b>完工" + "</p>" : "") +
      "</div>" +
      '<div class="sec"><div class="sec-h"><h3>什麼時候、遇到什麼</h3><span class="badge mock">示意</span></div>' +
      '<div class="twocol"><div>' + K.ring24(r.hours, 128) + '</div><div class="bars">' +
      cats.map(function (c) {
        return '<div class="bar"><div class="lbl"><span>' + c + '</span><div class="track"><div class="fill" style="width:' + Math.round(r.categories[c] / catMax * 100) + '%"></div></div></div><span class="v">' + r.categories[c] + "</span></div>";
      }).join("") + "</div></div>" +
      causesHTML(L, cats.slice(0, 3)) +
      '<div class="sevbar" aria-hidden="true">' + SEVERITY.map(function (s, i) {
        return '<span style="width:' + ((r.severity[s] || 0) / sevTotal * 100).toFixed(1) + "%;background:" + ["var(--line)", "var(--cloudy)", "var(--storm)"][i] + '"></span>';
      }).join("") + "</div>" +
      '<div class="sevlegend">' + SEVERITY.map(function (s, i) {
        return '<span><i style="display:inline-block;width:9px;height:9px;margin-right:4px;background:' + ["var(--line)", "var(--cloudy)", "var(--storm)"][i] + '"></i>' + s + " " + (r.severity[s] || 0) + "</span>";
      }).join("") + "</div></div>" +

      '<div class="sec"><div class="sec-h"><h3>真實事故紀錄</h3><span class="badge real">真實資料</span></div>' +
      K.accBars(L.real.years, L.real.acc_by_year, S.meta.recent) +
      '<p class="accnote">' + L.real.years[0] + "–" + L.real.years[L.real.years.length - 1] + " 年共 <b>" + accSum + "</b> 件，近三年 <b>" + L.real.acc_recent + "</b> 件" +
      (L.real.a1_total ? "，其中死亡事故 <b>" + L.real.a1_total + "</b> 件（近三年 <b>" + L.real.a1_recent + "</b> 件）" : "") + "。" +
      (L.real.level === "high" ? "近三年事故數在本區前 20%。" : "近三年事故數不在本區前 20%。") + "</p>" +
      '<p class="note">路口 35 公尺內的 A1、A2 事故。來源：桃園市政府開放資料。</p></div>' +
      typesHTML(L) +

      '<div class="sec"><div class="sec-h"><h3>最近有沒有變多</h3><span class="badge mock">示意</span></div>' + trendHTML(L) + "</div>" +

      '<div class="sec"><div class="sec-h"><h3>兩邊對照</h3></div><p class="accnote"><b style="color:var(' + q.v + ')">' + q.name + "</b>：" + q.desc + "</p>" + scatterHTML(L.id) + "</div>" +

      ((L.repairs || []).length ? '<div class="sec" id="repairs"><div class="sec-h"><h3>維修紀錄（' + (L.repairs || []).length + '）</h3><span class="badge mock">示意</span></div>' + repairsHTML(L) + "</div>" : "") +
      '<div class="sec"><div class="sec-h"><h3>市民怎麼說</h3><span class="badge mock">示意</span></div>' +
      '<div class="tabs" role="tablist"><button role="tab" aria-selected="true" data-t="concern">要注意 ' + concernC.length + '</button><button role="tab" aria-selected="false" data-t="praise">變好了 ' + praiseC.length + "</button></div>" +
      '<ul class="voices" id="voices"></ul></div>' +
      '<details class="more"><summary>更多：時間線、怎麼送到市府、誰管這裡</summary>' +
      '<div class="sec"><div class="sec-h"><h3>時間線</h3><span class="badge mock">示意</span></div>' + timelineHTML(L) + "</div>" +
      ((L.repairs || []).length ? "" : '<div class="sec" id="repairs"><div class="sec-h"><h3>維修紀錄（' + (L.repairs || []).length + '）</h3><span class="badge mock">示意</span></div>' + repairsHTML(L) + "</div>") +
      '<div class="sec"><div class="sec-h"><h3>怎麼送到市府</h3><span class="badge mock">示意</span></div><ul class="routes">' +
      ["district", "fast"].map(function (k) {
        return '<li class="' + (L.route === k ? "on" : "") + '"><b>' + (ROUTE[k].tag ? '<i class="rtb static">' + ROUTE[k].tag + "</i>" : "") + ROUTE[k].name + "</b><span>" + ROUTE[k].desc() + "</span></li>";
      }).join("") + "</ul>" +
      '<p class="accnote">' + esc(L.route_reason || "回報還在累積，這個月還沒進入名單。") + "</p>" +
      (L.district_rank ? '<p class="note">' + esc(L.district) + "本月關心排行第 " + L.district_rank + " 名</p>" : "") + "</div>" +

      '<div class="sec"><div class="sec-h"><h3>誰管這裡</h3><span class="badge mock">示意</span></div><div class="owners">' +
      L.owners.map(function (o, i) {
        var lead = (L.lead && L.owners.indexOf(L.lead) >= 0) ? L.lead : L.owners.filter(function (x) { return x.indexOf("會勘") < 0; })[0];
        return '<span class="owner' + (o === lead ? " lead" : "") + '">' + (o === lead ? "主責・" : "") + esc(o) + "</span>";
      }).join("") + "</div>" +
      (L.owners.length >= 3 ? '<p class="flag">牽涉 3 個以上單位，建議會勘</p>' : "") + "</div>" +

      '</details>' +

      "";
    $("pin").innerHTML = html;
    var showVoices = function (tone) {
      var list = tone === "praise" ? praiseC : concernC;
      $("voices").innerHTML = list.length ? list.map(function (c) {
        return '<li class="voice">' + K.avatar(c.user, K.userColor(c.user), 30) + "<div><p>" + esc(c.text) + "</p><small>" + c.user + " " + (c.mine ? titleChip(myBadge(), 13) + (isPublic() ? "" : "（頭銜只有你看得到）") : demoChip(c.text, 13)) + (c.category ? "・" + c.category : "") + (c.date ? "・" + c.date : c.mine ? "・剛剛" : "") + "</small></div></li>";
      }).join("") : '<li class="note">還沒有人這樣說。</li>';
      $("pin").querySelectorAll(".tabs button").forEach(function (b) { b.setAttribute("aria-selected", b.dataset.t === tone); });
    };
    showVoices("concern");
    $("pin").querySelectorAll(".tabs button").forEach(function (b) { b.addEventListener("click", function () { showVoices(b.dataset.t); }); });
    $("back").addEventListener("click", function () { if (S.near) renderNearby(); else renderOverview(); });
    bindScatter($("pin"));
    $("metoo").addEventListener("click", function () { R.open({ loc: L.id, mode: "concern", quick: true }); });
    if ($("x-ok")) $("x-ok").addEventListener("click", function () { doExplore(L, "ok"); renderProfile(L); renderMarkers(); });
    if ($("x-warn")) $("x-warn").addEventListener("click", function () { R.open({ loc: L.id, mode: "concern" }); });  // 回報完成才算探索（wasFew），點一下就關掉不給分
    $("better").addEventListener("click", function () { R.open({ loc: L.id, mode: "praise" }); });
  }

  /* ---------------- report flow (simulated chat) ---------------- */
  var R = {
    waitingForPick: false, ctx: null,
    open: function (opts) {
      R.ctx = { loc: opts.loc || null, mode: opts.mode || null, quick: !!opts.quick, cat: null, time: null, freq: null, sev: null, praise: null, update: false };
      $("phone").hidden = false;
      $("chat").innerHTML = "";
      var TL = window.TaoguoLINE || {};
      R.bot("嗨" + (TL.user ? "，" + esc(TL.user.name) : "") + " " + titleChip(myBadge(), 14) + "！我是「桃過一劫」回報小幫手（示意）。差點出事的路口，都可以跟我說。");
      R.bot('<b>緊急狀況</b>（大坑洞、號誌全滅、路樹倒塌）請直接打 <b>1999</b>；有人受傷請打 <b>110／119</b>。');
      if (!S.me) R.stepAvatar(); else R.askSameAvatar();
    },
    askSameAvatar: function () {
      var d = document.createElement("div"); d.className = "msg bot";
      d.innerHTML = "上次你是這個小角色（" + esc(S.me.user) + "），這次也是嗎？" + '<div style="margin-top:6px">' + K.avatar(S.me.user, S.me.color, 44) + "</div>";
      $("chat").appendChild(d); R.scroll();
      R.opts(["對，就是我", "換一個"], function (t) { if (t === "換一個") R.stepAvatar(); else R.afterAvatar(); });
    },
    finishUpdate: function (L) {
      var hist = myHistory(), h = hist.filter(function (x) { return x.loc === L.id && x.mode === "concern"; })[0];
      if (h) { h.updates = (h.updates || 0) + 1; h.cat = R.ctx.cat; h.sev = R.ctx.sev; h.time = R.ctx.time; h.last = new Date().toISOString(); saveHistory(hist); }
      if (R.ctx.text) L.comments.unshift({ tone: "concern", category: R.ctx.cat, text: R.ctx.text, user: S.me.user, mine: true });
      refresh(L);
      R.bot("已補充到你原本的回報：" + esc(R.ctx.cat + "・" + R.ctx.sev) + "。<b>人數不重複計算</b>。");
      R.opts(["看這個路口", "關閉"], function (t) { if (t === "看這個路口") { R.close(); select(L.id, true); } else R.close(); });
      renderMarkers();
    },
    close: function () { $("phone").hidden = true; R.waitingForPick = false; $("phone").classList.remove("peek"); if (S.view === "citizen" && !S.sel) renderOverview(); },
    scroll: function () { var c = $("chat"); c.scrollTop = c.scrollHeight; },
    bot: function (html) { var d = document.createElement("div"); d.className = "msg bot"; d.innerHTML = html; $("chat").appendChild(d); R.scroll(); return d; },
    me: function (text) { var d = document.createElement("div"); d.className = "msg me"; d.textContent = text; $("chat").appendChild(d); R.scroll(); },
    opts: function (list, onPick) {
      var w = document.createElement("div"); w.className = "opts";
      list.forEach(function (t) {
        var b = document.createElement("button"); b.className = "opt"; b.type = "button"; b.textContent = t;
        b.addEventListener("click", function () { w.remove(); R.me(t); onPick(t); });
        w.appendChild(b);
      });
      $("chat").appendChild(w); R.scroll();
      return w;
    },
    stepAvatar: function () {
      R.bot("先選一個代表你的小角色：你平常怎麼移動？");
      var st = { user: "機車", color: COLORS[0] };
      var box = document.createElement("div"); box.className = "avatarpick";
      var preview = document.createElement("div");
      var draw = function () { preview.innerHTML = K.avatar(st.user, st.color, 56); };
      draw();
      box.appendChild(preview);
      var right = document.createElement("div"); right.style.display = "flex"; right.style.flexDirection = "column"; right.style.gap = "8px";
      var us = document.createElement("div"); us.className = "opts";
      USERS.forEach(function (u) {
        var b = document.createElement("button"); b.className = "opt"; b.type = "button"; b.textContent = u; b.setAttribute("aria-pressed", u === st.user);
        b.addEventListener("click", function () { st.user = u; us.querySelectorAll(".opt").forEach(function (x) { x.setAttribute("aria-pressed", x === b); }); draw(); });
        us.appendChild(b);
      });
      var sw = document.createElement("div"); sw.className = "swatches";
      COLORS.forEach(function (c, i) {
        var b = document.createElement("button"); b.className = "swatch"; b.type = "button"; b.style.background = c; b.setAttribute("aria-label", "顏色 " + (i + 1)); b.setAttribute("aria-pressed", c === st.color);
        b.addEventListener("click", function () { st.color = c; sw.querySelectorAll(".swatch").forEach(function (x) { x.setAttribute("aria-pressed", x === b); }); draw(); });
        sw.appendChild(b);
      });
      right.appendChild(us); right.appendChild(sw);
      box.appendChild(right);
      $("chat").appendChild(box);
      var ok = document.createElement("div"); ok.className = "opts";
      var go = document.createElement("button"); go.className = "opt"; go.type = "button"; go.textContent = "就是我"; go.setAttribute("aria-pressed", "true");
      go.addEventListener("click", function () {
        S.me = st; box.remove(); ok.remove();
        var d = document.createElement("div"); d.className = "msg me ava"; d.innerHTML = K.avatar(st.user, st.color, 44); $("chat").appendChild(d);
        R.afterAvatar();
      });
      ok.appendChild(go); $("chat").appendChild(ok); R.scroll();
    },
    afterAvatar: function () {
      if (!R.ctx.mode) {
        R.bot("你想說的是？");
        R.opts(["這裡要注意", "這裡變好了"], function (t) { R.ctx.mode = t === "這裡變好了" ? "praise" : "concern"; R.stepWhere(); });
      } else R.stepWhere();
    },
    stepWhere: function () {
      if (R.ctx.loc) { R.announce(); return; }
      if (!window.CityView.traffic()) window.CityView.demoArea();
      fitAll(true); window.CityView.draw();
      R.bot("在地圖上點一下那個路口，或搜尋路名。");
      var box = document.createElement("div"); box.className = "rsearch";
      box.innerHTML = '<input id="rsearch" type="search" autocomplete="off" placeholder="搜尋路名，例如：中豐路" aria-label="搜尋路口">';
      var list = document.createElement("div"); list.className = "opts";
      var choose = function (L) { R.waitingForPick = false; box.remove(); list.remove(); R._pickWidget = null; R.ctx.loc = L.id; R.announce(); };
      var draw = function (q) {
        var hits = q.trim() ? searchLocs(q) : S.locs.slice().sort(function (a, b) { return (b.reports.concern + b.reports.praise) - (a.reports.concern + a.reports.praise); }).slice(0, 4);
        list.innerHTML = "";
        hits.forEach(function (L) {
          var b = document.createElement("button"); b.className = "opt"; b.type = "button"; b.textContent = L.name;
          b.addEventListener("click", function () { choose(L); });
          list.appendChild(b);
        });
        var m = document.createElement("button"); m.className = "opt"; m.type = "button"; m.textContent = "我去地圖上點";
        m.addEventListener("click", function () { $("phone").classList.add("peek"); R.bot("好，點地圖上任何一個路口。"); });
        list.appendChild(m);
        var o = document.createElement("button"); o.className = "opt"; o.type = "button"; o.textContent = "不在路口，或是別的問題";
        o.addEventListener("click", function () { $("phone").hidden = true; R.waitingForPick = false; window.CityView.report(); });
        list.appendChild(o);
        if (q.trim() && !hits.length) { var e = document.createElement("span"); e.className = "note"; e.textContent = "找不到符合的路口"; list.insertBefore(e, m); }
      };
      box.querySelector("input").addEventListener("input", function () { draw(this.value); });
      draw("");
      $("chat").appendChild(box); $("chat").appendChild(list); R.scroll();
      R.waitingForPick = true;
      R._pickWidget = { remove: function () { box.remove(); list.remove(); } };
    },
    pickLocation: function (id) {
      R.waitingForPick = false; $("phone").classList.remove("peek");
      if (R._pickWidget) { R._pickWidget.remove(); R._pickWidget = null; }
      R.ctx.loc = id; R.me(S.byId[id].name); R.announce(true);
    },
    announce: function (fromPick) {
      R.waitingForPick = false;
      var L = S.byId[R.ctx.loc];
      if (!fromPick) R.me(L.name);
      pulse(L.id);
      var n = R.ctx.mode === "praise" ? L.reports.praise : L.reports.concern;
      var mine = L.doneAt ? myCheck(L) : myOpenReport(L, R.ctx.mode);  // 完工後的檢查一人一票，兩個按鈕只能選一個
      if (mine && !R.ctx.update) {
        R.bot("你在 <b>" + mmdd(mine.date) + "</b> 回報過這個路口了：" + esc(myLine(mine)) + "。<br>目前進度：<b>" + esc(progressLabel(L)) + "</b>。同一個路口<b>一人只計一次</b>。");
        var opts = R.ctx.mode === "praise" || mine.mode === "praise" ? ["看這個路口", "回報別的路口", "關閉"] : ["補充新的狀況", "看這個路口", "回報別的路口", "關閉"];
        R.opts(opts, function (t) {
          if (t === "看這個路口") { R.close(); select(L.id, true); }
          else if (t === "回報別的路口") { R.ctx.loc = null; R.stepWhere(); }
          else if (t === "補充新的狀況") { R.ctx.update = true; R.bot("好，會加在你原本的回報裡。"); R.stepCat(); }
          else R.close();
        });
        return;
      }
      var crowd = '<div class="crowd" style="margin-top:6px">' + crowdHTML(L.reports.users, 24) + "</div>";
      if (R.ctx.mode === "praise" && !canPraise(L)) {
        R.bot("這個路口還沒完工，還不能說「這裡變好了」。要改成回報要注意嗎？");
        R.opts(["改成回報要注意", "關閉"], function (t) { if (t === "關閉") R.close(); else { R.ctx.mode = "concern"; R.announce(true); } });
        return;
      }
      if (R.ctx.mode === "praise") {
        R.bot(n ? "已經有 <b>" + n + "</b> 人說這裡變好了。" + crowd : "你是第一個說這裡變好了的人！");
        R.bot("哪裡變好了？");
        R.opts(PRAISE_OPTS, function (t) { R.ctx.praise = t; R.finish(); });
        return;
      }
      R.bot(n ? "這裡已經有 <b>" + n + "</b> 人說過要注意。" + crowd : "你是第一個回報這裡的人。");
      var top = Object.keys(L.reports.categories).sort(function (a, b) { return L.reports.categories[b] - L.reports.categories[a]; })[0];
      if (R.ctx.quick && top) {
        R.bot("你遇到的也是「" + top + "」嗎？");
        R.opts(["對，就是這個", "是別的狀況"], function (t) {
          if (t === "對，就是這個") { R.ctx.cat = top; R.stepTime(); } else R.stepCat();
        });
      } else R.stepCat();
    },
    stepCat: function () { R.bot("遇到什麼狀況？"); R.opts(CATS.concat("其他"), function (t) { R.ctx.cat = t; R.stepTime(); }); },
    stepTime: function () { R.bot("大概什麼時候？"); R.opts(TIMES.map(function (t) { return t[0]; }), function (t) { R.ctx.time = t; R.stepFreq(); }); },
    stepFreq: function () { R.bot("多常遇到？"); R.opts(["每天", "常常", "遇過一次"], function (t) { R.ctx.freq = t; R.stepSev(); }); },
    stepSev: function () { R.bot("有多危險？"); R.opts(SEVERITY, function (t) { R.ctx.sev = t; R.stepText(); }); },
    stepText: function () {
      var must = R.ctx.cat === "其他";
      R.bot((must ? "你選了「其他」，請簡單寫一下是什麼狀況。<b>" : "想多說一點嗎？<b>") + "不要寫出個人姓名、店名或車牌</b>。正式版也可以錄音（可說台語）。");
      var w = document.createElement("div"); w.style.alignSelf = "stretch"; w.style.display = "flex"; w.style.flexDirection = "column"; w.style.gap = "6px";
      w.innerHTML = '<label class="note" for="rtext">' + (must ? "是什麼狀況" : "補充說明") + '（' + (must ? "必填" : "選填") + '，按 Enter 送出、Shift＋Enter 換行）</label><textarea id="rtext" maxlength="200" placeholder="例如：右轉時看不到斑馬線上的人"></textarea>';
      var o = document.createElement("div"); o.className = "opts";
      (must ? ["送出"] : ["送出", "略過，直接送出"]).forEach(function (t) {
        var b = document.createElement("button"); b.className = "opt"; b.type = "button"; b.textContent = t;
        b.addEventListener("click", function () {
          var v = $("rtext").value.trim();
          if (/[A-Z]{2,3}-?\d{3,4}|\d{3,4}-?[A-Z]{2,3}/i.test(v)) { R.bot("看起來有車牌號碼，請刪掉後再送出。"); return; }
          if (must && v.length < 2) { $("rtext").focus(); return; }
          w.remove(); o.remove();
          if (v) R.me(v);
          R.ctx.text = v; R.finish();
        });
        o.appendChild(b);
      });
      $("chat").appendChild(w); $("chat").appendChild(o); R.scroll();
      $("rtext").addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); o.querySelector(".opt").click(); } });
      $("rtext").focus();
    },
    finish: function () {
      var L = S.byId[R.ctx.loc], r = L.reports, u = S.me.user;
      if (R.ctx.update) { R.finishUpdate(L); return; }
      var before = r.users[u] || 0;
      if (R.ctx.mode === "praise") {
        r.praise += 1;
        L.comments.unshift({ tone: "praise", text: R.ctx.praise === "其他" ? "這裡變好了。" : R.ctx.praise + "了。", user: u, mine: true });
      } else {
        r.concern += 1;
        L.trend.counts[L.trend.counts.length - 1] += 1;  // this month
        r.categories[R.ctx.cat] = (r.categories[R.ctx.cat] || 0) + 1;
        var hr = (TIMES.filter(function (t) { return t[0] === R.ctx.time; })[0] || TIMES[1])[1];
        r.hours[hr] += 1;
        r.severity[R.ctx.sev] = (r.severity[R.ctx.sev] || 0) + 1;
        if (R.ctx.text) L.comments.unshift({ tone: "concern", category: R.ctx.cat, text: R.ctx.text, user: u, mine: true });
      }
      r.users[u] = before + 1;
      var hist = myHistory();
      hist.push({ loc: L.id, mode: R.ctx.mode, cat: R.ctx.cat, sev: R.ctx.sev, time: R.ctx.time, praise: R.ctx.praise, date: new Date().toISOString(),
                  rank: R.ctx.mode === "praise" ? r.praise : r.concern, wasFew: L.care === "few" });
      saveHistory(hist);
      refresh(L);
      var rank = R.ctx.mode === "praise" ? r.praise : r.concern;
      var d = document.createElement("div"); d.className = "done";
      d.innerHTML = '<div class="rank">你是第<b>' + rank + "</b>位" + (R.ctx.mode === "praise" ? "說這裡變好了的人" : "回報這裡的人") + "</div>" +
        '<div class="stage"><div class="crowdline">' + crowdHTML(r.users, 14) + '</div><div class="me">' + K.avatar(S.me.user, S.me.color, 44) + '</div><div class="road"></div></div>' +
        (R.ctx.mode !== "praise" && window.CityView.roleOf(u) ? '<p>這次你是<b>「' + window.CityView.roleOf(u) + "」</b></p>" : "") +
        '<p class="note">' + titleChip(myBadge(), 16) + (isPublic() ? " 你的頭銜會顯示在留言旁</p>" : " 頭銜只有你看得到，想公開可以到「我的成就」打開</p>") +
        '<p class="mine">' + esc(R.ctx.mode === "praise" ? "你說：" + R.ctx.praise : "你回報：" + R.ctx.cat + "・" + R.ctx.time + "・" + (R.ctx.freq || "") + "・" + R.ctx.sev) + "</p>" +
        '<p class="note">' + (R.ctx.mode === "praise" ? "謝謝你！這句話會轉給負責的單位。" : "處理進度可以到「我的回報」看；正式版會用 LINE 通知你。") + "</p>" +
        '<p class="note"><i class="mineb static">我</i>已加入「我的回報」，地圖上會標「我」。</p>' +
        '<p class="note">（示意：這筆回報不會送出' + (window.TaoguoLINE && window.TaoguoLINE.user ? '；同一個 LINE 帳號每個路口只計一次' : '') + '）</p>';
      $("chat").appendChild(d);
      var me = d.querySelector(".stage .me"), line = d.querySelector(".crowdline");
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          var stageW = d.querySelector(".stage").clientWidth, lw = line.getBoundingClientRect().width;
          me.style.left = Math.min(stageW - 40, stageW / 2 + lw / 2 + 4) + "px";
        });
      });
      R.opts(["看這個路口", "再回報一個", "關閉"], function (t) {
        if (t === "看這個路口") { R.close(); select(L.id, true); }
        else if (t === "再回報一個") { var m = R.ctx.mode; R.open({ mode: m }); }
        else R.close();
      });
      renderMarkers();
      pulse(L.id);
      if (S.sel === L.id) renderProfile(L);
      else if (!S.sel) renderOverview();
      R.scroll();
    }
  };

  /* Deep links for demos and screenshots: #accidents #compare #profile-L19 #report */
  function applyHash() {
    var h = (location.hash || "").slice(1);
    if (h === "accidents" || h === "compare") setLayer(h);
    if (h === "gov" && window.GovView) window.GovView.setView("gov");
    var m = /^profile-(L\d+)$/.exec(h);
    if (m && S.byId[m[1]]) select(m[1], true);
    if (h === "report") {
      var L = S.locs.filter(function (x) { return x.quadrant === "prevent"; }).sort(function (a, b) { return b.reports.concern - a.reports.concern; })[0];
      select(L.id, false);
      S.me = { user: "機車", color: COLORS[0] };
      R.open({ loc: L.id, mode: "concern" });
      var pick = function (t) {
        var b = [].slice.call(document.querySelectorAll("#chat .opt")).filter(function (x) { return x.textContent === t; }).pop();
        if (b) b.click();
      };
      var top = Object.keys(L.reports.categories).sort(function (a, b) { return L.reports.categories[b] - L.reports.categories[a]; })[0];
      pick(top); pick("下班尖峰"); pick("每天"); pick("差點發生事故");
      var ta = $("rtext");
      if (ta) ta.value = "右轉時轉角被擋住，看不到斑馬線上的人。";
      pick("送出");
    }
  }

  /* LINE 選單「我要回報」用 ?report=1 直接打開回報小幫手；資料載完、地圖載完各試一次，已打開就不重複 */
  function autoReport() {
    if (!/[?&]report=1(&|$)/.test(location.search) || !S.locs) return;
    (window.TaoguoLINE ? window.TaoguoLINE.ready : Promise.resolve()).then(function () {
      if (S.reportOpened || !window.CityView.state.on) return;
      S.reportOpened = true; window.CityView.report();
    });
  }

  /* 第一次來：右上角跳出提醒，建議先按 ? 跟著練習導覽；勾「之後不用再提醒」就記住 */
  var NUDGE_KEY = "taoguo-tour-nudge-off";
  function nudgeOff() { try { return window.localStorage.getItem(NUDGE_KEY) === "1"; } catch (e) { return false; } }
  function showNudge() {
    if (nudgeOff() || navigator.webdriver || location.hash || /[?&]report=1(&|$)/.test(location.search) || $("nudge")) return;
    var el = document.createElement("div");
    el.id = "nudge"; el.className = "nudge"; el.setAttribute("role", "dialog"); el.setAttribute("aria-labelledby", "nudge-t");
    el.innerHTML = '<p class="nudge-t" id="nudge-t">第一次來嗎？👋</p>' +
      '<p>點右上角的 <b class="qmark inline" aria-hidden="true">?</b> 開啟教學模式。</p>' +
      '<label class="nudge-c"><input type="checkbox" id="nudge-off"> 之後不用再提醒我</label>' +
      '<div class="nudge-a"><button type="button" class="btn" id="nudge-no">先自己逛逛</button><button type="button" class="btn primary" id="nudge-go">開始教學</button></div>';
    document.body.appendChild(el);
    $("help").classList.add("pulse-q");
    var hr = $("help").getBoundingClientRect(), nb = el.getBoundingClientRect();
    el.style.setProperty("--ax", Math.max(12, Math.min(nb.width - 26, hr.left + hr.width / 2 - nb.left - 7)) + "px");
    var close = function () {
      try { if ($("nudge-off").checked) window.localStorage.setItem(NUDGE_KEY, "1"); } catch (e) {}
      el.remove(); $("help").classList.remove("pulse-q");
    };
    $("nudge-no").addEventListener("click", close);
    $("nudge-go").addEventListener("click", function () { close(); openGuide(0); });
    $("help").addEventListener("click", close, { once: true });
  }
  /* ---------------- boot ---------------- */
  function boot() {
    $("brand").insertAdjacentHTML("afterbegin", K.brand());
    document.querySelectorAll("#layers button").forEach(function (b) { b.addEventListener("click", function () { setLayer(b.dataset.layer); }); });
    $("report").addEventListener("click", function () { window.CityView.report(); });
    $("near").addEventListener("click", openNearby);
    $("help").addEventListener("click", function () { openGuide(0); });
    setScat(false);
    $("scattoggle").addEventListener("click", function () { setScat($("scatcard").classList.contains("closed")); });
    $("phone-x").addEventListener("click", R.close);
    $("handle").addEventListener("click", function () { $("panel").classList.toggle("expanded"); });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      if ($("guide") && !$("guide").hidden) { closeGuide(); return; }
      if (!$("phone").hidden) R.close();
    });
    var mq = window.matchMedia("(prefers-color-scheme: dark)");
    if (mq.addEventListener) mq.addEventListener("change", recolorMap);
    new MutationObserver(recolorMap).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    var types = fetch("data/accident_types.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    var tags = fetch("data/city/near.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    Promise.all(["data/roads.geojson", "data/locations.json", "data/meta.json"].map(function (u) {
      return fetch(u, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });
    }).concat([types, tags])).then(function (res) {
      S.roads = res[0]; S.locs = res[1]; S.meta = res[2]; S.types = res[3]; S.tags = res[4];
      S.locs.forEach(function (L) { S.byId[L.id] = L; });
      setTimeout(showNudge, 900);
      if (!window.maplibregl) throw new Error("地圖元件沒有載入");
      initMap();
    }).catch(function (err) {
      $("map").innerHTML = '<p class="note" style="padding:24px">地圖載入失敗：' + esc(err.message) + "。請用本機伺服器開啟（見 README）。</p>";
      document.body.dataset.mapReady = "error";
    });
  }
  window.DemoApp = { state: S, select: select, setLayer: setLayer, report: R, mapStyle: mapStyle,
    util: { myHistory: myHistory, saveHistory: saveHistory, myReport: myReport, myCheck: myCheck, trafficHTML: trafficHTML, bindTraffic: bindTraffic, achCardHTML: achCardHTML, impactOf: impactOf, renderAchievements: renderAchievements, fixedSecHTML: fixedSecHTML, openNearby: openNearby, renderNearby: renderNearby, drawNearby: drawNearby, clearNearby: clearNearby, renderLegend: renderLegend, crowdHTML: crowdHTML, prOf: prOf, fitAll: fitAll, placeTags: placeTags, canPraise: canPraise, progressLabel: progressLabel, esc: esc, summaryOf: summaryOf, careBadge: careBadge, ownerOf: ownerOf, hasUpdate: hasUpdate, perMonth: perMonth,
            renderMarkers: renderMarkers, renderOverview: renderOverview, openGuide: openGuide, tourState: function () { return { i: G.i, set: G.set, st: steps()[G.i], open: $("guide") && !$("guide").hidden }; }, refresh: refresh, pulse: pulse, careText: careText,
            risingOf: risingOf, trendNumbers: trendNumbers, RISE_TAG: RISE_TAG, ranks: ranks, setScat: setScat, hideFixToast: hideFixToast, deadTag: deadTag } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
