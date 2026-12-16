"""Create a focused Wankhede-area extract from the original OSM GeoJSON."""

import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "export (1).geojson"
OUTPUT = ROOT / "public" / "data" / "wankhede_osm.geojson"
ORIGIN_LON = 72.82573105
ORIGIN_LAT = 18.9385473
RADIUS_METERS = 1500
METERS_PER_LAT = 111320
METERS_PER_LON = METERS_PER_LAT * math.cos(math.radians(ORIGIN_LAT))


def local(point):
    lon, lat = point[:2]
    return (lon - ORIGIN_LON) * METERS_PER_LON, (lat - ORIGIN_LAT) * METERS_PER_LAT


def geographic(point):
    x, z = point
    return [ORIGIN_LON + x / METERS_PER_LON, ORIGIN_LAT + z / METERS_PER_LAT]


def clip_segment(a, b):
    """Clip a line segment to the square local scene bounds."""
    dx, dz = b[0] - a[0], b[1] - a[1]
    lower, upper = 0.0, 1.0
    for p, q in (
        (-dx, a[0] + RADIUS_METERS),
        (dx, RADIUS_METERS - a[0]),
        (-dz, a[1] + RADIUS_METERS),
        (dz, RADIUS_METERS - a[1]),
    ):
        if p == 0:
            if q < 0:
                return None
            continue
        ratio = q / p
        if p < 0:
            lower = max(lower, ratio)
        else:
            upper = min(upper, ratio)
        if lower > upper:
            return None
    return (
        (a[0] + lower * dx, a[1] + lower * dz),
        (a[0] + upper * dx, a[1] + upper * dz),
    )


def clip_line(coordinates):
    if len(coordinates) < 2:
        return []
    points = [local(p) for p in coordinates]
    result = []
    current = []
    for a, b in zip(points, points[1:]):
        clipped = clip_segment(a, b)
        if clipped is None:
            if len(current) > 1:
                result.append(current)
            current = []
            continue
        start, end = clipped
        if not current or math.dist(current[-1], start) > 0.01:
            if len(current) > 1:
                result.append(current)
            current = [start]
        current.append(end)
        if end != b and len(current) > 1:
            result.append(current)
            current = []
    if len(current) > 1:
        result.append(current)
    return result


def geometry_points(geometry):
    kind, coordinates = geometry["type"], geometry["coordinates"]
    if kind == "Point":
        return [coordinates]
    if kind in ("LineString", "MultiPoint"):
        return coordinates
    if kind == "Polygon":
        return [point for ring in coordinates for point in ring]
    if kind == "MultiLineString":
        return [point for line in coordinates for point in line]
    if kind == "MultiPolygon":
        return [point for polygon in coordinates for ring in polygon for point in ring]
    return []


def clip_polygon_ring(ring):
    output = [local(point) for point in ring]
    for axis, bound, keep_greater in (
        (0, -RADIUS_METERS, True),
        (0, RADIUS_METERS, False),
        (1, -RADIUS_METERS, True),
        (1, RADIUS_METERS, False),
    ):
        if not output:
            break
        source = output
        output = []

        def inside(point):
            return point[axis] >= bound if keep_greater else point[axis] <= bound

        previous = source[-1]
        for current in source:
            prev_inside, curr_inside = inside(previous), inside(current)
            if curr_inside != prev_inside:
                delta = current[axis] - previous[axis]
                t = (bound - previous[axis]) / delta if delta else 0
                cross = (
                    previous[0] + t * (current[0] - previous[0]),
                    previous[1] + t * (current[1] - previous[1]),
                )
                output.append(cross)
            if curr_inside:
                output.append(current)
            previous = current
    if len(output) < 3:
        return []
    if output[0] != output[-1]:
        output.append(output[0])
    return [geographic(point) for point in output]


def clip_polygon(polygon):
    outer = clip_polygon_ring(polygon[0]) if polygon else []
    if not outer:
        return []
    holes = [clipped for ring in polygon[1:] if (clipped := clip_polygon_ring(ring))]
    return [outer, *holes]


def crop_feature(feature):
    geometry = feature.get("geometry")
    if not geometry:
        return None
    kind, coords = geometry["type"], geometry["coordinates"]
    if kind == "Point":
        x, z = local(coords)
        return feature if abs(x) <= RADIUS_METERS and abs(z) <= RADIUS_METERS else None
    if kind == "LineString":
        lines = clip_line(coords)
        if not lines:
            return None
        updated = dict(feature)
        updated["geometry"] = {
            "type": "LineString" if len(lines) == 1 else "MultiLineString",
            "coordinates": [geographic(point) for point in lines[0]] if len(lines) == 1
            else [[geographic(point) for point in line] for line in lines],
        }
        return updated
    if kind == "MultiLineString":
        lines = [line for path in coords for line in clip_line(path)]
        if not lines:
            return None
        updated = dict(feature)
        updated["geometry"] = {
            "type": "MultiLineString",
            "coordinates": [[geographic(point) for point in line] for line in lines],
        }
        return updated
    if kind == "Polygon":
        polygon = clip_polygon(coords)
        if not polygon:
            return None
        updated = dict(feature)
        updated["geometry"] = {"type": "Polygon", "coordinates": polygon}
        return updated
    if kind == "MultiPolygon":
        polygons = [result for part in coords if (result := clip_polygon(part))]
        if not polygons:
            return None
        updated = dict(feature)
        updated["geometry"] = {"type": "MultiPolygon", "coordinates": polygons}
        return updated
    if kind == "MultiPoint":
        points = [
            point for point in coords
            if abs(local(point)[0]) <= RADIUS_METERS and abs(local(point)[1]) <= RADIUS_METERS
        ]
        if not points:
            return None
        updated = dict(feature)
        updated["geometry"] = {"type": kind, "coordinates": points}
        return updated
    return None


def main():
    source = json.loads(SOURCE.read_text(encoding="utf-8"))
    features = [result for feature in source["features"] if (result := crop_feature(feature))]
    output = {
        "type": "FeatureCollection",
        "generator": source.get("generator"),
        "copyright": source.get("copyright"),
        "timestamp": source.get("timestamp"),
        "features": features,
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(output, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(features)} local features to {OUTPUT} ({OUTPUT.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
