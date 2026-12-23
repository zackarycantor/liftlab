# Builds approximate market areas from us-atlas counties (pre-projected, Albers USA, 975x610).
# Usage: python tools/build_areas.py counties-albers-10m.json js/data.js js/mapdata.js
# (counties-albers-10m.json from the us-atlas package, version 3)
import json, math, re, sys
src, datajs, out = sys.argv[1], sys.argv[2], sys.argv[3]
T = json.load(open(src, encoding="utf-8"))
sc, tr = T["transform"]["scale"], T["transform"]["translate"]
arcs = []
for a in T["arcs"]:
    x = y = 0; pts = []
    for dx, dy in a:
        x += dx; y += dy; pts.append((x*sc[0]+tr[0], y*sc[1]+tr[1]))
    arcs.append(pts)
def arc_pts(i): return arcs[i] if i >= 0 else arcs[~i][::-1]
def polys(g):
    return [g["arcs"]] if g["type"] == "Polygon" else (g["arcs"] if g["type"] == "MultiPolygon" else [])
def ring_pts(ring):
    pts = []
    for i in ring: pts += arc_pts(i)[(1 if pts else 0):]
    return pts
def area_centroid(pts):
    A = cx = cy = 0
    for (x0,y0),(x1,y1) in zip(pts, pts[1:]+pts[:1]):
        f = x0*y1-x1*y0; A += f; cx += (x0+x1)*f; cy += (y0+y1)*f
    return (abs(A)/2, (cx/(3*A), cy/(3*A))) if A else (0, pts[0])
# metro coordinates from data.js
js = open(datajs, encoding="utf-8").read()
coords = {m.group(1): (float(m.group(2)), float(m.group(3))) for m in re.finditer(r'"([^"]+)": \[(-?[\d.]+), (-?[\d.]+)\]', js[js.index("MARKET_COORDS"):])}
# d3.geoAlbersUsa lower-48 projection: albers, scale 1300, translate [487.5, 305]
r = math.radians
p0, p1 = r(29.5), r(45.5); sy0 = math.sin(p0); n = (sy0 + math.sin(p1))/2; c = 1 + sy0*(2*n - sy0); r0 = math.sqrt(c)/n
def raw(lam, phi):
    rr = math.sqrt(c - 2*n*math.sin(phi))/n; lam *= n
    return rr*math.sin(lam), r0 - rr*math.cos(lam)
k = 1300; cxr, cyr = raw(r(-0.6), r(38.7)); dx = 487.5 - k*cxr; dy = 305 + k*cyr
def proj(lat, lon):
    x, y = raw(r(lon + 96), r(lat)); return dx + k*x, dy - k*y
mp = {name: proj(*ll) for name, ll in coords.items()}
# assign counties to the nearest metro within LIMIT (about 150 miles)
LIMIT = 49
group = {}
for g in T["objects"]["counties"]["geometries"]:
    best = max((area_centroid(ring_pts(p[0])) for p in polys(g)), key=lambda t: t[0])[1]
    name, d = min(((m, math.dist(best, xy)) for m, xy in mp.items()), key=lambda t: t[1])
    group.setdefault(name if d <= LIMIT else None, []).append(g)
sd = proj(32.72, -117.16)
sdc = [g for g in T["objects"]["counties"]["geometries"] if g["id"] == "06073"][0]
print("San Diego metro", [round(v,1) for v in sd], "county centroid", [round(v,1) for v in area_centroid(ring_pts(polys(sdc)[0][0]))[1]])
# merge a set of polygons: keep arcs used once, then chain them into rings
def merged_rings(geoms):
    use = {}
    for g in geoms:
        for p in polys(g):
            for ring in p:
                for i in ring:
                    j = i if i >= 0 else ~i; use[j] = use.get(j, 0) + 1
    segs = []
    for g in geoms:
        for p in polys(g):
            for ring in p:
                for i in ring:
                    if use[i if i >= 0 else ~i] == 1: segs.append(arc_pts(i))
    key = lambda pt: (round(pt[0], 6), round(pt[1], 6))
    starts = {}
    for s in segs: starts.setdefault(key(s[0]), []).append(s)
    used = set(); rings = []
    for s in segs:
        if id(s) in used: continue
        ring = list(s); used.add(id(s))
        while key(ring[-1]) != key(ring[0]):
            nxt = next((t for t in starts.get(key(ring[-1]), []) if id(t) not in used), None)
            if nxt is None: break
            used.add(id(nxt)); ring += nxt[1:]
        rings.append(ring)
    return rings
def simplify(pts, tol=0.6):
    if len(pts) < 4: return pts
    keep = [pts[0]]
    for p in pts[1:-1]:
        if math.dist(p, keep[-1]) >= tol: keep.append(p)
    keep.append(pts[-1]); return keep
def path(rings):
    out = []
    for ring in rings:
        pts = simplify(ring)
        if len(pts) < 3: continue
        out.append("M" + "L".join(f"{x:.1f},{y:.1f}" for x, y in pts) + "Z")
    return "".join(out)
areas = {name: path(merged_rings(gs)) for name, gs in group.items() if name}
missing = [m for m in coords if m not in areas]
nation = path(merged_rings(T["objects"]["nation"]["geometries"]))
# interior state borders: arcs shared by two states
cnt = {}
for g in T["objects"]["states"]["geometries"]:
    seen = set()
    for p in polys(g):
        for ring in p:
            for i in ring: seen.add(i if i >= 0 else ~i)
    for j in seen: cnt[j] = cnt.get(j, 0) + 1
borders = "".join("M" + "L".join(f"{x:.1f},{y:.1f}" for x, y in simplify(arcs[j])) for j, v in cnt.items() if v > 1)
res = {"viewBox": [0, 0, 975, 610], "nation": nation, "borders": borders, "areas": areas,
       "centers": {m: [round(x, 1), round(y, 1)] for m, (x, y) in mp.items()}}
body = json.dumps(res, separators=(",", ":"))
open(out, "w", encoding="utf-8", newline="").write(
  "// Approximate market areas for the demo map. Built from US Census county shapes via us-atlas\n"
  "// (Copyright 2013-2019 Michael Bostock, ISC license). Each county within about 150 miles of one of the\n"
  "// 60 demo metros joins the nearest one. These are not Nielsen DMA boundaries.\n"
  "export const MAP = " + body + ";\n")
print("areas", len(areas), "missing", missing, "outside counties", len(group.get(None, [])), "bytes", len(body))
