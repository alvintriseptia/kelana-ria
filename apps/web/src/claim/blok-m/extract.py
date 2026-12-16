"""Convert the XML extract described in README.md into a public basemap."""
import gzip
import json
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

root = ET.parse(sys.argv[1])
points = {n.get("id"): [round(float(n.get(axis)), 5) for axis in ("lon", "lat")]
          for n in root.findall("node")}
groups = defaultdict(list)
for way in root.findall("way"):
    tags = {t.get("k"): t.get("v") for t in way.findall("tag")}
    path = []
    for ref in way.findall("nd"):
        p = points[ref.get("ref")]
        if not path or path[-1] != p:
            path.append(p)
    if len(path) < 2:
        continue
    road = tags.get("highway", "").removesuffix("_link")
    name = ""
    if "building" in tags:
        kind = "building"
    elif tags.get("leisure") in {"park", "garden", "playground", "pitch"} or tags.get("landuse") in {"forest", "grass"}:
        kind = "park"
    elif tags.get("natural") == "water":
        kind = "water"
    elif tags.get("railway") in {"rail", "subway", "light_rail"}:
        kind = "rail"
    elif tags.get("waterway") in {"river", "canal", "stream"}:
        kind = "river"
    elif road in {"footway", "pedestrian", "steps", "cycleway"}:
        kind = "path"
    elif road in {"primary", "secondary", "tertiary", "residential", "living_street", "service", "busway", "unclassified"}:
        kind = "main" if road in {"primary", "secondary", "tertiary"} else "street"
        name = tags.get("name", "").replace("Jalan ", "Jl. ")
    else:
        continue
    if kind in {"park", "building", "water"}:
        if path[0] != path[-1] or len(path) < 4:
            continue
        path = [path]
    groups[kind, name].append(path)

features = []
for (kind, name), paths in sorted(groups.items()):
    geometry = "MultiPolygon" if kind in {"building", "park", "water"} else "MultiLineString"
    features.append({"type": "Feature", "properties": {"kind": kind, "name": name},
                     "geometry": {"type": geometry, "coordinates": paths}})
Path(__file__).with_name("streets.json.gz").write_bytes(gzip.compress((
    json.dumps({"type": "FeatureCollection", "features": features}, separators=(",", ":")) + "\n").encode(), mtime=0))
