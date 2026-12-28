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
    { q1: "什麼壞了？", q2: "還能用嗎？", lv: ["還能用", "不能用", "會害人受傷"], viz: "bars", time: "day",
      see: [["遊具壞掉", R, "停用並修復遊具"], ["座椅或步道壞掉", D, "修復座椅與步道"], ["護欄或站牌壞掉", R, "更換或扶正"]],
      back: { "工務局養工處": ["這裡是鄰里公園，由區公所管理", D], "區公所": ["這座公園由養工處管理", R] } },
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
  /* 給下一個人認的線索，和市府端分急不急的依據。
     spot：在哪個位置；look：示意資料的外觀描述（和 see 同順序）；danger：選到這些答案就是「今天可能有人受傷」；now：只有回報時才會出現的選項；
     h／t1／t2：臺北市 1999 派工項目及處理時限表（113/8/30 修正）的第一、第二階段，null＝表上沒有這一項。 */
  var ROAD = ["路中間", "靠路邊", "路口轉角", "人行道"];
  var MORE = [
    { spot: ["路口中間", "轉角", "斑馬線旁", "路段中間"], danger: [] },
    { spot: ROAD, danger: ["比機車輪子大"], h: 4, t1: "1 小時內到場，4 小時內先修補", t2: "15 日內回覆",
      look: ["圓圓一個洞，看得到底下的碎石", "長條形，像剛埋過管線", "整片往下凹，沒有破"] },
    { spot: ["靠路邊", "路口轉角", "住家門前"], danger: ["水溝蓋破掉"], h: 24, t1: "24 小時內約好清疏時間", t2: "7 日內回覆",
      look: ["縫隙塞滿落葉", "水泥蓋裂成兩半", "水是黑的，不會流"] },
    { spot: ROAD, danger: ["小腿以上"], h: 24, t1: "24 小時內初步會勘", t2: "14 日內回覆",
      look: ["排水孔上面蓋著落葉", "整條路都積水", "只有靠牆這一側積水"] },
    { spot: ROAD, danger: ["差點摔車", "蓋子不見了"], now: [["蓋子不見了", U, "先圍起來，再補上蓋子"]], h: 4, t1: "1 小時內到場，4 小時內初步處理", t2: "15 日內回覆",
      look: ["蓋子比路面高一點", "蓋子四周凹一圈", "車子壓過會喀一聲"] },
    { spot: ["靠路邊", "路口轉角", "巷子裡"], danger: [], h: 48, t1: "48 小時內初步檢修", t2: "換線路 3 日、整支壞掉 7 日內回覆",
      look: ["整晚都沒亮", "亮幾秒就暗掉", "燈被樹葉包住"] },
    { spot: ["公園裡", "人行道旁", "靠路邊"], danger: ["會害人受傷"], h: null, look: ["溜滑梯旁圍著膠帶", "石板翹起來", "鐵片翹出來"] },
    { spot: ROAD, danger: ["看起來快倒了"], h: 4, t1: "2 小時內到場，4 小時內修剪或移開", t2: "7 日內回覆",
      look: ["樹枝垂到人的高度", "紅燈被葉子遮住一半", "樹幹往路邊斜"] },
    { spot: ["靠路邊", "空地", "電線桿下"], danger: [], h: 4, t1: "下午 4 點前通報，4 小時內清完", t2: "",
      look: ["一堆塑膠袋", "有一張床墊和櫃子", "草叢裡有積水的桶子"] },
    { spot: ["馬路上", "店面", "工地"], danger: [], h: 3, t1: "3 小時內到場稽查", t2: "7 日內回覆",
      look: ["打樁的聲音", "音樂和麥克風", "排氣管很大聲，來回騎"] },
    { spot: ["靠路邊", "停車格", "空地"], danger: [], h: null, look: ["灰塵很厚，輪胎沒氣", "車上都是落葉，位置沒變過"] },
    { spot: ["騎樓", "人行道"], danger: [], h: null, look: ["機車停成兩排", "貨架擺到柱子外面", "圍籬占掉整個人行道"] }
  ];
  /* 後來補的選項。示意資料的前幾名不變，只多幾個人選到；now 的只有回報時才出現。單位對照是示意。 */
  var EXTRA = { 1: [["路面裂開", R, "刨除並重新鋪面"], ["路面鼓起來", R, "刨平並重新鋪面"]], 2: [["有汙水或油", E, "清除並查來源"]], 4: [["蓋子裂開", U, "更換蓋子"]],
    5: [["太暗或燈太少", R, "評估加燈"]], 6: [["公廁壞掉", D, "修復公廁"], ["地磚翹起來", R, "重新鋪平地磚"]], 7: [["樹根頂起路面", R, "修整樹根並鋪平路面"], ["落葉很多", E, "清掃落葉"]],
    8: [["狗大便", E, "清除並加強稽查"], ["油漬或汙水", E, "清洗路面並查來源"]], 9: [["冷氣或抽風機", E, "量測噪音並要求改善"], ["鄰居", P, "到場勸導"], ["廟會或鞭炮", E, "到場稽查並要求改善"]],
    10: [["廢棄腳踏車", E, "公告後移走"]], 11: [["盆栽或雜物", E, "勸導並清走"], ["招牌", D, "要求移開招牌"]] };
  MORE[2].danger.push("水溝蓋不見了"); MORE[2].now = [["水溝蓋不見了", R, "先圍起來，再補上水溝蓋"]];
  MORE[3].danger.push("地下道積水"); MORE[3].now = [["地下道積水", R, "先封閉，再抽水"]];
  MORE[5].danger.push("電線外露或燈桿歪"); MORE[5].now = [["電線外露或燈桿歪", R, "先斷電，再修復"]];
  MORE[9].spot2 = ["住家"]; MORE[8].spot2 = ["人行道", "水溝邊"];
  /* 都不符合：市民自己寫，市府看過再決定派給誰 */
  var OTHER = "其他", WAIT = "待分派";
  KINDS.forEach(function (k, i) { k.base = (k.see || []).slice(); k.extra = EXTRA[i] || []; if (k.see) k.see = k.see.concat(k.extra); });
  KINDS.forEach(function (k, i) { Object.keys(MORE[i]).forEach(function (x) { k[x] = MORE[i][x]; }); });
  /* 每一類市府怎麼分工：交通要挑、要會勘；其他兩類誰管很清楚，隨到隨派 */
  var FLOW = [
    { name: "每月挑選，常要會勘", how: "同一個路口常牽涉好幾個單位，要先研究再改。每區每月前 3 名，加上急件。" },
    { name: "隨到隨派", how: "坑洞、路燈、路樹不用等每月名單。市民選了「看起來像什麼」，就知道該派給養工處、環保局還是管線單位。先做今天可能有人受傷的。" },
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
  window.Kinds = { OTHER: OTHER, WAIT: WAIT, list: KINDS, flow: FLOW, viz: viz, bars: bars, hours: hours, top: top };
})();
