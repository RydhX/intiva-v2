import json
from typing import Any

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, Field, ValidationError

from app.services.svg_parser import AnchorPointData, SvgParseError, parse_svg_to_geojson

router = APIRouter(prefix="/spatial", tags=["spatial"])


class AnchorPoint(BaseModel):
    svg_x: float = Field(..., description="X coordinate in SVG viewBox units")
    svg_y: float = Field(..., description="Y coordinate in SVG viewBox units")
    lon: float = Field(..., ge=-180.0, le=180.0, description="WGS84 longitude")
    lat: float = Field(..., ge=-90.0, le=90.0, description="WGS84 latitude")


class ParseSvgJsonRequest(BaseModel):
    svg_content: str = Field(..., min_length=1, description="Raw architectural floorplan SVG XML")
    bbox: tuple[float, float, float, float] | None = Field(
        default=None,
        description="Geographic bounding box [minLng, minLat, maxLng, maxLat] in EPSG:4326",
    )
    anchors: list[AnchorPoint] = Field(
        default_factory=list,
        description="Optional 2+ georeferencing control points for affine SVG->WGS84 transform",
    )
    building_code: str | None = Field(default=None, max_length=32)
    floor_code: str | None = Field(default=None, max_length=32)


def _parse_bbox_field(raw: str | None) -> tuple[float, float, float, float] | None:
    if not raw or not raw.strip():
        return None
    trimmed = raw.strip()
    try:
        vals = json.loads(trimmed) if trimmed.startswith("[") else [float(x.strip()) for x in trimmed.split(",")]
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid bbox format; expected [minLng, minLat, maxLng, maxLat]",
        ) from exc

    if not isinstance(vals, list) or len(vals) != 4:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="bbox must contain exactly 4 numeric values: [minLng, minLat, maxLng, maxLat]",
        )
    try:
        min_lng, min_lat, max_lng, max_lat = (float(vals[0]), float(vals[1]), float(vals[2]), float(vals[3]))
    except (TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="bbox values must be valid numbers",
        ) from exc

    if not (-180 <= min_lng <= 180 and -180 <= max_lng <= 180 and -90 <= min_lat <= 90 and -90 <= max_lat <= 90):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="bbox coordinates must be valid WGS84 longitude/latitude values",
        )
    if max_lng <= min_lng or max_lat <= min_lat:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="bbox must satisfy maxLng > minLng and maxLat > minLat",
        )
    return (min_lng, min_lat, max_lng, max_lat)


def _parse_anchors_field(raw: str | None) -> list[AnchorPointData]:
    if not raw or not raw.strip():
        return []
    try:
        parsed = json.loads(raw)
        if not isinstance(parsed, list):
            raise ValueError("anchors must be a JSON array")
        points = [AnchorPoint.model_validate(item) for item in parsed]
        return [
            AnchorPointData(svg_x=p.svg_x, svg_y=p.svg_y, lon=p.lon, lat=p.lat)
            for p in points
        ]
    except (ValueError, ValidationError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid anchors payload: {exc}",
        ) from exc


@router.post(
    "/parse-svg",
    status_code=status.HTTP_200_OK,
    summary="Parse uploaded architectural SVG floorplan into georeferenced WGS84 GeoJSON FeatureCollection",
)
async def parse_svg(request: Request) -> dict[str, Any]:
    """
    Accepts either:
      - `multipart/form-data` with uploaded `file` (.svg) + `bbox` (`[minLng, minLat, maxLng, maxLat]`)
        or `anchors` (JSON array of control points), OR
      - `application/json` with `{ svg_content, bbox, anchors, building_code, floor_code }`.

    Returns a valid GeoJSON `FeatureCollection` in EPSG:4326 preserving `svg_polygon_id`
    and exact UTM-projected `area_sqm`.
    """
    content_type = (request.headers.get("content-type") or "").lower()

    svg_content: str
    bbox: tuple[float, float, float, float] | None = None
    anchors: list[AnchorPointData] = []
    building_code: str | None = None
    floor_code: str | None = None

    if "multipart/form-data" in content_type:
        form = await request.form()
        file_obj = form.get("file")
        if file_obj is None or not hasattr(file_obj, "read"):
            svg_text_field = form.get("svg_content")
            if isinstance(svg_text_field, str) and svg_text_field.strip():
                svg_content = svg_text_field
            else:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="SVG upload is required under multipart field 'file'",
                )
        else:
            raw_bytes = await file_obj.read()
            try:
                svg_content = raw_bytes.decode("utf-8")
            except UnicodeDecodeError as exc:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Uploaded SVG file must be UTF-8 encoded",
                ) from exc

        bbox_raw = form.get("bbox")
        anchors_raw = form.get("anchors")
        building_raw = form.get("building_code")
        floor_raw = form.get("floor_code")

        bbox = _parse_bbox_field(bbox_raw if isinstance(bbox_raw, str) else None)
        anchors = _parse_anchors_field(anchors_raw if isinstance(anchors_raw, str) else None)
        building_code = building_raw if isinstance(building_raw, str) else None
        floor_code = floor_raw if isinstance(floor_raw, str) else None
    else:
        try:
            raw_json = await request.json()
            payload = ParseSvgJsonRequest.model_validate(raw_json)
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Invalid request payload: {exc}",
            ) from exc

        svg_content = payload.svg_content
        bbox = payload.bbox
        anchors = [
            AnchorPointData(svg_x=p.svg_x, svg_y=p.svg_y, lon=p.lon, lat=p.lat)
            for p in payload.anchors
        ]
        building_code = payload.building_code
        floor_code = payload.floor_code

    try:
        return parse_svg_to_geojson(
            svg_content,
            bbox=bbox,
            anchors=anchors if anchors else None,
            building_code=building_code,
            floor_code=floor_code,
        )
    except SvgParseError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
