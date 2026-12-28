/* 每一類問題：怎麼問市民、市民的答案對到哪個單位、用什麼圖呈現。權責對照是示意。
   順序和 data/city/base.json 的 subs 相同；0「差點出事」沿用路口的原因對照表（meta.json cause_owner）。
   see：[市民看到什麼, 主責單位, 修了什麼]；lv：第二題的選項；viz：圖的種類；back：該單位退回時的理由與建議單位 */
(function () {
  "use strict";
  var R = "工務局養工處", E = "環保局", P = "警察局", D = "區公所", W = "水務局", U = "管線單位";
  var KINDS = [
    { q1: "遇到什麼狀況？", q2: "有多危險？", lv: ["感覺不安", "差點發生事故", "曾經擦撞"], viz: "crowd", time: "peak" },
    { q1: "看起來像什麼？", q2: "大概多大？", lv: ["手掌大", "臉盆大", "比機車輪子大"], viz: "size", time: "day",
      see: [["路面破洞", R, "修補坑洞"], ["挖過沒補平", U, "重新鋪平"], ["路面下陷", R, "開挖檢查並回填"]] },
    { q1: "看到什麼？", q2: "什麼時候會這樣？", lv: ["一直都這樣", "下雨的時候", "偶爾"], viz: "bars", time: "day",
      see: [["落葉垃圾堵住", E, "清除淤積"], ["水溝蓋破掉", R, "更換水溝蓋"], ["有臭味或蚊蟲", E, "清淤並消毒"]],
      back: { "環保局": ["溝裡是管線擋住，不是淤泥", U], "工務局養工處": ["這段水溝由區公所養護", D] } },
    { q1: "看起來是什麼原因？", q2: "淹到哪裡？", lv: ["鞋底", "腳踝", "小腿以上"], viz: "water", time: "day",
      see: [["排水孔堵住", E, "清通排水孔"], ["雨下太大排不掉", W, "檢查雨水下水道"], ["路面比旁邊低", R, "墊高路面"]],
      back: { "環保局": ["排水孔沒有堵住，是下水道容量不夠", W], "水務局": ["下水道正常，是路面太低", R], "工務局養工處": ["路面高度正常，是排水孔堵住", E] } },
    { q1: "是哪一種？", q2: "騎過去會怎樣？", lv: ["震一下", "要閃開", "差點摔車"], viz: "bars", time: "day",
      see: [["凸起來", U, "調整到和路面一樣平"], ["凹下去", U, "墊高到和路面一樣平"], ["會晃會響", U, "更換墊圈並固定"]],
      back: { "管線單位": ["這是雨水下水道的人孔", W] } },
    { q1: "是哪一種？", q2: "有幾盞？", lv: ["1 盞", "2–3 盞", "整排"], viz: "lamp", time: "night",
      see: [["完全不亮", R, "更換燈具"], ["一閃一閃", R, "檢修線路"], ["被樹擋住", R, "修剪樹枝"]],
      back: { "工務局養工處": ["這支是巷弄裡的社區自設燈", D] } },
    { q1: "哪裡有問題？", q2: "你多半什麼時候去？", lv: ["白天", "傍晚", "晚上"], viz: "clock", time: "dusk",
      see: [["燈光太暗", R, "加裝照明"], ["遊具壞掉", R, "停用並修復遊具"], ["步道或座椅壞掉", D, "修復步道與座椅"]],
      back: { "工務局養工處": ["這是鄰里公園，由區公所管理", D], "區公所": ["這座公園由養工處管理", R] } },
    { q1: "看到什麼？", q2: "影響到誰？", lv: ["走路的人", "騎車開車的人", "旁邊的房子"], viz: "bars", time: "day",
      see: [["樹枝擋到路", R, "修剪樹枝"], ["擋住號誌或路燈", R, "修剪樹枝"], ["看起來快倒了", R, "扶正或移除"]],
      back: { "工務局養工處": ["這棵樹種在私人土地上，要先通知地主", D] } },
    { q1: "看到什麼？", q2: "多常看到？", lv: ["每天", "偶爾", "第一次看到"], viz: "bars", time: "day",
      see: [["亂丟垃圾", E, "清除垃圾並加強稽查"], ["大型廢棄物", E, "清運廢棄物"], ["雜草或積水容器", D, "除草並清除積水容器"]],
      back: { "環保局": ["這是私人土地，要先通知地主", D], "區公所": ["這是有人偷倒，要先稽查", E] } },
    { q1: "是什麼聲音？", q2: "什麼時候最吵？", lv: ["白天", "晚上", "半夜"], viz: "clock", time: "late",
      see: [["工地施工", E, "量測噪音並要求改善"], ["店家或活動", E, "量測噪音並要求改善"], ["改裝車", P, "加強攔查"]],
      back: { "環保局": ["是人群喧嘩，不是機器或喇叭", P], "警察局": ["聲音來自店家設備", E] } },
    { q1: "是哪一種？", q2: "停多久了？", lv: ["不到一個月", "一到三個月", "超過三個月"], viz: "bars", time: "day",
      see: [["沒有車牌", E, "公告後移走"], ["有車牌但很久沒動", P, "通知車主並移走"]],
      back: { "環保局": ["車子還有車牌，要先通知車主", P], "警察局": ["車牌已經註銷，算廢棄車", E] } },
    { q1: "被什麼占用？", q2: "還走得過去嗎？", lv: ["勉強能過", "要走到車道上", "輪椅推車過不去"], viz: "bars", time: "peak",
      see: [["機車停滿", P, "加強取締"], ["攤位或貨物", P, "勸導並取締"], ["施工圍籬", "工務局", "要求圍籬退縮"]],
      back: { "警察局": ["是騎樓高低不平，要先整平", D], "工務局": ["圍籬已經過期，要先移除", D] } }
  ];
  /* 每一類市府怎麼分工：交通要挑、要會勘；其他三類誰管很清楚，隨到隨派 */
  var FLOW = [
    { name: "每月挑選，常要會勘", how: "同一個路口常牽涉好幾個單位，要先研究再改。每區每月前 3 名，加上最近突然變多的急件。" },
    { name: "隨到隨派", how: "坑洞、水溝不用等每月名單。市民選了「看起來像什麼」，就知道該派給養工處、環保局還是管線單位。" },
    { name: "隨到隨派", how: "大多由養工處處理，鄰里公園可能是區公所。一到就派，反映人數多、等比較久的先做。" },
    { name: "隨到隨派，分清楚誰管", how: "最容易派錯：工地和店家噪音是環保局，改裝車是警察局；沒車牌的車是環保局，有車牌的是警察局。" }
  ];
  var esc = function (s) { return String(s); };
  function top(o) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; })[0]; }
  function bars(o, note) {
    var m = Math.max.apply(null, Object.keys(o).map(function (k) { return o[k]; }).concat([1]));
    return '<div class="bars">' + Object.keys(o).map(function (k) {
      return '<div class="bar"><div class="lbl"><span>' + esc(k) + (note ? note(k) : "") + '</span><div class="track"><div class="fill" style="width:' + Math.round(o[k] / m * 100) + '%"></div></div></div><span class="v">' + o[k] + "</span></div>";
    }).join("") + "</div>";
  }
  function three(k, lv, draw, h) {  // 三格一起看，最多人選的那格上色
    var t = top(lv);
    return '<div class="v3" role="img" aria-label="' + k.lv.map(function (x) { return x + " " + (lv[x] || 0) + " 人"; }).join("、") + '">' + k.lv.map(function (x, i) {
      return '<div class="' + (x === t ? "on" : "") + '"><svg viewBox="0 0 90 ' + h + '" aria-hidden="true">' + draw(i) + "</svg><b>" + x + "</b><small>" + (lv[x] || 0) + " 人</small></div>";
    }).join("") + "</div>";
  }
  var DRAW = {
    size: function (i) { var r = [9, 20, 31][i]; return '<ellipse cx="45" cy="40" rx="' + r + '" ry="' + r * 0.75 + '" class="f"/><path d="M4 76h82" class="l"/>'; },
    water: function (i) { var y = [70, 58, 34][i]; return '<path d="M36 6v56q0 8 8 8h16q0-8-10-10V6z" class="s"/><rect x="4" y="' + y + '" width="82" height="' + (78 - y) + '" class="f w"/>'; },
    lamp: function (i) { return [[45], [30, 60], [15, 35, 55, 75]][i].map(function (x) { return '<path d="M' + x + ' 76V22h9" class="l"/><circle cx="' + (x + 9) + '" cy="25" r="6" class="f"/>'; }).join(""); }
  };
  function viz(sub, L) {
    var k = KINDS[sub], lv = L.levels || {}, t = top(lv);
    if (!t) return "";
    var body = DRAW[k.viz] ? three(k, lv, DRAW[k.viz], 80)
      : k.viz === "clock" ? '<div class="twocol"><div>' + window.SVGKit.ring24(L.reports.hours, 128) + "</div>" + bars(lv) + "</div>" : bars(lv);
    return '<p class="b-label">' + k.q2.replace("你多半", "大家多半") + (L.reports.concern > 1 ? "最多人說「" + t + "」" : "") + "</p>" + body;
  }
  var HOURS = { peak: [8, 18], day: [9, 15], night: [20, 22], dusk: [17, 20], late: [22, 1] };
  function hours(kind, n) {
    var c = HOURS[kind], w = [], s = 0, i;
    for (i = 0; i < 24; i++) { w[i] = c.reduce(function (a, h) { var d = Math.min(Math.abs(i - h), 24 - Math.abs(i - h)); return a + Math.exp(-d * d / 4); }, 0.02); s += w[i]; }
    var out = w.map(function (x) { return Math.floor(x / s * n); }), left = n - out.reduce(function (a, b) { return a + b; }, 0);
    w.map(function (x, j) { return [x / s * n - out[j], j]; }).sort(function (a, b) { return b[0] - a[0]; }).slice(0, left).forEach(function (x) { out[x[1]] += 1; });
    return out;
  }
  window.Kinds = { list: KINDS, flow: FLOW, viz: viz, bars: bars, hours: hours, top: top };
})();
