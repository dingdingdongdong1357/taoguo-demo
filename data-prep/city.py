"""全桃園地圖的資料（data/city/*）。

真實資料：13 區與里的界線、道路、學校、醫院、公園（OpenStreetMap, ODbL）；路口三年事故件數（分析/輸出/全桃園路口_OSM.csv）。
示意資料：points.json 的每一筆通報（位置落在真實道路或公園上，但內容、人數、進度都是用固定亂數種子產生的）。
原始檔放在 data-prep/raw/（不進 git）：osm_admin.json、osm_places.json；道路用 ../分析/資料_osm/osm_taoyuan_roads.json。

用法：python data-prep/city.py
"""
import csv, json, math, random, re, sys
from collections import Counter, defaultdict
from pathlib import Path
from shapely.geometry import LineString, MultiPoint, Point, Polygon, mapping
from shapely.ops import polygonize, unary_union
from shapely.strtree import STRtree

sys.stdout.reconfigure(encoding="utf-8")
HERE = Path(__file__).resolve().parent
RAW, ROOT = HERE / "raw", HERE.parent
AN = ROOT.parent / "分析"
OUT = ROOT / "data" / "city"
OUT.mkdir(exist_ok=True)
rnd = random.Random(20261228)
LAT0 = 24.95
MX, MY = 111320 * math.cos(math.radians(LAT0)), 110540
NEAR_M = 150   # 學校、醫院「附近」：離校園或院區邊界 150 公尺內
xy = lambda lon, lat: ((lon - 121.2) * MX, (lat - LAT0) * MY)
ll = lambda x, y: (round(x / MX + 121.2, 5), round(y / MY + LAT0, 5))
load = lambda p: json.loads(Path(p).read_text(encoding="utf-8"))["elements"]


def dump(name, obj):
    p = OUT / name
    p.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8", newline="\n")
    print(f"{name}: {p.stat().st_size / 1024:.0f} KB")


def shape_of(el):
    """OSM 的 way／relation 轉成平面座標的多邊形；node 轉成點"""
    if el["type"] == "node":
        return Point(xy(el["lon"], el["lat"]))
    if el["type"] == "way":
        c = [xy(p["lon"], p["lat"]) for p in el["geometry"]]
        return Polygon(c).buffer(0) if len(c) >= 4 else LineString(c)
    outer = [LineString([xy(p["lon"], p["lat"]) for p in m["geometry"] if p]) for m in el["members"]
             if m["type"] == "way" and m.get("role") in ("outer", "") and len(m.get("geometry") or []) > 1]
    polys = list(polygonize(unary_union(outer)))
    return unary_union(polys) if polys else unary_union(outer)


def geo(g, tol):
    g = g.simplify(tol)
    parts = [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon"]
    return {"type": "MultiPolygon", "coordinates": [[[ll(*c) for c in p.exterior.coords]] for p in parts]}


# ---------- 行政區、里 ----------
adm = [e for e in load(RAW / "osm_admin.json") if e["type"] == "relation"]
dist = sorted([(e["tags"]["name"], shape_of(e)) for e in adm if e["tags"]["admin_level"] == "7"], key=lambda t: t[0])
assert len(dist) == 13, len(dist)
vill, broken = [], []
for e in adm:
    if e["tags"]["admin_level"] != "9":
        continue
    g = shape_of(e)
    if g.area == 0:
        broken.append((e["tags"]["name"], g)); continue
    c = g.representative_point()
    d = next((i for i, (_, dg) in enumerate(dist) if dg.contains(c)), None)
    if d is not None:
        vill.append((e["tags"]["name"], d, g))
gap = unary_union([g for _, g in dist]).difference(unary_union([v[2] for v in vill]).buffer(1))
merged = {}
for n, line in broken:   # OSM 上界線有缺口的里：用「區扣掉其他里」剩下的那一塊補回來；兩個里落在同一塊就合成一個選項
    part = max(getattr(gap, "geoms", [gap]), key=lambda q: q.buffer(3).intersection(line).length)
    merged.setdefault(part.wkt, [part, []])[1].append(n)
for part, names in merged.values():
    c = part.representative_point()
    vill.append(("、".join(sorted(names)), next(i for i, (_, dg) in enumerate(dist) if dg.contains(c)), part.buffer(1)))
    print("補回：", vill[-1][0], round(part.area / 1e6, 2), "平方公里")
vill.sort(key=lambda v: (v[1], v[0]))
dup = [k for k, n in Counter((v[0], v[1]) for v in vill).items() if n > 1]
print("區", len(dist), "里", len(vill), "同區同名", dup)
vtree = STRtree([v[2] for v in vill])
dtree = STRtree([d[1] for d in dist])


def village_at(p):
    hit = [i for i in vtree.query(p) if vill[i][2].covers(p)]
    return int(hit[0]) if hit else int(vtree.nearest(p))


feats = [{"type": "Feature", "properties": {"k": "d", "i": i, "name": n}, "geometry": geo(g, 25)} for i, (n, g) in enumerate(dist)]
feats += [{"type": "Feature", "properties": {"k": "v", "i": i, "d": v[1], "name": v[0]}, "geometry": geo(v[2], 12)} for i, v in enumerate(vill)]
dump("admin.geojson", {"type": "FeatureCollection", "features": feats})


def box(g):
    a, b, c, d = g.bounds
    return [*ll(a, b), *ll(c, d)]


# ---------- 學校、醫院、公園 ----------
SCHOOL = re.compile(r"國小|國中|高中|小學|中學|高商|家商|高工|農工|工商|附工|壢中|特殊教育學校|美國學校")
NOT_SCHOOL = re.compile(r"體驗教學中心|游泳")
NOT_HOSP = re.compile(r"護理之家|組合屋|門診中心|園區")
places, parks = [], []
for e in load(RAW / "osm_places.json"):
    t, g = e["tags"], shape_of(e)
    name = t.get("name", "")
    if not dtree.query(g.representative_point(), predicate="within").size:
        continue
    if t.get("amenity") == "school" and SCHOOL.search(name) and not NOT_SCHOOL.search(name):
        places.append((name, "s", g))
    elif t.get("amenity") == "hospital" and not NOT_HOSP.search(name):
        places.append((name, "h", g))
    elif t.get("leisure") == "park" and name:
        parks.append((name, g))
places.sort(key=lambda p: (p[1], p[0]))
print("學校", sum(p[1] == "s" for p in places), "醫院", sum(p[1] == "h" for p in places), "公園", len(parks))
ptree = STRtree([p[2] for p in places])


def near(p):
    """最近的學校、醫院（150 公尺內）→ [學校編號或 -1, 醫院編號或 -1]"""
    r = {"s": (-1, 1e9), "h": (-1, 1e9)}
    for i in ptree.query(p, predicate="dwithin", distance=NEAR_M):
        k, dd = places[i][1], places[i][2].distance(p)
        if dd < r[k][1]:
            r[k] = (int(i), dd)
    return [r["s"][0], r["h"][0]]


# ---------- 路口（真實事故） ----------
demo = json.loads((ROOT / "data" / "locations.json").read_text(encoding="utf-8"))
inter, dropped, lost = [], 0, 0
for r in csv.DictReader((AN / "輸出" / "全桃園路口_OSM.csv").open(encoding="utf-8-sig")):
    lon, lat = float(r["lon"]), float(r["lat"])
    p = Point(xy(lon, lat))
    if not dtree.query(p, predicate="within").size:
        dropped += 1; lost += int(r["事故_2023_2025"]); continue
    inter.append([r["路口"], round(lon, 5), round(lat, 5), int(r["事故_2023_2025"]), int(r["A1_2023_2025"]), village_at(p), *near(p), ""])
print("路口", len(inter), "界外", dropped, "界外事故", lost)
ipts = [Point(xy(r[1], r[2])) for r in inter]
itree = STRtree(ipts)
tags = {}
for L in demo:   # 中壢 29 個示範路口：連到完整小檔案，兩邊的事故件數用同一個數字
    p = Point(xy(L["lon"], L["lat"]))
    cand = sorted((ipts[k].distance(p), int(k)) for k in itree.query(p, predicate="dwithin", distance=130))
    same = [k for _, k in cand if set(L["name"].split("／")) <= set(inter[k][0].split("／"))]
    i = same[0] if same else cand[0][1]
    if not same:
        print("名稱不同：", L["name"], "→", inter[i][0], round(ipts[i].distance(p)))
    assert not inter[i][8], L["name"]
    inter[i][8] = L["id"]; inter[i][0] = L["name"]
    inter[i][3], inter[i][4] = L["real"]["acc_recent"], L["real"]["a1_recent"]
    s, h = near(p)
    tags[L["id"]] = [places[s][0] if s >= 0 else "", places[h][0] if h >= 0 else ""]
dump("inters.json", inter)
dump("near.json", tags)
print("學校附近路口", sum(r[6] >= 0 for r in inter), "醫院附近路口", sum(r[7] >= 0 for r in inter), "示範區", sum(bool(t[0]) for t in tags.values()), sum(bool(t[1]) for t in tags.values()))

# ---------- 道路 ----------
RANK = {"motorway": 6, "trunk": 5, "primary": 5, "secondary": 4, "tertiary": 3, "unclassified": 2, "residential": 1, "living_street": 1, "pedestrian": 1}
major, minor, spots = [], defaultdict(list), defaultdict(list)
for e in load(AN / "資料_osm" / "osm_taoyuan_roads.json"):
    hw = e.get("tags", {}).get("highway")
    if hw not in RANK or len(e.get("geometry") or []) < 2:
        continue
    line = LineString([xy(p["lon"], p["lat"]) for p in e["geometry"]])
    mid = line.interpolate(0.5, normalized=True)
    hit = dtree.query(mid, predicate="within")
    if not hit.size:
        continue
    name, rank = e["tags"].get("name", ""), RANK[hw]
    big = rank >= 4
    f = {"type": "Feature", "properties": {"kind": "road", "rank": rank, "name": name},
         "geometry": {"type": "LineString", "coordinates": [ll(*c) for c in line.simplify(10 if big else 4).coords]}}
    if big:
        major.append(f)
    else:
        minor[int(hit[0])].append(f)
    if name and 1 <= rank <= 5:
        n = max(1, int(line.length // 60))
        for k in range(n):
            q = line.interpolate((k + 0.5) / n, normalized=True)
            spots[village_at(q)].append((q, name))
dump("major.geojson", {"type": "FeatureCollection", "features": major})
for d in range(13):
    dump(f"minor-{d}.geojson", {"type": "FeatureCollection", "features": minor[d]})

# ---------- 通報（示意） ----------
# 三類看「出了什麼事」，不看地點（公園是地點，不是問題）；r＝幾公尺內的同一種問題算同一處
GROUPS = [
    {"name": "交通安全", "icon": "⚠️", "color": "#C2410C", "hint": "沒東西壞，但很危險"},
    {"name": "道路與設施", "icon": "🛠️", "color": "#1D5C8A", "hint": "有東西壞了"},
    {"name": "環境", "icon": "🗑️", "color": "#7B4E9E", "hint": "髒亂、噪音、占用"},
]
SUBS = [[0, "差點出事", 35, 0], [1, "路面坑洞", 30, 5], [1, "水溝不通", 30, 4], [1, "積水淹水", 50, 2], [1, "人孔蓋不平", 20, 2],
        [1, "路燈不亮", 15, 6], [1, "公共設施壞掉", 30, 0], [1, "路樹擋住或傾倒", 20, 2],
        [2, "髒亂垃圾", 50, 4], [2, "噪音", 100, 3], [2, "廢棄車輛", 30, 2], [2, "占用騎樓人行道", 30, 3]]
STATUS = ["收集中", "已收到", "處理中", "已排程", "已完成"]
pts, grid = [], defaultdict(list)


def add(sub, p, v, place, n, status=None, demo_id=""):
    r = SUBS[sub][2]
    if any(q.distance(p) <= r for q in grid[sub]):
        return False
    grid[sub].append(p)
    age = rnd.randint(3, 270)
    if status is None:
        x = rnd.random() + min(age, 180) / 360 - 0.1
        status = 0 if n < 3 and x < 0.75 else 1 if x < 0.35 else 2 if x < 0.55 else 3 if x < 0.72 else 4
    took = rnd.randint(3, max(4, min(age, 90))) if status == 4 else 0
    pts.append([sub, *ll(p.x, p.y), v, place, n, age, status, took, *near(p), demo_id])
    return True


STAGE = {"收集中": 0, "已收到": 1, "現勘中": 2, "已排程": 3, "改善中": 3, "已改善": 4}
for i, r in enumerate(inter):
    if r[8]:
        L = next(x for x in demo if x["id"] == r[8])
        add(0, ipts[i], r[5], r[0], L["reports"]["concern"], STAGE[L["stage"]], r[8])
crowd = lambda: max(1, min(40, int(rnd.paretovariate(0.95))))
for i in rnd.sample(range(len(inter)), 700):
    if not inter[i][8]:
        add(0, ipts[i], inter[i][5], inter[i][0], crowd())
kinds = [i for i, s in enumerate(SUBS) for _ in range(s[3])]
for v in range(len(vill)):
    if not spots[v]:
        continue
    for _ in range(min(16, round(rnd.gammavariate(1.6, 2.4)))):
        q, name = rnd.choice(spots[v])
        add(rnd.choice(kinds), q, v, name, crowd())
for name, g in parks:
    p = g.representative_point()
    if rnd.random() < 0.3:
        add(6, p, village_at(p), name, crowd())
# 一部分完工案件往前推到去年，並放幾個「修好又壞」的地方（示意）。用另一組亂數，前面的點不會變
r2 = random.Random(20261229)
# 道路與設施、環境是隨到隨派：多數很快修好，等派案的只有剛收到的（時限參考 js/kinds.js 的 h，單位小時）
H = [None, 4, 24, 24, 4, 48, None, 4, 4, 3, None, None]
r3 = random.Random(20261230)
for p in pts:
    if not p[0] or p[11]:
        continue
    h, u = H[p[0]], r3.random()
    fast = h and h <= 48
    if p[7] < 4 and u < 0.6:
        p[7] = 4
        p[8] = r3.randint(1, 6) if fast else r3.randint(5, 45)
        p[6] = p[8] + r3.randint(0, 250)
    elif p[7] < 4:
        p[7] = 1 if u < 0.7 else 2 if u < 0.85 else 3
        p[6] = ((0 if r3.random() < 0.85 else 1 + h // 24) if h else r3.randint(0, 6)) if p[7] == 1 else r3.randint(1, 14) if p[7] == 2 and fast else r3.randint(5, 60)
    else:
        t = r3.randint(1, 8) if fast else r3.randint(5, 45)
        p[6], p[8] = max(t, p[6] - p[8] + t), t
for p in pts:
    if p[7] == 4 and not p[11] and r2.random() < 0.3:
        p[6] += r2.randint(60, 330)
fixed = [p for p in pts if p[7] == 4 and p[0] and not p[11] and 45 < p[6] - p[8] < 400]
for p in r2.sample(fixed, 45):
    pts.append([p[0], round(p[1] + 0.00003, 5), p[2], p[3], p[4], r2.randint(1, 9), r2.randint(2, 14), 2, 0, p[9], p[10], ""])
dump("points.json", pts)
print("通報", len(pts), Counter(GROUPS[SUBS[p[0]][0]]["name"] for p in pts), Counter(STATUS[p[7]] for p in pts))

dump("base.json", {
    "districts": [{"name": n, "bbox": box(g), "c": ll(*g.representative_point().coords[0])} for n, g in dist],
    "villages": [[v[0], v[1], *box(v[2])] for v in vill],
    "places": [[n, k, *ll(*g.representative_point().coords[0])] for n, k, g in places],
    "groups": GROUPS, "subs": [s[:3] for s in SUBS], "status": STATUS, "near_m": NEAR_M,
    "bbox": box(unary_union([g for _, g in dist])), "asof": "2026-09-30"})
print("合計", round(sum(p.stat().st_size for p in OUT.glob("*")) / 1e6, 2), "MB")
