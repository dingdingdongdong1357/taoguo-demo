/* 全桃園地圖：市民端和市府端共用的底圖。三類通報（示意）＋真實事故，範圍可選全市、區、里。
   通報、點位、同一處的規則、進度、派案，三類共用同一套；問什麼、怎麼畫、誰負責看 kinds.js。 */
(function () {
  "use strict";
  var A, S, U, K = window.SVGKit, esc;
  var EMPTY = { type: "FeatureCollection", features: [] };
  var C = { on: false, ready: null, base: null, pts: [], inters: [], scope: [], groups: [true, false, false], sub: -1, acc: false, past: false, period: "year", list: "n",
    open: false, alias: {}, sel: null, adding: false, rep: null, minor: {}, labels: [], pin: null };
  var KEY = "taoguo:city";
  var $ = function (id) { return document.getElementById(id); };
  function fmt(n) { return Number(n).toLocaleString("zh-TW"); }
  function store() { try { return window.TaoguoLINE && window.TaoguoLINE.user ? window.localStorage : window.sessionStorage; } catch (e) { return null; } }
  function mine() { if (S.practice) return S.practice.city || (S.practice.city = { add: [], me: {} }); try { return JSON.parse(store().getItem(KEY)) || { add: [], me: {} }; } catch (e) { return { add: [], me: {} }; } }
  function save(m) { if (S.practice) { S.practice.city = m; return; } try { store().setItem(KEY, JSON.stringify(m)); } catch (e) {} }
  function sub(p) { return C.base.subs[p.sub]; }
  /* 畫面上三類的順序，和簡報一樣：道路 → 環境 → 交通。編號不變（0 交通、1 道路、2 環境） */
  function eachGroup(f) { return [1, 2, 0].map(function (i) { return f(C.base.groups[i], i); }); }
  function group(p) { return C.base.groups[sub(p)[0]]; }
  function dName(i) { return C.base.districts[i].name; }
  function vName(i) { var v = C.base.villages[i]; return dName(v[1]) + v[0]; }
  function dist(a, b) { var dx = (a.lon - b.lon) * 111320 * Math.cos(a.lat * Math.PI / 180), dy = (a.lat - b.lat) * 110540; return Math.sqrt(dx * dx + dy * dy); }
  function get(u) { return fetch("data/city/" + u, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); }); }
  function dateOf(daysAgo) { var d = new Date(C.base.asof + "T00:00:00"); d.setDate(d.getDate() - daysAgo); return (d.getMonth() + 1) + "/" + d.getDate(); }

  function dayOf(daysAgo) { var d = new Date(C.base.asof + "T00:00:00"); d.setDate(d.getDate() - daysAgo); return d.getFullYear() + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + String(d.getDate()).padStart(2, "0"); }
  function waitText(age) { return age ? "等了 " + age + " 天" : "今天收到"; }
  function load() {
    if (C.ready) return C.ready;
    C.ready = Promise.all(["base.json", "points.json", "inters.json", "admin.geojson", "major.geojson"].map(get)).then(function (r) {
      C.base = r[0]; C.admin = r[3]; C.major = r[4];
      C.pts = r[1].map(function (a, i) { return { id: "P" + i, sub: a[0], lon: a[1], lat: a[2], v: a[3], place: a[4], n: a[5], age: a[6], st: a[7], took: a[8], s: a[9], h: a[10], demo: a[11] }; });
      C.inters = r[2].map(function (a, i) { return { id: "I" + i, name: a[0], lon: a[1], lat: a[2], acc: a[3], a1: a[4], v: a[5], s: a[6], h: a[7], demo: a[8] }; });
      var m = mine();
      m.add.forEach(function (p) { C.pts.push(p); });
      partners(); nearRoads();
      Object.keys(m.photo || {}).forEach(function (id) { var p = byPid(id); if (p) p.photo = m.photo[id]; });
      C.pts.forEach(function (p) { if (p.sub && !p.st) p.st = 1; if (m.me[p.id] && !p.own) p.n += 1; });  // 交通以外隨到隨派，沒有「收集中」
      window.Kinds.list.forEach(function (k, i) { if (k.see) { var o = S.meta.cause_owner[C.base.subs[i][1]] = {}; k.see.concat(k.now || []).forEach(function (x) { o[x[0]] = x[1]; }); o[window.Kinds.OTHER] = window.Kinds.WAIT; } });
      rankTraffic();
      C.pts.forEach(function (p) { if (p.sub && p.st === 1 && !p.own && p.age <= 14) caseOf(p); });  // 先算好，數字才不會中途變
      U.myHistory().forEach(function (h) { var p = byPid(h.loc); if (p) caseOf(p); });
    }).catch(function (e) { C.ready = null; throw e; });
    return C.ready;
  }

  /* ---------------- 每個點就是一件案件 ----------------
     格式和示範路口一樣，市府端的派案、退回、排程、完工才能三類共用。 */
  var STAGE = ["收集中", "已收到", "現勘中", "已排程", "已改善"];
  var ST = { "收集中": 0, "已收到": 1, "現勘中": 2, "已排程": 3, "改善中": 3, "已改善": 4, "評估後不改善": 4 };
  function num(p) { return parseInt(p.id.slice(1), 10) % 9973; }
  /* 同一條路有好幾個點：加上最近的路口，才分得出來 */
  function nearRoads() {
    var by = {};
    C.inters.forEach(function (x) { var a = x.name.split("／"); if (a.length !== 2) return; (by[a[0]] = by[a[0]] || []).push([x, a[1]]); (by[a[1]] = by[a[1]] || []).push([x, a[0]]); });
    C.pts.forEach(function (p) { if (!p.demo) p.place = placeName(p, by); });
    C.roads = by;
  }
  function placeName(p, by) {
    var best = null, bd = 250;
    (by[p.place] || []).forEach(function (y) { var d = dist(y[0], p); if (d < bd) { bd = d; best = y[1]; } });
    return best ? p.place + "，靠近" + best + "口" : p.place;
  }
  /* 示意：有人回報時選「不確定」，留下一個可能重複的點，等市府確認。每區每類放一個。 */
  function partners() {
    var top = {}, k = C.pts.filter(function (p) { return p.id[0] === "P"; }).length;
    C.pts.forEach(function (p) { if (!p.sub || p.st !== 1 || p.own) return; var key = sub(p)[0] + "-" + C.base.villages[p.v][1]; if (!top[key] || p.n > top[key].n) top[key] = p; });
    Object.keys(top).forEach(function (key, i) {
      var b = top[key], d = Math.max(9, sub(b)[2] * 0.6), t = i * 2.4;
      C.pts.push({ id: "P" + (k + i), sub: b.sub, lon: b.lon + d * Math.cos(t) / 100900, lat: b.lat + d * Math.sin(t) / 110540, v: b.v, place: b.place, n: 1 + i % 4, age: i % 2, st: 1, took: 0, s: b.s, h: b.h, demo: "", maybe: b.id });
    });
  }
  function byPid(id) { id = C.alias[id] || id; return C.pts.filter(function (p) { return p.id === id; })[0]; }
  function split(n, keys, seed) {
    var w = keys.map(function (_, j) { return [6, 3, 1.4, 0.8, 0.6][(j + seed) % keys.length] || 0.4; }), t = w.reduce(function (a, b) { return a + b; }, 0), left = n;
    var v = w.map(function (x) { var k = Math.floor(x / t * n); left -= k; return k; });
    keys.map(function (_, j) { return j; }).sort(function (a, b) { return w[b] - w[a]; }).slice(0, left).forEach(function (j) { v[j] += 1; });
    var o = {}; keys.map(function (k, j) { return [k, v[j]]; }).sort(function (a, b) { return b[1] - a[1]; }).forEach(function (x) { if (x[1]) o[x[0]] = x[1]; });
    return o;
  }
  /* 交通沿用每區每月前 3 名；示範路口所在的區已經有名單 */
  function rankTraffic() {
    var by = {}, had = {};
    /* 沒進本月名單的交通點都還在「收集中」，兩端才會一樣 */
    C.pts.forEach(function (p) { if (p.sub === 0 && !p.demo && !p.own && p.st < 4) { had[p.id] = p.st; p.st = 0; } });
    /* 示範路口：已經在現勘的，一定是派過案的 */
    S.locs.forEach(function (L) { if (L.stage !== "現勘中" || L.dispatched) return; if (L.route === "district" || L.route === "fast") L.dispatched = { lead: window.GovView.leadOf(L), date: dayOf(9) }; else L.stage = "已收到"; });
    C.pts.forEach(function (p) { if (p.sub === 0 && !p.demo && !p.own && p.st < 4) { var d = dName(C.base.villages[p.v][1]); if (!S.meta.districts[d]) (by[d] = by[d] || []).push(p); } });
    Object.keys(by).forEach(function (d) { by[d].sort(function (a, b) { return b.n - a.n || b.age - a.age; }).slice(0, S.meta.district_quota).forEach(function (p, i) { p.rank = i + 1; p.st = Math.max(1, had[p.id]); }); });
  }
  function calm(o, keys, danger) {
    var t = window.Kinds.top(o); if (danger.indexOf(t) < 0) return o;
    var alt = keys.filter(function (x) { return danger.indexOf(x) < 0; }).sort(function (a, b) { return (o[b] || 0) - (o[a] || 0); })[0], out = {};
    out[alt] = o[t]; if (o[alt]) out[t] = o[alt];
    Object.keys(o).forEach(function (x) { if (x !== t && x !== alt) out[x] = o[x]; });
    return out;
  }
  /* 完工的留 3 個月讓大家檢查，之後收進「過去紀錄」；還沒完成的一直留著 */
  var KEEP = 90;
  function doneDays(p) { return p.L && p.L.doneAt ? 0 : Math.max(0, p.age - p.took); }
  function isOld(p) { return p.st === 4 && !p.demo && !p.no && doneDays(p) > KEEP; }
  function ago(d) { return d < 45 ? d + " 天前" : Math.round(d / 30) + " 個月前"; }
  /* 同一個地方修好又壞：找附近以前完工的同一種問題 */
  function prevFix(p) {
    if (!p.sub) return [];
    var r = C.base.subs[p.sub][2];
    return C.pts.filter(function (q) { return q.sub === p.sub && q.st === 4 && !q.no && q.id !== p.id && doneDays(q) >= p.age && dist(q, p) <= r; }).sort(function (a, b) { return doneDays(a) - doneDays(b); });
  }
  function prevText(xs) { return "這裡 " + ago(doneDays(xs[0])) + "修過" + (xs.length > 1 ? "，總共修過 " + xs.length + " 次" : "一次"); }
  /* 期間：本月、今年、全部（示意資料截至 asof） */
  function monthOf(days) { var d = new Date(C.base.asof + "T00:00:00"); d.setDate(d.getDate() - days); return d.getFullYear() * 12 + d.getMonth(); }
  function inPeriod(m) { var n = monthOf(0); return C.period === "all" || (C.period === "month" ? m === n : Math.floor(m / 12) === Math.floor(n / 12)); }
  function doneIds() { var o = {}; C.pts.forEach(function (p) { if (p.st === 4 && inPeriod(monthOf(doneDays(p)))) o[p.demo || p.id] = 1; }); return o; }
  function periodName() { return { month: monthOf(0) % 12 + 1 + " 月", year: "今年", all: "全部" }[C.period]; }
  function perfHTML(list) {
    var now = monthOf(0), done = list.filter(function (p) { return p.st === 4 && !p.no; }), rec = {}, fin = {};
    list.forEach(function (p) { var m = monthOf(p.age); rec[m] = (rec[m] || 0) + 1; });
    done.forEach(function (p) { var m = monthOf(doneDays(p)); fin[m] = (fin[m] || 0) + 1; });
    var nr = list.filter(function (p) { return inPeriod(monthOf(p.age)); }).length, ds = done.filter(function (p) { return inPeriod(monthOf(doneDays(p))); });
    var tk = ds.filter(function (p) { return p.took; }).map(function (p) { return p.took; }).sort(function (a, b) { return a - b; });
    var ms = [], from = now - now % 12, mx = 1; for (var m = from; m <= now; m++) { ms.push(m); mx = Math.max(mx, rec[m] || 0, fin[m] || 0); }
    var nm = function (m) { return (m % 12 + 1) + " 月"; }, say = function (m) { return nm(m) + "：收到 " + (rec[m] || 0) + "，修好 " + (fin[m] || 0); };
    return '<div class="sec" id="perf"><div class="sec-h"><h3>修得怎麼樣</h3><span class="badge mock">示意</span></div><div class="seg nearseg" role="group" aria-label="期間">' + [["month", "本月"], ["year", "今年"], ["all", "全部"]].map(function (x) { return '<button type="button" data-per="' + x[0] + '" aria-pressed="' + (C.period === x[0]) + '">' + x[1] + "</button>"; }).join("") + "</div>" +
      '<div class="stats"><div class="stat"><b>' + fmt(nr) + '</b><span>收到</span></div><div class="stat"><b>' + fmt(ds.length) + '</b><span>修好</span></div><div class="stat"><b>' + (tk.length ? tk[Math.floor(tk.length / 2)] : "–") + "</b><span>天，一半在這之內修好</span></div></div>" +
      (C.period !== "year" ? "" : '<div class="mkey"><span><i class="mr"></i>收到</span><span><i class="mf"></i>修好</span></div><div class="mchart">' + ms.map(function (m) {
        return '<button type="button" data-say="' + say(m) + '" aria-label="' + say(m) + '"><span class="mb"><i class="mr" style="height:' + (rec[m] || 0) / mx * 100 + '%"></i><i class="mf" style="height:' + (fin[m] || 0) / mx * 100 + '%"></i></span><small>' + (m % 12 + 1) + "</small></button>";
      }).join("") + '</div><p class="note" id="msay" role="status">' + say(now) + "（點長條看每個月）</p>") +
      '<p class="note">這個月修好的，可能是之前收到的。</p></div>';
  }
  function bindPerf() {
    $("pin").querySelectorAll("[data-per]").forEach(function (b) { b.addEventListener("click", function () { C.period = b.dataset.per; render(); }); });
    $("pin").querySelectorAll("[data-say]").forEach(function (b) { ["mouseenter", "focus", "click"].forEach(function (e) { b.addEventListener(e, function () { $("msay").textContent = b.dataset.say; }); }); });
  }
  /* 噪音的 24 小時圖要和「什麼時候最吵」的答案一致 */
  function hoursOf(k, lv, n) {
    if (k.viz !== "clock") return window.Kinds.hours(k.time, n);
    return k.lv.map(function (x, i) { return window.Kinds.hours(["day", "night", "late"][i], lv[x] || 0); }).reduce(function (a, b) { return a.map(function (v, j) { return v + b[j]; }); });
  }
  function caseOf(p) {
    if (p.demo) return S.byId[p.demo];
    if (p.L) return p.L;
    var k = window.Kinds.list[p.sub], name = sub(p)[1], seed = num(p), n = p.n, cats = {}, causes = {}, real = { acc_recent: 0, a1_recent: 0, acc_by_year: [], years: [] };
    var own = function (c) { return S.meta.cause_owner[c]; };
    if (p.sub === 0) {
      var all = Object.keys(S.meta.cause_owner).slice(0, 9), a = p.ans ? p.ans[0] : all[seed % 9], b = all[(seed % 9 + 1 + seed % 7) % 9], m = p.ans ? n : Math.ceil(n * 0.65);
      cats[a] = m; if (n > m) cats[b] = n - m;
      Object.keys(cats).forEach(function (c) { causes[c] = p.ans ? {} : split(cats[c], Object.keys(own(c)), seed); });
      var it = C.inters.map(function (x) { return { x: x, d: dist(x, p) }; }).filter(function (o) { return o.d <= 35; }).sort(function (x, y) { return x.d - y.d; })[0];
      if (it) { real.acc_recent = it.x.acc; real.a1_recent = it.x.a1; }
    } else { cats[name] = n; causes[name] = {}; if (p.ans) causes[name][p.ans[0]] = n; else causes[name] = split(n, k.base.map(function (x) { return x[0]; }), seed); }
    var owners = [];
    Object.keys(causes).forEach(function (c) { Object.keys(causes[c]).forEach(function (z, i) { var o = own(c)[z]; if ((i === 0 || causes[c][z] >= 3) && owners.indexOf(o) < 0) owners.push(o); }); });
    if (!owners.length) owners.push("交通局");  // 市民只說了狀況，原因還不知道：交通局先看
    if (owners.length >= 3) owners.push("區公所（會勘）");
    var lv = {}; if (p.ans) lv[p.ans[1]] = n; else lv = split(n, k.lv, seed >> 2);
    if (p.sub && !p.own && p.st < 4 && k.danger.length) {  // 示意資料：急的只會是剛反映的，不會放好幾個月
      if (p.st === 1 && p.age <= 14) { if (k.danger.indexOf(window.Kinds.top(causes[name])) >= 0 || k.danger.indexOf(window.Kinds.top(lv)) >= 0) p.age = seed % 5 ? 0 : 1; }
      else { causes[name] = calm(causes[name], k.base.map(function (x) { return x[0]; }), k.danger); lv = calm(lv, k.lv, k.danger); }
    }
    if (p.sub && !p.ans && n >= 10) {  // 示意：少數人選到後來補的選項；第一名和主責單位都不變
      var cz = causes[name], v2 = Object.keys(cz).map(function (z) { return cz[z]; }).sort(function (a, b) { return b - a; }), xt = k.extra[seed % (k.extra.length || 1)], tk = window.Kinds.top(cz);
      if (v2[0] - 3 > (v2[1] || 0)) { cz[tk] -= 1; cz[window.Kinds.OTHER] = 1; if (xt) { cz[tk] -= 2; cz = causes[name] = Object.keys(cz).reduce(function (o, z) { if (z === window.Kinds.OTHER) o[xt[0]] = 2; o[z] = cz[z]; return o; }, {}); } }
    }
    if (p.sub) {
      var z0 = window.Kinds.top(causes[name]), zi = k.see.map(function (x) { return x[0]; }).indexOf(z0);
      if (!p.own) { p.spot = k.spot[seed % k.spot.length]; p.look = k.look[Math.max(0, zi)]; }
      if (p.n99 == null) p.n99 = p.own ? 1 : Math.max(1, Math.min(6, Math.floor(n * 0.3) + seed % 2));
    }
    if (p.here == null) p.here = Math.round(n * (0.4 + seed % 5 * 0.1));
    var L = { id: p.id, pt: true, n99: p.n99 || 0, here: p.here, sub: p.sub, cat: sub(p)[0], name: p.place, district: dName(C.base.villages[p.v][1]), village: vName(p.v), lon: p.lon, lat: p.lat, age: p.age, real: real,
      reports: { concern: n, praise: 0, categories: cats, causes: causes, users: p.sub ? {} : split(n, ["機車", "行人", "汽車", "自行車"], seed), hours: hoursOf(k, lv, n), severity: p.sub ? {} : lv },
      levels: lv, others: p.other ? [p.other] : [], owners: owners, comments: [], repairs: [], stage: STAGE[p.st], improved: false,
      timeline: [{ type: "stage", n: 1, start: C.base.asof.slice(0, 7), end: null, months: Math.max(1, Math.round(p.age / 30)), current: true }], trend: { start: C.base.asof.slice(0, 7), counts: [], rising: false } };
    L.doneDays = p.st === 4 ? doneDays(p) : null;
    L.route = p.st === 4 ? "none" : p.sub ? "direct" : p.rank ? "district" : "none";
    L.route_reason = L.route === "direct" ? "隨到隨派，不用等每月名單。" : p.rank ? L.district + "本月關心排行第 " + p.rank + " 名，送市府處理（每區前 " + S.meta.district_quota + " 名）。" : "";
    if (p.st === 2 || p.st === 3) L.dispatched = { lead: owners[0], date: dayOf(Math.min(p.age, seed % 28)) };
    U.refresh(L);
    p.L = S.byId[p.id] = L;
    return L;
  }
  /* 案件有變動（派案、排程、完工、有人也遇到）就寫回地圖上的點 */
  function sync() {
    C.pts.forEach(function (p) {
      var L = p.demo ? S.byId[p.demo] : p.L; if (!L) return;
      p.n = L.reports.concern; p.st = L.improved ? 4 : ST[L.stage] || 0; p.no = L.stage === "評估後不改善";
    });
  }
  function urgent(L) {
    if (!L.pt || !L.sub) return false;
    var k = window.Kinds.list[L.sub], c = L.reports.causes[C.base.subs[L.sub][1]] || {};
    return !!L.danger || k.danger.indexOf(window.Kinds.top(c)) >= 0 || k.danger.indexOf(window.Kinds.top(L.levels)) >= 0;
  }
  /* 可能是同一個：連到這個點的，加上這個點自己連出去的 */
  function linksOf(L) {
    if (!L.pt) return [];
    var me = byPid(L.id); if (!me || me.st === 4) return [];
    return C.pts.filter(function (p) { return p.maybe === L.id && p.st < 4; }).concat(me.maybe && byPid(me.maybe) && byPid(me.maybe).st < 4 ? [byPid(me.maybe)] : []);
  }
  function addUp(a, b) { Object.keys(b || {}).forEach(function (k) { if (typeof b[k] === "object") { a[k] = a[k] || {}; addUp(a[k], b[k]); } else a[k] = (a[k] || 0) + b[k]; }); }
  /* 合併：人數、答案加在一起，後面那個點拿掉；回報過它的人改看合併後的點 */
  function merge(L, otherId) {
    var a = byPid(L.id), b = byPid(otherId); if (!b) return L;
    if (a.maybe === b.id) { var t = a; a = b; b = t; }
    var A1 = caseOf(a), B1 = caseOf(b), m = mine();
    ["categories", "causes", "users", "severity"].forEach(function (k) { addUp(A1.reports[k], B1.reports[k]); });
    if (A1.levels !== A1.reports.severity) addUp(A1.levels, B1.levels);
    A1.reports.concern += B1.reports.concern; A1.reports.hours = A1.reports.hours.map(function (x, i) { return x + B1.reports.hours[i]; });
    A1.n99 += B1.n99; A1.here += B1.here; A1.danger = A1.danger || B1.danger; A1.others = A1.others.concat(B1.others); if (!a.photo) a.photo = b.photo;
    C.pts = C.pts.filter(function (p) { return p !== b; }); C.pts.forEach(function (p) { if (p.maybe === b.id) p.maybe = a.id; });
    C.alias[b.id] = a.id; S.byId[b.id] = A1;
    U.saveHistory(U.myHistory().map(function (h) { if (h.loc === b.id) h.loc = a.id; return h; }));
    if (b.own || m.me[b.id]) { m.add = m.add.filter(function (p) { return p.id !== b.id; }); delete m.me[b.id]; m.me[a.id] = 1; save(m); }
    U.refresh(A1); sync(); return A1;
  }
  function split2(L, otherId) {
    var a = byPid(L.id), b = byPid(otherId); [a, b].forEach(function (p) { if (p && (p.maybe === a.id || p.maybe === b.id)) { p.maybe = null; p.onsite = false; } });
    var m = mine(); m.add.forEach(function (p) { if (p.id === a.id || p.id === b.id) p.maybe = null; }); save(m);
  }
  function whereOf(id) { var p = byPid(id) || C.pts.filter(function (x) { return x.demo === id; })[0]; return p ? { d: dName(C.base.villages[p.v][1]), v: C.base.villages[p.v][0], cat: sub(p)[0] } : null; }
  function pool(cat) { return C.pts.filter(function (p) { return sub(p)[0] === cat && inScope(p.v); }).map(caseOf); }
  function summary(L) {
    var c = window.Kinds.top(L.reports.categories), z = L.reports.causes[c] && window.Kinds.top(L.reports.causes[c]), lv = window.Kinds.top(L.levels);
    if (!L.reports.concern) return "完工後還沒有人回報。" + (L.reports.praise ? L.reports.praise + " 人說變好了。" : "");
    if (L.reports.concern === 1) return "1 人說「" + [c, z, lv].filter(Boolean).join("、") + "」。" + (L.reports.praise ? "另有 " + L.reports.praise + " 人說變好了。" : "");
    return L.reports.concern + " 人反映「" + c + "」" + (z ? "，最多人說「" + z + "」（" + L.reports.causes[c][z] + " 人）" : "") + (lv ? "；" + "多數人說「" + lv + "」" : "") + "。" + (L.reports.praise ? "另有 " + L.reports.praise + " 人說變好了。" : "");
  }
  function statusName(p) { return p.no ? "不改善" : C.base.status[p.st]; }

  /* ---------------- 範圍與篩選 ---------------- */
  function inScope(v) {
    return !C.scope.length || C.scope.some(function (s) { return s.v >= 0 ? s.v === v : C.base.villages[v][1] === s.d; });
  }
  function scopeText() { return C.scope.length ? C.scope.map(function (s) { return s.v >= 0 ? vName(s.v) : dName(s.d); }).join("＋") : "全桃園"; }
  function area() { return C.pts.filter(function (p) { return inScope(p.v); }); }
  function shown() { return area().filter(function (p) { return C.groups[sub(p)[0]] && (C.sub < 0 || C.sub === p.sub) && !(C.open && p.st === 4) && (C.past || C.sel === p.id || !isOld(p)); }); }
  function bbox() {
    if (!C.scope.length) return C.base.bbox;
    return C.scope.map(function (s) { return s.v >= 0 ? C.base.villages[s.v].slice(2) : C.base.districts[s.d].bbox; })
      .reduce(function (a, b) { return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]; });
  }
  function pad() { return window.innerWidth <= 820 ? { top: 70, bottom: window.innerHeight * 0.44 + 20, left: 20, right: 20 } : { top: 60, bottom: 90, left: 40, right: 40 }; }
  /* 手機下半部是資訊欄：把目標往上移，才不會被蓋住 */
  function lift() { return window.innerWidth <= 820 ? [0, -window.innerHeight * 0.24] : [0, 0]; }
  function fit(ms) { var b = bbox(); S.map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: pad(), duration: ms, maxZoom: 16 }); }

  function traffic() { return C.groups[0] && C.groups.filter(Boolean).length === 1; }
  function single() { return C.groups.filter(Boolean).length === 1 ? C.groups.indexOf(true) : -1; }
  /* 一次只看一類，全部疊在一起太亂 */
  function pickGroup(i) {
    C.groups = [0, 1, 2].map(function (k) { return k === i; }); C.sub = -1;
    C.acc = false; S.layer = "reports";
  }
  /* 中壢示範區：29 個路口有完整的回報內容 */
  function demoArea() { C.scope = []; C.adding = false; if (!traffic()) pickGroup(0); C.open = false; }

  /* ---------------- 地圖 ---------------- */
  var ROADS = ["rail", "rail-tie", "road-minor", "road-major", "road-lane", "road-yellow-a", "road-yellow-b"];
  var LAYERS = ["c-fill", "c-minor", "c-major", "c-vline", "c-dline", "c-scope", "c-link", "c-acc", "c-pt", "c-icon"];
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
    m.addSource("c-pts", gj(EMPTY)); m.addSource("c-acc", gj(EMPTY)); m.addSource("c-link", gj(EMPTY));
    C.base.groups.forEach(function (g, i) { m.addImage("g" + i, emoji(g.icon), { pixelRatio: 2 }); });
    var rank = ["get", "rank"], kind = function (k) { return ["==", ["get", "k"], k]; }, round = { "line-cap": "round", "line-join": "round" };
    m.addLayer({ id: "c-fill", type: "fill", source: "c-admin", filter: kind("d"), paint: { "fill-color": c.land } });
    m.addLayer({ id: "c-minor", type: "line", source: "c-minor", minzoom: 12.5, layout: round, paint: { "line-color": c.road, "line-opacity": 0.55, "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 12.5, 0.4, 16, 3.5, 18, 10] } });
    m.addLayer({ id: "c-major", type: "line", source: "c-major", layout: round, paint: { "line-color": c.big, "line-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0.35, 13, 0.7], "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 9, ["*", 0.12, rank], 13, ["*", 0.5, rank], 16, ["*", 2, rank], 18, ["*", 5, rank]] } });
    m.addLayer({ id: "c-vline", type: "line", source: "c-admin", minzoom: 11.5, filter: kind("v"), paint: { "line-color": c.ink, "line-opacity": 0.25, "line-width": 1, "line-dasharray": [3, 2] } });
    m.addLayer({ id: "c-dline", type: "line", source: "c-admin", filter: kind("d"), paint: { "line-color": c.ink, "line-opacity": 0.6, "line-width": 1.4 } });
    m.addLayer({ id: "c-scope", type: "line", source: "c-admin", filter: ["==", ["get", "k"], "none"], paint: { "line-color": c.accent, "line-width": 3.5 } });
    m.addLayer({ id: "c-link", type: "line", source: "c-link", paint: { "line-color": c.ink, "line-width": 2, "line-dasharray": [2, 1.5] } });
    m.addLayer({ id: "c-acc", type: "circle", source: "c-acc", layout: { visibility: "none" }, paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, ["*", 0.22, ["sqrt", ["get", "acc"]]], 13, ["+", 1.5, ["*", 0.9, ["sqrt", ["get", "acc"]]]], 16, ["+", 5, ["*", 1.8, ["sqrt", ["get", "acc"]]]]],
      "circle-color": c.ink, "circle-opacity": 0.28, "circle-stroke-color": ["case", [">", ["get", "a1"], 0], "#B23F2C", c.ink], "circle-stroke-width": ["case", [">", ["get", "a1"], 0], 2.2, 0.8], "circle-stroke-opacity": 0.8 } });
    m.addLayer({ id: "c-pt", type: "circle", source: "c-pts", paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, ["+", 1.4, ["*", 0.25, ["sqrt", ["get", "n"]]]], 13, ["+", 3.5, ["sqrt", ["get", "n"]]], 16, ["+", 11, ["*", 1.6, ["sqrt", ["get", "n"]]]]],
      "circle-color": ["get", "color"], "circle-opacity": ["case", ["==", ["get", "st"], 4], 0.25, 0.85],
      "circle-stroke-color": ["case", ["get", "sel"], c.ink, ["==", ["get", "st"], 4], ["get", "color"], "#fff"], "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 9, 0.3, 12, ["case", ["get", "sel"], 4, 0.8], 14, ["case", ["get", "sel"], 4, 1.2]] } });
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
    sync();
    var m = S.map, tr = traffic(), lay = tr ? S.layer : "reports", near = m.getZoom() >= 13, dom = tr && near, acc = C.acc || lay === "accidents";
    if (!tr) S.layer = "reports";
    document.body.classList.toggle("traffic", tr); $("map").classList.toggle("far", !near);
    document.querySelectorAll("#layers button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.layer === S.layer); });
    m.getSource("c-pts").setData({ type: "FeatureCollection", features: (lay === "reports" ? shown() : []).filter(function (p) { return !(dom && p.demo); }).map(function (p) {
      return pt(p, { id: p.id, n: p.n, st: p.st, color: group(p).color, img: "g" + sub(p)[0], sel: C.sel === p.id || (!!p.demo && S.sel === p.demo) });
    }) });
    m.getSource("c-acc").setData({ type: "FeatureCollection", features: acc ? C.inters.filter(function (x) { return x.acc && inScope(x.v) && !(dom && lay === "accidents" && x.demo); }).map(function (x) { return pt(x, { id: x.id, acc: x.acc, a1: x.a1 }); }) : [] });
    vis("c-acc", acc);
    m.getSource("c-link").setData({ type: "FeatureCollection", features: shown().filter(function (p) { return p.maybe && p.st < 4 && byPid(p.maybe); }).map(function (p) {
      var o = byPid(p.maybe); return { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[p.lon, p.lat], [o.lon, o.lat]] } };
    }) });
    var ds = C.scope.filter(function (s) { return s.v < 0; }).map(function (s) { return s.d; }), vs = C.scope.filter(function (s) { return s.v >= 0; }).map(function (s) { return s.v; });
    m.setFilter("c-scope", ["any", ["all", ["==", ["get", "k"], "d"], ["in", ["get", "i"], ["literal", ds]]], ["all", ["==", ["get", "k"], "v"], ["in", ["get", "i"], ["literal", vs]]]]);
    legend();
  }
  function legend() {
    if (traffic() && S.map.getZoom() >= 13) { U.renderLegend(); return; }
    $("legend").innerHTML = '<div class="row">' + (S.layer !== "reports" ? "" : C.base.groups.map(function (g, i) { return C.groups[i] ? '<span class="li"><i class="gdot" style="background:' + g.color + '"></i>' + g.name + "</span>" : ""; }).join("") + '<span class="li"><i class="gdot fin"></i>淡色＝最近 3 個月完成</span>' + (traffic() ? "" : '<span class="li"><i class="linkline"></i>可能是同一個</span>')) +
      (S.layer !== "reports" ? "" : '<span class="li"><span class="badge mock">示意資料</span></span>') + "</div>" +
      (C.acc || S.layer === "accidents" ? '<div class="row"><span class="li"><i class="gdot acc"></i>近三年事故（圓越大越多）</span><span class="li"><i class="gdot acc dead"></i>發生過死亡事故</span><span class="li"><span class="badge real">真實資料</span></span></div>' : "");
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
  function moved() { if (!C.on) return; if (C.nz !== (S.map.getZoom() >= 13)) { C.nz = !C.nz; draw(); } loadMinor(); roadLabels(); $("map").classList.toggle("near-zoom", S.map.getZoom() >= 13); }
  function clicked(e) {
    if (!C.on) return;
    if (C.rep) { setPin(e.lngLat); return; }
    var r = 9, box = [[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]];
    var ls = ["c-pt"].concat(C.acc || S.layer === "accidents" ? ["c-acc"] : []);
    var f = ls.length ? S.map.queryRenderedFeatures(box, { layers: ls }) : [];
    if (!f.length) return;
    var d = function (x) { var q = S.map.project(x.geometry.coordinates); return Math.hypot(q.x - e.point.x, q.y - e.point.y); };
    f.sort(function (a, b) { return (a.layer.id === "c-pt" ? 0 : 1) - (b.layer.id === "c-pt" ? 0 : 1) || d(a) - d(b); });
    open(f[0].properties.id, false);
  }

  /* ---------------- 側欄：範圍、圖層、進度 ---------------- */
  function progressHTML(list) {
    var n = C.base.status.map(function (_, i) { return list.filter(function (p) { return p.st === i; }).length; }), t = list.length || 1;
    return '<div class="prog" role="img" aria-label="' + C.base.status.map(function (s, i) { return s + n[i] + "處"; }).join("、") + '">' + n.map(function (k, i) { return k ? '<i class="p' + i + '" style="flex:' + k / t + '"></i>' : ""; }).join("") + "</div>" +
      '<div class="progkey">' + C.base.status.map(function (s, i) { return '<span><i class="p' + i + '"></i>' + s + " <b>" + fmt(n[i]) + "</b></span>"; }).join("") + "</div>" +
      '<p class="note">沒修好的會一直留著，除非市府說明不修的原因。' + (C.past ? "" : "已完成的只算最近 3 個月。") + "</p>";
  }
  /* 學校、醫院附近只標在交通安全：上下學、就醫的人過馬路風險較高，其他兩類用不到 */
  function tagsHTML(x) {
    if (x.sub > 0) return "";
    return (x.s >= 0 ? '<span class="ptag">🏫 ' + esc(C.base.places[x.s][0]) + "附近</span>" : "") + (x.h >= 0 ? '<span class="ptag">🏥 ' + esc(C.base.places[x.h][0]) + "附近</span>" : "");
  }
  function rowHTML(p) {
    var g = group(p);
    return '<li><button class="brow" data-pid="' + p.id + '"><span class="gicon" style="--gc:' + g.color + '">' + g.icon + '</span><span class="nm">' + esc(p.place) + '<span class="sub">' + esc(sub(p)[1] + "・" + vName(p.v)) + "</span>" + tagsHTML(p) + '</span><span class="v"><b>' + p.n + "</b> 人<br><small>" + statusName(p) + (p.st < 4 && !p.demo ? "<br>" + waitText(p.age) : "") + "</small></span></button></li>";
  }
  function options(list, sel) { return list.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === sel ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join(""); }
  function vOptions(d) { return C.base.villages.map(function (v, i) { return [i, v[0], v[1]]; }).filter(function (v) { return v[2] === d; }); }
  /* 範圍、類別：兩端共用 */
  function scopeHTML() {
    var last = C.scope[C.scope.length - 1], one = C.scope.length === 1 || C.adding === false ? last : null, dSel = C.adding || !one ? -1 : one.d, vSel = C.adding || !one ? -1 : one.v;
    return '<div class="scoperow">' +
      '<label><span class="note">行政區</span><select id="c-d">' + options([[-1, C.adding ? "選要加入的區" : "全桃園"]].concat(C.base.districts.map(function (d, i) { return [i, d.name]; })), dSel) + "</select></label>" +
      '<label><span class="note">里</span><select id="c-v"' + (dSel < 0 ? " disabled" : "") + ">" + options([[-1, dSel < 0 ? "先選行政區" : "整個區"]].concat(dSel < 0 ? [] : vOptions(dSel)), vSel) + "</select></label></div>" +
      (C.scope.length > 1 || C.adding ? '<div class="chips scopechips">' + C.scope.map(function (s, i) { return '<button type="button" class="chip" data-rm="' + i + '" aria-label="移除' + esc(s.v >= 0 ? vName(s.v) : dName(s.d)) + '">' + esc(s.v >= 0 ? vName(s.v) : dName(s.d)) + " ×</button>"; }).join("") + "</div>" : "") +
      (C.scope.length ? '<div class="findrow"><button type="button" class="btn small" id="c-more"' + (C.adding ? " disabled" : "") + '>＋ 加另一個區或里</button><button type="button" class="btn small" id="c-all">回全桃園</button></div>' : "");
  }
  function groupsHTML(count) {
    return '<div class="glist">' + eachGroup(function (g, i) {
      return '<button type="button" class="gbtn" data-g="' + i + '" aria-pressed="' + C.groups[i] + '" style="--gc:' + g.color + '"><span class="gicon">' + g.icon + "</span><b>" + g.name + "</b><small>" + g.hint + "</small><em>" + count(i) + "</em></button>";
    }).join("") + "</div>";
  }
  /* 第一次來先打開，關掉之後就收著 */
  var RKEY = "taoguo-rules-seen";
  function rulesHTML() {
    var seen = false; try { seen = window.localStorage.getItem(RKEY) === "1"; } catch (e) {}
    return '<details class="deep" id="rules"' + (seen ? "" : " open") + '><summary>這裡怎麼運作？</summary><ul class="plain">' +
      "<li><b>看到問題</b>：有人講過就按「我也遇到」，沒有再按「回報」。</li>" +
      "<li><b>誰來處理</b>：道路與設施、環境會轉給 1999（示意）；交通安全由我們收集，每月挑出來請市府會勘。</li>" +
      '<li><b>馬上有危險</b>：人孔蓋不見、樹快倒，請直接打 <a href="tel:1999">1999</a>；有人受傷打 110／119。</li>' +
      "<li><b>修好之後</b>：大家回來檢查。完工 3 個月後收進「過去紀錄」。又壞了就再回報，會註明修過。</li>" +
      "<li><b>點數</b>：按回報不給點，有結果才給。別人也遇到 +1、市府確認 +2、真的改善 +5、回來檢查 +1。</li>" +
      "<li><b>避免亂報</b>：同一處每人只算一次，一天最多新增 " + MAX_NEW + " 個點。</li></ul></details>";
  }
  function checkSec(all) {
    var g = single(), xs = all.filter(function (p) { return sub(p)[0] === g && p.st === 4 && p.took && !p.demo && !p.no && !isOld(p) && !(p.L && p.L.doneAt); }).sort(function (a, b) { return (a.age - a.took) - (b.age - b.took); }).slice(0, 3);
    if (!xs.length) return "";
    return '<div class="sec" id="c-check"><div class="sec-h"><h3>修好了，真的變好了嗎？</h3><span class="badge mock">示意</span></div><p class="note">市府說這幾個地方剛修好。經過的話，告訴大家有沒有變好。</p><ol class="board">' + xs.map(function (p) {
      var c = chk(p); return '<li><button class="brow" data-pid="' + p.id + '"><span class="nm">' + esc(p.place) + '<span class="sub">' + esc(sub(p)[1]) + "・" + dateOf(doneDays(p)) + ' 完成</span></span><span class="v">' + (c.me ? "已檢查" : c.bad > c.ok ? '<span class="xtag">還有問題</span>' : '<span class="xtag ok">變好了</span>') + "<br><small>變好了 " + c.ok + "・有問題 " + c.bad + "</small></span></button></li>";
    }).join("") + "</ol></div>";
  }
  /* 一打開就看得到成績：三類加起來 */
  function totalHTML(all) {
    var y = Math.floor(monthOf(0) / 12), yr = function (d) { return Math.floor(monthOf(d) / 12) === y; };
    var got = all.filter(function (p) { return yr(p.age); }).length, fin = all.filter(function (p) { return p.st === 4 && !p.no && yr(doneDays(p)); }).length, left = all.filter(function (p) { return p.st < 4; }).length;
    return '<div class="stats" id="total"><div class="stat"><b>' + fmt(got) + '</b><span>今年收到</span></div><div class="stat"><b>' + fmt(fin) + '</b><span>今年修好</span></div><div class="stat"><b>' + fmt(left) + '</b><span>還沒完成</span></div></div><p class="note">三類加起來。<span class="badge mock">示意</span></p>';
  }
  /* 看全桃園時，列出每一區還有幾處；點一下就只看那一區 */
  function distHTML() {
    if (C.scope.length) return "";
    var xs = C.base.districts.map(function (d, i) { var ps = C.pts.filter(function (p) { return C.base.villages[p.v][1] === i && C.groups[sub(p)[0]] && (C.sub < 0 || C.sub === p.sub); }); return { i: i, name: d.name, left: ps.filter(function (p) { return p.st < 4; }).length, all: ps.length }; }).sort(function (a, b) { return b.left - a.left; });
    var m = xs[0].left || 1;
    return '<details class="deep" id="dists"><summary>各區還有幾處</summary><p class="note">人多的區，數字本來就比較大。點一區，只看那裡。</p><ul class="ulist">' + xs.map(function (x) {
      return '<li><button type="button" data-dist="' + x.i + '"><span><b>' + x.name + '</b></span><span><i style="width:' + Math.max(4, Math.round(x.left / m * 100)) + '%"></i></span><span>' + x.left + " 處</span></button></li>";
    }).join("") + "</ul></details>";
  }
  /* 清單可以換看法：里長、議員最常問「哪件拖最久」「哪裡修了又壞」 */
  function lists(all) {
    var g = all.filter(function (p) { return C.groups[sub(p)[0]] && (C.sub < 0 || C.sub === p.sub); }), left = g.filter(function (p) { return p.st < 4; });
    var o = { n: left.slice().sort(function (a, b) { return b.n - a.n || b.age - a.age; }), age: left.slice().sort(function (a, b) { return b.age - a.age || b.n - a.n; }) };
    if (single() > 0) {
      o.again = left.filter(function (p) { return prevFix(p).length; });
      o.bad = g.filter(function (p) { if (p.st !== 4 || p.no || p.demo || !p.took || isOld(p)) return false; var c = chk(p); return c.bad > c.ok; }).sort(function (a, b) { return doneDays(a) - doneDays(b); });
    }
    return o;
  }
  function topHTML() {
    var o = lists(area()), k = o[C.list] ? C.list : "n", xs = o[k], names = { n: "最多人", age: "等最久", again: "修過又壞", bad: "修了還有問題" };
    return '<div class="sec" id="c-top"><div class="sec-h"><h3>要注意哪幾個</h3><span class="badge mock">示意</span></div><div class="chips" role="group" aria-label="清單">' + Object.keys(o).map(function (x) { return '<button type="button" class="chip" data-list="' + x + '" aria-pressed="' + (x === k) + '">' + names[x] + (x === "again" || x === "bad" ? " " + o[x].length : "") + "</button>"; }).join("") + '</div><ol class="board">' +
      (xs.slice(0, 8).map(function (p) { var h = rowHTML(p); return k === "again" ? h.replace('<span class="sub">', '<span class="sub">🔁 ' + prevText(prevFix(p)) + "<br>") : k === "bad" ? h.replace('<span class="sub">', '<span class="sub">' + dateOf(doneDays(p)) + " 完成，" + chk(p).bad + " 人說還有問題<br>") : h; }).join("") || '<li class="note">目前沒有。</li>') + "</ol>";
  }
  /* 交通才有小任務：給想玩的人一件現在就能做的事 */
  function missionHTML(g) {
    if (g !== 0) return "";
    var p = area().filter(function (p) { return p.sub === 0 && p.st === 4 && p.took && !p.demo && !p.no && !isOld(p) && !chk(p).me; }).sort(function (a, b) { return doneDays(a) - doneDays(b); })[0];
    return p ? '<button type="button" class="mission" id="mission" data-pid="' + p.id + '"><b>🎯 今天的小任務</b><span>經過「' + esc(p.place) + "」時看一眼：真的修好了嗎？ <b>+1 點</b></span></button>" : "";
  }
  /* 修了什麼：道路、環境照對照表，交通看原因和單位 */
  var VERB = { "台電": "遷移", "警察局": "加強取締", "區公所": "移除", "管線單位": "修補" };
  function fixText(p, L) {
    if (L.doneMonth) return L.doneMonth.text;
    var c = p.sub ? sub(p)[1] : window.Kinds.top(L.reports.categories), z = window.Kinds.top(L.reports.causes[c] || {});
    if (p.sub) { var hit = window.Kinds.list[p.sub].see.concat(window.Kinds.list[p.sub].now || []).filter(function (x) { return x[0] === z; })[0]; return hit ? hit[2] : "已處理"; }
    return z ? (VERB[S.meta.cause_owner[c][z]] || "改善") + "：" + z : "改善" + c;
  }
  /* 單位寫清楚是哪一個：區公所要說哪一區，管線要先查是哪一家 */
  function unitName(o, L) { return o.replace(/^區公所/, (L.district || "") + "公所").replace("區區", "區").replace(/^管線單位$/, "管線單位（待查是哪一家）"); }
  /* 同一種問題，附近還有哪些 */
  function nearbyHTML(p) {
    var xs = C.pts.filter(function (q) { return q.sub === p.sub && q.id !== p.id && !isOld(q); }).map(function (q) { return { q: q, d: dist(q, p) }; }).sort(function (a, b) { return a.d - b.d; }).slice(0, 3);
    if (!xs.length) return "";
    return '<div class="sec" id="c-sim"><div class="sec-h"><h3>附近同樣的問題</h3><span class="badge mock">示意</span></div><ol class="board">' + xs.map(function (x) { return rowHTML(x.q).replace('<span class="sub">', '<span class="sub">' + distText(x.d) + "・"); }).join("") + "</ol></div>";
  }
  function distText(d) { return d < 1000 ? Math.max(1, Math.round(d)) + " 公尺" : (d / 1000).toFixed(1) + " 公里"; }
  /* 回報完的一句話：交通給一個角色，其他兩類說謝謝就好 */
  var ROLE = { "行人": "過馬路的行人", "機車": "小心的騎士", "汽車": "會讓路的駕駛", "自行車": "單車偵察員", "公車乘客": "站牌守衛" };
  function thanksHTML(p, L) {
    if (C.thanks !== p.id) return "";
    var who = p.sub ? "" : window.Kinds.top(L.reports.users || {});
    if (C.who) who = C.who;
    return '<div class="thanksbox" id="c-thanks" role="status">' + (!p.sub && ROLE[who] ? '<span aria-hidden="true">' + U.crowdHTML((function () { var o = {}; o[who] = 1; return o; })(), 1) + "</span><p>這次你是<b>「" + ROLE[who] + "」</b><br>你是第 " + p.n + " 個說這裡危險的人。</p>" : "<p><b>謝謝，已轉出（示意）。</b><br>你是第 " + p.n + " 個反映的人。</p>") + "</div>";
  }
  function render() {
    if (!C.on) return;
    if (S.view === "gov") { window.GovView.render(); draw(); return; }
    C.sel = S.sel = null; sync();
    var top = $("panel").scrollTop, all = area(), list = shown(), g1 = single();
    var people = list.reduce(function (a, p) { return a + p.n; }, 0);
    var demoIn = !C.scope.length || S.locs.some(function (L) { return C.scope.some(function (s) { return s.v < 0 && dName(s.d) === L.district; }); });
    var html = '<p class="eyebrow">DEMO・市民端</p><h1 class="ptitle">' + esc(scopeText()) + '</h1><p class="lede">哪裡有問題、市府修到哪，大家看同一張圖。</p>' + totalHTML(all) +
      '<div class="findbox"><p class="b-label">1. 你想看哪裡？</p>' + scopeHTML() +
      '<div class="findrow"><div class="search"><input id="q" type="search" autocomplete="off" placeholder="或搜尋路名、里名" aria-label="搜尋路名或里名"><ul class="qres" id="qres"></ul></div><button type="button" class="btn" id="nearp">📍 我附近</button></div>' +
      '<p class="note">第一次用？按 <button type="button" class="qmark inline" id="helpinline" aria-label="使用說明">?</button> 選一類練習。</p></div>' +
      '<div class="sec" id="c-cats"><div class="sec-h"><h3>2. 你想關心什麼？</h3><span class="badge mock">示意</span></div>' + groupsHTML(function (i) { return fmt(all.filter(function (p) { return sub(p)[0] === i && !(C.open && p.st === 4) && (C.past || !isOld(p)); }).length) + " 處"; }) +
      (g1 > 0 ? '<div class="chips" id="c-subs">' + C.base.subs.map(function (s, i) { return C.groups[s[0]] ? '<button type="button" class="chip" data-sub="' + i + '" aria-pressed="' + (C.sub === i) + '">' + s[1] + "</button>" : ""; }).join("") + "</div>" : "") +
      '<div class="chips refs"><button type="button" class="chip" data-t="open" aria-pressed="' + C.open + '">只看還沒完成的</button><button type="button" class="chip" data-t="past" aria-pressed="' + C.past + '">過去紀錄</button>' + (g1 === 0 ? '<button type="button" class="chip" data-t="acc" aria-pressed="' + C.acc + '">疊上真實事故</button>' : "") + "</div>" +
      (g1 === 0 ? '<p class="note">離學校、醫院 ' + C.base.near_m + " 公尺內的路口會附上標籤，市府排順序時往前排。</p>" : "") + "</div>" + rulesHTML() +
      U.fixedSecHTML() + checkSec(area()) + U.achCardHTML() + missionHTML(g1) +
      '<div class="sec"><div class="sec-h"><h3>處理到哪裡了</h3><span class="badge mock">示意</span></div><p class="big"><b>' + fmt(list.length) + "</b> 處・共 <b>" + fmt(people) + "</b> 人反映</p>" + (list.length ? progressHTML(list) : '<p class="note">這個範圍目前沒有符合的通報。</p>') + "</div>" + perfHTML(area().filter(function (p) { return C.groups[sub(p)[0]] && (C.sub < 0 || C.sub === p.sub); })) + distHTML() +
      topHTML(list) +
      '<button type="button" class="btn small" id="c-copy">複製這個範圍的摘要</button> <span class="note" id="c-copied" role="status"></span></div>' +
      accHTML() + (g1 === 0 && demoIn ? U.trafficHTML() : "") +
      '<div class="sec"><p class="note"><b>資料說明</b>　通報、人數、進度、權責單位都是示意資料（截至 9/30）：位置是電腦隨機放在真實的道路和公園裡，不代表那裡真的有問題。事故件數是桃園市政府開放資料（2023–2025，路口 35 公尺內）。界線、道路、學校、醫院、公園：© OpenStreetMap contributors，可能有遺漏。</p></div>';
    $("pin").innerHTML = html; $("panel").scrollTop = top;
    bind(list); if (g1 === 0 && demoIn) U.bindTraffic(); draw();
  }
  /* 搜尋：示範路口排最前面，再來是里、其他路口 */
  function search(t) {
    var norm = function (x) { return x.replace(/台/g, "臺"); }; t = norm(t.trim()); if (!t) return "";
    var row = function (id, n, r) { return '<li><button class="brow" data-hit="' + id + '"><span class="nm">' + esc(n) + '</span><span class="mono v">' + esc(r) + "</span></button></li>"; };
    var hits = S.locs.filter(function (L) { return norm(L.name).indexOf(t) >= 0; }).slice(0, 5).map(function (L) { return row(L.id, L.name, L.district); })
      .concat(C.base.villages.map(function (v, i) { return [i, v]; }).filter(function (x) { return x[1][0].indexOf(t) >= 0; }).slice(0, 3).map(function (x) { return row("V" + x[0], x[1][0], dName(x[1][1])); }))
      .concat(C.inters.filter(function (x) { return !x.demo && norm(x.name).indexOf(t) >= 0; }).slice(0, 5).map(function (x) { return row(x.id, x.name, dName(C.base.villages[x.v][1])); }));
    return hits.join("") || '<li class="note">找不到符合的路口或里。</li>';
  }
  function accHTML() {
    if (!C.acc && S.layer !== "accidents") return "";
    var xs = C.inters.filter(function (x) { return inScope(x.v); }), t = xs.reduce(function (a, x) { return a + x.acc; }, 0), a1 = xs.reduce(function (a, x) { return a + x.a1; }, 0);
    return '<div class="sec"><div class="sec-h"><h3>事故最多的路口</h3><span class="badge real">真實</span></div><p class="note">' + fmt(xs.length) + " 個路口，近三年 " + fmt(t) + " 件事故，其中死亡事故 " + a1 + ' 件。</p><ol class="board">' +
      xs.sort(function (a, b) { return b.acc - a.acc; }).slice(0, 5).filter(function (x) { return x.acc; }).map(function (x) { return '<li><button class="brow" data-pid="' + x.id + '"><span class="nm">' + esc(x.name) + '<span class="sub">' + esc(vName(x.v)) + "</span>" + tagsHTML(x) + '</span><span class="v"><b>' + x.acc + "</b> 件</span></button></li>"; }).join("") + "</ol></div>";
  }
  function setScope(s) { if (C.adding) { C.scope = C.scope.filter(function (x) { return !(x.d === s.d && (x.v === s.v || x.v < 0 || s.v < 0)); }).concat([s]); } else C.scope = [s]; }
  function bindScope() {
    var all = function (q, f) { $("pin").querySelectorAll(q).forEach(function (b) { b.addEventListener("click", function () { f(b); }); }); };
    $("c-d").addEventListener("change", function () { var d = +this.value; if (d < 0) { C.scope = []; } else setScope({ d: d, v: -1 }); C.adding = false; render(); fit(700); });
    $("c-v").addEventListener("change", function () { var v = +this.value, s = C.scope[C.scope.length - 1]; s.v = v; C.scope = C.scope.filter(function (x, i) { return i === C.scope.length - 1 || !(x.d === s.d && x.v === s.v); }); render(); fit(700); });
    all(".scopechips [data-rm]", function (b) { C.scope.splice(+b.dataset.rm, 1); C.adding = false; render(); fit(700); });
    if ($("c-more")) $("c-more").addEventListener("click", function () { C.adding = true; render(); $("c-d").focus(); });
    if ($("c-all")) $("c-all").addEventListener("click", function () { C.scope = []; C.adding = false; render(); fit(700); });
    all("[data-g]", function (b) {
      pickGroup(+b.dataset.g);
      render();
    });
  }
  function bind(list) {
    bindPerf();
    var all = function (q, f) { $("pin").querySelectorAll(q).forEach(function (b) { b.addEventListener("click", function () { f(b); }); }); };
    bindScope();
    $("rules").addEventListener("toggle", function () { if (!this.open) try { window.localStorage.setItem(RKEY, "1"); } catch (e) {} });
    $("q").addEventListener("input", function () { $("qres").innerHTML = search(this.value); all("[data-hit]", function (b) {
      var h = b.dataset.hit;
      if (h[0] === "V") { var v = +h.slice(1); C.scope = [{ d: C.base.villages[v][1], v: v }]; C.adding = false; render(); fit(700); } else if (h[0] === "L") A.select(h, true); else open(h, true);
    }); });
    $("nearp").addEventListener("click", U.openNearby); $("helpinline").addEventListener("click", function () { U.openGuide(0); }); $("achopen").addEventListener("click", U.renderAchievements);
    all(".sec.fixed .brow", function (b) { A.select(b.dataset.id, true); });
    all("[data-sub]", function (b) { C.sub = C.sub === +b.dataset.sub ? -1 : +b.dataset.sub; render(); });
    all("[data-list]", function (b) { C.list = b.dataset.list; render(); });
    all("[data-dist]", function (b) { C.scope = [{ d: +b.dataset.dist, v: -1 }]; render(); fit(700); });
    all("[data-t]", function (b) { C[b.dataset.t] = !C[b.dataset.t]; render(); });
    all("[data-pid]", function (b) { open(b.dataset.pid, true); });
    $("c-copy").addEventListener("click", function () {
      var left = list.filter(function (p) { return p.st < 4; });
      var t = "【" + scopeText() + "】通報摘要（示意資料，截至 9/30）\n共 " + list.length + " 處，" + (list.length - left.length) + " 處已完成、" + left.length + " 處還沒完成。\n最多人反映的：\n" +
        left.sort(function (a, b) { return b.n - a.n; }).slice(0, 5).map(function (p, i) { return (i + 1) + ". " + p.place + "（" + vName(p.v) + "）" + sub(p)[1] + "，" + p.n + " 人，" + statusName(p) + "，" + waitText(p.age); }).join("\n") + "\n等最久的：\n" +
        left.sort(function (a, b) { return b.age - a.age; }).slice(0, 3).map(function (p, i) { return (i + 1) + ". " + p.place + "（" + vName(p.v) + "）" + sub(p)[1] + "，" + waitText(p.age) + "，" + statusName(p); }).join("\n");
      var ok = function () { $("c-copied").textContent = "已複製，可以貼到 LINE"; }, no = function () { $("c-copied").textContent = "這個瀏覽器不能自動複製"; };
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(ok, no); else no();
    });
  }

  /* ---------------- 一個點 ---------------- */
  function steps(p) {
    var names = C.base.status.slice(p.sub ? 1 : 0), st = p.sub ? p.st - 1 : p.st;
    return '<ol class="psteps">' + names.map(function (s, i) { return '<li class="' + (i < st ? "past" : i === st ? "now" : "") + '">' + (p.no && i === st ? "不改善" : s) + "</li>"; }).join("") + "</ol>";
  }
  function clueText(p) {
    var L = caseOf(p), lv = p.sub ? window.Kinds.top(L.levels) : "";
    var z = p.sub ? L.reports.causes[sub(p)[1]] : L.reports.categories;
    return [window.Kinds.top(z || {}), p.spot, lv, p.own && !p.age ? "剛剛反映" : p.age ? p.age + " 天前有人反映" : "今天有人反映"].filter(Boolean).join("・");
  }
  function lookHTML(p) {
    return '<div class="sec" id="c-look-sec"><div class="sec-h"><h3>怎麼認出它</h3><span class="badge mock">示意</span></div><p>' + esc(clueText(p)) + (p.look ? "<br>「" + esc(p.look) + "」" : "") + "</p>" +
      (p.photo ? '<img class="cphoto" src="' + p.photo + '" alt="市民拍的現場照片">' : p.st < 4 ? '<label class="btn small" for="c-photo">📷 還沒有照片，幫忙補一張</label><input type="file" id="c-photo" accept="image/*" capture="environment" class="vh"><p class="note">Demo 的照片只留在你的手機，不會上傳；正式版會自動模糊人臉和車牌。</p>' : "") + "</div>";
  }
  /* 縮小照片，只留在這個瀏覽器 */
  function readPhoto(file, cb) {
    if (!file) return;
    var url = URL.createObjectURL(file), im = new Image();
    im.onload = function () { var k = Math.min(1, 480 / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url); cb(c.toDataURL("image/jpeg", 0.7)); };
    im.onerror = function () { URL.revokeObjectURL(url); cb(null); };
    im.src = url;
  }
  /* 已完成的點：市府說修好了，大家回來檢查 */
  function chk(p) {
    var k = num(p), me = (mine().chk || {})[p.id], bad = k % 12 ? k % 2 : 3 + k % 3, ok = bad > 2 ? k % 3 : 2 + k % 9;
    return { ok: ok + (me === "ok" ? 1 : 0), bad: bad + (me === "bad" ? 1 : 0), me: me };
  }
  function chkHTML(p) {
    var c = chk(p), t = c.ok + c.bad;
    return '<div class="same chk" id="c-chk"><p class="b-label">市府說修好了，真的變好了嗎？<span class="badge mock">示意</span></p><div class="prog"><i class="p4" style="flex:' + c.ok / t + '"></i><i class="pbad" style="flex:' + c.bad / t + '"></i></div><p><b>' + c.ok + "</b> 人說變好了・<b>" + c.bad + "</b> 人說還是有問題</p>" +
      (!c.me && isOld(p) ? '<p class="note">完工超過 3 個月，檢查已經結束。</p>' : c.me ? '<p class="note">✓ 你說「' + (c.me === "ok" ? "變好了" : "還是有問題") + "」。" + (c.me === "ok" ? "謝謝你回來檢查。" : "已傳回市府，請他們再看一次。") + "</p>" : '<div class="findrow"><button type="button" class="btn primary" data-chk="ok">變好了</button><button type="button" class="btn" data-chk="bad">還是有問題</button></div>') + "</div>";
  }
  function goTo(x) { var two = x.id && C.pts.some(function (p) { return p.maybe && (p.id === x.id || p.maybe === x.id); }); S.map.easeTo({ center: [x.lon, x.lat], zoom: Math.max(S.map.getZoom(), two ? 17.6 : 15.5), duration: 700, offset: lift() }); }
  function open(id, fly) {
    var isI = id[0] === "I", x = isI ? C.inters[+id.slice(1)] : byPid(id);
    if (!x) return;
    if (S.view !== "gov" && single() !== (isI ? 0 : sub(x)[0])) { pickGroup(isI ? 0 : sub(x)[0]); }  // 從搜尋或「我的回報」打開別類的點：換到那一類
    if (x.demo) { if (S.view === "gov") { window.GovView.focus(x.demo); if (fly) goTo(x); } else A.select(x.demo, fly); return; }
    if (!isI && S.view === "gov") { caseOf(x); window.GovView.focus(x.id); if (fly) goTo(x); return; }
    var html = '<button class="back" id="back">← 回到' + (S.near ? "我附近" : esc(scopeText())) + "</button>", L = null;
    if (isI) {
      var peers = C.inters.filter(function (y) { return C.base.villages[y.v][1] === C.base.villages[x.v][1]; }), rank = peers.filter(function (y) { return y.acc > x.acc; }).length + 1;
      html += '<p class="eyebrow">' + esc(vName(x.v)) + '</p><h1 class="ptitle">' + esc(x.name) + "</h1><p>" + tagsHTML(x) + '</p><div class="stats"><div class="stat"><b>' + x.acc + '</b><span>近三年事故<br><span class="badge real">真實</span></span></div><div class="stat"><b>' + x.a1 + '</b><span>死亡事故<br><span class="badge real">真實</span></span></div></div>' +
        "<p>" + esc(dName(C.base.villages[x.v][1])) + " " + fmt(peers.length) + " 個路口裡，事故件數排第 <b>" + rank + '</b>。</p><button type="button" class="btn primary" id="c-here">在這裡回報</button>';
    } else {
      L = caseOf(x); sync();
      var g = group(x), kd = window.Kinds.list[x.sub], me = U.myReport(x.id, "concern") || mine().me[x.id] || x.own, checked = U.myCheck(L), lead = window.GovView.leadOf(L);
      html += (L.stage === "已排程" ? '<p class="minenote prog">🚧 目前進度：<b>' + esc(U.progressLabel(L)) + "</b>" + (L.plan ? "<br>要改什麼：" + esc(L.plan) : "") + (L.effect ? "<br>預計效果：" + esc(L.effect) : "") + "</p>" : "") +
        (L.deferred && L.route === "next" ? '<p class="minenote warn">⏳ 承辦已排到<b>下個月</b>處理：' + esc(L.deferred.reason) + "。</p>" : "") +
        (L.decision ? '<p class="minenote">市府回覆（' + esc(L.decision.date) + "）：<b>" + esc(L.decision.title) + "</b><br>" + esc(L.decision.text) + "</p>" : "") +
        thanksHTML(x, L) + '<div class="sumcard ptcard"><p class="eyebrow">' + g.icon + " " + g.name + "・" + esc(vName(x.v)) + '</p><h1 class="ptitle">' + esc(x.place) + '</h1><p class="big">' + esc(sub(x)[1]) + "・<b>" + x.n + '</b> 人反映 <span class="badge mock">示意</span></p>' + (x.sub ? '<p class="note">1999 案件 <b>' + L.n99 + "</b> 件・地圖上 <b>" + x.n + "</b> 人。有人可能兩邊都報，所以分開算。</p>" : "") + tagsHTML(x) +
        (L.doneAt ? '<p class="sumcmp">🔧 剛完工：' + esc(L.doneMonth.text) + "。" + (checked ? "謝謝你回來檢查，結果已傳回市府。" : "真的變好了嗎？<b>請你投一票</b>。") + "</p>" : "") + "</div>" +
        (urgent(L) && x.st < 4 ? '<p class="minenote warn">⚠️ 這個今天就可能讓人受傷，還沒處理的話請直接打 <a href="tel:1999"><b>1999</b></a>。</p>' : "") +
        (x.st < 4 && prevFix(x).length ? '<p class="minenote" id="c-again">🔁 又壞了：' + prevText(prevFix(x)) + "。</p>" : "") +
        (x.maybe && byPid(x.maybe) && x.st < 4 ? '<p class="minenote" id="c-maybe">市府正在確認：這個和 <button type="button" class="linkbtn" data-o="' + x.maybe + '">' + Math.max(1, Math.round(dist(x, byPid(x.maybe)))) + ' 公尺外的那個</button>是不是同一個。</p>' : "") +
        (x.st < 4 && linksOf(L).filter(function (p) { return p.maybe === x.id; }).length ? '<p class="note" id="c-also">另有 ' + linksOf(L).filter(function (p) { return p.maybe === x.id; }).reduce(function (t, p) { return t + p.n; }, 0) + " 人反映的，可能是同一個，市府正在確認。</p>" : "") +
        (x.other || mineOther(x) ? '<p class="gnote">你選「其他」，寫的是（只給市府看）：' + esc(x.other || mineOther(x)) + "</p>" : "") +
        (x.text ? '<p class="gnote">你跟市府說的（不公開）：' + esc(x.text) + "</p>" : "") +
        '<div class="actions" id="c-act">' + (L.doneAt ? (checked ? "" : '<button type="button" class="btn primary" id="better">這裡變好了</button><button type="button" class="btn" id="c-still">還是有問題</button>')
          : x.st === 4 ? '<p class="note">' + (x.no ? "市府評估後不改善，理由在上面。" : "又壞了？再按一次「回報」，會註明這裡修過。") + "</p>" + (x.no ? "" : chkHTML(x))
          : me ? '<p class="gnote">✓ 你已經反映過這裡，一個人只算一次。</p>' : '<button type="button" class="btn primary" id="c-me">我也遇到（目前 ' + x.n + " 人）</button>") + "</div>" +
        '<div class="sec"><div class="sec-h"><h3>處理到哪裡了</h3><span class="badge mock">示意</span></div>' + steps(x) + '<p class="note">第一次有人反映：' + (x.own ? "剛剛" : dateOf(x.age)) + (x.st === 4 && x.took && !L.doneAt ? "。花了 " + x.took + " 天完成" : "") + "。" + (x.st === 4 && !x.no ? "<br>修了什麼：<b>" + esc(fixText(x, L)) + "</b>（" + esc(lead === "管線單位" ? lead : unitName(lead, L)) + "，" + dateOf(doneDays(x)) + " 完成）" : x.own && !x.sub ? "原因還不清楚，由交通局先看。" : (L.dispatched ? "負責：" : "可能負責：") + esc(unitName(lead, L)) + "。") + (x.sub && x.st < 4 ? "<br><b>已轉給 1999</b>（示意，正式版要市府開放系統串接）。" : "") + "</p></div>" +
        (x.sub && !x.no ? lookHTML(x) : "") +
        (L.reports.concern ? '<div class="sec viz"><div class="sec-h"><h3>大家看到的是什麼</h3><span class="badge mock">示意</span></div>' +
          (x.sub ? window.Kinds.bars(L.reports.causes[sub(x)[1]]) + window.Kinds.viz(x.sub, L)
            : '<div class="crowd" aria-hidden="true">' + U.crowdHTML(L.reports.users, 40) + '</div><p class="note">' + Object.keys(L.reports.users).map(function (u) { return u + " " + L.reports.users[u] + " 人"; }).join("、") + "</p>" + window.Kinds.bars(L.reports.categories) + window.Kinds.viz(0, L)) + "</div>" : "") +
        '<p class="note">' + sub(x)[2] + " 公尺內的「" + esc(sub(x)[1]) + "」算同一處。</p>" + nearbyHTML(x);
    }
    $("pin").innerHTML = html; $("panel").scrollTop = 0; $("panel").classList.toggle("expanded", !fly);  // 從地圖或清單點開：手機留一半給地圖
    C.sel = id; S.sel = isI ? null : id; draw();
    $("back").addEventListener("click", function () { S.sel = C.sel = null; if (S.near) U.renderNearby(); else render(); });
    $("pin").querySelectorAll("#c-sim [data-pid]").forEach(function (b) { b.addEventListener("click", function () { open(b.dataset.pid, true); }); });
    if ($("c-here")) $("c-here").addEventListener("click", function () { C.rep = { sub: 0, at: { lon: x.lon, lat: x.lat } }; where(); });
    if ($("c-me")) $("c-me").addEventListener("click", function () { ask(x); });
    if ($("better")) $("better").addEventListener("click", function () { vote(x); });
    if ($("c-still")) $("c-still").addEventListener("click", function () { ask(x); });
    if ($("c-maybe")) $("c-maybe").querySelector("button").addEventListener("click", function () { open(this.dataset.o, true); });
    if ($("c-photo")) $("c-photo").addEventListener("change", function () { readPhoto(this.files[0], function (d) { if (!d) return; x.photo = d; var m = mine(); (m.photo = m.photo || {})[x.id] = d; save(m); open(x.id, false); }); });
    $("pin").querySelectorAll("[data-chk]").forEach(function (b) { b.addEventListener("click", function () {
      var m = mine(); (m.chk = m.chk || {})[x.id] = b.dataset.chk; save(m);
      var h = U.myHistory(); h.push({ loc: x.id, mode: "check", result: b.dataset.chk, date: new Date().toISOString() }); U.saveHistory(h); open(x.id, false);
    }); });
    if (fly) goTo(x);
  }
  function remember(p, L, mode, a, t) {
    var h = U.myHistory(); h.push({ loc: p.id, mode: mode, cat: sub(p)[1], sev: a, praise: a, date: new Date().toISOString(), rank: mode === "praise" ? L.reports.praise : L.reports.concern, text: t }); U.saveHistory(h);
  }
  function mineOther(p) { return (mine().ot || {})[p.id] || ""; }
  function join(p, a, who, here, other) {
    var L = caseOf(p), r = L.reports, c = p.sub ? sub(p)[1] : a[0], m = mine();
    if (other) { L.others.push(other); (m.ot = m.ot || {})[p.id] = other; save(m); }
    r.concern += 1; r.categories[c] = (r.categories[c] || 0) + 1;
    if (p.sub) { r.causes[c] = r.causes[c] || {}; r.causes[c][a[0]] = (r.causes[c][a[0]] || 0) + 1; } else { r.severity[a[1]] = (r.severity[a[1]] || 0) + 1; if (who) r.users[who] = (r.users[who] || 0) + 1; }
    if (p.sub) { L.levels[a[1]] = (L.levels[a[1]] || 0) + 1; r.hours = hoursOf(window.Kinds.list[p.sub], L.levels, r.concern); }
    if (!p.own && !m.me[p.id]) { m.me[p.id] = 1; save(m); }
    if (here) L.here += 1;
    if (isDanger(p.sub, a)) L.danger = 1;
    p.n = r.concern; remember(p, L, "concern", a.join("・")); U.refresh(L);
  }
  function vote(p) {
    $("c-act").innerHTML = '<div id="c-ask" class="same"><p class="b-label">哪裡變好了？</p><div class="opts">' + ["已經修好了", "好一點了", "其他"].map(function (t) { return '<button type="button" class="opt" data-v="' + t + '">' + t + "</button>"; }).join("") + "</div></div>";
    $("c-ask").querySelectorAll("[data-v]").forEach(function (b) { b.addEventListener("click", function () { var L = caseOf(p); L.reports.praise += 1; remember(p, L, "praise", b.dataset.v); U.refresh(L); open(p.id, false); }); });
  }
  /* 每一類問不一樣的兩題，都用點的。只有交通才問「你當時是？」 */
  function isDanger(sb, a) { return window.Kinds.list[sb].danger.some(function (d) { return a.indexOf(d) >= 0; }); }
  var NOW = '<p class="minenote warn now" id="c-now" role="alert" hidden>⚠️ 這很危險，請直接打 1999，比較快。<br><a class="btn primary" href="tel:1999">現在打 1999</a><br><small>打完再回來送出，讓經過的人也看得到。</small></p>';
  var HERE = '<div class="findrow"><button type="button" class="btn small" id="c-hereb">📍 我現在就在現場（選填）</button><span class="note" id="c-herem" role="status"></span></div>';
  /* 在現場：只比對距離，不留下位置；沒有標記不會被當成亂報 */
  function bindHere(q, rep) {
    var say = function (t) { if ($("c-herem")) $("c-herem").textContent = t; };
    var test = function (g) { var ok = dist(g, q) <= 100; rep.here = ok; say(ok ? "✓ 已標上「在現場」，不會留下你的位置" : "你離這裡超過 100 公尺，不影響送出"); if (ok && $("c-hereb")) $("c-hereb").disabled = true; };
    if (rep.gps) test(rep.gps);
    $("c-hereb").addEventListener("click", function () {
      if (!navigator.geolocation) { say("不能定位，不影響送出"); return; }
      say("定位中…");
      navigator.geolocation.getCurrentPosition(function (g) { test({ lon: g.coords.longitude, lat: g.coords.latitude }); }, function () { say("沒有取得定位，不影響送出"); }, { enableHighAccuracy: true, timeout: 8000 });
    });
  }
  function askHTML(sb, fresh) {
    var K9 = window.Kinds.OTHER, k = window.Kinds.list[sb], q = function (n, t, os) { return '<fieldset class="askq" data-q="' + n + '"><legend>' + t + '</legend><div class="opts">' + os.map(function (o) { return '<button type="button" class="opt" data-o="' + o + '" aria-pressed="false">' + (n === "0" && o === K9 ? "其他，自己寫" : o) + "</button>"; }).join("") + "</div>" + (n === "0" ? '<div class="otherbox" hidden><label for="c-other">簡單寫一下是什麼（只給市府看，由市府決定派給誰）</label><input type="text" id="c-other" maxlength="40" autocomplete="off" placeholder="例：有電線垂下來"><p class="note" id="c-otherr" role="alert" hidden>看起來有車牌或電話號碼，請刪掉。</p></div>' : "") + "</fieldset>"; };
    return (sb ? "" : q("w", "你當時是？", ["行人", "機車", "汽車", "自行車", "公車乘客"])) + q("0", k.q1, sb ? (k.now || []).concat(k.see).map(function (x) { return x[0]; }).concat(K9) : Object.keys(S.meta.cause_owner).slice(0, 9).concat(K9)) + q("1", k.q2, k.lv) + (fresh ? q("2", "在哪個位置？", k.spot.concat(k.spot2 || [])) : "");
  }
  var PLATE = /[A-Z]{2,3}-?\d{3,4}|\d{3,4}-?[A-Z]{2,3}|09\d{2}-?\d{3}-?\d{3}/i;
  function bindAsk(root, done) {
    var a = {}, need = root.querySelectorAll(".askq").length, box = root.querySelector(".otherbox"), inp = $("c-other");
    /* 選「其他」要寫幾個字才能送出 */
    var tell = function () {
      var on = a["0"] === window.Kinds.OTHER, t = on ? inp.value.trim() : "", bad = PLATE.test(t);
      box.hidden = !on; $("c-otherr").hidden = !bad; a.other = t;
      done(a, root.querySelectorAll('.askq .opt[aria-pressed="true"]').length === need && (!on || (t.length >= 2 && !bad)));
    };
    inp.addEventListener("input", tell);
    root.querySelectorAll(".askq").forEach(function (f) { f.querySelectorAll(".opt").forEach(function (b) { b.addEventListener("click", function () {
      a[f.dataset.q] = b.dataset.o; f.querySelectorAll(".opt").forEach(function (x) { x.setAttribute("aria-pressed", x === b); }); tell(); if (b.dataset.o === window.Kinds.OTHER) inp.focus();
    }); }); });
  }
  function ask(p, gps) {
    var L = caseOf(p);
    panel('<button class="back" id="c-cancel">← 取消</button><p class="eyebrow">' + (L.doneAt ? "還是有問題" : "我也遇到") + '<span class="badge mock">示意，不會送出</span></p><h1 class="ptitle">' + esc(p.place) + "</h1><p>" + esc(sub(p)[1]) + '</p><div id="c-ask">' + askHTML(p.sub) + NOW + HERE + '<button type="button" class="btn primary" id="c-send" disabled>送出</button></div>', function () { open(p.id, false); });
    var a = {}, w = { gps: gps }; bindHere(p, w);
    bindAsk($("c-ask"), function (x, ok) { a = x; $("c-send").disabled = !ok; $("c-now").hidden = !isDanger(p.sub, [x["0"], x["1"]]); });
    $("c-send").addEventListener("click", function () { join(p, [a["0"], a["1"]], a.w, w.here, a.other); C.thanks = p.id; C.who = a.w; open(p.id, false); });
  }

  /* ---------------- 回報：先選問題，再放點，再問是不是同一處 ---------------- */
  function report() {
    return load().then(function () { if (!C.on) return; endReport(); S.sel = C.sel = null; S.near = null; C.rep = { sub: -1, at: null }; step(); });
  }
  /* 手機：放好大頭針後，把按鈕捲到看得見的地方 */
  function reveal() { if (window.innerWidth > 820 || !$("c-found")) return; var a = $("c-found").getBoundingClientRect(), b = $("panel").getBoundingClientRect(); $("panel").scrollTop += a.top - b.top - 24; }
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
  /* 兩圈：r 以內算同一處，直接合併；r 到 FAR 可能是定位偏掉，列出來但先分開記，市府確認才合併 */
  var FAR = 50, MAX_HIT = 5;
  function samePlace(q, sb) {
    var r = C.base.subs[sb][2], R = Math.max(r, FAR);
    return C.pts.filter(function (p) { return p.sub === sb && p.st < 4; }).map(function (p) { var d = dist(p, q); return { p: p, d: d, far: d > r }; }).filter(function (x) { return x.d <= R; }).sort(function (a, b) { return a.d - b.d; }).slice(0, MAX_HIT);
  }
  function head(n, t) { return '<button class="back" id="c-cancel">← 取消回報</button><p class="eyebrow">回報・第 ' + n + ' 步（共 3 步）<span class="badge mock">示意，不會送出</span></p><h1 class="ptitle">' + t + "</h1>"; }
  function panel(html, back) { $("pin").innerHTML = html; $("panel").scrollTop = 0; $("panel").classList.add("expanded"); $("c-cancel").addEventListener("click", back || function () { endReport(); render(); }); }
  var MAX_NEW = 5;
  function step() {
    var t0 = new Date().toDateString(), today = mine().add.filter(function (p) { return new Date(+p.id.slice(1)).toDateString() === t0; }).length;
    if (!S.practice && today >= MAX_NEW) { panel(head(1, "今天新增的點已滿") + '<p id="c-full">每人每天最多新增 ' + MAX_NEW + " 個點，避免有人亂放。</p><p>別人放的點還是可以按「我也遇到」。很急的事請打 <a href=\"tel:1999\"><b>1999</b></a>。</p>"); return; }
    panel(head(1, "你遇到什麼問題？") + '<p class="note">有立即危險請打 <b>1999</b>；有人受傷請打 <b>110／119</b>。</p>' + eachGroup(function (g, i) {
      return '<div class="sec"><div class="sec-h"><h3>' + g.icon + " " + g.name + '</h3><span class="src">' + g.hint + '</span></div><div class="opts">' + C.base.subs.map(function (s, k) { return s[0] === i ? '<button type="button" class="opt" data-s="' + k + '">' + s[1] + "</button>" : ""; }).join("") + "</div></div>";
    }).join(""));
    $("pin").querySelectorAll("[data-s]").forEach(function (b) { b.addEventListener("click", function () { C.rep.sub = +b.dataset.s; where(); }); });
  }
  function where() {
    $("map").classList.add("picking"); C.rep.step = 2;
    panel(head(2, "在哪裡？") + "<p><b>點一下地圖</b>放大頭針，放錯可以拖曳。不用剛好在路口。</p>" + '<div class="findrow"><button type="button" class="btn" id="c-gps">📍 用我現在的位置</button></div><p class="note" id="c-gpsmsg" role="status"></p><div id="c-found"></div>');
    $("panel").classList.remove("expanded");
    $("c-gps").addEventListener("click", function () {
      var msg = function (t) { if ($("c-gpsmsg")) $("c-gpsmsg").textContent = t; };
      if (!navigator.geolocation) { msg("這個瀏覽器不能定位，請直接點地圖。"); return; }
      msg("定位中…");
      navigator.geolocation.getCurrentPosition(function (g) {
        if (!C.rep) return;
        var q = { lng: g.coords.longitude, lat: g.coords.latitude };
        if (locate({ lon: q.lng, lat: q.lat }) < 0) { msg("你目前不在桃園，請直接點地圖。"); return; }
        C.rep.gps = { lon: q.lng, lat: q.lat }; msg(""); S.map.easeTo({ center: q, zoom: 16.5, duration: 0, offset: lift() }); setPin(q);
      }, function () { msg("沒有取得定位，請直接點地圖。"); }, { enableHighAccuracy: true, timeout: 8000 });
    });
    if (C.rep.at) setPin({ lng: C.rep.at.lon, lat: C.rep.at.lat });
  }
  function found() {
    var q = C.rep.at, box = $("c-found"); if (!box) { where(); return; }
    q.v = locate(q);
    if (q.v < 0) { box.innerHTML = '<p class="minenote warn">這個位置不在桃園市內，請再點一次。</p>'; return; }
    if (S.map.getZoom() < 14.5) S.map.easeTo({ center: [q.lon, q.lat], zoom: 16, duration: 600, offset: lift() });
    if (C.rep.sub === 0) {   // 交通：靠近路口就用路口名稱
      var it = C.inters.map(function (x) { return { x: x, d: dist(x, q) }; }).filter(function (o) { return o.d <= 35; }).sort(function (a, b) { return a.d - b.d; })[0];
      q.name = it ? it.x.name : ""; q.demo = it && it.x.demo;
    } else { q.name = ""; q.demo = null; }
    q.name = q.name || placeName({ place: roadName(q) || C.base.villages[q.v][0], lon: q.lon, lat: q.lat }, C.roads);
    if (q.demo) {   // 示範路口：交給回報小幫手，問得比較完整
      box.innerHTML = '<div class="same"><p><b>' + esc(q.name) + '</b><br>已經有 <b>' + S.byId[q.demo].reports.concern + '</b> 人回報這個路口。</p><button type="button" class="btn primary" id="c-chat">就是這裡，下一步</button></div>';
      $("c-chat").addEventListener("click", function () { var d = q.demo; endReport(); A.select(d, false); A.report.open({ loc: d, mode: "concern" }); });
      reveal(); return;
    }
    var hits = samePlace(q, C.rep.sub), s = C.base.subs[C.rep.sub]; C.rep.maybe = null;
    var again = prevFix({ sub: C.rep.sub, lon: q.lon, lat: q.lat, age: 0 });
    if (hits.length) {
      var row = function (h, i) {
        return '<div class="cand">' + (h.p.photo ? '<img src="' + h.p.photo + '" alt="現場照片">' : "") + "<div><b>" + Math.max(1, Math.round(h.d)) + " 公尺外・" + h.p.n + " 人反映</b><small>" + esc(clueText(h.p)) + (h.p.look ? "<br>「" + esc(h.p.look) + "」" : "") + "<br>" + C.base.status[h.p.st] + '</small></div><button type="button" class="btn small' + (h.far ? "" : " primary") + '" ' + (i ? "" : 'id="c-same" ') + (h.far ? "data-far" : "data-hit") + '="' + h.p.id + '">' + (h.far ? "可能是這個" : "就是這個") + "</button></div>";
      }, near1 = hits.filter(function (h) { return !h.far; }), far1 = hits.filter(function (h) { return h.far; });
      box.innerHTML = '<div class="same"><p class="b-label">' + (near1.length ? "附近已經有人反映「" + s[1] + "」，是同一個嗎？" : s[2] + " 公尺內還沒有人反映「" + s[1] + "」，但稍遠的地方有。") + "</p>" + near1.map(row).join("") +
        (far1.length ? '<p class="b-label" id="c-farh">稍遠一點，也看一下</p><p class="note">定位可能會偏。選這裡的會<b>先分開記</b>，市府確認是同一個才合併。</p>' + far1.map(function (h, i) { return row(h, near1.length + i); }).join("") : "") +
        '<div class="findrow"><button type="button" class="btn" id="c-new">都不是，是另一個</button><button type="button" class="btn" id="c-unsure">不確定</button></div><p class="note">選「不確定」會先分開記，由市府到現場確認。</p></div>';
      box.querySelectorAll("[data-hit]").forEach(function (b) { b.addEventListener("click", function () {
        var p = byPid(b.dataset.hit), gps = C.rep.gps; endReport(); if (!inScope(p.v)) C.scope = [];
        if (U.myReport(p.id, "concern") || p.own || mine().me[p.id]) open(p.id, true); else { goTo(p); ask(p, gps); }
      }); });
      box.querySelectorAll("[data-far]").forEach(function (b) { b.addEventListener("click", function () {
        var p = byPid(b.dataset.far);
        if (U.myReport(p.id, "concern") || p.own || mine().me[p.id]) { endReport(); if (!inScope(p.v)) C.scope = []; open(p.id, true); } else { C.rep.maybe = p.id; detail(); }
      }); });
      $("c-unsure").addEventListener("click", function () { C.rep.maybe = hits[0].p.id; detail(); });
    } else {
      box.innerHTML = '<div class="same"><p><b>' + esc(q.name) + "</b>（" + esc(vName(q.v)) + "）<br>" + s[2] + ' 公尺內還沒有人反映「' + s[1] + '」。' + (again.length ? "<br>🔁 " + prevText(again) + "，這次會開新的一件並註明。" : "") + '</p><button type="button" class="btn primary" id="c-new">位置對了，下一步</button></div>';
    }
    $("c-new").addEventListener("click", detail); reveal();
  }
  function detail() {
    $("map").classList.remove("picking");
    var q = C.rep.at, s = C.base.subs[C.rep.sub];
    C.rep.step = 3;
    panel(head(3, "最後幾題") + "<p><b>" + s[1] + "</b>・" + esc(q.name) + "（" + esc(vName(q.v)) + '）</p><div id="c-ask">' + askHTML(C.rep.sub, true) + NOW +
      '<label class="b-label" for="c-lookt">它長什麼樣子？（選填，<b>會公開</b>，讓下一個人認得出來）</label><textarea id="c-lookt" maxlength="60" rows="2" placeholder="例：在水溝蓋旁邊，圓圓一個洞"></textarea>' +
      '<div class="findrow"><label class="btn small" for="c-photo">📷 加一張照片（選填）</label><input type="file" id="c-photo" accept="image/*" capture="environment" class="vh"><span class="note" id="c-photom" role="status"></span></div>' +
      '<label class="b-label" for="c-text">想另外跟市府說的（選填，<b>不公開</b>）</label><textarea id="c-text" maxlength="200" rows="2"></textarea><p class="note">兩格都不要寫姓名、店名或車牌。照片只留在你的手機，不會上傳；正式版會自動模糊人臉和車牌。</p>' + HERE +
      '<p class="minenote warn" id="c-err" hidden>看起來有車牌或電話號碼，請刪掉後再送出。</p>' + '<div class="findrow"><button type="button" class="btn primary" id="c-send" disabled>送出</button><button type="button" class="btn" id="c-prev">改位置</button></div></div>');
    var a = {}, photo = null, rep = C.rep, sb = C.rep.sub; bindHere(q, rep);
    bindAsk($("c-ask"), function (x, ok) { a = x; $("c-send").disabled = !ok; $("c-now").hidden = !isDanger(sb, [x["0"], x["1"]]); });
    $("c-photo").addEventListener("change", function () { readPhoto(this.files[0], function (d) { photo = d; $("c-photom").textContent = d ? "✓ 已加上照片" : "這個檔案打不開，換一張試試"; }); });
    $("c-prev").addEventListener("click", where);
    $("c-send").addEventListener("click", function () {
      var t = $("c-text").value.trim(), lk = $("c-lookt").value.trim();
      if (PLATE.test(t + " " + lk)) { $("c-err").hidden = false; return; }
      var near = function (k) { var b = -1, bd = C.base.near_m; C.base.places.forEach(function (p, i) { if (p[1] !== k) return; var d = dist({ lon: p[2], lat: p[3] }, q); if (d <= bd) { bd = d; b = i; } }); return b; };
      var m = mine(), p = { id: "M" + Date.now(), sub: C.rep.sub, lon: q.lon, lat: q.lat, v: q.v, place: q.name, n: 1, age: 0, st: C.rep.sub ? 1 : 0, took: 0, s: near("s"), h: near("h"), own: true, text: t, other: a.other || "", look: lk, spot: a["2"], photo: photo, here: rep.here ? 1 : 0, maybe: rep.maybe, ans: [a["0"], a["1"]] };
      m.add.push(p); save(m); p = JSON.parse(JSON.stringify(p)); C.pts.push(p);
      var L = caseOf(p); if (isDanger(p.sub, p.ans)) L.danger = 1; if (a.w) { L.reports.users = {}; L.reports.users[a.w] = 1; } remember(p, L, "concern", p.ans.join("・"));
      pickGroup(sub(p)[0]);
      endReport(); if (!inScope(p.v)) C.scope = [];
      C.thanks = p.id; C.who = a.w; open(p.id, true);
    });
  }

  /* ---------------- 我附近（全桃園） ---------------- */
  /* 示範路口以外，附近還沒完成的交通點 */
  function nearOthers(n) {
    var ds = C.pts.filter(function (p) { return p.sub === 0 && !p.demo && p.st < 4; }).map(function (p) { return { p: p, d: dist(p, n.c) }; }).filter(function (x) { return x.d <= n.r; }).sort(function (a, b) { return a.d - b.d; });
    return ds.length ? '<div class="sec" id="n-others"><div class="sec-h"><h3>附近其他地方（' + ds.length + '）</h3><span class="badge mock">示意</span></div><ol class="board">' + ds.slice(0, 20).map(function (x) { return rowHTML(x.p).replace('<span class="sub">', '<span class="sub">' + distText(x.d) + "・"); }).join("") + "</ol></div>" : "";
  }
  function renderNear(n) {
    var ds = C.pts.map(function (p) { return { p: p, d: dist(p, n.c) }; }).filter(function (x) { return x.d <= n.r && C.groups[sub(x.p)[0]] && x.p.st < 4; }).sort(function (a, b) { return a.d - b.d; });
    var acc = C.inters.filter(function (x) { return dist(x, n.c) <= n.r; }).reduce(function (a, x) { return a + x.acc; }, 0);
    $("pin").innerHTML = '<button class="back" id="back">← 回到' + esc(scopeText()) + '</button><p class="eyebrow">我附近</p><h1 class="ptitle">' + (n.status === "locating" ? "定位中…" : esc(n.c.name) + "附近") + "</h1>" + (n.msg ? '<p class="minenote warn">' + esc(n.msg) + "</p>" : "") +
      '<div class="seg nearseg" role="group" aria-label="範圍">' + [500, 1000, 2000].map(function (r) { return '<button type="button" data-r="' + r + '" aria-pressed="' + (r === n.r) + '">' + (r >= 1000 ? r / 1000 + " 公里" : r + " 公尺") + "</button>"; }).join("") + "</div>" +
      '<div class="stats">' + eachGroup(function (g, i) { return C.groups[i] ? '<div class="stat"><b>' + ds.filter(function (x) { return sub(x.p)[0] === i; }).length + "</b><span>" + g.icon + " " + g.name + '<br><span class="badge mock">示意</span></span></div>' : ""; }).join("") + '<div class="stat"><b>' + fmt(acc) + '</b><span>近三年路口事故<br><span class="badge real">真實</span></span></div></div>' +
      '<div class="sec"><div class="sec-h"><h3>離你最近、還沒完成</h3></div><ol class="board">' + (ds.slice(0, 15).map(function (x) { return rowHTML(x.p).replace('<span class="sub">', '<span class="sub">' + Math.round(x.d / 10) * 10 + " 公尺・"); }).join("") || '<li class="note">這個範圍內沒有還沒完成的通報。</li>') + '</ol></div><p class="note">定位不會記錄或上傳。</p>';
    $("back").addEventListener("click", function () { U.renderOverview(); fit(600); });
    $("pin").querySelectorAll("[data-r]").forEach(function (b) { b.addEventListener("click", function () { n.r = +b.dataset.r; U.renderNearby(); U.drawNearby(); }); });
    $("pin").querySelectorAll("[data-pid]").forEach(function (b) { b.addEventListener("click", function () { open(b.dataset.pid, true); }); });
    $("panel").scrollTop = 0; draw();
  }

  /* ---------------- 練習模式：存下、還原 ---------------- */
  function snapshot() {
    var L = {}; C.pts.forEach(function (p) { if (p.L) L[p.id] = JSON.stringify(p.L); });
    return { set: JSON.stringify({ scope: C.scope, groups: C.groups, sub: C.sub, acc: C.acc, open: C.open, past: C.past, period: C.period, list: C.list, alias: C.alias }), n: C.pts.map(function (p) { return [p, p.n, p.st, p.no, p.maybe, p.onsite, p.photo]; }), L: L };
  }
  function restore(o) {
    endReport(); C.adding = false; C.sel = null; C.thanks = null;
    var set = JSON.parse(o.set); Object.keys(set).forEach(function (k) { C[k] = set[k]; });
    Object.keys(C.alias).forEach(function (k) { if (!JSON.parse(o.set).alias[k]) delete S.byId[k]; });
    C.pts.forEach(function (p) { if (p.L) delete S.byId[p.id]; p.L = null; });
    C.pts = o.n.map(function (x) { var p = x[0]; p.n = x[1]; p.st = x[2]; p.no = x[3]; p.maybe = x[4]; p.onsite = x[5]; p.photo = x[6]; p.L = null; if (o.L[p.id]) p.L = S.byId[p.id] = JSON.parse(o.L[p.id]); return p; });
  }

  /* ---------------- 開始 ---------------- */
  function start() {
    return load().then(function () {
      var m = S.map; addLayers();
      document.body.classList.add("city");
      ROADS.forEach(function (l) { vis(l, false); });
      m.on("moveend", moved); m.on("click", clicked);
      new MutationObserver(recolor).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      var q = window.matchMedia("(prefers-color-scheme: dark)"); if (q.addEventListener) q.addEventListener("change", recolor);
      C.on = true; C.nz = false; render(); fit(0); moved(); m.once("idle", roadLabels);
      document.body.dataset.cityReady = "1";
    }).catch(function (e) { $("pin").innerHTML = '<p class="note">全桃園資料載入失敗：' + esc(e.message) + "。請重新整理再試一次。</p>"; });
  }
  function boot() { A = window.DemoApp; S = A.state; U = A.util; esc = U.esc; }
  window.CityView = { eachGroup: eachGroup, start: start, report: report, state: C, open: open, render: render, draw: draw, samePlace: samePlace, setPin: setPin, fit: fit, lift: lift, linksOf: linksOf, merge: merge, roleOf: function (u) { return ROLE[u]; }, unitName: unitName, waitText: waitText, nearOthers: nearOthers, prevFix: prevFix, prevText: prevText, perfHTML: perfHTML, bindPerf: bindPerf, doneIds: doneIds, periodName: periodName, isOld: isOld, keep: KEEP, split: split2, urgent: urgent, whereOf: whereOf, chk: chk, clueText: clueText, dist: dist, maxNew: MAX_NEW, pool: pool, caseOf: caseOf, summary: summary, scopeHTML: scopeHTML, groupsHTML: groupsHTML, bindScope: bindScope,
    pickGroup: pickGroup, single: single, traffic: traffic, demoArea: demoArea, scopeText: scopeText, renderNear: renderNear, snapshot: snapshot, restore: restore, endReport: endReport, locate: locate, inScope: inScope, tagsHTML: tagsHTML, byPid: byPid };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
