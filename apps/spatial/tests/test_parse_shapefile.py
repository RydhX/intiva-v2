import io
from pathlib import Path
import zipfile

from fastapi.testclient import TestClient
from shapely.geometry import shape

from app.main import app
from app.services.shapefile_parser import parse_shapefile_path

REPO_ROOT = Path(__file__).resolve().parents[3]
SHP_DIR = REPO_ROOT / "data" / "seed-spatial" / "area"
SHP_PATH = SHP_DIR / "KawasanPusat_PTINTI_77.shp"


def _build_shapefile_zip_bytes() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for sibling in SHP_DIR.glob("KawasanPusat_PTINTI_77.*"):
            zf.write(sibling, arcname=sibling.name)
    return buf.getvalue()


def test_parse_real_bandung_shapefile_path():
    assert SHP_PATH.exists(), f"Expected real Bandung shapefile at {SHP_PATH}"

    fc = parse_shapefile_path(SHP_PATH)
    assert fc["type"] == "FeatureCollection"
    assert fc["metadata"]["srid"] == 4326
    assert fc["metadata"]["source_crs"] == "EPSG:32748"
    assert fc["metadata"]["utm_epsg"] == 32748
    assert fc["metadata"]["feature_count"] == 3
    assert len(fc["features"]) == 3

    # Verify Bandung coordinates (Jl. Moch. Toha 77, Bandung: ~107.607 E, -6.938 S)
    min_lng, min_lat, max_lng, max_lat = fc["metadata"]["bbox"]
    assert 107.60 < min_lng < max_lng < 107.62
    assert -6.95 < min_lat < max_lat < -6.93

    names = [f["properties"]["nama_gedun"] for f in fc["features"]]
    assert names[0] == "Gd_A"
    assert names[1] == "Gd_B"
    assert names[2] == "Gd_B"

    for feat in fc["features"]:
        geom = shape(feat["geometry"])
        assert geom.is_valid
        assert geom.geom_type in {"Polygon", "MultiPolygon"}
        assert feat["properties"]["area_sqm"] > 500
        assert feat["properties"]["utm_epsg"] == 32748


def test_fastapi_parse_shapefile_zip_and_json_endpoints():
    client = TestClient(app)

    # 1. JSON path mode
    path_res = client.post(
        "/spatial/parse-shapefile",
        json={"shapefile_path": str(SHP_PATH)},
    )
    assert path_res.status_code == 200
    body = path_res.json()
    assert body["type"] == "FeatureCollection"
    assert len(body["features"]) == 3
    assert body["metadata"]["total_area_sqm"] > 3500

    # 2. Multipart .zip upload mode
    zip_bytes = _build_shapefile_zip_bytes()
    zip_res = client.post(
        "/spatial/parse-shapefile",
        files={"file": ("KawasanPusat_PTINTI_77.zip", zip_bytes, "application/zip")},
    )
    assert zip_res.status_code == 200
    zip_body = zip_res.json()
    assert zip_body["type"] == "FeatureCollection"
    assert len(zip_body["features"]) == 3
    assert zip_body["features"][0]["properties"]["nama_gedun"] == "Gd_A"
