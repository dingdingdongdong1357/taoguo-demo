/* 全桃園地圖：四大類通報（示意）＋真實事故＋學校、醫院。範圍可選全市、區、里，也可以加在一起看。
   通報、點位、同一處的規則、進度，四大類共用同一套。 */
(function () {
  "use strict";
  var A, S, U, K = window.SVGKit, esc;
  var EMPTY = { type: "FeatureCollection", features: [] };
  var C = { on: false, ready: null, base: null, pts: [], inters: [], scope: [], groups: [true, true, true, true], sub: -1, heat: false, acc: false,
    school: false, hosp: false, open: false, ref: { park: true, pipe: false, sensor: false, lamp: false }, sel: null, adding: false, rep: null, minor: {}, labels: [], pin: null };
  var KEY = "taoguo:city";
  var $ = function (id) { return document.getElementById(id); };
  function fmt(n) { return Number(n).toLocaleString("zh-TW"); }
  function store() { try { return window.TaoguoLINE && window.TaoguoLINE.user ? window.localStorage : window.sessionStorage; } catch (e) { return null; } }
  function mine() { try { return JSON.parse(store().getItem(KEY)) || { add: [], me: {} }; } catch (e) { return { add: [], me: {} }; } }
  function save(m) { try { store().setItem(KEY, JSON.stringify(m)); } catch (e) {} }
  function sub(p) { return C.base.subs[p.sub]; }
  function group(p) { return C.base.groups[sub(p)[0]]; }
  function dName(i) { return C.base.districts[i].name; }
  function vName(i) { var v = C.base.villages[i]; return dName(v[1]) + v[0]; }
  function dist(a, b) { var dx = (a.lon - b.lon) * 111320 * Math.cos(a.lat * Math.PI / 180), dy = (a.lat - b.lat) * 110540; return Math.sqrt(dx * dx + dy * dy); }
  function get(u) { return fetch("data/city/" + u, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); }); }
  function dateOf(daysAgo) { var d = new Date(C.base.asof + "T00:00:00"); d.setDate(d.getDate() - daysAgo); return (d.getMonth() + 1) + "/" + d.getDate(); }

  function load() {
    if (C.ready) return C.ready;
    C.ready = Promise.all(["base.json", "points.json", "inters.json", "admin.geojson", "major.geojson"].map(get)).then(function (r) {
      C.base = r[0]; C.admin = r[3]; C.major = r[4];
      C.pts = r[1].map(function (a, i) { return { id: "P" + i, sub: a[0], lon: a[1], lat: a[2], v: a[3], place: a[4], n: a[5], age: a[6], st: a[7], took: a[8], s: a[9], h: a[10], demo: a[11] }; });
      C.inters = r[2].map(function (a, i) { return { id: "I" + i, name: a[0], lon: a[1], lat: a[2], acc: a[3], a1: a[4], v: a[5], s: a[6], h: a[7], demo: a[8] }; });
      var m = mine();
      m.add.forEach(function (p) { C.pts.push(p); });
      C.pts.forEach(function (p) { if (m.me[p.id] && !p.own) p.n += 1; });
    }).catch(function (e) { C.ready = null; throw e; });
    return C.ready;
  }

  /* ---------------- 範圍與篩選 ---------------- */
  function inScope(v) {
    return !C.scope.length || C.scope.some(function (s) { return s.v >= 0 ? s.v === v : C.base.villages[v][1] === s.d; });
  }
  function scopeText() { return C.scope.length ? C.scope.map(function (s) { return s.v >= 0 ? vName(s.v) : dName(s.d); }).join("＋") : "全桃園"; }
  function nearOK(x) { return !(C.school || C.hosp) || (C.school && x.s >= 0) || (C.hosp && x.h >= 0); }
  function area() { return C.pts.filter(function (p) { return inScope(p.v) && nearOK(p); }); }
  function shown() { return area().filter(function (p) { return C.groups[sub(p)[0]] && (C.sub < 0 || C.sub === p.sub) && !(C.open && p.st === 4); }); }
  function bbox() {
    if (!C.scope.length) return C.base.bbox;
    return C.scope.map(function (s) { return s.v >= 0 ? C.base.villages[s.v].slice(2) : C.base.districts[s.d].bbox; })
      .reduce(function (a, b) { return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]; });
  }
  function pad() { return window.innerWidth <= 820 ? { top: 70, bottom: window.innerHeight * 0.44 + 20, left: 20, right: 20 } : { top: 60, bottom: 90, left: 40, right: 40 }; }
  function fit(ms) { var b = bbox(); S.map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: pad(), duration: ms, maxZoom: 16 }); }

  /* ---------------- 地圖 ---------------- */
  var ROADS = ["rail", "rail-tie", "road-minor", "road-major", "road-lane", "road-yellow-a", "road-yellow-b"];
  var REFS = [["park", "公園"], ["pipe", "雨水下水道"], ["sensor", "淹水感測器"], ["lamp", "路燈（不完整）"]];
  var LAYERS = ["c-fill", "c-park", "c-pipe", "c-lamp", "c-sensor", "c-minor", "c-major", "c-vline", "c-dline", "c-scope", "c-heat", "c-acc", "c-place", "c-pt", "c-icon"];
  function emoji(ch, bg) {
    var c = document.createElement("canvas"); c.width = c.height = 52;
    var x = c.getContext("2d");
    if (bg) { x.fillStyle = "#fff"; x.strokeStyle = bg; x.lineWidth = 4; x.beginPath(); x.rect(4, 4, 44, 44); x.fill(); x.stroke(); }
    else { x.fillStyle = "#fff"; x.beginPath(); x.arc(26, 26, 20, 0, 7); x.fill(); }
    x.font = (bg ? 24 : 25) + "px 'Segoe UI Emoji','Apple Color Emoji','Noto Color Emoji',sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = "#222"; x.fillText(ch, 26, 28);
    return x.getImageData(0, 0, 52, 52);
  }
  function colors() {
    var v = function (n) { return K.cssVar(n); };
    return { bg: v("--bg"), land: v("--surface"), road: v("--asphalt-2"), big: v("--asphalt"), ink: v("--ink"), line: v("--line"), accent: v("--accent") };
  }
  function addLayers() {
    var m = S.map, c = colors();
    if (m.getSource("c-admin")) return;
    var gj = function (d) { return { type: "geojson", data: d }; };
    m.addSource("c-admin", gj(C.admin)); m.addSource("c-major", gj(C.major)); m.addSource("c-minor", gj(EMPTY));
    m.addSource("c-pts", gj(EMPTY)); m.addSource("c-acc", gj(EMPTY)); m.addSource("c-places", gj(EMPTY)); m.addSource("c-refs", gj(EMPTY));
    C.base.groups.forEach(function (g, i) { m.addImage("g" + i, emoji(g.icon), { pixelRatio: 2 }); });
    m.addImage("school", emoji("🏫", "#2B7A57"), { pixelRatio: 2 }); m.addImage("hospital", emoji("🏥", "#B23F2C"), { pixelRatio: 2 });
    var rank = ["get", "rank"], kind = function (k) { return ["==", ["get", "k"], k]; }, round = { "line-cap": "round", "line-join": "round" };
    m.addLayer({ id: "c-fill", type: "fill", source: "c-admin", filter: kind("d"), paint: { "fill-color": c.land } });
    m.addLayer({ id: "c-park", type: "fill", source: "c-refs", filter: kind("park"), paint: { "fill-color": "#2B7A57", "fill-opacity": 0.28 } });
    m.addLayer({ id: "c-minor", type: "line", source: "c-minor", minzoom: 12.5, layout: round, paint: { "line-color": c.road, "line-opacity": 0.55, "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 12.5, 0.4, 16, 3.5, 18, 10] } });
    m.addLayer({ id: "c-major", type: "line", source: "c-major", layout: round, paint: { "line-color": c.big, "line-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0.35, 13, 0.7], "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 9, ["*", 0.12, rank], 13, ["*", 0.5, rank], 16, ["*", 2, rank], 18, ["*", 5, rank]] } });
    m.addLayer({ id: "c-pipe", type: "line", source: "c-refs", filter: kind("pipe"), layout: round, paint: { "line-color": "#2E8BC0", "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.5, 13, 1.6, 17, 4] } });
    m.addLayer({ id: "c-lamp", type: "circle", source: "c-refs", filter: kind("lamp"), paint: { "circle-color": "#F2C230", "circle-stroke-color": "#6B5400", "circle-stroke-width": 0.8, "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 1.2, 14, 3, 17, 5] } });
    m.addLayer({ id: "c-sensor", type: "circle", source: "c-refs", filter: kind("sensor"), paint: { "circle-color": "#fff", "circle-stroke-color": "#0B5C8A", "circle-stroke-width": 2.2, "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 2, 14, 5, 17, 8] } });
    m.addLayer({ id: "c-vline", type: "line", source: "c-admin", minzoom: 11.5, filter: kind("v"), paint: { "line-color": c.ink, "line-opacity": 0.25, "line-width": 1, "line-dasharray": [3, 2] } });
    m.addLayer({ id: "c-dline", type: "line", source: "c-admin", filter: kind("d"), paint: { "line-color": c.ink, "line-opacity": 0.6, "line-width": 1.4 } });
    m.addLayer({ id: "c-scope", type: "line", source: "c-admin", filter: ["==", ["get", "k"], "none"], paint: { "line-color": c.accent, "line-width": 3.5 } });
    m.addLayer({ id: "c-heat", type: "heatmap", source: "c-pts", layout: { visibility: "none" }, paint: {
      "heatmap-weight": ["interpolate", ["linear"], ["get", "n"], 1, 0.25, 10, 0.7, 40, 1],
      "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 9, 0.5, 12, 1, 16, 2.2],
      "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 9, 9, 12, 24, 16, 60], "heatmap-opacity": 0.82,
      "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(253,212,158,0)", 0.15, "#FDD49E", 0.4, "#FC8D59", 0.7, "#D7301F", 1, "#7F0000"] } });
    m.addLayer({ id: "c-acc", type: "circle", source: "c-acc", layout: { visibility: "none" }, paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, ["*", 0.22, ["sqrt", ["get", "acc"]]], 13, ["+", 1.5, ["*", 0.9, ["sqrt", ["get", "acc"]]]], 16, ["+", 5, ["*", 1.8, ["sqrt", ["get", "acc"]]]]],
      "circle-color": c.ink, "circle-opacity": 0.28, "circle-stroke-color": ["case", [">", ["get", "a1"], 0], "#B23F2C", c.ink], "circle-stroke-width": ["case", [">", ["get", "a1"], 0], 2.2, 0.8], "circle-stroke-opacity": 0.8 } });
    m.addLayer({ id: "c-pt", type: "circle", source: "c-pts", paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, ["+", 1.4, ["*", 0.25, ["sqrt", ["get", "n"]]]], 13, ["+", 3.5, ["sqrt", ["get", "n"]]], 16, ["+", 11, ["*", 1.6, ["sqrt", ["get", "n"]]]]],
      "circle-color": ["get", "color"], "circle-opacity": ["case", ["==", ["get", "st"], 4], 0.25, 0.85],
      "circle-stroke-color": ["case", ["get", "sel"], c.ink, ["==", ["get", "st"], 4], ["get", "color"], "#fff"], "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 9, 0.3, 12, ["case", ["get", "sel"], 4, 0.8], 14, ["case", ["get", "sel"], 4, 1.2]] } });
    m.addLayer({ id: "c-place", type: "symbol", source: "c-places", minzoom: 11.5, layout: { "icon-image": ["get", "img"], "icon-size": ["interpolate", ["linear"], ["zoom"], 11.5, 0.6, 15, 1], "icon-allow-overlap": true } });
    m.addLayer({ id: "c-icon", type: "symbol", source: "c-pts", minzoom: 14.6, layout: { "icon-image": ["get", "img"], "icon-size": 0.95, "icon-allow-overlap": true } });
    C.base.districts.forEach(function (d) {
      var el = document.createElement("div"); el.className = "citylabel"; el.textContent = d.name;
      new maplibregl.Marker({ element: el }).setLngLat(d.c).addTo(m);
    });
  }
  function recolor() {
    var m = S.map; if (!m || !m.getLayer || !m.getLayer("c-fill")) return;
    var c = colors();
    m.setPaintProperty("c-fill", "fill-color", c.land); m.setPaintProperty("c-minor", "line-color", c.road); m.setPaintProperty("c-major", "line-color", c.big);
    ["c-vline", "c-dline"].forEach(function (l) { m.setPaintProperty(l, "line-color", c.ink); });
    m.setPaintProperty("c-scope", "line-color", c.accent); m.setPaintProperty("c-acc", "circle-color", c.ink);
  }
  function vis(id, on) { S.map.setLayoutProperty(id, "visibility", on ? "visible" : "none"); }
  function pt(x, props) { return { type: "Feature", properties: props, geometry: { type: "Point", coordinates: [x.lon, x.lat] } }; }
  function draw() {
    if (!C.on) return;
    var m = S.map;
    m.getSource("c-pts").setData({ type: "FeatureCollection", features: shown().map(function (p) {
      return pt(p, { id: p.id, n: p.n, st: p.st, color: group(p).color, img: "g" + sub(p)[0], sel: C.sel === p.id });
    }) });
    m.getSource("c-acc").setData({ type: "FeatureCollection", features: C.acc ? C.inters.filter(function (x) { return x.acc && inScope(x.v) && nearOK(x); }).map(function (x) { return pt(x, { id: x.id, acc: x.acc, a1: x.a1 }); }) : [] });
    m.getSource("c-places").setData({ type: "FeatureCollection", features: C.base.places.filter(function (p) { return p[1] === "s" ? C.school : C.hosp; }).map(function (p) {
      return pt({ lon: p[2], lat: p[3] }, { img: p[1] === "s" ? "school" : "hospital", name: p[0] });
    }) });
    vis("c-heat", C.heat); vis("c-pt", !C.heat); vis("c-icon", !C.heat); vis("c-acc", C.acc);
    REFS.forEach(function (r) { vis("c-" + r[0], C.ref[r[0]]); });
    var ds = C.scope.filter(function (s) { return s.v < 0; }).map(function (s) { return s.d; }), vs = C.scope.filter(function (s) { return s.v >= 0; }).map(function (s) { return s.v; });
    m.setFilter("c-scope", ["any", ["all", ["==", ["get", "k"], "d"], ["in", ["get", "i"], ["literal", ds]]], ["all", ["==", ["get", "k"], "v"], ["in", ["get", "i"], ["literal", vs]]]]);
    legend();
  }
  function legend() {
    $("legend").innerHTML = '<div class="row">' + (C.heat ? '<span class="li"><i class="heatbar"></i>顏色越深，反映的人越集中</span>' :
      C.base.groups.map(function (g, i) { return C.groups[i] ? '<span class="li"><i class="gdot" style="background:' + g.color + '"></i>' + g.name + "</span>" : ""; }).join("") + '<span class="li"><i class="gdot fin"></i>淡色＝已完成</span>') +
      '<span class="li"><span class="badge mock">示意資料</span></span></div>' +
      (REFS.some(function (r) { return C.ref[r[0]]; }) ? '<div class="row">' + REFS.map(function (r) { return C.ref[r[0]] ? '<span class="li"><i class="ref-' + r[0] + '"></i>' + r[1] + "</span>" : ""; }).join("") + "</div>" : "") +
      (C.acc ? '<div class="row"><span class="li"><i class="gdot acc"></i>近三年事故（圓越大越多）</span><span class="li"><i class="gdot acc dead"></i>發生過死亡事故</span><span class="li"><span class="badge real">真實資料</span></span></div>' : "");
  }
  function loadRefs() {
    if (C.refs) return;
    C.refs = get("refs.geojson").then(function (g) { S.map.getSource("c-refs").setData(g); }).catch(function () { C.refs = null; });
  }
  /* 小路依行政區分檔，放大到看得見時才下載 */
  function loadMinor() {
    if (!C.on || S.map.getZoom() < 12.3) return;
    var b = S.map.getBounds();
    C.base.districts.forEach(function (d, i) {
      if (C.minor[i] || d.bbox[0] > b.getEast() || d.bbox[2] < b.getWest() || d.bbox[1] > b.getNorth() || d.bbox[3] < b.getSouth()) return;
      C.minor[i] = [];
      get("minor-" + i + ".geojson").then(function (g) {
        C.minor[i] = g.features;
        S.map.getSource("c-minor").setData({ type: "FeatureCollection", features: [].concat.apply([], Object.keys(C.minor).map(function (k) { return C.minor[k]; })) });
      }).catch(function () { delete C.minor[i]; });
    });
  }
  function roadLabels() {
    C.labels.forEach(function (l) { l.remove(); }); C.labels = [];
    if (!C.on || S.map.getZoom() < 14) return;
    var best = {}, b = S.map.getBounds(), placed = [];
    S.map.queryRenderedFeatures({ layers: ["c-major", "c-minor"] }).forEach(function (f) {
      var p = f.properties; if (!p.name || f.geometry.type !== "LineString" || (p.rank < 3 && S.map.getZoom() < 15.5)) return;
      var cs = f.geometry.coordinates.filter(function (c) { return b.contains(c); }); if (cs.length < 2) return;
      var len = Math.hypot(cs[0][0] - cs[cs.length - 1][0], cs[0][1] - cs[cs.length - 1][1]) + p.rank / 1000;
      if (!best[p.name] || best[p.name].len < len) best[p.name] = { len: len, mid: cs[Math.floor(cs.length / 2)] };
    });
    Object.keys(best).sort(function (x, y) { return best[y].len - best[x].len; }).forEach(function (n) {
      if (placed.length >= 14) return;
      var q = S.map.project(best[n].mid);
      if (placed.some(function (o) { return Math.hypot(o.x - q.x, (o.y - q.y) * 2) < 110; })) return;
      placed.push(q);
      var el = document.createElement("div"); el.className = "roadlabel city"; el.textContent = n;
      C.labels.push(new maplibregl.Marker({ element: el }).setLngLat(best[n].mid).addTo(S.map));
    });
  }
  function moved() { if (!C.on) return; loadMinor(); roadLabels(); $("map").classList.toggle("near-zoom", S.map.getZoom() >= 13); }
  function clicked(e) {
    if (!C.on) return;
    if (C.rep) { setPin(e.lngLat); return; }
    var r = 9, box = [[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]];
    var ls = (C.heat ? [] : ["c-pt"]).concat(C.acc ? ["c-acc"] : []);
    var f = ls.length ? S.map.queryRenderedFeatures(box, { layers: ls }) : [];
    if (!f.length) return;
    var d = function (x) { var q = S.map.project(x.geometry.coordinates); return Math.hypot(q.x - e.point.x, q.y - e.point.y); };
    f.sort(function (a, b) { return (a.layer.id === "c-pt" ? 0 : 1) - (b.layer.id === "c-pt" ? 0 : 1) || d(a) - d(b); });
    open(f[0].properties.id, false);
  }

  /* ---------------- 側欄：範圍、圖層、進度 ---------------- */
  function progressHTML(list) {
    var n = C.base.status.map(function (_, i) { return list.filter(function (p) { return p.st === i; }).length; }), t = list.length || 1;
    var done = list.filter(function (p) { return p.st === 4 && p.took; }).map(function (p) { return p.took; }).sort(function (a, b) { return a - b; });
    return '<div class="prog" role="img" aria-label="' + C.base.status.map(function (s, i) { return s + n[i] + "處"; }).join("、") + '">' + n.map(function (k, i) { return k ? '<i class="p' + i + '" style="flex:' + k / t + '"></i>' : ""; }).join("") + "</div>" +
      '<div class="progkey">' + C.base.status.map(function (s, i) { return '<span><i class="p' + i + '"></i>' + s + " <b>" + fmt(n[i]) + "</b></span>"; }).join("") + "</div>" +
      (done.length ? '<p class="note">已完成的案件，一半在 <b>' + done[Math.floor(done.length / 2)] + "</b> 天內處理好。</p>" : "");
  }
  function tagsHTML(x) {
    return (x.s >= 0 ? '<span class="ptag">🏫 ' + esc(C.base.places[x.s][0]) + "附近</span>" : "") + (x.h >= 0 ? '<span class="ptag">🏥 ' + esc(C.base.places[x.h][0]) + "附近</span>" : "");
  }
  function rowHTML(p) {
    var g = group(p);
    return '<li><button class="brow" data-pid="' + p.id + '"><span class="gicon" style="--gc:' + g.color + '">' + g.icon + '</span><span class="nm">' + esc(p.place) + '<span class="sub">' + esc(sub(p)[1] + "・" + vName(p.v)) + "</span>" + tagsHTML(p) + '</span><span class="v"><b>' + p.n + "</b> 人<br><small>" + C.base.status[p.st] + "</small></span></button></li>";
  }
  function options(list, sel) { return list.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === sel ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join(""); }
  function vOptions(d) { return C.base.villages.map(function (v, i) { return [i, v[0], v[1]]; }).filter(function (v) { return v[2] === d; }); }
  function render() {
    if (!C.on) return;
    C.sel = null;
    var top = $("panel").scrollTop, all = area(), list = shown(), last = C.scope[C.scope.length - 1], single = C.scope.length === 1 || C.adding === false ? last : null;
    var people = list.reduce(function (a, p) { return a + p.n; }, 0);
    var dSel = C.adding || !single ? -1 : single.d, vSel = C.adding || !single ? -1 : single.v;
    var html = '<p class="eyebrow">全桃園・公開地圖</p><h1 class="ptitle">' + esc(scopeText()) + '</h1><p class="lede">大家反映了什麼、市府處理到哪裡，市民、里長、議員和市府看的是同一張圖。</p>' +
      '<div class="findbox"><p class="b-label">1. 選你要看的範圍</p><div class="scoperow">' +
      '<label><span class="note">行政區</span><select id="c-d">' + options([[-1, C.adding ? "選要加入的區" : "全桃園"]].concat(C.base.districts.map(function (d, i) { return [i, d.name]; })), dSel) + "</select></label>" +
      '<label><span class="note">里</span><select id="c-v"' + (dSel < 0 ? " disabled" : "") + ">" + options([[-1, dSel < 0 ? "先選行政區" : "整個區"]].concat(dSel < 0 ? [] : vOptions(dSel)), vSel) + "</select></label></div>" +
      (C.scope.length > 1 || C.adding ? '<div class="chips scopechips">' + C.scope.map(function (s, i) { return '<button type="button" class="chip" data-rm="' + i + '" aria-label="移除' + esc(s.v >= 0 ? vName(s.v) : dName(s.d)) + '">' + esc(s.v >= 0 ? vName(s.v) : dName(s.d)) + " ×</button>"; }).join("") + "</div>" : "") +
      (C.scope.length ? '<div class="findrow"><button type="button" class="btn small" id="c-more"' + (C.adding ? " disabled" : "") + '>＋ 加另一個區或里</button><button type="button" class="btn small" id="c-all">回全桃園</button></div>' : "") + "</div>" +
      '<div class="sec"><div class="sec-h"><h3>2. 選要看的類別</h3><span class="badge mock">示意</span></div><div class="glist">' + C.base.groups.map(function (g, i) {
        var k = all.filter(function (p) { return sub(p)[0] === i && !(C.open && p.st === 4); }).length;
        return '<button type="button" class="gbtn" data-g="' + i + '" aria-pressed="' + C.groups[i] + '" style="--gc:' + g.color + '"><span class="gicon">' + g.icon + "</span><b>" + g.name + "</b><em>" + fmt(k) + " 處</em></button>";
      }).join("") + "</div>" +
      (C.groups.filter(Boolean).length === 1 && C.groups[0] === false ? '<div class="chips">' + C.base.subs.map(function (s, i) { return C.groups[s[0]] ? '<button type="button" class="chip" data-sub="' + i + '" aria-pressed="' + (C.sub === i) + '">' + s[1] + "</button>" : ""; }).join("") + "</div>" : "") +
      '<div class="seg cseg" role="group" aria-label="顯示方式"><button type="button" data-heat="0" aria-pressed="' + !C.heat + '">一點一點看</button><button type="button" data-heat="1" aria-pressed="' + C.heat + '">熱點圖</button></div>' +
      '<div class="chips refs"><button type="button" class="chip" data-t="open" aria-pressed="' + C.open + '">只看還沒完成的</button><button type="button" class="chip" data-t="school" aria-pressed="' + C.school + '">🏫 學校附近</button><button type="button" class="chip" data-t="hosp" aria-pressed="' + C.hosp + '">🏥 醫院附近</button></div>' +
      '<p class="note">附近＝離校園或院區 ' + C.base.near_m + " 公尺內。只供參考，不會改變排序。</p></div>" +
      '<div class="sec"><div class="sec-h"><h3>3. 疊上原本就有的設施</h3><span class="badge real">真實</span></div><div class="chips"><button type="button" class="chip" data-t="acc" aria-pressed="' + C.acc + '">事故路口</button>' + REFS.map(function (r) { return '<button type="button" class="chip" data-ref="' + r[0] + '" aria-pressed="' + C.ref[r[0]] + '">' + r[1] + "</button>"; }).join("") + "</div>" +
      (C.ref.lamp ? '<p class="note">市府的路燈位置資料已經下架，這裡只有 OpenStreetMap 上的 706 支。</p>' : "") + "</div>" +
      '<div class="sec"><div class="sec-h"><h3>處理到哪裡了</h3><span class="badge mock">示意</span></div><p class="big"><b>' + fmt(list.length) + "</b> 處・共 <b>" + fmt(people) + "</b> 人反映</p>" + (list.length ? progressHTML(list) : '<p class="note">這個範圍目前沒有符合的通報。</p>') + "</div>" +
      accHTML() +
      '<div class="sec"><div class="sec-h"><h3>最多人反映、還沒完成</h3></div><ol class="board">' + (list.filter(function (p) { return p.st < 4; }).sort(function (a, b) { return b.n - a.n || b.age - a.age; }).slice(0, 8).map(rowHTML).join("") || '<li class="note">沒有未完成的通報。</li>') + "</ol>" +
      '<button type="button" class="btn small" id="c-copy">複製這個範圍的摘要</button> <span class="note" id="c-copied" role="status"></span></div>' +
      '<div class="sec"><p class="note"><b>資料說明</b>　通報、人數、進度都是示意資料（截至 9/30）。事故件數是桃園市政府開放資料（2023–2025，路口 35 公尺內）。界線、道路、學校、醫院、公園、路燈：© OpenStreetMap contributors，可能有遺漏。雨水下水道、淹水感測器位置：桃園市政府水務局開放資料。</p></div>';
    $("pin").innerHTML = html; $("panel").scrollTop = top;
    bind(list); draw();
  }
  function accHTML() {
    if (!C.acc) return "";
    var xs = C.inters.filter(function (x) { return inScope(x.v) && nearOK(x); }), t = xs.reduce(function (a, x) { return a + x.acc; }, 0), a1 = xs.reduce(function (a, x) { return a + x.a1; }, 0);
    return '<div class="sec"><div class="sec-h"><h3>事故最多的路口</h3><span class="badge real">真實</span></div><p class="note">' + fmt(xs.length) + " 個路口，近三年 " + fmt(t) + " 件事故，其中死亡事故 " + a1 + ' 件。</p><ol class="board">' +
      xs.sort(function (a, b) { return b.acc - a.acc; }).slice(0, 5).filter(function (x) { return x.acc; }).map(function (x) { return '<li><button class="brow" data-pid="' + x.id + '"><span class="nm">' + esc(x.name) + '<span class="sub">' + esc(vName(x.v)) + "</span>" + tagsHTML(x) + '</span><span class="v"><b>' + x.acc + "</b> 件</span></button></li>"; }).join("") + "</ol></div>";
  }
  function setScope(s) { if (C.adding) { C.scope = C.scope.filter(function (x) { return !(x.d === s.d && (x.v === s.v || x.v < 0 || s.v < 0)); }).concat([s]); } else C.scope = [s]; }
  function bind(list) {
    var all = function (q, f) { $("pin").querySelectorAll(q).forEach(function (b) { b.addEventListener("click", function () { f(b); }); }); };
    $("c-d").addEventListener("change", function () { var d = +this.value; if (d < 0) { C.scope = []; } else setScope({ d: d, v: -1 }); C.adding = false; render(); fit(700); });
    $("c-v").addEventListener("change", function () { var v = +this.value, s = C.scope[C.scope.length - 1]; s.v = v; C.scope = C.scope.filter(function (x, i) { return i === C.scope.length - 1 || !(x.d === s.d && x.v === s.v); }); render(); fit(700); });
    all("[data-rm]", function (b) { C.scope.splice(+b.dataset.rm, 1); C.adding = false; render(); fit(700); });
    if ($("c-more")) $("c-more").addEventListener("click", function () { C.adding = true; render(); $("c-d").focus(); });
    if ($("c-all")) $("c-all").addEventListener("click", function () { C.scope = []; C.adding = false; render(); fit(700); });
    all("[data-g]", function (b) {
      var i = +b.dataset.g, n = C.groups.filter(Boolean).length;
      if (n === 4) C.groups = C.groups.map(function (_, k) { return k === i; });  // 第一次點：只看這一類
      else { C.groups[i] = !C.groups[i]; if (!C.groups.some(Boolean)) C.groups = [true, true, true, true]; }
      C.sub = -1; render();
    });
    all("[data-sub]", function (b) { C.sub = C.sub === +b.dataset.sub ? -1 : +b.dataset.sub; render(); });
    all("[data-heat]", function (b) { C.heat = b.dataset.heat === "1"; render(); });
    all("[data-t]", function (b) { C[b.dataset.t] = !C[b.dataset.t]; render(); });
    all("[data-ref]", function (b) { C.ref[b.dataset.ref] = !C.ref[b.dataset.ref]; render(); });
    all("[data-pid]", function (b) { open(b.dataset.pid, true); });
    $("c-copy").addEventListener("click", function () {
      var left = list.filter(function (p) { return p.st < 4; });
      var t = "【" + scopeText() + "】通報摘要（示意資料，截至 9/30）\n共 " + list.length + " 處，" + (list.length - left.length) + " 處已完成、" + left.length + " 處還沒完成。\n最多人反映的：\n" +
        left.sort(function (a, b) { return b.n - a.n; }).slice(0, 5).map(function (p, i) { return (i + 1) + ". " + p.place + "（" + vName(p.v) + "）" + sub(p)[1] + "，" + p.n + " 人，" + C.base.status[p.st]; }).join("\n");
      var ok = function () { $("c-copied").textContent = "已複製，可以貼到 LINE"; }, no = function () { $("c-copied").textContent = "這個瀏覽器不能自動複製"; };
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(ok, no); else no();
    });
  }

  /* ---------------- 一個點 ---------------- */
  function steps(p) {
    return '<ol class="psteps">' + C.base.status.map(function (s, i) { return '<li class="' + (i < p.st ? "past" : i === p.st ? "now" : "") + '">' + s + "</li>"; }).join("") + "</ol>";
  }
  function open(id, fly) {
    var isI = id[0] === "I", x = isI ? C.inters[+id.slice(1)] : C.pts.filter(function (p) { return p.id === id; })[0];
    if (!x) return;
    var html = '<button class="back" id="c-back">← 回到 ' + esc(scopeText()) + "</button>";
    if (isI) {
      var peers = C.inters.filter(function (y) { return C.base.villages[y.v][1] === C.base.villages[x.v][1]; }), rank = peers.filter(function (y) { return y.acc > x.acc; }).length + 1;
      html += '<p class="eyebrow">' + esc(vName(x.v)) + '</p><h1 class="ptitle">' + esc(x.name) + "</h1><p>" + tagsHTML(x) + '</p><div class="stats"><div class="stat"><b>' + x.acc + '</b><span>近三年事故<br><span class="badge real">真實</span></span></div><div class="stat"><b>' + x.a1 + '</b><span>死亡事故<br><span class="badge real">真實</span></span></div></div>' +
        "<p>" + esc(dName(C.base.villages[x.v][1])) + " " + fmt(peers.length) + " 個路口裡，事故件數排第 <b>" + rank + "</b>。</p>";
    } else {
      var g = group(x), r = sub(x)[2], me = mine().me[x.id] || x.own;
      html += '<p class="eyebrow">' + g.icon + " " + g.name + "・" + esc(vName(x.v)) + '</p><h1 class="ptitle">' + esc(x.place) + '</h1><p class="big">' + esc(sub(x)[1]) + "・<b>" + x.n + '</b> 人反映 <span class="badge mock">示意</span></p>' + tagsHTML(x) +
        (x.text ? '<p class="gnote">你寫的：' + esc(x.text) + "</p>" : "") +
        '<div class="sec"><div class="sec-h"><h3>處理到哪裡了</h3></div>' + steps(x) + '<p class="note">第一次有人反映：' + (x.own ? "剛剛" : dateOf(x.age)) + (x.st === 4 && x.took ? "。花了 " + x.took + " 天完成" : "") + "。可能負責：" + g.unit + "（示意）。</p></div>" +
        (x.st === 4 ? '<p class="note">已經完成。又發生的話，可以按「回報」再放一個點。</p>' : me ? '<p class="gnote">✓ 你已經反映過這裡，一個人只算一次。</p>' : '<button type="button" class="btn primary" id="c-me">我也遇到（目前 ' + x.n + " 人）</button>") +
        '<p class="note">' + r + " 公尺內的「" + esc(sub(x)[1]) + "」會算成同一處，人數加在一起，不會變成好幾張單。</p>";
    }
    if (x.demo) html += '<div class="sec"><p>這是示範路口，有完整的回報內容和市府處理過程。</p><button type="button" class="btn" id="c-demo">看完整小檔案 →</button></div>';
    $("pin").innerHTML = html; $("panel").scrollTop = 0; $("panel").classList.add("expanded");
    C.sel = id; draw();
    $("c-back").addEventListener("click", render);
    if ($("c-demo")) $("c-demo").addEventListener("click", function () { var d = x.demo; window.GovView.setView("citizen"); A.select(d, true); });
    if ($("c-me")) $("c-me").addEventListener("click", function () { join(x); open(x.id, false); });
    if (fly) S.map.easeTo({ center: [x.lon, x.lat], zoom: Math.max(S.map.getZoom(), 15.5), duration: 700, padding: pad() });
  }
  function join(p) { var m = mine(); if (m.me[p.id] || p.own) return; m.me[p.id] = 1; save(m); p.n += 1; }

  /* ---------------- 回報：先選問題，再放點，再問是不是同一處 ---------------- */
  function report(at) {
    if (!C.on) { window.GovView.setView("city"); }
    load().then(function () { if (!C.on) return; C.rep = { sub: -1, at: at || null }; step(); });
  }
  function endReport() { C.rep = null; if (C.pin) { C.pin.remove(); C.pin = null; } $("map").classList.remove("picking"); }
  function setPin(ll) {
    if (!C.rep || C.rep.sub < 0) return;
    C.rep.at = { lon: ll.lng, lat: ll.lat };
    if (!C.pin) {
      C.pin = new maplibregl.Marker({ color: "#B23F2C", draggable: true }).setLngLat(ll).addTo(S.map);
      C.pin.on("dragend", function () { setPin(C.pin.getLngLat()); });
    } else C.pin.setLngLat(ll);
    found();
  }
  function inRing(q, r) { var c = false; for (var i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > q.lat) !== (r[j][1] > q.lat) && q.lon < (r[j][0] - r[i][0]) * (q.lat - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; }
  function locate(q) {
    var f = C.admin.features.filter(function (f) { return f.properties.k === "v" && f.geometry.coordinates.some(function (p) { return inRing(q, p[0]); }); })[0];
    return f ? f.properties.i : -1;
  }
  function roadName(q) {
    var best = "", bd = 60;
    C.major.features.concat(C.minor[C.base.villages[q.v][1]] || []).forEach(function (f) {
      if (!f.properties.name) return;
      var cs = f.geometry.coordinates;
      for (var i = 1; i < cs.length; i++) {
        var a = cs[i - 1], b = cs[i], kx = 100900, ky = 110540, ax = (a[0] - q.lon) * kx, ay = (a[1] - q.lat) * ky, dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky, L = dx * dx + dy * dy;
        if (Math.min(Math.abs(ax), Math.abs(ax + dx)) > 3000) continue;
        var t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0, d = Math.hypot(ax + t * dx, ay + t * dy);
        if (d < bd) { bd = d; best = f.properties.name; }
      }
    });
    return best;
  }
  function samePlace(q, sb) {
    var r = C.base.subs[sb][2];
    return C.pts.filter(function (p) { return p.sub === sb && p.st < 4; }).map(function (p) { return { p: p, d: dist(p, q) }; }).filter(function (x) { return x.d <= r; }).sort(function (a, b) { return a.d - b.d; })[0];
  }
  function head(n, t) { return '<button class="back" id="c-cancel">← 取消回報</button><p class="eyebrow">回報・第 ' + n + ' 步（共 3 步）<span class="badge mock">示意，不會送出</span></p><h1 class="ptitle">' + t + "</h1>"; }
  function panel(html) { $("pin").innerHTML = html; $("panel").scrollTop = 0; $("c-cancel").addEventListener("click", function () { endReport(); render(); }); }
  function step() {
    panel(head(1, "你遇到什麼問題？") + '<p class="note">有立即危險請打 <b>1999</b>；有人受傷請打 <b>110／119</b>。</p>' + C.base.groups.map(function (g, i) {
      return '<div class="sec"><div class="sec-h"><h3>' + g.icon + " " + g.name + '</h3></div><div class="opts">' + C.base.subs.map(function (s, k) { return s[0] === i ? '<button type="button" class="opt" data-s="' + k + '">' + s[1] + "</button>" : ""; }).join("") + "</div></div>";
    }).join(""));
    $("pin").querySelectorAll("[data-s]").forEach(function (b) { b.addEventListener("click", function () { C.rep.sub = +b.dataset.s; where(); }); });
  }
  function where() {
    $("map").classList.add("picking"); $("panel").classList.remove("expanded");
    panel(head(2, "在哪裡？") + "<p><b>點一下地圖</b>放大頭針，放錯可以拖曳。不用剛好在路口。</p>" + '<div class="findrow"><button type="button" class="btn" id="c-gps">📍 用我現在的位置</button></div><p class="note" id="c-gpsmsg" role="status"></p><div id="c-found"></div>');
    $("c-gps").addEventListener("click", function () {
      var msg = function (t) { if ($("c-gpsmsg")) $("c-gpsmsg").textContent = t; };
      if (!navigator.geolocation) { msg("這個瀏覽器不能定位，請直接點地圖。"); return; }
      msg("定位中…");
      navigator.geolocation.getCurrentPosition(function (g) {
        if (!C.rep) return;
        var q = { lng: g.coords.longitude, lat: g.coords.latitude };
        if (locate({ lon: q.lng, lat: q.lat }) < 0) { msg("你目前不在桃園，請直接點地圖。"); return; }
        msg(""); S.map.jumpTo({ center: q, zoom: 16.5, padding: pad() }); setPin(q);
      }, function () { msg("沒有取得定位，請直接點地圖。"); }, { enableHighAccuracy: true, timeout: 8000 });
    });
    if (C.rep.at) setPin({ lng: C.rep.at.lon, lat: C.rep.at.lat });
  }
  function found() {
    var q = C.rep.at, box = $("c-found"); if (!box) { where(); return; }
    q.v = locate(q);
    if (q.v < 0) { box.innerHTML = '<p class="minenote warn">這個位置不在桃園市內，請再點一次。</p>'; return; }
    if (S.map.getZoom() < 14.5) S.map.easeTo({ center: [q.lon, q.lat], zoom: 16, duration: 600, padding: pad() });
    if (C.rep.sub === 0) {   // 交通：靠近路口就用路口名稱
      var it = C.inters.map(function (x) { return { x: x, d: dist(x, q) }; }).filter(function (o) { return o.d <= 35; }).sort(function (a, b) { return a.d - b.d; })[0];
      q.name = it ? it.x.name : "";
    } else q.name = "";
    q.name = q.name || roadName(q) || C.base.villages[q.v][0];
    var hit = samePlace(q, C.rep.sub), s = C.base.subs[C.rep.sub];
    if (hit) {
      box.innerHTML = '<div class="same"><p class="b-label">' + Math.max(1, Math.round(hit.d)) + " 公尺外已經有 <b>" + hit.p.n + "</b> 人反映「" + s[1] + "」（" + C.base.status[hit.p.st] + "），是同一個嗎？</p>" + '<div class="findrow"><button type="button" class="btn primary" id="c-same">對，算我一個</button><button type="button" class="btn" id="c-new">不是，這是另一個</button></div></div>';
      $("c-same").addEventListener("click", function () { var p = hit.p; join(p); endReport(); if (!inScope(p.v)) C.scope = []; open(p.id, true); });
      $("c-new").addEventListener("click", detail);
    } else {
      box.innerHTML = '<div class="same"><p><b>' + esc(q.name) + "</b>（" + esc(vName(q.v)) + "）<br>" + s[2] + ' 公尺內還沒有人反映「' + s[1] + '」。</p><button type="button" class="btn primary" id="c-new">位置對了，下一步</button></div>';
      $("c-new").addEventListener("click", detail);
    }
  }
  function detail() {
    $("map").classList.remove("picking");
    var q = C.rep.at, s = C.base.subs[C.rep.sub];
    panel(head(3, "確認一下") + "<p><b>" + s[1] + "</b><br>" + esc(q.name) + "（" + esc(vName(q.v)) + '）</p><label class="note" for="c-text">補充說明（選填）。不要寫姓名、店名或車牌；說明不會公開，只有市府看得到。</label><textarea id="c-text" maxlength="200" placeholder="例如：晚上整段都是暗的"></textarea><p class="minenote warn" id="c-err" hidden>看起來有車牌或電話號碼，請刪掉後再送出。</p><div class="findrow"><button type="button" class="btn primary" id="c-send">送出</button><button type="button" class="btn" id="c-prev">改位置</button></div>');
    $("c-prev").addEventListener("click", where);
    $("c-send").addEventListener("click", function () {
      var t = $("c-text").value.trim();
      if (/[A-Z]{2,3}-?\d{3,4}|\d{3,4}-?[A-Z]{2,3}|09\d{2}-?\d{3}-?\d{3}/i.test(t)) { $("c-err").hidden = false; return; }
      var near = function (k) { var b = -1, bd = C.base.near_m; C.base.places.forEach(function (p, i) { if (p[1] !== k) return; var d = dist({ lon: p[2], lat: p[3] }, q); if (d <= bd) { bd = d; b = i; } }); return b; };
      var m = mine(), p = { id: "M" + Date.now(), sub: C.rep.sub, lon: q.lon, lat: q.lat, v: q.v, place: q.name, n: 1, age: 0, st: 0, took: 0, s: near("s"), h: near("h"), own: true, text: t };
      m.add.push(p); save(m); C.pts.push(p);
      C.groups[C.base.subs[p.sub][0]] = true; C.sub = -1; C.school = C.hosp = false; C.heat = false;
      endReport(); if (!inScope(p.v)) C.scope = [];
      open(p.id, true);
    });
  }

  /* ---------------- 進出這個畫面 ---------------- */
  function enter() {
    S.sel = null; S.near = null;
    document.body.classList.add("city");
    $("pin").innerHTML = '<p class="note">全桃園資料載入中…</p>';
    var go = function () {
      if (S.view !== "city") return;
      var m = S.map; addLayers();
      ROADS.forEach(function (l) { vis(l, false); });
      LAYERS.forEach(function (l) { vis(l, true); });
      if (!C.hooked) { C.hooked = true; m.on("moveend", moved); m.on("click", clicked); new MutationObserver(recolor).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] }); var q = window.matchMedia("(prefers-color-scheme: dark)"); if (q.addEventListener) q.addEventListener("change", recolor); }
      m.setMaxBounds(null); m.setMinZoom(8);
      C.on = true; loadRefs(); render(); fit(0); moved(); m.once("idle", roadLabels);
      document.body.dataset.cityReady = "1";
    };
    return load().then(function () { if (S.map && document.body.dataset.mapReady === "1") go(); else S.map.once("load", go); })
      .catch(function (e) { if (S.view === "city") $("pin").innerHTML = '<p class="note">全桃園資料載入失敗：' + esc(e.message) + "。請重新整理再試一次。</p>"; });
  }
  function leave() {
    document.body.classList.remove("city"); delete document.body.dataset.cityReady;
    if (!C.on) return;
    endReport(); C.on = false; C.sel = null;
    C.labels.forEach(function (l) { l.remove(); }); C.labels = [];
    LAYERS.forEach(function (l) { vis(l, false); }); ROADS.forEach(function (l) { vis(l, true); });
    S.map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    A.util.restoreMap();
  }
  function boot() { A = window.DemoApp; S = A.state; U = A.util; esc = U.esc; }
  window.CityView = { enter: enter, leave: leave, report: report, state: C, open: open, render: render, samePlace: samePlace, setPin: setPin, fit: fit };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
