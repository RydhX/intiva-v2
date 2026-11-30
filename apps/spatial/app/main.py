from datetime import datetime, timezone
import importlib.metadata
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routers.documents import router as documents_router
from app.routers.spatial import router as spatial_router


def _pkg_version(name: str) -> str | None:
    try:
        return importlib.metadata.version(name)
    except importlib.metadata.PackageNotFoundError:
        return None


app = FastAPI(
    title="INTIVA v2 Spatial Service",
    version="0.1.0",
    description="Geospatial floorplan SVG-to-GeoJSON parser and geometry processing microservice.",
)

cors_origin = os.getenv("CORS_ORIGIN", "http://localhost:4000")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[cors_origin],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(spatial_router)
app.include_router(documents_router)


@app.get("/health", tags=["system"])
async def health() -> dict[str, object]:
    return {
        "status": "ok",
        "service": "intiva-spatial",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "libraries": {
            "shapely": _pkg_version("shapely"),
            "geopandas": _pkg_version("geopandas"),
            "svgpathtools": _pkg_version("svgpathtools"),
            "pyproj": _pkg_version("pyproj"),
            "jinja2": _pkg_version("jinja2"),
            "weasyprint": _pkg_version("weasyprint"),
        },
    }
