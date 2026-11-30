"""
INTIVA v2 — Architectural Non-Georeferenced SVG Floorplan Parser & Sanitizer.

Parses CAD/CorelDRAW/Illustrator architectural SVG floorplans without requiring
geographic coordinates (no lat/lng or bounding box):
  1. Extracts SVG `viewBox`.
  2. Detects all labeled room elements (<polygon>, <rect>, <path> with unit `id`
     attributes such as `L2_R01`..`L2_R17`), ignoring structural/background layers.
  3. Computes Shapely-repaired SVG-space polygon areas and `relativeAreaRatio`.
  4. Sanitizes the SVG XML cleanly for safe interactive frontend rendering while
     preserving safe embedded architectural raster blueprints (`data:image/...;base64,...`).
"""

from __future__ import annotations

from dataclasses import dataclass
import math
import re
from typing import Any
import xml.etree.ElementTree as ET

import numpy as np
from shapely import make_valid
from shapely.geometry import GeometryCollection, MultiPolygon, Polygon
from svgpathtools import Line, parse_path

from app.services.shapefile_parser import compute_area_sqm_utm, compute_utm_epsg

__all__ = [
    "SvgParseError",
    "parse_architectural_svg",
    "sanitize_svg_xml",
    "compute_utm_epsg",
    "compute_area_sqm_utm",
]

SVG_NS = "http://www.w3.org/2000/svg"
XLINK_NS = "http://www.w3.org/1999/xlink"
XML_NS = "http://www.w3.org/XML/1998/namespace"

ET.register_namespace("", SVG_NS)
ET.register_namespace("xlink", XLINK_NS)

SUPPORTED_SHAPE_TAGS = {"polygon", "rect", "path"}
CURVE_SAMPLES_PER_SEGMENT = 24

_NUMBER_RE = re.compile(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")
_TRANSFORM_RE = re.compile(r"([a-zA-Z]+)\s*\(([^)]*)\)")
_NATURAL_SORT_RE = re.compile(r"(\d+)")

# Structural / non-unit element IDs to ignore when detecting leasable units
_IGNORED_UNIT_ID_RE = re.compile(
    r"^(?:layer|master|background|bg|base|grid|frame|border|outline|wall|walls|corel|metadata|defs|clip|mask|guide|guides|canvas|sheet|titleblock)(?:[_-].*)?$",
    re.IGNORECASE,
)

# Dangerous or non-visual tags stripped during SVG sanitization
_DISALLOWED_TAGS = {
    "script",
    "foreignobject",
    "iframe",
    "object",
    "embed",
    "applet",
    "audio",
    "video",
    "metadata",
    "animate",
    "animatemotion",
    "animatetransform",
    "set",
}

# Safe data URI pattern for embedded floorplan raster images
_SAFE_DATA_IMAGE_RE = re.compile(
    r"^data:image/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$",
    re.IGNORECASE,
)

_DANGEROUS_CSS_RE = re.compile(
    r"(?:@import\b|expression\s*\(|javascript\s*:|vbscript\s*:|url\s*\(\s*['\"]?\s*(?:https?:|javascript:|data:(?!image/)))",
    re.IGNORECASE,
)


class SvgParseError(ValueError):
    """Raised when an architectural SVG floorplan cannot be parsed."""


@dataclass(frozen=True)
class ExtractedShape:
    svg_polygon_id: str
    element_tag: str
    label: str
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


def _natural_sort_key(text: str) -> list[int | str]:
    parts = _NATURAL_SORT_RE.split(text.lower())
    return [int(p) if p.isdigit() else p for p in parts]


def _identity_matrix() -> np.ndarray:
    return np.eye(3, dtype=float)


def _parse_transform(transform_str: str | None) -> np.ndarray:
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

    candidates = [Polygon(r) for r in rings]
    candidates.sort(key=lambda p: abs(p.area), reverse=True)
    exterior = candidates[0]
    holes: list[list[tuple[float, float]]] = []
    for sub in candidates[1:]:
        if sub.area > 0 and exterior.contains(sub.representative_point()):
            holes.append(list(sub.exterior.coords))
    return Polygon(list(exterior.exterior.coords), holes)


def _repair_svg_polygon_area(poly: Polygon) -> float:
    repaired = make_valid(poly)
    if repaired.is_empty:
        return 0.0
    if isinstance(repaired, Polygon):
        return float(abs(repaired.area))
    if isinstance(repaired, MultiPolygon):
        return float(sum(abs(p.area) for p in repaired.geoms))
    if isinstance(repaired, GeometryCollection):
        total = 0.0
        for g in repaired.geoms:
            if isinstance(g, Polygon):
                total += abs(g.area)
            elif isinstance(g, MultiPolygon):
                total += sum(abs(p.area) for p in g.geoms)
        return float(total)
    return 0.0


def _derive_unit_label(elem: ET.Element, elem_id: str) -> str:
    explicit = (
        elem.attrib.get("data-name")
        or elem.attrib.get("inkscape:label")
        or elem.attrib.get("{http://www.inkscape.org/namespaces/inkscape}label")
    )
    if explicit and explicit.strip():
        return explicit.strip()
    readable = re.sub(r"^(?:poly)[_-]?", "", elem_id, flags=re.IGNORECASE)
    readable = re.sub(r"[_-]+", " ", readable).strip()
    return readable or elem_id


def _is_unit_id(elem_id: str) -> bool:
    if not elem_id:
        return False
    if _IGNORED_UNIT_ID_RE.match(elem_id):
        return False
    return True


def _extract_shapes_recursive(
    elem: ET.Element,
    parent_mat: np.ndarray,
    results: list[ExtractedShape],
) -> None:
    tag = _strip_ns(elem.tag).lower()
    # Skip non-rendered definition trees
    if tag in {"defs", "clippath", "mask", "pattern", "symbol"}:
        return

    local_mat = _parse_transform(elem.attrib.get("transform"))
    current_mat = parent_mat @ local_mat

    if tag in SUPPORTED_SHAPE_TAGS:
        elem_id = (elem.attrib.get("id") or "").strip()
        if _is_unit_id(elem_id):
            poly: Polygon | None = None
            if tag == "rect":
                poly = _rect_to_polygon(elem)
            elif tag == "polygon":
                poly = _polygon_elem_to_polygon(elem)
            elif tag == "path":
                poly = _path_elem_to_polygon(elem)

            if poly is not None and not poly.is_empty:
                transformed = _apply_matrix_to_polygon(poly, current_mat)
                results.append(
                    ExtractedShape(
                        svg_polygon_id=elem_id,
                        element_tag=tag,
                        label=_derive_unit_label(elem, elem_id),
                        polygon_svg=transformed,
                    )
                )

    for child in elem:
        _extract_shapes_recursive(child, current_mat, results)


def _extract_viewbox(root: ET.Element, shapes: list[ExtractedShape]) -> dict[str, Any]:
    vb_attr = root.attrib.get("viewBox")
    if vb_attr:
        nums = [float(v) for v in _NUMBER_RE.findall(vb_attr)]
        if len(nums) == 4 and nums[2] > 0 and nums[3] > 0:
            x, y, w, h = nums
            return {
                "x": x,
                "y": y,
                "width": w,
                "height": h,
                "raw": f"{x:g} {y:g} {w:g} {h:g}",
            }

    w = _parse_float(root.attrib.get("width"), 0.0)
    h = _parse_float(root.attrib.get("height"), 0.0)
    if w > 0 and h > 0:
        return {"x": 0.0, "y": 0.0, "width": w, "height": h, "raw": f"0 0 {w:g} {h:g}"}

    if shapes:
        min_x = min(s.polygon_svg.bounds[0] for s in shapes)
        min_y = min(s.polygon_svg.bounds[1] for s in shapes)
        max_x = max(s.polygon_svg.bounds[2] for s in shapes)
        max_y = max(s.polygon_svg.bounds[3] for s in shapes)
        if max_x > min_x and max_y > min_y:
            w = max_x - min_x
            h = max_y - min_y
            return {
                "x": min_x,
                "y": min_y,
                "width": w,
                "height": h,
                "raw": f"{min_x:g} {min_y:g} {w:g} {h:g}",
            }

    raise SvgParseError("Could not determine SVG viewBox or coordinate bounds")


def _is_safe_href(value: str, tag: str) -> bool:
    trimmed = value.strip()
    if not trimmed:
        return False
    # Allow internal fragment references (#clip1, #grad1)
    if trimmed.startswith("#"):
        return True
    # Allow safe embedded base64 raster images on <image> elements (architectural blueprint background)
    if tag == "image" and _SAFE_DATA_IMAGE_RE.match(trimmed):
        return True
    return False


def _sanitize_element_tree(elem: ET.Element) -> None:
    # Remove disallowed children first
    for child in list(elem):
        child_tag = _strip_ns(child.tag).lower()
        if child_tag in _DISALLOWED_TAGS:
            elem.remove(child)
            continue
        _sanitize_element_tree(child)

    tag = _strip_ns(elem.tag).lower()

    # Sanitize attributes in-place
    for attr_name in list(elem.attrib.keys()):
        local_name = _strip_ns(attr_name).lower()

        # Strip all inline event handlers (onclick, onload, onerror, ...)
        if local_name.startswith("on"):
            del elem.attrib[attr_name]
            continue

        # Strip proprietary Corel / unknown namespace attributes (keep xml: and xlink:)
        if "}" in attr_name:
            ns_uri = attr_name.split("}", 1)[0].lstrip("{")
            if ns_uri not in {SVG_NS, XLINK_NS, XML_NS}:
                del elem.attrib[attr_name]
                continue

        # Validate href / xlink:href
        if local_name == "href":
            val = elem.attrib.get(attr_name, "")
            if not _is_safe_href(val, tag):
                del elem.attrib[attr_name]
                continue

        # Sanitize inline style attribute against dangerous CSS directives
        if local_name == "style":
            val = elem.attrib.get(attr_name, "")
            if _DANGEROUS_CSS_RE.search(val):
                del elem.attrib[attr_name]
                continue

    # Sanitize <style> text content
    if tag == "style" and elem.text:
        if _DANGEROUS_CSS_RE.search(elem.text):
            elem.text = _DANGEROUS_CSS_RE.sub("/* removed */", elem.text)


def sanitize_svg_xml(svg_content: str, viewbox: dict[str, Any] | None = None) -> str:
    """
    Sanitize an architectural SVG for safe inline rendering in the browser:
    removes scripts, foreignObject, event handlers, and unsafe URLs while preserving
    vector room polygons and safe base64 architectural raster backgrounds.
    """
    try:
        root = ET.fromstring(svg_content)
    except ET.ParseError as exc:
        raise SvgParseError(f"Malformed SVG XML: {exc}") from exc

    if _strip_ns(root.tag).lower() != "svg":
        raise SvgParseError("Root XML element must be <svg>")

    _sanitize_element_tree(root)

    if viewbox is not None:
        root.attrib["viewBox"] = viewbox["raw"]
    root.attrib["preserveAspectRatio"] = "xMidYMid meet"
    # Allow CSS / container sizing in the interactive pan-zoom viewport
    root.attrib.pop("width", None)
    root.attrib.pop("height", None)

    return ET.tostring(root, encoding="unicode", method="xml")


def parse_architectural_svg(
    svg_content: str,
    *,
    building_code: str | None = None,
    floor_code: str | None = None,
) -> dict[str, Any]:
    """
    Parse an architectural SVG floorplan in non-georeferenced mode (no bbox/lat-lng required).

    Returns:
      {
        "viewBox": { "x", "y", "width", "height", "raw" },
        "sanitizedSvg": "<svg ...>...</svg>",
        "detectedUnits": [
          { "svgPolygonId", "label", "elementTag", "relativeAreaRatio" }
        ],
        "metadata": { "unitCount", "buildingCode", "floorCode" }
      }
    """
    if not svg_content or not svg_content.strip():
        raise SvgParseError("SVG content cannot be empty")

    try:
        root = ET.fromstring(svg_content)
    except ET.ParseError as exc:
        raise SvgParseError(f"Malformed SVG XML: {exc}") from exc

    if _strip_ns(root.tag).lower() != "svg":
        raise SvgParseError("Root XML element must be <svg>")

    shapes: list[ExtractedShape] = []
    _extract_shapes_recursive(root, _identity_matrix(), shapes)
    if not shapes:
        raise SvgParseError(
            "No labeled room elements (<polygon>, <rect>, or <path> with unit `id` attributes) were found in the SVG"
        )

    viewbox = _extract_viewbox(root, shapes)

    # Compute SVG-space areas and deduplicate repeated IDs cleanly
    deduped: list[tuple[str, ExtractedShape, float]] = []
    seen_ids: set[str] = set()

    for shape in shapes:
        area = _repair_svg_polygon_area(shape.polygon_svg)
        if area <= 0:
            continue
        polygon_id = shape.svg_polygon_id
        if polygon_id in seen_ids:
            suffix = 2
            while f"{polygon_id}_{suffix}" in seen_ids:
                suffix += 1
            polygon_id = f"{polygon_id}_{suffix}"
        seen_ids.add(polygon_id)
        deduped.append((polygon_id, shape, area))

    if not deduped:
        raise SvgParseError("No valid non-empty room polygons remained after geometry validation")

    # Natural sort so L2_R01..L2_R17 appear in clean human order
    deduped.sort(key=lambda item: _natural_sort_key(item[0]))

    total_svg_area = sum(area for _, _, area in deduped)
    detected_units: list[dict[str, Any]] = []
    for polygon_id, shape, area in deduped:
        ratio = round(area / total_svg_area, 6) if total_svg_area > 0 else 0.0
        detected_units.append(
            {
                "svgPolygonId": polygon_id,
                "label": shape.label,
                "elementTag": shape.element_tag,
                "relativeAreaRatio": ratio,
            }
        )

    sanitized_svg = sanitize_svg_xml(svg_content, viewbox=viewbox)

    return {
        "viewBox": viewbox,
        "sanitizedSvg": sanitized_svg,
        "detectedUnits": detected_units,
        "metadata": {
            "unitCount": len(detected_units),
            "buildingCode": building_code,
            "floorCode": floor_code,
        },
    }
