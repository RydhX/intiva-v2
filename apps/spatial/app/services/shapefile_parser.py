"""
INTIVA v2 — Shapefile (.shp / .zip) to WGS84 GeoJSON Pipeline.

Reads real GIS Shapefiles via `geopandas`, inspects `.prj` CRS, reprojects cleanly
to WGS84 (EPSG:4326), validates and repairs geometries via `shapely.make_valid`,
computes exact footprint area (`area_sqm`) using local UTM projection via `pyproj`,
and returns a GeoJSON FeatureCollection preserving all DBF attributes.
"""

from __future__ import annotations

import math
from pathlib import Path
import tempfile
from typing import Any
import zipfile

import geopandas as gpd
import numpy as np
from pyproj import Transformer
from shapely import make_valid, transform as shapely_transform
from shapely.geometry import GeometryCollection, MultiPolygon, Polygon, mapping
from shapely.geometry.polygon import orient


class ShapefileParseError(ValueError):
    """Raised when a Shapefile archive or path cannot be parsed into WGS84 GeoJSON."""


def compute_utm_epsg(lon: float, lat: float) -> int:
    """Determine the appropriate WGS84 UTM EPSG code for a given longitude/latitude."""
    zone = int(math.floor((lon + 180.0) / 6.0)) + 1
    zone = max(1, min(60, zone))
    return (32600 if lat >= 0.0 else 32700) + zone


def compute_area_sqm_utm(geom_wgs84: Polygon | MultiPolygon) -> tuple[float, int]:
    """Project a WGS84 Polygon/MultiPolygon to its local UTM zone via pyproj and return (area_sqm, utm_epsg)."""
    centroid = geom_wgs84.centroid
    utm_epsg = compute_utm_epsg(float(centroid.x), float(centroid.y))
    transformer = Transformer.from_crs("EPSG:4326", f"EPSG:{utm_epsg}", always_xy=True)

    def _project_coords(coords: np.ndarray) -> np.ndarray:
        xs, ys = transformer.transform(coords[:, 0], coords[:, 1])
        return np.column_stack((xs, ys))

    projected = shapely_transform(geom_wgs84, _project_coords)
    return round(float(projected.area), 2), utm_epsg


def _repair_polygonal(geom: Any) -> Polygon | MultiPolygon | None:
    """Repair invalid geometries via `make_valid` and extract clean Polygon/MultiPolygon."""
    if geom is None or geom.is_empty:
        return None

    repaired = make_valid(geom)
    if repaired.is_empty:
        return None

    polys: list[Polygon] = []
    if isinstance(repaired, Polygon):
        if repaired.area > 0:
            polys.append(repaired)
    elif isinstance(repaired, MultiPolygon):
        polys.extend(p for p in repaired.geoms if isinstance(p, Polygon) and p.area > 0)
    elif isinstance(repaired, GeometryCollection):
        for g in repaired.geoms:
            if isinstance(g, Polygon) and g.area > 0:
                polys.append(g)
            elif isinstance(g, MultiPolygon):
                polys.extend(p for p in g.geoms if isinstance(p, Polygon) and p.area > 0)

    if not polys:
        return None

    cleaned: list[Polygon] = []
    for p in polys:
        oriented = orient(p, sign=1.0)
        if not oriented.is_valid:
            buffered = oriented.buffer(0)
            if isinstance(buffered, Polygon) and not buffered.is_empty and buffered.area > 0:
                cleaned.append(orient(buffered, sign=1.0))
            elif isinstance(buffered, MultiPolygon):
                cleaned.extend(
                    orient(sub, sign=1.0)
                    for sub in buffered.geoms
                    if isinstance(sub, Polygon) and not sub.is_empty and sub.area > 0
                )
        else:
            cleaned.append(oriented)

    if not cleaned:
        return None
    if len(cleaned) == 1:
        return cleaned[0]
    return MultiPolygon(cleaned)


def _round_coords_recursive(coords: Any, precision: int = 7) -> Any:
    if isinstance(coords, (list, tuple)):
        if len(coords) >= 2 and isinstance(coords[0], (int, float)) and isinstance(coords[1], (int, float)):
            return [round(float(coords[0]), precision), round(float(coords[1]), precision)]
        return [_round_coords_recursive(item, precision) for item in coords]
    return coords


def _serialize_geometry(geom: Polygon | MultiPolygon, precision: int = 7) -> dict[str, Any]:
    raw = mapping(geom)
    return {
        "type": raw["type"],
        "coordinates": _round_coords_recursive(raw["coordinates"], precision),
    }


def _to_json_safe(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating, float)):
        val = float(value)
        return None if (math.isnan(val) or math.isinf(val)) else round(val, 6)
    if isinstance(value, (np.bool_, bool)):
        return bool(value)
    if hasattr(value, "isoformat"):
        return value.isoformat()
    if isinstance(value, (str, int)):
        return value
    return str(value)


def parse_shapefile_path(shapefile_path: str | Path) -> dict[str, Any]:
    """
    Read a local `.shp` (with sibling `.dbf`, `.prj`, `.shx`) or `.zip` shapefile,
    reproject to EPSG:4326, validate geometries, compute UTM `area_sqm`, and return
    a GeoJSON FeatureCollection preserving all DBF attributes.
    """
    path = Path(shapefile_path)
    if not path.exists():
        raise ShapefileParseError(f"Shapefile path not found: {path}")

    if path.suffix.lower() == ".zip":
        return parse_shapefile_zip_bytes(path.read_bytes())

    if path.suffix.lower() != ".shp":
        raise ShapefileParseError(f"Expected a .shp or .zip file, got: {path.name}")

    try:
        gdf = gpd.read_file(path)
    except Exception as exc:
        raise ShapefileParseError(f"Failed to read Shapefile '{path.name}': {exc}") from exc

    return _geodataframe_to_feature_collection(gdf, source_name=path.name)


def parse_shapefile_zip_bytes(zip_bytes: bytes) -> dict[str, Any]:
    """Safely extract a `.zip` Shapefile archive in a temp directory and parse it."""
    if not zip_bytes:
        raise ShapefileParseError("Uploaded Shapefile archive is empty")

    with tempfile.TemporaryDirectory(prefix="intiva_shp_") as tmp_dir:
        tmp_path = Path(tmp_dir)
        zip_path = tmp_path / "upload.zip"
        zip_path.write_bytes(zip_bytes)

        try:
            with zipfile.ZipFile(zip_path, "r") as zf:
                for member in zf.infolist():
                    if member.is_dir():
                        continue
                    member_path = (tmp_path / member.filename).resolve()
                    if not str(member_path).startswith(str(tmp_path.resolve())):
                        raise ShapefileParseError("Unsafe path detected inside ZIP archive")
                    member_path.parent.mkdir(parents=True, exist_ok=True)
                    with zf.open(member, "r") as src, open(member_path, "wb") as dst:
                        dst.write(src.read())
        except zipfile.BadZipFile as exc:
            raise ShapefileParseError("Uploaded file is not a valid ZIP archive") from exc

        shp_files = sorted(
            p for p in tmp_path.rglob("*.shp") if "__MACOSX" not in p.parts
        )
        if not shp_files:
            raise ShapefileParseError("No .shp file found inside the uploaded ZIP archive")

        return parse_shapefile_path(shp_files[0])


def _geodataframe_to_feature_collection(
    gdf: gpd.GeoDataFrame,
    *,
    source_name: str,
) -> dict[str, Any]:
    if gdf.empty:
        raise ShapefileParseError(f"Shapefile '{source_name}' contains no features")

    if gdf.crs is None:
        raise ShapefileParseError(
            f"Shapefile '{source_name}' is missing a .prj coordinate reference system definition"
        )

    source_crs = gdf.crs.to_string()
    try:
        gdf_wgs84 = gdf.to_crs(epsg=4326)
    except Exception as exc:
        raise ShapefileParseError(f"Failed to reproject Shapefile from {source_crs} to EPSG:4326: {exc}") from exc

    attr_columns = [col for col in gdf_wgs84.columns if col != gdf_wgs84.geometry.name]

    features: list[dict[str, Any]] = []
    total_area_sqm = 0.0
    detected_utm_epsg: int | None = None
    all_minx: list[float] = []
    all_miny: list[float] = []
    all_maxx: list[float] = []
    all_maxy: list[float] = []

    for idx, row in gdf_wgs84.iterrows():
        repaired = _repair_polygonal(row.geometry)
        if repaired is None:
            continue

        minx, miny, maxx, maxy = repaired.bounds
        if minx < -180.0 or maxx > 180.0 or miny < -90.0 or maxy > 90.0:
            raise ShapefileParseError(
                f"Feature #{idx} falls outside valid WGS84 bounds after reprojection"
            )

        all_minx.append(minx)
        all_miny.append(miny)
        all_maxx.append(maxx)
        all_maxy.append(maxy)

        area_sqm, utm_epsg = compute_area_sqm_utm(repaired)
        if detected_utm_epsg is None:
            detected_utm_epsg = utm_epsg
        total_area_sqm += area_sqm

        props: dict[str, Any] = {}
        for col in attr_columns:
            props[str(col)] = _to_json_safe(row[col])

        props["area_sqm"] = area_sqm
        props["utm_epsg"] = utm_epsg
        props["feature_index"] = int(idx) if isinstance(idx, (int, np.integer)) else len(features)

        features.append(
            {
                "type": "Feature",
                "id": f"feature_{len(features)}",
                "geometry": _serialize_geometry(repaired),
                "properties": props,
            }
        )

    if not features:
        raise ShapefileParseError(
            f"No valid polygonal building footprints remained in '{source_name}' after geometry validation"
        )

    bbox = [
        round(min(all_minx), 7),
        round(min(all_miny), 7),
        round(max(all_maxx), 7),
        round(max(all_maxy), 7),
    ]

    return {
        "type": "FeatureCollection",
        "features": features,
        "metadata": {
            "srid": 4326,
            "source_crs": source_crs,
            "utm_epsg": detected_utm_epsg,
            "feature_count": len(features),
            "total_area_sqm": round(total_area_sqm, 2),
            "bbox": bbox,
            "source_file": source_name,
        },
    }
