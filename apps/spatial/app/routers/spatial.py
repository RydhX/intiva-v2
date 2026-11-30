from typing import Any

from fastapi import APIRouter, status
from pydantic import BaseModel, Field

router = APIRouter(prefix="/spatial", tags=["spatial"])


class AnchorPoint(BaseModel):
    svg_x: float = Field(..., description="X coordinate in SVG viewBox units")
    svg_y: float = Field(..., description="Y coordinate in SVG viewBox units")
    lon: float = Field(..., ge=-180.0, le=180.0, description="WGS84 longitude")
    lat: float = Field(..., ge=-90.0, le=90.0, description="WGS84 latitude")


class ParseSvgRequest(BaseModel):
    svg_content: str = Field(..., min_length=1, description="Raw architectural floorplan SVG XML")
    building_code: str = Field(..., min_length=1, max_length=32)
    floor_code: str = Field(..., min_length=1, max_length=32)
    anchors: list[AnchorPoint] = Field(
        default_factory=list,
        description="Optional 2+ georeferencing control points for affine SVG->WGS84 transform",
    )


class ParseSvgResponse(BaseModel):
    status: str
    implemented: bool
    message: str
    srid: int = 4326
    feature_collection: dict[str, Any]


@router.post(
    "/parse-svg",
    response_model=ParseSvgResponse,
    status_code=status.HTTP_501_NOT_IMPLEMENTED,
    summary="Parse architectural floorplan SVG into georeferenced WGS84 GeoJSON (Phase 2)",
)
async def parse_svg(payload: ParseSvgRequest) -> ParseSvgResponse:
    """
    Placeholder endpoint for Phase 2 SVG-to-GeoJSON pipeline.
    Will extract closed room paths via `svgpathtools`, validate polygons with `shapely`,
    apply affine georeferencing via `pyproj`/`geopandas`, and return a WGS84 FeatureCollection.
    """
    return ParseSvgResponse(
        status="not_implemented",
        implemented=False,
        message=(
            f"SVG parser pipeline for {payload.building_code}/{payload.floor_code} "
            "is scheduled for Phase 2 implementation."
        ),
        srid=4326,
        feature_collection={
            "type": "FeatureCollection",
            "features": [],
        },
    )
