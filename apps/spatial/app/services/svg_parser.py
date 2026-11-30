"""
INTIVA v2 — Architectural SVG Floorplan to Georeferenced WGS84 GeoJSON Pipeline.

Extracts <polygon>, <rect>, and <path> elements with `id` attributes using
`svgpathtools` and `Shapely`, transforms SVG pixel coordinates into WGS84
(EPSG:4326) via bounding box or affine control points, repairs invalid
geometries with `make_valid`, and computes exact `area_sqm` using dynamic
UTM projection via `pyproj`.
"""

from __future__ import annotations

from dataclasses import dataclass
import math
import re
from typing import Any
import xml.etree.ElementTree as ET

import numpy as np
from pyproj import Transformer
from shapely import make_valid
from shapely.geometry import GeometryCollection, MultiPolygon, Polygon, mapping
from shapely.geometry.polygon import orient
from shapely.ops import transform as shapely_transform
from svgpathtools import Line, parse_path

SUPPORTED_TAGS = {"polygon", "rect", "path"}
CURVE_SAMPLES_PER_SEGMENT = 24
_NUMBER_RE = re.compile(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")
_TRANSFORM_RE = re.compile(r"([a-zA-Z]+)\s*\(([^)]*)\)")


class SvgParseError(ValueError):
    """Raised when an SVG floorplan or georeferencing payload is invalid."""


@dataclass(frozen=True)
class AnchorPointData:
    svg_x: float
    svg_y: float
    lon: float
    lat: float


@dataclass(frozen=True)
class ExtractedShape:
    svg_polygon_id: str
    element_tag: str
    name: str | None
    polygon_svg: Polygon


def _strip_ns(tag: str) -> str:
    if "}" in tag:
        return tag.split("}", 1)[1]
    return tag


def _parse_float(value: str | None, default: float = 0.0) -> float:
    if value is None:
        return default
    match = _NUMBER_RE.search(value.strip())
    if not match:
        return default
    return float(match.group(0))


def _identity_matrix() -> np.ndarray:
    return np.eye(3, dtype=float)


def _parse_transform(transform_str: str | None) -> np.ndarray:
    """Parse an SVG `transform` attribute into a 3x3 homogeneous affine matrix."""
    if not transform_str:
        return _identity_matrix()

    mat = _identity_matrix()
    for func_name, args_str in _TRANSFORM_RE.findall(transform_str):
        nums = [float(n) for n in _NUMBER_RE.findall(args_str)]
        fn = func_name.lower()
        step = _identity_matrix()

        if fn == "translate" and len(nums) >= 1:
            tx = nums[0]
            ty = nums[1] if len(nums) >= 2 else 0.0
            step = np.array([[1.0, 0.0, tx], [0.0, 1.0, ty], [0.0, 0.0, 1.0]], dtype=float)
        elif fn == "scale" and len(nums) >= 1:
            sx = nums[0]
            sy = nums[1] if len(nums) >= 2 else sx
            step = np.array([[sx, 0.0, 0.0], [0.0, sy, 0.0], [0.0, 0.0, 1.0]], dtype=float)
        elif fn == "rotate" and len(nums) >= 1:
            rad = math.radians(nums[0])
            cos_a, sin_a = math.cos(rad), math.sin(rad)
            rot = np.array([[cos_a, -sin_a, 0.0], [sin_a, cos_a, 0.0], [0.0, 0.0, 1.0]], dtype=float)
            if len(nums) >= 3:
                cx, cy = nums[1], nums[2]
                t1 = np.array([[1.0, 0.0, cx], [0.0, 1.0, cy], [0.0, 0.0, 1.0]], dtype=float)
                t2 = np.array([[1.0, 0.0, -cx], [0.0, 1.0, -cy], [0.0, 0.0, 1.0]], dtype=float)
                step = t1 @ rot @ t2
            else:
                step = rot
        elif fn == "matrix" and len(nums) >= 6:
            a, b, c, d, e, f = nums[:6]
            step = np.array([[a, c, e], [b, d, f], [0.0, 0.0, 1.0]], dtype=float)

        mat = mat @ step

    return mat


def _apply_matrix_to_coords(coords: list[tuple[float, float]], mat: np.ndarray) -> list[tuple[float, float]]:
    if np.allclose(mat, np.eye(3)):
        return coords
    out: list[tuple[float, float]] = []
    for x, y in coords:
        nx = float(mat[0, 0] * x + mat[0, 1] * y + mat[0, 2])
        ny = float(mat[1, 0] * x + mat[1, 1] * y + mat[1, 2])
        out.append((nx, ny))
    return out


def _apply_matrix_to_polygon(poly: Polygon, mat: np.ndarray) -> Polygon:
    if np.allclose(mat, np.eye(3)):
        return poly
    ext = _apply_matrix_to_coords(list(poly.exterior.coords), mat)
    interiors = [_apply_matrix_to_coords(list(ring.coords), mat) for ring in poly.interiors]
    return Polygon(ext, interiors)


def _rect_to_polygon(elem: ET.Element) -> Polygon | None:
    x = _parse_float(elem.attrib.get("x"), 0.0)
    y = _parse_float(elem.attrib.get("y"), 0.0)
    width = _parse_float(elem.attrib.get("width"), 0.0)
    height = _parse_float(elem.attrib.get("height"), 0.0)
    if width <= 0 or height <= 0:
        return None
    return Polygon(
        [
            (x, y),
            (x + width, y),
            (x + width, y + height),
            (x, y + height),
            (x, y),
        ]
    )


def _polygon_elem_to_polygon(elem: ET.Element) -> Polygon | None:
    points_attr = elem.attrib.get("points", "").strip()
    if not points_attr:
        return None
    nums = [float(v) for v in _NUMBER_RE.findall(points_attr)]
    if len(nums) < 6 or len(nums) % 2 != 0:
        return None
    pts = [(nums[i], nums[i + 1]) for i in range(0, len(nums), 2)]
    if pts[0] != pts[-1]:
        pts.append(pts[0])
    return Polygon(pts)


def _path_elem_to_polygon(elem: ET.Element) -> Polygon | None:
    d_attr = elem.attrib.get("d", "").strip()
    if not d_attr:
        return None
    try:
        parsed_path = parse_path(d_attr)
    except Exception:
        return None

    if len(parsed_path) == 0:
        return None

    subpaths = parsed_path.continuous_subpaths()
    rings: list[list[tuple[float, float]]] = []

    for subpath in subpaths:
        pts: list[tuple[float, float]] = []
        for seg in subpath:
            if isinstance(seg, Line):
                start = seg.start
                end = seg.end
                if not pts:
                    pts.append((float(start.real), float(start.imag)))
                pts.append((float(end.real), float(end.imag)))
            else:
                for step_idx in range(CURVE_SAMPLES_PER_SEGMENT + 1):
                    if step_idx == 0 and pts:
                        continue
                    t = step_idx / CURVE_SAMPLES_PER_SEGMENT
                    pt = seg.point(t)
                    pts.append((float(pt.real), float(pt.imag)))

        if len(pts) >= 3:
            if pts[0] != pts[-1]:
                pts.append(pts[0])
            rings.append(pts)

    if not rings:
        return None

    if len(rings) == 1:
        return Polygon(rings[0])

    # Sort subpaths by absolute polygon area descending so outer ring comes first
    candidates = [Polygon(r) for r in rings]
    candidates.sort(key=lambda p: abs(p.area), reverse=True)
    exterior = candidates[0]
    holes: list[list[tuple[float, float]]] = []
    for sub in candidates[1:]:
        if sub.area > 0 and exterior.contains(sub.representative_point()):
            holes.append(list(sub.exterior.coords))
    return Polygon(list(exterior.exterior.coords), holes)


def _extract_viewbox(root: ET.Element, shapes: list[ExtractedShape]) -> tuple[float, float, float, float]:
    vb_attr = root.attrib.get("viewBox")
    if vb_attr:
        nums = [float(v) for v in _NUMBER_RE.findall(vb_attr)]
        if len(nums) == 4 and nums[2] > 0 and nums[3] > 0:
            return nums[0], nums[1], nums[2], nums[3]

    w = _parse_float(root.attrib.get("width"), 0.0)
    h = _parse_float(root.attrib.get("height"), 0.0)
    if w > 0 and h > 0:
        return 0.0, 0.0, w, h

    if shapes:
        min_x = min(s.polygon_svg.bounds[0] for s in shapes)
        min_y = min(s.polygon_svg.bounds[1] for s in shapes)
        max_x = max(s.polygon_svg.bounds[2] for s in shapes)
        max_y = max(s.polygon_svg.bounds[3] for s in shapes)
        if max_x > min_x and max_y > min_y:
            return min_x, min_y, max_x - min_x, max_y - min_y

    raise SvgParseError("Could not determine SVG viewBox or coordinate bounds")


def _extract_shapes_recursive(
    elem: ET.Element,
    parent_mat: np.ndarray,
    results: list[ExtractedShape],
) -> None:
    local_mat = _parse_transform(elem.attrib.get("transform"))
    current_mat = parent_mat @ local_mat
    tag = _strip_ns(elem.tag).lower()

    if tag in SUPPORTED_TAGS:
        elem_id = (elem.attrib.get("id") or "").strip()
        if elem_id:
            poly: Polygon | None = None
            if tag == "rect":
                poly = _rect_to_polygon(elem)
            elif tag == "polygon":
                poly = _polygon_elem_to_polygon(elem)
            elif tag == "path":
                poly = _path_elem_to_polygon(elem)

            if poly is not None and not poly.is_empty:
                transformed = _apply_matrix_to_polygon(poly, current_mat)
                label_name = (
                    elem.attrib.get("data-name")
                    or elem.attrib.get("inkscape:label")
                    or elem.attrib.get("{http://www.inkscape.org/namespaces/inkscape}label")
                )
                results.append(
                    ExtractedShape(
                        svg_polygon_id=elem_id,
                        element_tag=tag,
                        name=label_name.strip() if label_name else None,
                        polygon_svg=transformed,
                    )
                )

    for child in elem:
        _extract_shapes_recursive(child, current_mat, results)


def _build_bbox_transformer(
    viewbox: tuple[float, float, float, float],
    bbox: tuple[float, float, float, float],
):
    vb_x, vb_y, vb_w, vb_h = viewbox
    min_lng, min_lat, max_lng, max_lat = bbox
    if max_lng <= min_lng or max_lat <= min_lat:
        raise SvgParseError("Bounding box must satisfy maxLng > minLng and maxLat > minLat")

    scale_x = (max_lng - min_lng) / vb_w
    scale_y = (max_lat - min_lat) / vb_h

    def _transform(x: Any, y: Any, z: Any = None):
        lon = min_lng + (x - vb_x) * scale_x
        # SVG Y increases downward while WGS84 latitude increases northward
        lat = max_lat - (y - vb_y) * scale_y
        return (lon, lat) if z is None else (lon, lat, z)

    return _transform


def _build_affine_transformer(anchors: list[AnchorPointData]):
    if len(anchors) < 2:
        raise SvgParseError("At least 2 anchor control points are required for affine georeferencing")

    if len(anchors) == 2:
        p1, p2 = anchors[0], anchors[1]
        dx = p2.svg_x - p1.svg_x
        dy = p2.svg_y - p1.svg_y
        if abs(dx) > 1e-9 and abs(dy) > 1e-9:
            sx = (p2.lon - p1.lon) / dx
            sy = (p2.lat - p1.lat) / dy
            ox = p1.lon - sx * p1.svg_x
            oy = p1.lat - sy * p1.svg_y

            def _transform_two_axis(x: Any, y: Any, z: Any = None):
                lon = sx * x + ox
                lat = sy * y + oy
                return (lon, lat) if z is None else (lon, lat, z)

            return _transform_two_axis

        # Fallback: 2D similarity transform (handles horizontal/vertical anchor pair)
        denom = dx * dx + dy * dy
        if denom <= 1e-12:
            raise SvgParseError("Anchor points must have distinct SVG coordinates")
        dlon = p2.lon - p1.lon
        dlat = p2.lat - p1.lat
        a = (dx * dlon + dy * dlat) / denom
        b = (dx * dlat - dy * dlon) / denom
        tx = p1.lon - (a * p1.svg_x - b * p1.svg_y)
        ty = p1.lat - (b * p1.svg_x + a * p1.svg_y)

        def _transform_similarity(x: Any, y: Any, z: Any = None):
            lon = a * x - b * y + tx
            lat = b * x + a * y + ty
            return (lon, lat) if z is None else (lon, lat, z)

        return _transform_similarity

    # 3+ control points -> full 6-parameter 2D affine least-squares fit
    design = np.array([[p.svg_x, p.svg_y, 1.0] for p in anchors], dtype=float)
    if np.linalg.matrix_rank(design) < 3:
        raise SvgParseError("Affine control points must not be collinear")

    lons = np.array([p.lon for p in anchors], dtype=float)
    lats = np.array([p.lat for p in anchors], dtype=float)
    coef_lon, *_ = np.linalg.lstsq(design, lons, rcond=None)
    coef_lat, *_ = np.linalg.lstsq(design, lats, rcond=None)
    a, b, c = float(coef_lon[0]), float(coef_lon[1]), float(coef_lon[2])
    d, e, f = float(coef_lat[0]), float(coef_lat[1]), float(coef_lat[2])

    def _transform_affine(x: Any, y: Any, z: Any = None):
        lon = a * x + b * y + c
        lat = d * x + e * y + f
        return (lon, lat) if z is None else (lon, lat, z)

    return _transform_affine


def _repair_to_single_polygon(geom: Any) -> Polygon | None:
    """Repair invalid geometries via `make_valid` and extract a single valid Polygon."""
    repaired = make_valid(geom)
    if repaired.is_empty:
        return None

    candidate: Polygon | None = None
    if isinstance(repaired, Polygon):
        candidate = repaired
    elif isinstance(repaired, MultiPolygon):
        polys = [p for p in repaired.geoms if isinstance(p, Polygon) and p.area > 0]
        if polys:
            candidate = max(polys, key=lambda p: p.area)
    elif isinstance(repaired, GeometryCollection):
        polys: list[Polygon] = []
        for g in repaired.geoms:
            if isinstance(g, Polygon) and g.area > 0:
                polys.append(g)
            elif isinstance(g, MultiPolygon):
                polys.extend([p for p in g.geoms if isinstance(p, Polygon) and p.area > 0])
        if polys:
            candidate = max(polys, key=lambda p: p.area)

    if candidate is None or candidate.is_empty or candidate.area <= 0:
        return None

    oriented = orient(candidate, sign=1.0)
    if not oriented.is_valid:
        oriented = oriented.buffer(0)
        if not isinstance(oriented, Polygon) or oriented.is_empty:
            return None
        oriented = orient(oriented, sign=1.0)

    return oriented


def compute_utm_epsg(lon: float, lat: float) -> int:
    """Determine the appropriate WGS84 UTM EPSG code for a given longitude/latitude."""
    zone = int(math.floor((lon + 180.0) / 6.0)) + 1
    zone = max(1, min(60, zone))
    return (32600 if lat >= 0.0 else 32700) + zone


def compute_area_sqm_utm(polygon_wgs84: Polygon) -> tuple[float, int]:
    """Project a WGS84 Polygon to its local UTM zone via pyproj and return (area_sqm, utm_epsg)."""
    centroid = polygon_wgs84.centroid
    utm_epsg = compute_utm_epsg(float(centroid.x), float(centroid.y))
    transformer = Transformer.from_crs("EPSG:4326", f"EPSG:{utm_epsg}", always_xy=True)
    projected = shapely_transform(transformer.transform, polygon_wgs84)
    return round(float(projected.area), 2), utm_epsg


def _round_geojson_coords(geom_dict: dict[str, Any], precision: int = 7) -> dict[str, Any]:
    """Round GeoJSON coordinates to 7 decimal degrees (~1.1 cm precision) as plain lists."""
    def _round_ring(ring: Any) -> list[list[float]]:
        return [[round(float(pt[0]), precision), round(float(pt[1]), precision)] for pt in ring]

    return {
        "type": "Polygon",
        "coordinates": [_round_ring(ring) for ring in geom_dict["coordinates"]],
    }


def parse_svg_to_geojson(
    svg_content: str,
    *,
    bbox: tuple[float, float, float, float] | None = None,
    anchors: list[AnchorPointData] | None = None,
    building_code: str | None = None,
    floor_code: str | None = None,
) -> dict[str, Any]:
    """
    Main pipeline entrypoint:
    SVG XML -> <polygon>/<rect>/<path> extraction -> WGS84 transform -> make_valid -> UTM area_sqm -> GeoJSON FeatureCollection.
    """
    if not svg_content or not svg_content.strip():
        raise SvgParseError("SVG content cannot be empty")

    if bbox is None and (not anchors or len(anchors) < 2):
        raise SvgParseError("Either `bbox` ([minLng, minLat, maxLng, maxLat]) or 2+ `anchors` must be provided")

    try:
        root = ET.fromstring(svg_content)
    except ET.ParseError as exc:
        raise SvgParseError(f"Malformed SVG XML: {exc}") from exc

    shapes: list[ExtractedShape] = []
    _extract_shapes_recursive(root, _identity_matrix(), shapes)
    if not shapes:
        raise SvgParseError(
            "No <polygon>, <rect>, or <path> elements with `id` attributes were found in the SVG"
        )

    viewbox = _extract_viewbox(root, shapes)
    if anchors and len(anchors) >= 2:
        coord_transform = _build_affine_transformer(anchors)
        transform_mode = "affine"
    else:
        assert bbox is not None
        coord_transform = _build_bbox_transformer(viewbox, bbox)
        transform_mode = "bbox"

    features: list[dict[str, Any]] = []
    total_area_sqm = 0.0
    detected_utm_epsg: int | None = None
    seen_ids: set[str] = set()

    for shape in shapes:
        # Deduplicate repeated SVG IDs deterministically if any occur
        polygon_id = shape.svg_polygon_id
        if polygon_id in seen_ids:
            suffix = 2
            while f"{polygon_id}_{suffix}" in seen_ids:
                suffix += 1
            polygon_id = f"{polygon_id}_{suffix}"
        seen_ids.add(polygon_id)

        # Repair in SVG coordinate space first, then project to WGS84 and re-validate
        repaired_svg = _repair_to_single_polygon(shape.polygon_svg)
        if repaired_svg is None:
            continue

        poly_wgs84_raw = shapely_transform(coord_transform, repaired_svg)
        poly_wgs84 = _repair_to_single_polygon(poly_wgs84_raw)
        if poly_wgs84 is None:
            continue

        # Validate WGS84 bounds
        minx, miny, maxx, maxy = poly_wgs84.bounds
        if minx < -180.0 or maxx > 180.0 or miny < -90.0 or maxy > 90.0:
            raise SvgParseError(
                f"Transformed geometry for '{polygon_id}' falls outside valid WGS84 bounds"
            )

        area_sqm, utm_epsg = compute_area_sqm_utm(poly_wgs84)
        if detected_utm_epsg is None:
            detected_utm_epsg = utm_epsg
        total_area_sqm += area_sqm

        geom_dict = _round_geojson_coords(mapping(poly_wgs84))

        features.append(
            {
                "type": "Feature",
                "id": polygon_id,
                "geometry": geom_dict,
                "properties": {
                    "svg_polygon_id": polygon_id,
                    "name": shape.name or polygon_id,
                    "element_tag": shape.element_tag,
                    "area_sqm": area_sqm,
                    "utm_epsg": utm_epsg,
                },
            }
        )

    if not features:
        raise SvgParseError("No valid non-empty polygons remained after geometry repair")

    return {
        "type": "FeatureCollection",
        "features": features,
        "metadata": {
            "srid": 4326,
            "utm_epsg": detected_utm_epsg,
            "feature_count": len(features),
            "total_area_sqm": round(total_area_sqm, 2),
            "transform_mode": transform_mode,
            "viewbox": list(viewbox),
            "building_code": building_code,
            "floor_code": floor_code,
        },
    }
