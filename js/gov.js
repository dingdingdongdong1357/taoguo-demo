/* 市府端（承辦人員）— mock city view: this month's cases, AI summaries, and the three actions. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var A, S, U;
  var GROUPS = [
    { route: "district", name: "各區排行", note: function () { return "每個行政區前 " + S.meta.district_quota + " 名，每區名額一樣"; } },
    { route: "fast", name: "急件", note: function () { return "人數還少，但有急迫訊號"; } },
    { route: "direct", urg: true, name: "急的，馬上處理", note: function () { return "放著不管，今天可能有人受傷"; } },
    { route: "direct", urg: false, name: "收到就派", note: function () { return "時限短、人數多的在前面"; } }
  ];
  /* 分工：交通每月挑選、常要會勘；其他兩類隨到隨派。案件多，先列前面幾件，其他用「再看」展開 */
  var CV, unit = null, limit = 5, force = {};
  var ACTIVE = ["district", "fast", "direct"];
  function cat() { return Math.max(0, CV.single()); }
  function pool() { return CV.pool(cat()); }
  function kindOf(L) { return L.pt && L.sub ? window.Kinds.list[L.sub] : null; }
  var replied = [], adjusted = [];
  /* 案件去哪了：每個路口只會在一格，做完動作自動打開那一格 */
  var track = null, toastTimer = null;
  var BUCKETS = [["wait", "待派案"], ["doing", "處理中"], ["sched", "已排程"], ["next", "下個月"], ["done", "已完工"], ["no", "不改善"], ["other", "未送審"]];
  function bucketOf(L) {
    if (L.improved || L.stage === "已改善") return "done";
    if (L.stage === "評估後不改善") return "no";
    if (L.route === "next") return "next";
    if (ACTIVE.indexOf(L.route) >= 0) return L.stage === "已排程" ? "sched" : L.dispatched || L.stage === "改善中" ? "doing" : "wait";
    return "other";
  }
  function un(o, L) { return CV.unitName(o, L); }
  function bucketName(k) { return BUCKETS.filter(function (b) { return b[0] === k; })[0][1]; }
  function checkOf(L) { return L.pt && L.sub && !L.doneBase && bucketOf(L) === "done" ? CV.chk({ id: L.id }) : null; }
  function whereText(L, k) {
    if (k === "wait") return L.returned ? L.returned.from + " 退回，等改派" : "等派案窗口確認";
    if (k === "doing") return "主責 " + un(leadOf(L), L) + "・" + L.stage + (L.dispatched ? "・" + L.case_no : "・還沒派案");
    if (k === "sched") return (L.schedule ? "預計 " + L.schedule.replace("-", " 年 ").replace(/ 0(\d)$/, " $1") + " 月完工・" : "") + "主責 " + un(leadOf(L), L) + (L.dispatched ? "" : "・還沒派案");
    if (k === "next") return L.deferred ? "承辦延後：" + L.deferred.reason : "本區名額已滿，下個月優先";
    if (k === "done") {
      if (!L.doneBase) { var ck = checkOf(L); return ck ? "先前已完成・市民檢查：變好了 " + ck.ok + "、還有問題 " + ck.bad : L.pt ? "先前已完成" : "先前已改善・" + L.reports.praise + " 人說變好了"; }
      var bad = L.reports.concern - L.doneBase.c;
      return L.doneMonth.date + " 完工・市民檢查：變好了 " + (L.reports.praise - L.doneBase.p) + "、還是有問題 " + bad + (bad ? "，建議再次現勘" : "");
    }
    if (k === "no") return "已回覆市民理由";
    return L.reports.concern + " 人回報，可主動列入";
  }
  function trackSec() {
    var by = {}, ok = CV.doneIds();  // 已完工只算選定的期間，沒完成的一直在
    pool().forEach(function (L) { if (unit && leadOf(L) !== unit) return; var k = bucketOf(L); if (k === "done" && !L.doneBase && !ok[L.id]) return; (by[k] = by[k] || []).push(L); });
    var all = (by[track] || []).slice().sort(function (a, b) { return (b.touched || 0) - (a.touched || 0) || !!b.doneBase - !!a.doneBase || b.reports.concern - a.reports.concern; }), list = all.slice(0, 12);
    var none = cat() ? ["next", "other"] : [];
    return '<div class="sec" id="track"><div class="sec-h"><h3>每件案件現在在哪</h3><span class="src">點格子看清單</span></div><div class="trk" role="group" aria-label="案件狀態">' +
      BUCKETS.filter(function (b) { return none.indexOf(b[0]) < 0 || (by[b[0]] || []).length; }).map(function (b) { return '<button type="button" data-track="' + b[0] + '" aria-pressed="' + (track === b[0]) + '"><b>' + (by[b[0]] || []).length + "</b>" + b[1] + (b[0] === "done" ? "<small>" + CV.periodName() + "</small>" : "") + "</button>"; }).join("") + "</div>" +
      (track ? (list.length ? '<ol class="prio">' + list.map(function (L) {
        return '<li><button class="prow" data-go="' + L.id + '"><span class="nm">' + U.esc(L.name) + "<small>" + U.esc(whereText(L, track)) + "</small></span></button></li>";
      }).join("") + "</ol>" + (all.length > list.length ? '<p class="note">先列 ' + list.length + " 件，共 " + all.length + " 件。選小一點的範圍會更清楚。</p>" : "") : '<p class="note">目前沒有案件。</p>') : "") + "</div>";
  }
  function showTrack(k) { track = k; render(); }
  /* 做完動作：打開案件所在的格子，並在畫面下方說明它去了哪裡 */
  function moved(L, text) {
    L.touched = Date.now(); track = bucketOf(L); force[L.id] = 1; render(); CV.draw();
    var old = $("govtoast"); if (old) old.remove();
    var el = document.createElement("div"); el.id = "govtoast"; el.setAttribute("role", "status");
    el.innerHTML = "<span><b>" + U.esc(L.name) + "</b> " + U.esc(text) + "<br>現在在「" + bucketName(track) + '」</span><button type="button" class="btn small">去看</button>';
    document.body.appendChild(el);
    el.querySelector("button").addEventListener("click", function () { el.remove(); $("track").scrollIntoView({ block: "start", behavior: "smooth" }); });
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.remove(); }, 7000);
  }
  /* 模擬退回用的理由（示意）：[理由, 建議改派] */
  var SENDBACK = {
    "台電": ["現場擋視線的是號誌控制箱，不是台電的變電箱", "交通局"],
    "警察局": ["這裡沒有劃禁停標線，無法取締，要先劃線", "交通局"],
    "管線單位": ["坑洞是路面老化，不是管線挖掘造成的", "工務局養工處"]
  };
  var DEFER = ["本月人力已滿", "已有工程計畫，會一併處理", "需要更多回報確認", "需要其他機關先處理"];
  function units() {
    var u = {};
    Object.keys(S.meta.cause_owner).forEach(function (c) { Object.keys(S.meta.cause_owner[c]).forEach(function (k) { u[S.meta.cause_owner[c][k]] = 1; }); });
    delete u[window.Kinds.WAIT];  // 「其他」還沒決定派給誰，不是一個單位
    u["公路局（省道）"] = 1;  // roads the city does not run: a common reason to send a case back
    return Object.keys(u);
  }
  /* 主責: the one unit that answers for the case and updates its status; the rest are 協辦. */
  function leadOf(L) {
    if (L.lead && L.owners.indexOf(L.lead) >= 0) return L.lead;
    return L.owners.filter(function (o) { return o.indexOf("會勘") < 0; })[0] || L.owners[0];
  }
  var PROGRESS = ["已收到", "現勘中", "已排程", "改善中"];
  function aiOwners(L) { if (!L.ai_owners) L.ai_owners = L.owners.slice(); return L.ai_owners; }
  function sameSet(a, b) { return a.length === b.length && a.every(function (x) { return b.indexOf(x) >= 0; }); }

  function today() {
    var d = new Date(CV.state.base.asof + "T00:00:00"), m = String(d.getMonth() + 1).padStart(2, "0"), dd = String(d.getDate()).padStart(2, "0");
    return { ym: d.getFullYear() + "-" + m, date: d.getFullYear() + "-" + m + "-" + dd, label: d.getFullYear() + " 年 " + (d.getMonth() + 1) + " 月" };
  }
  function prevYm(ym) { var y = +ym.slice(0, 4), m = +ym.slice(5); m -= 1; if (!m) { y -= 1; m = 12; } return y + "-" + String(m).padStart(2, "0"); }

  function topCauses(L, n) {
    var r = L.reports, cats = Object.keys(r.categories).filter(function (c) { return r.categories[c] > 0 && r.causes[c]; })
      .sort(function (a, b) { return r.categories[b] - r.categories[a]; }).slice(0, n);
    return cats.map(function (c) {
      var cz = r.causes[c];
      return '<li><b>' + U.esc(L.pt && L.sub ? "市民看到的" : c) + " " + r.categories[c] + " 人</b><span>" + Object.keys(cz).slice(0, 3).map(function (k) {
        return U.esc(k) + " " + cz[k] + '<span class="owner sm">' + U.esc(U.ownerOf(c, k)) + "</span>";
      }).join("、") + "</span></li>";
    }).join("");
  }

  /* 市民選「其他」時自己寫的，只有市府看得到 */
  function othersHTML(L) { return (L.others || []).length ? '<p class="gnote"><b>市民寫的「其他」：</b>' + L.others.map(function (t) { return "「" + U.esc(t) + "」"; }).join("") + "</p>" : ""; }
  /* 交通看事故；其他兩類看等了幾天 */
  function statsHTML(L) {
    var n = '<p class="case-stats"><span><b class="mono">' + L.reports.concern + '</b> 人回報<span class="badge mock">示意</span></span>';
    if (kindOf(L)) return n + '<span>' + CV.waitText(L.age) + '<span class="badge mock">示意</span></span>' + U.placeTags(L) + "</p>";
    return n + '<span>近三年事故 <b class="mono">' + L.real.acc_recent + "</b> 件" + U.placeTags(L) +
      (L.real.a1_recent ? "・死亡 <b class=\"mono\">" + L.real.a1_recent + "</b> 件" : "") + '<span class="badge real">真實</span></span></p>';
  }
  function hereText(L) {
    var n = L.reports.concern, h = L.here == null ? Math.round(n * (0.4 + parseInt(L.id.slice(1), 10) % 5 * 0.1)) : Math.min(L.here, n);
    return '<p class="note">' + h + " 人在現場回報（參考用）" + (L.n99 ? "。1999 案件另有 <b>" + L.n99 + "</b> 件" : "") + "。" + '<span class="badge mock">示意</span></p>';
  }
  /* 還沒派案，而且等的天數已經超過第一步的時限 */
  function over(L) { var k = kindOf(L); return !!(k && k.h && !L.dispatched && L.age * 24 > k.h); }
  function limitHTML(L) {
    var k = kindOf(L); if (!k) return "";
    return '<p class="case-reason">' + (CV.urgent(L) ? "<b>⚠️ 急：今天可能有人受傷。</b>" : "") + (k.h ? "時限（參考臺北）：" + k.t1 + (over(L) ? "。<b>已超過，請先派。</b>" : "") : "臺北的時限表沒有這一項，依一般陳情處理") + (over(L) ? "" : "。") + "</p>";
  }
  function again(L) { if (!kindOf(L)) return []; var p = CV.byPid(L.id); return p && p.st < 4 ? CV.prevFix(p) : []; }
  function againHTML(L) { var x = again(L); return x.length ? '<p class="case-reason"><b>🔁 又壞了：</b>' + CV.prevText(x) + "。建議查原因，換一種修法。</p>" : ""; }
  function againSec(cases) {
    var xs = cases.filter(function (L) { return again(L).length; }); if (!xs.length) return "";
    return '<div class="sec" id="again"><div class="sec-h"><h3>🔁 修過又壞（' + xs.length + '）</h3><span class="badge mock">示意</span></div><p class="note">同一個地方、同一種問題，以前修過。補一次可能不夠。</p><ol class="prio">' + xs.slice(0, 5).map(function (L) {
      return '<li><button class="prow" data-go="' + L.id + '"><span class="nm">' + U.esc(L.name) + "<small>" + U.esc(L.village) + "・" + U.esc(Object.keys(L.reports.categories)[0]) + "・" + CV.prevText(again(L)) + "</small></span></button></li>";
    }).join("") + "</ol></div>";
  }
  /* 市民選了「不確定」：由承辦判斷。確認之前不能結案，免得修了一個、兩個都算完成。 */
  function maybeHTML(L) {
    var o = CV.linksOf(L); if (!o.length) return "";
    var me = CV.state.pts.filter(function (p) { return p.id === L.id; })[0];
    return '<div class="maybe"><p class="b-label">可能是同一個，請確認<span class="badge mock">示意</span></p>' + o.map(function (p) {
      return "<p><b>" + Math.max(1, Math.round(CV.dist(p, me))) + " 公尺外・" + p.n + " 人</b>：" + U.esc(CV.clueText(p)) + (p.look ? "「" + U.esc(p.look) + "」" : "") + (p.onsite ? "<br>🔎 已排到現場確認" : "") + "</p>" + (p.photo ? '<img class="cphoto" src="' + p.photo + '" alt="市民拍的現場照片">' : "") +
        '<div class="findrow"><button type="button" class="btn small primary" data-merge="' + p.id + '" data-id="' + L.id + '">是同一個，合併</button><button type="button" class="btn small" data-split="' + p.id + '" data-id="' + L.id + '">不是，分開處理</button>' + (p.onsite ? "" : '<button type="button" class="btn small" data-onsite="' + p.id + '" data-id="' + L.id + '">到現場再看</button>') + "</div>";
    }).join("") + '<p class="note">這裡看的：' + U.esc(CV.clueText(me)) + (me.look ? "「" + U.esc(me.look) + "」" : "") + "</p></div>";
  }
  function caseCard(L) {
    var site = L.owners.length >= 3;
    return '<article class="case case-' + L.route + '" id="case-' + L.id + '">' +
      '<header>' + (L.prio ? '<b class="pn" title="本月處理順序">' + L.prio + "</b>" : "") + '<button class="case-name" data-go="' + L.id + '">' + U.esc(L.name) + '</button><span class="case-meta">' + U.esc(L.village || L.district) + "・" + U.esc(kindOf(L) ? Object.keys(L.reports.categories)[0] + "・" + L.stage : L.stage) + "</span></header>" +
      '<p class="case-reason">' + U.esc(L.route_reason) + "</p>" +
      statsHTML(L) + hereText(L) + limitHTML(L) + againHTML(L) + maybeHTML(L) +
      '<div class="case-ai"><p class="b-label">AI 摘要</p><p>' + U.esc(U.summaryOf(L)) + "</p></div>" +
      '<ul class="case-causes">' + topCauses(L, 2) + "</ul>" + othersHTML(L) +
      ownersHTML(L, site) +
      dispatchHTML(L) +
      '<div class="case-plan"><span class="b-label">處理進度</span><select class="stg" data-id="' + L.id + '" aria-label="更新處理進度">' +
      PROGRESS.map(function (s) { return "<option" + (L.stage === s ? " selected" : "") + (!L.dispatched && s !== "已收到" && L.stage !== s ? " disabled" : "") + ">" + s + "</option>"; }).join("") + "</select>" +
      (L.schedule ? '<small class="sched">預計 ' + L.schedule.replace("-", " 年 ") + " 月完工</small>" : "") + '<small class="sched">' + (L.dispatched ? "市民同步看得到" : "先派案，才能更新進度") + '</small></div>' +
      (L.plan || L.effect ? '<p class="case-reason">' + (L.plan ? "<b>要改什麼：</b>" + U.esc(L.plan) : "") + (L.plan && L.effect ? "<br>" : "") + (L.effect ? "<b>預計效果：</b>" + U.esc(L.effect) : "") + "</p>" : "") +
      (L.route === "direct" ? "" : '<div class="case-plan"><span class="b-label">本月安排</span><div class="seg plan" role="group" aria-label="本月安排">' +
      '<button type="button" aria-pressed="true">本月處理</button><button type="button" data-act="defer" data-id="' + L.id + '" aria-pressed="false">延到下個月</button></div></div>') +
      '<div class="case-actions"><button class="btn small" data-act="done" data-id="' + L.id + '">登錄完工</button>' +
      '<button class="btn small" data-act="decline" data-id="' + L.id + '">評估後不改善</button></div>' +
      '<div class="case-area" id="area-' + L.id + '"></div>' +
      "</article>";
  }

  /* AI suggests the units; the case officer can add or remove them. Changes are logged next to the AI's suggestion. */
  function ownersHTML(L, site) {
    var ai = aiOwners(L), changed = !sameSet(ai, L.owners), rest = units().filter(function (u) { return L.owners.indexOf(u) < 0; });
    var lead = leadOf(L);
    return '<div class="case-owners"><span>權責單位' + (changed ? "（承辦已調整）" : "（AI 建議，可調整）") + "：</span>" +
      L.owners.map(function (o) {
        var isLead = o === lead;
        return '<span class="owner sm ed' + (isLead ? " lead" : "") + '">' + (isLead ? '<b class="role">主責</b>' : '<button type="button" class="role" data-lead="' + U.esc(o) + '" data-id="' + L.id + '" title="設為主責">協辦</button>') +
          U.esc(un(o, L)) + (L.owners.length > 1 ? '<button type="button" class="ox" data-rm="' + U.esc(o) + '" data-id="' + L.id + '" aria-label="移除' + U.esc(o) + '">×</button>' : "") + "</span>";
      }).join(" ") +
      (rest.length ? ' <select class="oadd" data-id="' + L.id + '" aria-label="加入權責單位"><option value="">＋ 加入單位</option>' + rest.map(function (u) { return "<option>" + U.esc(u) + "</option>"; }).join("") + "</select>" : "") +
      (site ? '<span class="flag">　牽涉多個單位，建議會勘</span>' : "") +
      (changed && ai[0] !== window.Kinds.WAIT ? '<small class="aiorig">AI 原建議：' + U.esc(ai.join("、")) + "</small>" : "") + "</div>";
  }
  /* Dispatch: the window confirms the AI's suggestion; the lead unit can send it back with a reason. */
  function dispatchHTML(L) {
    var lead = leadOf(L), out = '<div class="dispatch">';
    if (L.returned) {  // 被退回：只能改派給別的單位，不會再送回原單位
      var to = L.returned.suggest, others = units().filter(function (u) { return u !== L.returned.from; });
      var co = L.owners.filter(function (o) { return o !== L.returned.from; });
      return out + '<p class="returned"><b>' + U.esc(L.returned.from) + " 從 1999 退回</b>（" + L.returned.date + "，示意）：" + U.esc(L.returned.reason) + "；建議改派：" + U.esc(to) + "</p>" +
        '<label class="note" for="re-' + L.id + '">主責（選一個） </label><select id="re-' + L.id + '">' + others.map(function (u) { return "<option" + (u === to ? " selected" : "") + ">" + U.esc(u) + "</option>"; }).join("") + "</select>" +
        '<fieldset class="reco" id="reco-' + L.id + '"><legend>協辦（可複選）</legend>' + others.filter(function (u) { return !co.some(function (o) { return o !== u && o.indexOf(u + "（") === 0; }); }).concat(co.filter(function (o) { return others.indexOf(o) < 0; })).map(function (u) {
          return '<label' + (u === to ? " hidden" : "") + '><input type="checkbox" value="' + U.esc(u) + '"' + (co.indexOf(u) >= 0 ? " checked" : "") + "> " + U.esc(u) + "</label>";
        }).join("") + "</fieldset>" +
        '<button class="btn small primary" data-act="reassign" data-id="' + L.id + '">確認改派</button></div>';
    }
    if (L.dispatched) {
      if (!L.case_req) open1999(L);
      out += '<p class="sent">✓ 已派案給 <b>' + U.esc(un(L.dispatched.lead, L)) + "</b>（" + L.dispatched.date + "）・1999 案號 <b class=\"mono\">" + U.esc(L.case_no) + "</b></p>" +
        '<details class="o311"><summary>看送進 1999 的資料（Open311 格式，示意）</summary><pre class="json">' + U.esc(JSON.stringify(L.case_req, null, 2)) + "</pre></details>" +
        '<button class="btn small ghost" data-act="return" data-id="' + L.id + '">模擬：' + U.esc(L.dispatched.lead) + " 從 1999 退回</button>";
    } else if (lead === window.Kinds.WAIT) {  // 市民選「其他」：看他寫的，由承辦選單位
      out += '<p class="pending">市民選了「其他」，請看他寫的內容，決定派給誰。</p><label class="note" for="wt-' + L.id + '">主責（選一個） </label><select id="wt-' + L.id + '"><option value="">請選單位</option>' + units().map(function (u) { return "<option>" + U.esc(u) + "</option>"; }).join("") + '</select> <button class="btn small primary" data-act="assign" data-id="' + L.id + '">確認分派</button>';
    } else {
      out += '<p class="pending">待派案窗口確認：主責 <b>' + U.esc(un(lead, L)) + "</b></p>" +
        '<button class="btn small primary" data-act="dispatch" data-id="' + L.id + '">確認派案</button>';
    }
    return out + "</div>";
  }
  var fixes = [];  // suggested corrections to the cause → unit table, from send-backs

  function logAdjust(L, text) { adjusted.push({ name: L.name, text: text, date: today().date.replace(/-/g, "/") }); }
  function setOwners(L, owners, what) {
    aiOwners(L); L.owners = owners; L.dispatched = null; logAdjust(L, what); render(); focusCard(L.id);
  }
  function focusCard(id) { var c = $("case-" + id); if (c) c.scrollIntoView({ block: "nearest" }); }

  function deferredCard(L) {
    return '<article class="case case-next" id="case-' + L.id + '"><header><button class="case-name" data-go="' + L.id + '">' + U.esc(L.name) + '</button><span class="case-meta">' + U.esc(L.district) + "・" + L.reports.concern + " 人回報</span></header>" +
      '<p class="case-reason">原本：' + U.esc(L.deferred.prev_reason) + "</p>" +
      '<p class="case-reason"><b>延後理由：</b>' + U.esc(L.deferred.reason) + "（市民端會顯示「排入下個月」與這個理由）</p>" +
      '<div class="case-actions"><button class="btn small" data-act="undefer" data-id="' + L.id + '">改回本月處理</button></div></article>';
  }

  /* Recently rising, not on this month's list: not a case (the quota stays), a reminder to look before it piles up. */
  function risingSec(cases) {
    var list = pool().filter(function (L) { return L.trend.rising && !L.improved && cases.indexOf(L) < 0; });
    if (!list.length) return "";
    return '<div class="sec"><div class="sec-h"><h3>' + U.RISE_TAG + "最近變多（" + list.length + '）</h3><span class="src">本區急件已滿，提醒主動看</span></div>' +
      '<p class="note">人數還不多，但最近 ' + S.meta.rising.window + " 個月突然變多，建議先現勘。</p>" +
      list.map(function (L) {
        var n = U.trendNumbers(L);
        return '<article class="case case-rise" id="case-' + L.id + '"><header><button class="case-name" data-go="' + L.id + '">' + U.esc(L.name) + '</button><span class="case-meta">' + U.esc(L.district) + "・共 " + L.reports.concern + " 人回報</span></header>" +
          '<p class="case-reason">每月回報 ' + n.before + " → " + n.recent + " 人（最近 " + S.meta.rising.window + " 個月）・近三年事故 " + L.real.acc_recent + ' 件<span class="badge real">真實</span></p>' +
          '<div class="case-ai"><p class="b-label">AI 摘要</p><p>' + U.esc(U.summaryOf(L)) + "</p></div></article>";
      }).join("") + "</div>";
  }

  /* 處理順序：名額決定「哪些」案件進來（每區前 3 名＋急件，不變）；這裡只排「先處理哪一件」。
     規則看得到、可以解釋：① 近三年有死亡事故 ② 急件 ③ 學校、醫院附近 ④ 事故排名與回報排名的平均（0–100，和散布圖同一套）。 */
  function nearWhy(L) { var t = U.placeTags(L); return (t.indexOf("🏫") >= 0 ? ["學校附近"] : []).concat(t.indexOf("🏥") >= 0 ? ["醫院附近"] : []); }
  function priority(cases) {
    if (cat()) {  // 還沒派的先 → 今天可能有人受傷 → 時限短 → 人數多 → 等比較久
      var lim = function (L) { return window.Kinds.list[L.sub].h || 999; };
      cases.sort(function (a, b) { return !!a.dispatched - !!b.dispatched || CV.urgent(b) - CV.urgent(a) || over(b) - over(a) || lim(a) - lim(b) || b.reports.concern - a.reports.concern || b.age - a.age; });
      cases.forEach(function (L, i) { L.prio = i + 1; L.prioWhy = (CV.urgent(L) ? ["急"] : []).concat(over(L) ? ["超過時限"] : []).concat([lim(L) < 999 ? lim(L) + " 小時內" : "一般", L.reports.concern + " 人", CV.waitText(L.age)]); });
      return cases;
    }
    /* 其他路口也用示範區 29 個路口當尺，和散布圖同一套 */
    var acc = S.locs.map(function (L) { return L.real.acc_recent; }), rep = S.locs.map(function (L) { return L.reports.concern; }), R0 = {};
    cases.forEach(function (L) { R0[L.id] = { x: U.prOf(L.real.acc_recent, acc), y: U.prOf(L.reports.concern, rep) }; if (L.pt) { R0[L.id].x = Math.max(0, Math.min(100, R0[L.id].x)); R0[L.id].y = Math.max(0, Math.min(100, R0[L.id].y)); } });
    var score = function (L) { return (R0[L.id].x + R0[L.id].y) / 2; };
    var list = cases.slice().sort(function (a, b) {
      return (b.real.a1_recent > 0) - (a.real.a1_recent > 0) || (b.route === "fast") - (a.route === "fast") || !!U.placeTags(b) - !!U.placeTags(a) || score(b) - score(a) || (a.id < b.id ? -1 : 1);
    });
    list.forEach(function (L, i) {
      L.prio = i + 1;
      L.prioWhy = (L.real.a1_recent ? ["死亡事故 " + L.real.a1_recent + " 件"] : []).concat(L.route === "fast" ? ["急件"] : []).concat(nearWhy(L))
        .concat(["事故 " + L.real.acc_recent + " 件", "回報 " + L.reports.concern + " 人"]);
    });
    return list;
  }
  function prioSec(list) {
    return '<div class="sec"><div class="sec-h"><h3>' + (cat() ? "先處理哪一件" : "本月處理順序") + '</h3><span class="src">先處理上面的</span></div>' +
      '<p class="note">' + (cat() ? "排序規則：① 今天可能有人受傷 ② 超過時限 ③ 時限短的 ④ 反映人數。" : "排序規則：① 近三年有死亡事故 ② 急件 ③ 學校、醫院附近 ④ 事故和回報都多的。") + "</p>" +
      '<ol class="prio">' + list.slice(0, 8).map(function (L) {
        return '<li><button class="prow" data-go="' + L.id + '"><b class="pn">' + L.prio + '</b><span class="nm">' + U.esc(L.name) + "<small>" + U.esc((L.village || L.district) + "・" + (kindOf(L) ? Object.keys(L.reports.categories)[0] + "・" : "") + (L.dispatched ? "已派案" : "待派案")) + "</small></span>" +
          '<span class="why">' + L.prioWhy.map(function (w) { return '<i class="' + (w.indexOf("死亡") === 0 ? "w-dead" : w === "急" || w === "超過時限" ? "w-urg" : w === "急件" ? "w-fast" : "") + '">' + U.esc(w) + "</i>"; }).join("") + "</span></button></li>";
      }).join("") + "</ol></div>";
  }
  /* 分工：這一類怎麼派、每個單位手上有幾件；點單位只看它主責的案件 */
  function flowHTML() {
    var f = window.Kinds.flow[cat()], g = CV.state.base.groups[cat()];
    return '<div class="flow" style="--gc:' + g.color + '"><b>' + g.icon + " " + g.name + "：" + f.name + "</b><p>" + f.how + "</p></div>" + levelsHTML();
  }
  /* 分級制度：平常收著，點開才看 */
  var TPE = "https://www-ws.gov.taipei/001/Upload/413/relfile/18328/7894/ca4a98f3-a548-44d0-a76c-c566da1427d7.pdf", lvOpen = false;
  function levelsHTML() {
    var c = cat(), B = CV.state.base, body;
    if (!c) body = "<p><b>先問一件事：放著不管，多久會有人受傷？</b></p><p>路口的危險多半要改標線、號誌或路型，牽涉好幾個單位，所以每月挑選、排會勘：</p><ul class=\"plain\"><li><b>每區前 " + S.meta.district_quota + " 名</b>：每區名額一樣，人少的區也輪得到。</li><li><b>急件</b>：人數還少，但最近 " + S.meta.rising.window + " 個月突然變多，每區每月最多 1 件；有人擦撞並附照片的，不限件數。</li><li><b>先後順序</b>：近三年有死亡事故的先，再來是急件，接著是學校、醫院附近，最後看事故和回報的排名。</li></ul><p class=\"note\">號誌不亮、路面破洞這種馬上有危險的，直接走 1999，不用等每月名單。</p>";
    else body = "<p><b>先問一件事：放著不管，多久會有人受傷？</b></p><ul class=\"plain\"><li><b>急的，馬上處理</b>：今天就可能有人受傷" + ["", "，例如坑洞比機車輪子大、人孔蓋不見、路樹快倒了", "，這一類很少見"][c] + "。</li><li><b>收到就派</b>：不會馬上受傷，照時限處理。</li><li><b>每月挑選</b>：只有交通安全，要會勘才能改。</li></ul>" +
      '<table class="lvt"><tr><th>項目</th><th>第一步</th><th>最後回覆</th></tr>' + B.subs.map(function (x, i) { var k = window.Kinds.list[i]; return x[0] !== c ? "" : "<tr><td>" + x[1] + "</td>" + (k.h ? "<td>" + k.t1 + "</td><td>" + (k.t2 || "同一天") + "</td>" : '<td colspan="2">臺北的表沒有這一項，依一般陳情處理</td>') + "</tr>"; }).join("") + "</table>" +
      '<p class="note">時限參考<a href="' + TPE + '" target="_blank" rel="noopener">臺北市 1999 派工項目及處理時限表</a>（113/8/30）。' + (c === 1 ? '桃園的坑洞，114 年有 95.2% 在 4 小時內修好（<a href="https://lifenews.com.tw/633329" target="_blank" rel="noopener">民生電子報</a>）；其他項目' : "桃園") + '的時限還沒查到公開版本，正式上線要由市府確認。</p>';
    return '<details class="deep" id="levels"' + (lvOpen ? " open" : "") + "><summary>怎麼分急不急？</summary>" + body + "</details>";
  }
  /* 市府說修好了，但比較多人說還有問題 */
  function badSec() {
    var xs = pool().map(function (L) { return { L: L, c: checkOf(L) }; }).filter(function (x) { return x.c && x.c.bad > x.c.ok && x.L.doneDays <= CV.keep; }).sort(function (a, b) { return b.c.bad - a.c.bad; });
    if (!xs.length) return "";
    return '<div class="sec" id="badfix"><div class="sec-h"><h3>說修好了，市民說還有問題（' + xs.length + '）</h3><span class="badge mock">示意</span></div><p class="note">建議再去看一次。</p><ol class="prio">' + xs.slice(0, 5).map(function (x) {
      return '<li><button class="prow" data-go="' + x.L.id + '"><span class="nm">' + U.esc(x.L.name) + "<small>" + U.esc(x.L.village) + "・" + U.esc(Object.keys(x.L.reports.categories)[0]) + '</small></span><span class="why"><i>還有問題 ' + x.c.bad + "</i><i>變好了 " + x.c.ok + "</i></span></button></li>";
    }).join("") + "</ol></div>";
  }
  function unitSec(cases) {
    var n = {}, w = {};
    cases.forEach(function (L) { var u = leadOf(L); n[u] = (n[u] || 0) + 1; if (!L.dispatched) w[u] = (w[u] || 0) + 1; });
    var us = Object.keys(n).sort(function (a, b) { return n[b] - n[a]; }), m = n[us[0]] || 1;
    if (!us.length) return "";
    return '<div class="sec" id="units"><div class="sec-h"><h3>分工：誰手上有幾件</h3><span class="badge mock">示意</span></div><p class="note">依主責單位分。點一個單位，只看它的案件。</p><ul class="ulist">' + us.map(function (u) {
      return '<li><button type="button" data-unit="' + U.esc(u) + '" aria-pressed="' + (unit === u) + '"><span><b>' + U.esc(u) + '</b></span><span><i style="width:' + Math.max(4, Math.round(n[u] / m * 100)) + '%"></i></span><span>' + n[u] + " 件" + (w[u] ? "・待派 " + w[u] : "") + "</span></button></li>";
    }).join("") + "</ul>" + (unit ? '<button type="button" class="btn small" data-unit="">看全部單位</button>' : "") + "</div>";
  }
  function render() {
    if (!CV || !CV.state.on) return;
    var t = today(), P = pool(), direct = cat() > 0;
    var full = P.filter(function (L) { return ACTIVE.indexOf(L.route) >= 0; });
    if (unit && !full.some(function (L) { return leadOf(L) === unit; })) unit = null;
    var cases = priority(unit ? full.filter(function (L) { return leadOf(L) === unit; }) : full.slice());
    var seen = cases.filter(function (L, i) { return i < (cat() ? limit : limit + 5) || force[L.id]; });
    var deferred = P.filter(function (L) { return L.deferred; });
    var next = P.filter(function (L) { return L.route === "next"; });
    var count = function (r) { return cases.filter(function (L) { return L.route === r; }).length; };
    var thanks = [];
    P.forEach(function (L) {
      if (!U.hasUpdate(L)) return;
      L.comments.filter(function (c) { return c.tone === "praise"; }).slice(0, 1).forEach(function (c) { thanks.push({ L: L, c: c }); });
    });
    var units = {};
    P.forEach(function (L) { L.timeline.forEach(function (x) { if (x.type === "update") units[L.id] = x.unit; }); });
    var html =
      '<p class="eyebrow">DEMO ・ 市府端（承辦人員）</p>' +
      '<h1 class="ptitle">' + U.esc(CV.scopeText()) + "・" + (direct ? "待處理案件" : t.label + "案件") + (unit ? "・" + unit : "") + "</h1>" +
      '<p class="lede">同一處的回報合成一件。AI 先寫摘要、建議單位，你可以改。</p>' +
      '<p class="note">第一次用？按 <button type="button" class="qmark inline" id="govhelp" aria-label="市府端使用說明">?</button> 選一類，跟著練習一次。</p>' +
      '<div class="findbox"><p class="b-label">1. 你負責的範圍</p>' + CV.scopeHTML() + '</div>' +
      '<div class="sec" id="c-cats"><div class="sec-h"><h3>2. 你負責的類別</h3></div>' + CV.groupsHTML(function (i) { return U.esc(window.Kinds.flow[i].name); }) + flowHTML() + "</div>" +
      '<div class="stats"><div class="stat"><b>' + cases.length + "</b><span>" + (direct ? "還沒完成" : "本月送審") + "</span></div>" +
      '<div class="stat"><b>' + cases.filter(function (L) { return !L.dispatched; }).length + '</b><span>待派案</span></div>' +
      '<div class="stat"><b>' + cases.filter(function (L) { return L.owners.length >= 3; }).length + '</b><span>建議會勘</span></div>' +
      (direct ? '<div class="stat"><b>' + cases.filter(function (L) { return L.stage === "已排程"; }).length + "</b><span>已排程</span></div></div>"
        : '<div class="stat"><b>' + next.length + '</b><span>下個月優先</span></div></div>' + '<p class="note">本月送審：各區排行 ' + count("district") + " 件（每區前 " + S.meta.district_quota + " 名）、急件 " + count("fast") + " 件。</p>") +
      prioSec(cases) + unitSec(full) +
      CV.perfHTML(CV.state.pts.filter(function (p) { return CV.state.base.subs[p.sub][0] === cat() && CV.inScope(p.v) && (!unit || leadOf(CV.caseOf(p)) === unit); })) +
      trackSec() +
      GROUPS.map(function (g) {
        var mineG = function (L) { return L.route === g.route && (g.urg == null || CV.urgent(L) === g.urg); }, list = seen.filter(mineG), tot = cases.filter(mineG).length;
        if ((g.route === "direct") !== direct) return "";
        return '<div class="sec"><div class="sec-h"><h3>' + g.name + "（" + tot + "）</h3><span class=\"src\">" + g.note() + "</span></div>" +
          (list.length ? list.map(caseCard).join("") : '<p class="note">' + (!direct ? "本月沒有案件。" : tot ? "排在後面，按下面的「再看 5 件」。" : "目前沒有案件。") + '</p>') + "</div>";
      }).join("") +
      (cases.length > seen.length ? '<button type="button" class="btn" id="g-more">再看 5 件（還有 ' + (cases.length - seen.length) + " 件）</button>" : "") +
      (direct ? againSec(cases) + badSec() : risingSec(cases)) +
      (deferred.length ? '<div class="sec"><div class="sec-h"><h3>延到下個月（' + deferred.length + '）</h3><span class="src">承辦調整，下個月優先</span></div>' + deferred.map(deferredCard).join("") + "</div>" : "") +
      (fixes.length ? '<div class="sec"><div class="sec-h"><h3>權責對照表修正建議（' + fixes.length + '）</h3></div><p class="note">局處退回的理由，彙整給交通局更新權責對照表。</p>' + fixes.map(function (x) {
        return '<p class="accnote">「' + U.esc(x.cause) + "」：" + U.esc(x.from) + " → " + U.esc(x.to || "待確認") + "（" + U.esc(x.reason) + "）</p>";
      }).join("") + "</div>" : "") +
      (adjusted.length ? '<div class="sec"><div class="sec-h"><h3>本月調整紀錄（' + adjusted.length + '）</h3></div><p class="note">AI 建議和承辦決定不同時會留下紀錄。</p>' + adjusted.map(function (x) {
        return '<p class="accnote"><b>' + U.esc(x.name) + "</b>：" + U.esc(x.text) + "<small>　" + x.date + "</small></p>";
      }).join("") + "</div>" : "") +
      doneSec() +
      (replied.length ? '<div class="sec"><div class="sec-h"><h3>本月已回覆（' + replied.length + "）</h3></div>" + replied.map(function (x) {
        return '<p class="accnote"><b>' + U.esc(x.name) + "</b>：" + U.esc(x.text) + "</p>";
      }).join("") + "</div>" : "") +
      (thanks.length ? '<div class="sec"><div class="sec-h"><h3>本月市民感謝</h3><span class="badge mock">示意</span></div>' +
      '<p class="note">市民在改善完成後說的「變好了」，每月彙整寄給負責單位的主管。</p>' +
      '<ul class="voices">' + thanks.map(function (x) {
        return '<li class="thanks"><p>「' + U.esc(x.c.text) + "」</p><small>" + U.esc(x.L.name) + "・" + x.L.reports.praise + " 人說變好了・轉寄：" + U.esc(units[x.L.id] || "負責單位") + " 主管</small></li>";
      }).join("") + "</ul></div>" : "") +
      '<div class="sec"><p class="note"><b>資料說明</b>　回報、案件、摘要、權責單位與 1999 案號皆為示意資料；事故件數為桃園市政府開放資料。</p></div>';
    $("pin").innerHTML = html;
    $("govhelp").addEventListener("click", function () { U.openGuide(0); });
    CV.bindScope(); CV.bindPerf();
    $("levels").addEventListener("toggle", function () { lvOpen = this.open; });
    var link = function (k, f) { $("pin").querySelectorAll("[data-" + k + "]").forEach(function (b) { b.addEventListener("click", function () { f(S.byId[b.dataset.id], b.dataset[k]); }); }); };
    link("merge", function (L, o) { var n = L.reports.concern, M = CV.merge(L, o); logAdjust(M, "確認是同一個，合併（" + n + " → " + M.reports.concern + " 人）"); U.renderMarkers(); moved(M, "已合併，現在共 " + M.reports.concern + " 人"); focusCard(M.id); });
    link("split", function (L, o) { CV.split(L, o); logAdjust(L, "確認不是同一個，分開處理"); moved(L, "已分成兩件處理"); focusCard(L.id); });
    link("onsite", function (L, o) { CV.linksOf(L).forEach(function (p) { if (p.id === o) p.onsite = true; }); logAdjust(L, "到現場確認是不是同一個"); moved(L, "已排到現場確認"); focusCard(L.id); });
    $("c-cats").querySelectorAll("[data-g]").forEach(function (b) { b.addEventListener("click", function () { unit = null; limit = 5; }, true); });
    if ($("g-more")) $("g-more").addEventListener("click", function () { limit += 5; render(); });
    $("pin").querySelectorAll("[data-unit]").forEach(function (b) { b.addEventListener("click", function () { unit = unit === b.dataset.unit ? null : b.dataset.unit || null; limit = 5; render(); }); });
    $("pin").querySelectorAll("[data-go]").forEach(function (b) {
      b.addEventListener("click", function () {
        var L = S.byId[b.dataset.go];
        if (S.map) S.map.easeTo({ center: [L.lon, L.lat], zoom: Math.max(S.map.getZoom(), 15.6), duration: 600 });
        U.pulse(L.id);
        focus(L.id);
      });
    });
    $("pin").querySelectorAll("[data-track]").forEach(function (b) { b.addEventListener("click", function () { showTrack(track === b.dataset.track ? null : b.dataset.track); }); });
    $("pin").querySelectorAll("[data-act]").forEach(function (b) { b.addEventListener("click", function () { act(b.dataset.act, S.byId[b.dataset.id]); }); });
    $("pin").querySelectorAll(".ox[data-rm]").forEach(function (b) {
      b.addEventListener("click", function () {
        var L = S.byId[b.dataset.id], o = b.dataset.rm;
        setOwners(L, L.owners.filter(function (x) { return x !== o; }), "移除權責單位「" + o + "」");
      });
    });
    $("pin").querySelectorAll("[data-lead]").forEach(function (b) {
      b.addEventListener("click", function () {
        var L = S.byId[b.dataset.id]; aiOwners(L); L.lead = b.dataset.lead; L.dispatched = null;
        logAdjust(L, "主責改為「" + L.lead + "」"); render(); focusCard(L.id);
      });
    });
    $("pin").querySelectorAll(".stg").forEach(function (sel) {
      sel.addEventListener("change", function () { setProgress(S.byId[sel.dataset.id], sel.value); });
    });
    $("pin").querySelectorAll(".oadd").forEach(function (sel) {
      sel.addEventListener("change", function () {
        var L = S.byId[sel.dataset.id], o = sel.value;
        if (o) setOwners(L, L.owners.concat([o]), "加入權責單位「" + o + "」");
      });
    });
  }

  /* Which reported problems this repair addresses: ticked by the case officer, shown to citizens. */
  function solvesHTML(L, pre) {
    var r = L.reports, cats = Object.keys(r.categories).filter(function (c) { return r.categories[c] > 0; })
      .sort(function (a, b) { return r.categories[b] - r.categories[a]; });
    return '<fieldset class="gsolves"><legend>處理了哪些問題（可複選，市民會看到）</legend>' + cats.map(function (c, i) {
      return '<label><input type="checkbox" name="' + pre + L.id + '" value="' + U.esc(c) + '"' + (i === 0 ? " checked" : "") + "> " + U.esc(c) + "（" + r.categories[c] + " 人）</label>";
    }).join("") + "</fieldset>";
  }
  function pickedSolves(L, pre) {
    var r = L.reports;
    return Array.prototype.map.call(document.querySelectorAll('input[name="' + pre + L.id + '"]:checked'), function (x) {
      var cz = r.causes[x.value] || {}, top = Object.keys(cz).sort(function (a, b) { return cz[b] - cz[a]; })[0] || "";
      return { cat: x.value, cause: top, n: r.categories[x.value] };
    });
  }
  function itemsOf(text) { return text.split(/[、，,]/).map(function (x) { return x.trim(); }).filter(Boolean); }

  /* Confirming a dispatch opens the 1999 case (Open311 GeoReport v2 style payload); no separate button. */
  function open1999(L) {
    L.case_no = L.case_no || "TY-" + today().ym.replace("-", "").slice(2) + "-" + (1000 + (parseInt(L.id.slice(1), 10) * 37 + (L.pt ? 4321 : 0)) % 9000);
    L.case_req = {
      service_code: ["traffic-safety", "road-facility", "environment"][L.pt ? L.cat : 0], service_name: Object.keys(L.reports.categories).sort(function (a, b) { return L.reports.categories[b] - L.reports.categories[a]; })[0],
      description: U.summaryOf(L), lat: L.lat, long: L.lon, address_string: "桃園市" + (L.village || L.district) + L.name,
      agency_responsible: un(leadOf(L), L), agency_assisting: L.owners.filter(function (o) { return o !== leadOf(L); }).join("、"), requested_datetime: today().date,
      attributes: { case_no: L.case_no, reports: L.reports.concern, reports_1999: L.n99 || undefined, urgent: CV.urgent(L) || undefined, route: L.route, accidents_3y: kindOf(L) ? undefined : L.real.acc_recent }
    };
  }

  /* 完工建議：依施工單位列出這個路口回報裡、該單位負責的原因 */
  var FIX_VERB = { "台電": "遷移", "警察局": "加強取締", "區公所": "移除", "管線單位": "修補" };
  function fixChips(L, target, unit) {
    var r = L.reports, out = [];
    Object.keys(r.causes || {}).forEach(function (c) {
      Object.keys(r.causes[c]).forEach(function (k) {
        var o = U.ownerOf(c, k);
        if (k !== window.Kinds.OTHER && (!unit || o === unit)) out.push({ k: k, n: r.causes[c][k], o: o });
      });
    });
    if (!out.length && unit && kindOf(L)) return fixChips(L, target);  // 改派過的單位不在對照表裡：列出全部建議
    out.sort(function (a, b) { return b.n - a.n; });
    out = out.slice(0, 4);
    if (!out.length) return '<p class="note">' + (unit ? U.esc(unit) + " 在這個路口沒有對應的回報原因，請確認施工單位。" : "") + "</p>";
    return '<div class="chips">' + out.map(function (x) {
      var kd = kindOf(L), hit = kd && kd.see.concat(kd.now || []).filter(function (z) { return z[0] === x.k; })[0], v = hit ? hit[2] : (FIX_VERB[x.o] || "改善") + "：" + x.k;
      return '<button type="button" class="chip" data-fill="' + target + L.id + '" data-v="' + U.esc(v) + '">' + U.esc(v) + "（" + x.n + " 人）</button>";
    }).join("") + "</div>";
  }
  function bindChips(root) {
    root.querySelectorAll(".chip").forEach(function (b) {
      b.addEventListener("click", function () { var i = $(b.dataset.fill); i.value = i.value ? i.value + "、" + b.dataset.v : b.dataset.v; i.focus(); });
    });
  }
  function doneSec() {
    var list = pool().filter(function (L) { return L.doneMonth; });
    if (!list.length) return "";
    return '<div class="sec"><div class="sec-h"><h3>✓ 本月已完工（' + list.length + "）</h3></div><p class=\"note\">點名稱回到地圖上看；1 個月後回診，市民說沒變就退回。</p>" +
      list.map(function (L) {
        return '<p class="done-row"><button class="case-name" data-go="' + L.id + '">' + U.esc(L.name) + "</button>　" + U.esc(L.doneMonth.date) + "・" + U.esc(L.doneMonth.text) + "（" + U.esc(L.doneMonth.unit) + "）</p>";
      }).join("") + "</div>";
  }

  function setProgress(L, stage) {
    var area = $("area-" + L.id);
    if (stage !== "已排程") {
      L.stage = stage; L.schedule = null;
      replied.push({ name: L.name, text: "處理進度更新為「" + stage + "」，市民端同步顯示。" });
      U.renderMarkers(); moved(L, "更新為「" + stage + "」，市民端同步"); focusCard(L.id); return;
    }
    area.innerHTML = '<form class="gform" novalidate><label for="s-plan-' + L.id + '">要改什麼（自己寫，或點建議帶入；市民會看到）</label><textarea id="s-plan-' + L.id + '" rows="3" placeholder="' + (kindOf(L) ? "例：" + kindOf(L).see[0][2] : "例：變電箱移到路口 10 公尺外，轉角重劃紅線") + '"></textarea>' + fixChips(L, "s-plan-") +
      '<label for="s-eff-' + L.id + '">預計效果（選填，市民會看到）</label><textarea id="s-eff-' + L.id + '" rows="2" placeholder="' + (kindOf(L) ? "例：這裡不會再有「" + Object.keys(L.reports.categories)[0] + "」" : "例：右轉時看得到斑馬線上的行人") + '"></textarea>' +
      '<label for="s-ym-' + L.id + '">預計完工月份（市民會看到）</label><input id="s-ym-' + L.id + '" type="month">' +
      '<p class="gerr" hidden>請填預計完工月份。</p><button class="btn small primary" type="submit">更新為已排程</button></form>';
    bindChips(area);
    area.querySelector("form").addEventListener("submit", function (e) {
      e.preventDefault();
      var ym = $("s-ym-" + L.id).value;
      if (!/^\d{4}-\d{2}$/.test(ym)) { area.querySelector(".gerr").hidden = false; return; }
      L.stage = "已排程"; L.schedule = ym; L.plan = $("s-plan-" + L.id).value.trim() || null; L.effect = $("s-eff-" + L.id).value.trim() || null;
      replied.push({ name: L.name, text: "已排程，預計 " + ym.replace("-", " 年 ") + " 月完工" + (L.plan ? "（" + L.plan + "）" : "") + (L.effect ? "，預計效果：" + L.effect : "") + "。市民端同步看得到，地圖上會標 🚧（正式版會用 LINE 通知回報過的人）。" });
      U.renderMarkers(); moved(L, "已排程，市民端同步"); focusCard(L.id);
    });
  }

  function act(kind, L) {
    var area = $("area-" + L.id);
    if (kind === "assign") {
      var wt = $("wt-" + L.id); if (!wt.value) { wt.focus(); return; }
      aiOwners(L); L.owners = [wt.value].concat(L.owners.filter(function (o) { return o !== window.Kinds.WAIT && o !== wt.value; })); L.lead = wt.value;
      logAdjust(L, "市民選「其他」，承辦分派給 " + wt.value); kind = "dispatch";
    }
    if (kind === "dispatch") {
      L.dispatched = { lead: leadOf(L), date: today().date.replace(/-/g, "/") }; L.returned = null; open1999(L);
      if (L.stage === "收集中") L.stage = "已收到";
      moved(L, "已派案給 " + L.dispatched.lead); focusCard(L.id); return;
    }
    if (kind === "return") {  // 模擬：主責單位在原本的 1999 退回，理由和建議單位傳回這裡
      var from = L.dispatched.lead, kb = kindOf(L), b = (kb && kb.back && kb.back[from]) || SENDBACK[from] || ["這段是省道，由公路局養護", "公路局（省道）"];
      var r = L.reports, mine = [];
      Object.keys(r.causes || {}).forEach(function (c) { Object.keys(r.causes[c]).forEach(function (k) { if (U.ownerOf(c, k) === from) mine.push([k, r.causes[c][k]]); }); });
      mine.sort(function (x, y) { return y[1] - x[1]; });
      L.returned = { from: from, reason: b[0], suggest: b[1], date: today().date.replace(/-/g, "/") }; L.dispatched = null;
      fixes.push({ cause: mine.length ? mine[0][0] : "其他", from: from, to: b[1], reason: b[0] });
      logAdjust(L, from + " 退回：" + b[0] + "；建議改派 " + b[1]);
      moved(L, "被 " + from + " 從 1999 退回，等改派"); focusCard(L.id); return;
    }
    if (kind === "reassign") {
      var pick = $("re-" + L.id), to2 = (pick && pick.value) || L.returned.suggest, back = L.returned.from; aiOwners(L);
      var co2 = [].map.call(document.querySelectorAll("#reco-" + L.id + " input:checked"), function (i) { return i.value; });
      L.owners = [to2].concat(co2.filter(function (o) { return o !== to2 && o !== back; }));  // 退回的單位不再掛在案件上
      L.lead = to2; L.dispatched = { lead: to2, date: today().date.replace(/-/g, "/") }; open1999(L);
      logAdjust(L, "主責由「" + back + "」改派給「" + to2 + "」" + (L.owners.length > 1 ? "，協辦：" + L.owners.slice(1).join("、") : "")); L.returned = null;
      moved(L, "已改派給 " + to2 + (L.owners.length > 1 ? "，協辦 " + (L.owners.length - 1) + " 個單位" : "")); focusCard(L.id); return;
    }
    if (kind === "schedule-chips") return;
    if (kind === "done" && CV.linksOf(L).length) { area.innerHTML = '<p class="gerr">旁邊有一個「可能是同一個」還沒確認。先選合併或分開，才能登錄完工。</p>'; return; }
    if (kind === "done") {
      area.innerHTML = '<form class="gform" novalidate>' +
        '<label for="c-unit-' + L.id + '">施工單位</label><select id="c-unit-' + L.id + '">' + L.owners.map(function (o) { return "<option" + (o === leadOf(L) ? " selected" : "") + ">" + U.esc(o) + "</option>"; }).join("") + "</select>" +
        '<label for="c-text-' + L.id + '">修了什麼（市民會看到）</label><div id="c-chips-' + L.id + '">' + fixChips(L, "c-text-", leadOf(L)) + '</div>' +
        '<input id="c-text-' + L.id + '" placeholder="點上面的建議，或自己寫">' +
        solvesHTML(L, "cs-") +
        '<label class="major"><input type="checkbox" id="c-major-' + L.id + '"> 這是重大改善，要重新比較改善前後的回報數</label>' +
        '<p class="note">勾選後，時間線會從今天切出新階段。一般修補、清理不用勾。</p>' +
        '<p class="gerr" hidden>請填寫「修了什麼」，並勾選處理了哪些問題。</p>' +
        '<button class="btn small primary" type="submit">登錄完工</button></form>';
      area.querySelector("form").addEventListener("submit", function (e) {
        e.preventDefault();
        var text = $("c-text-" + L.id).value.trim(), solves = pickedSolves(L, "cs-"), unit = $("c-unit-" + L.id).value;
        if (!text || !solves.length) { area.querySelector(".gerr").hidden = false; return; }
        if ($("c-major-" + L.id).checked) publishUpdate(L, text, unit, solves); else complete(L, text, unit, solves);
      });
      $("c-unit-" + L.id).addEventListener("change", function () { $("c-chips-" + L.id).innerHTML = fixChips(L, "c-text-", this.value); bindChips(area); });
      bindChips(area);
      $("c-text-" + L.id).focus();
      return;
    }
    if (kind === "defer") {
      area.innerHTML = '<form class="gform" novalidate><label for="f-why-' + L.id + '">為什麼延到下個月（市民會看到）</label>' +
        '<select id="f-why-' + L.id + '"><option value="">請選擇</option>' + DEFER.map(function (d) { return "<option>" + d + "</option>"; }).join("") + "</select>" +
        '<p class="gerr" hidden>請選擇理由。</p>' +
        '<button class="btn small primary" type="submit">延到下個月</button></form>';
      area.querySelector("form").addEventListener("submit", function (e) {
        e.preventDefault();
        var why = $("f-why-" + L.id).value;
        if (!why) { area.querySelector(".gerr").hidden = false; return; }
        L.deferred = { prev_route: L.route, prev_reason: L.route_reason, reason: why };
        L.route = "next"; L.route_reason = "承辦排入下個月：" + why + "。";
        logAdjust(L, "AI 列入本月，承辦延到下個月（" + why + "）");
        U.renderMarkers(); moved(L, "已延到下個月，市民看得到理由"); focusCard(L.id);
      });
      return;
    }
    if (kind === "undefer") {
      L.route = L.deferred.prev_route; L.route_reason = L.deferred.prev_reason; delete L.deferred;
      logAdjust(L, "改回本月處理");
      U.renderMarkers(); moved(L, "已改回本月處理"); focusCard(L.id);
      return;
    }
    if (kind === "decline") {
      area.innerHTML = '<form class="gform" novalidate><label for="d-text-' + L.id + '">評估結果與理由（必填，市民會看到）</label>' +
        '<textarea id="d-text-' + L.id + '" rows="3" placeholder="' + (kindOf(L) ? "例：現勘後不是公有設施，已通知所有人處理" : "例：現勘後此處車流與視距符合規範，改以加強取締違停處理") + '"></textarea>' +
        '<p class="gerr" hidden>請填寫理由。</p>' +
        '<button class="btn small primary" type="submit">送出回覆</button></form>';
      area.querySelector("form").addEventListener("submit", function (e) {
        e.preventDefault();
        var text = $("d-text-" + L.id).value.trim();
        if (!text) { area.querySelector(".gerr").hidden = false; return; }
        L.decision = { title: "評估後不改善", date: today().date.replace(/-/g, "/"), text: text };
        L.stage = "評估後不改善"; L.route = "none"; L.route_reason = "";
        replied.push({ name: L.name, text: "評估後不改善：" + text });
        U.renderMarkers(); moved(L, "已回覆不改善，市民看得到理由");
      });
      return;
    }
  }

  /* 一般完工：不切新階段，市民從這一刻起重新檢查 */
  function complete(L, text, unit, solves) {
    L.repairs = L.repairs || [];
    L.repairs.push({ kind: "minor", date: today().date, unit: unit, items: itemsOf(text), solves: solves || [] });
    L.stage = "已改善"; L.route = "none"; L.route_reason = ""; L.schedule = null; L.plan = L.effect = null;
    markDone(L, text, unit);
    replied.push({ name: L.name, text: "登錄完工：" + text + "（" + unit + "）。市民可以投「這裡變好了」（正式版會用 LINE 通知回報過的人），1 個月後回診。" });
    U.renderMarkers(); moved(L, "已登錄完工，市民可以重新檢查");
  }
  function markDone(L, text, unit) {
    L.doneMonth = { date: today().date.replace(/-/g, "/"), text: text, unit: unit };
    L.doneAt = new Date().toISOString(); L.doneBase = { c: L.reports.concern, p: L.reports.praise };
  }
  /* A city update closes the current stage and opens a new one; "變好了" opens for citizens. */
  function publishUpdate(L, text, unit, solves) {
    var t = today(), stages = L.timeline.filter(function (x) { return x.type === "stage"; }), cur = stages[stages.length - 1];
    cur.current = false; cur.end = prevYm(t.ym); cur.concern = L.reports.concern; cur.praise = L.reports.praise; cur.summary = U.summaryOf(L);
    var rc = L.reports.categories;
    cur.top = Object.keys(rc).filter(function (c) { return rc[c] > 0; }).sort(function (a, b) { return rc[b] - rc[a]; }).map(function (c) { return [c, rc[c]]; });
    L.timeline.push({ type: "update", date: t.date, unit: unit, text: text });
    var cz = L.reports.causes, c0 = cur.top_cause ? cur.top_cause[0] : null;
    solves = solves || (c0 ? [{ cat: c0, cause: cur.top_cause[1], n: cur.top_cause[2] }] : []);
    L.repairs = L.repairs || [];
    L.repairs.push({ kind: "update", date: t.date, unit: unit, items: itemsOf(text), solves: solves });
    L.timeline.push({ type: "stage", n: cur.n + 1, start: t.ym, end: null, months: 1, current: true });
    var r = L.reports;
    r.concern = 0; r.praise = 0; r.causes = {};
    Object.keys(r.categories).forEach(function (k) { r.categories[k] = 0; });
    Object.keys(r.users).forEach(function (k) { r.users[k] = 0; });
    Object.keys(r.severity).forEach(function (k) { r.severity[k] = 0; });
    r.hours = r.hours.map(function () { return 0; });
    L.stage = "已改善"; L.route = "none"; L.route_reason = ""; L.plan = L.effect = null;
    markDone(L, text, unit);
    U.refresh(L);
    replied.push({ name: L.name, text: "登錄完工（重大改善，開新階段）：" + text + "（" + unit + "）。市民可以投「這裡變好了」（正式版會用 LINE 通知回報過的人），1 個月後回診。" });
    U.renderMarkers(); moved(L, "已登錄完工，市民可以重新檢查"); U.pulse(L.id);
  }

  function focus(id) {
    var L0 = S.byId[id] || CV.caseOf(CV.byPid(id));
    if (!$("case-" + id) && ACTIVE.indexOf(L0.route) >= 0) {  // 排在後面還沒列出來：補上這張卡
      force[id] = 1; if (unit && leadOf(L0) !== unit) unit = null;
      if ((L0.pt ? L0.cat : 0) !== cat()) CV.pickGroup(L0.pt ? L0.cat : 0);
      render(); CV.draw();
    }
    var card = $("case-" + id);
    if (card) {
      card.scrollIntoView({ block: "start", behavior: "smooth" });
      card.classList.remove("flash"); void card.offsetWidth; card.classList.add("flash");
    } else {
      quickCard(S.byId[id]);
    }
  }

  /* 承辦主動查看：任何路口都能叫出 AI 摘要；需要時可主動列入本月案件 */
  function quickCard(L) {
    var old = $("quick"); if (old) old.remove();
    var tags = [];
    if (L.trend.rising && !L.improved) tags.push('<span class="qtag rise">' + U.RISE_TAG + "最近變多</span>");
    if (L.improved) tags.push('<span class="qtag ok">✓ 修好了</span>');
    var Q = { priority: "危險", prevent: "潛在危險", calm: "較少人反映" };
    if (!kindOf(L)) tags.push('<span class="qtag">' + Q[L.quadrant] + "</span>");
    var html = '<article class="case quick" id="quick"><header><button class="case-name" data-go="' + L.id + '">' + U.esc(L.name) + '</button><span class="case-meta">' + U.esc(L.district) + "・" + U.esc(L.route === "next" ? "下個月優先" : L.stage) + "</span></header>" +
      '<p class="qtags">' + tags.join("") + '<span class="note">' + (kindOf(L) ? "已經結案，承辦回頭查看" : "本月沒有送審，承辦主動查看") + '</span></p>' +
      statsHTML(L) +
      (L.trend.rising && !L.improved ? '<p class="case-reason">每月回報 ' + U.trendNumbers(L).before + " → " + U.trendNumbers(L).recent + " 人</p>" : "") +
      '<div class="case-ai"><p class="b-label">AI 摘要</p><p>' + U.esc(U.summaryOf(L)) + "</p></div>" +
      '<ul class="case-causes">' + topCauses(L, 2) + "</ul>" + othersHTML(L) +
      '<div class="case-actions">' + (L.improved ? "" : '<button class="btn small" id="qadd">' + (kindOf(L) ? "重新列入處理" : "主動列入本月案件") + '</button>') + '<button class="btn small ghost" id="qclose">關閉</button></div></article>';
    $("pin").insertAdjacentHTML("afterbegin", html);
    $("panel").scrollTop = 0;
    $("qclose").addEventListener("click", function () { $("quick").remove(); });
    var add = $("qadd");
    if (add) add.addEventListener("click", function () {
      if (kindOf(L)) { L.stage = "已收到"; L.doneMonth = L.doneAt = L.doneBase = L.dispatched = L.decision = null; L.improved = false; L.route = "direct"; L.route_reason = "承辦重新列入"; moved(L, "已重新列入"); focus(L.id); return; }
      if (L.doneMonth || L.stage === "評估後不改善" || L.stage === "已改善") { L.stage = "已收到"; L.doneMonth = L.doneAt = L.doneBase = L.dispatched = null; }
      delete L.deferred;
      if (L.stage === "收集中") L.stage = "已收到";  // 列入之後，市民端也要看到「已收到」
      L.route = "fast"; L.route_reason = "承辦主動列入：" + (L.trend.rising ? "最近回報變多" : "承辦查看後判斷需要處理");
      U.renderMarkers(); moved(L, "已列入本月案件"); focus(L.id);
    });
    U.pulse(L.id);
  }

  function setView(v) {
    var was = S.view;
    S.view = v; CV.endReport(); U.clearNearby();
    if ($("govtoast")) $("govtoast").remove();
    U.hideFixToast();
    document.querySelectorAll("#viewseg button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.view === v); });
    document.body.classList.toggle("gov", v === "gov");
    S.sel = CV.state.sel = null;
    if (v === "gov") {
      CV.state.open = false; CV.state.sub = -1;
      if (A.report) A.report.close();
      U.setScat(window.innerWidth > 820); render(); U.renderMarkers();
    } else {
      if (was === "gov") CV.pickGroup(cat());  // 同一類，換回市民端的圖
      U.setScat(S.layer === "compare"); U.renderOverview();
    }
    $("panel").scrollTop = 0;
  }

  function boot() {
    A = window.DemoApp; S = A.state; U = A.util; CV = window.CityView;
    document.querySelectorAll("#viewseg button").forEach(function (b) { b.addEventListener("click", function () { setView(b.dataset.view); }); });
  }
  /* 練習導覽用：存下／還原市府端的紀錄（調整、退回、回覆） */
  function snapshot() { return JSON.stringify({ replied: replied, adjusted: adjusted, fixes: fixes, track: track, unit: unit, limit: limit }); }
  function restore(js) { var o = JSON.parse(js), t = $("govtoast"); replied = o.replied; adjusted = o.adjusted; fixes = o.fixes; track = o.track; unit = o.unit; limit = o.limit; lvOpen = false; force = {}; if (t) t.remove(); }
  /* 改派：選為主責的單位不會同時出現在協辦 */
  document.addEventListener("change", function (e) {
    var id = e.target.id || ""; if (id.indexOf("re-") !== 0) return;
    [].forEach.call(document.querySelectorAll("#reco-" + id.slice(3) + " label"), function (l) { l.hidden = l.querySelector("input").value === e.target.value; });
  });
  /* 確定某件案件的卡片有列出來 */
  function show(id) { if (!$("case-" + id)) { force[id] = 1; unit = null; render(); } }
  window.GovView = { leadOf: leadOf, bucketOf: bucketOf, show: show, render: render, focus: focus, setView: setView, publishUpdate: publishUpdate, complete: complete, showTrack: showTrack, snapshot: snapshot, restore: restore };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
