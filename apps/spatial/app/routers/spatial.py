from typing import Any

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.services.shapefile_parser import (
    ShapefileParseError,
    parse_shapefile_path,
    parse_shapefile_zip_bytes,
)
from app.services.svg_parser import SvgParseError, parse_architectural_svg

router = APIRouter(prefix="/spatial", tags=["spatial"])


class ParseShapefileJsonRequest(BaseModel):
    shapefile_path: str = Field(
        ...,
        min_length=1,
        description="Local filesystem path to a .shp (with sibling .dbf/.prj/.shx) or .zip Shapefile archive",
    )


class ParseSvgJsonRequest(BaseModel):
    svg_content: str = Field(..., min_length=1, description="Raw architectural floorplan SVG XML")
    building_code: str | None = Field(default=None, max_length=32)
    floor_code: str | None = Field(default=None, max_length=32)


@router.post(
    "/parse-shapefile",
    status_code=status.HTTP_200_OK,
    summary="Parse Shapefile (.zip upload or local .shp path) into WGS84 GeoJSON FeatureCollection",
)
async def parse_shapefile(request: Request) -> dict[str, Any]:
    """
    Accepts either:
      - `multipart/form-data` with uploaded `file` (.zip Shapefile bundle) or form field `shapefile_path`, OR
      - `application/json` with `{ "shapefile_path": "path/to/file.shp" }`.

    Reads `.prj`, reprojects cleanly to WGS84 (EPSG:4326), validates geometries via `make_valid`,
    computes footprint `area_sqm` via UTM, and returns a GeoJSON FeatureCollection preserving all DBF attributes.
    """
    content_type = (request.headers.get("content-type") or "").lower()

    try:
        if "multipart/form-data" in content_type:
            form = await request.form()
            file_obj = form.get("file")
            path_field = form.get("shapefile_path")

            if file_obj is not None and hasattr(file_obj, "read"):
                raw_bytes = await file_obj.read()
                return parse_shapefile_zip_bytes(raw_bytes)

            if isinstance(path_field, str) and path_field.strip():
                return parse_shapefile_path(path_field.strip())

            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Provide a .zip archive under multipart field 'file' or a 'shapefile_path'",
            )

        try:
            raw_json = await request.json()
            payload = ParseShapefileJsonRequest.model_validate(raw_json)
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Invalid request payload: {exc}",
            ) from exc

        return parse_shapefile_path(payload.shapefile_path)
    except ShapefileParseError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@router.post(
    "/parse-svg",
    status_code=status.HTTP_200_OK,
    summary="Parse architectural non-georeferenced SVG floorplan and sanitize for interactive rendering",
)
async def parse_svg(request: Request) -> dict[str, Any]:
    """
    Operates in architectural non-georeferenced mode (zero lat/lng or bounding box required).

    Accepts either:
      - `multipart/form-data` with uploaded `file` (.svg) or `svg_content`, OR
      - `application/json` with `{ svg_content, building_code?, floor_code? }`.

    Returns `{ viewBox, sanitizedSvg, detectedUnits: [{ svgPolygonId, label, elementTag, relativeAreaRatio }], metadata }`.
    """
    content_type = (request.headers.get("content-type") or "").lower()

    svg_content: str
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

        building_raw = form.get("building_code")
        floor_raw = form.get("floor_code")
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
        building_code = payload.building_code
        floor_code = payload.floor_code

    try:
        return parse_architectural_svg(
            svg_content,
            building_code=building_code,
            floor_code=floor_code,
        )
    except SvgParseError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
