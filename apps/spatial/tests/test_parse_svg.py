from pathlib import Path

from fastapi.testclient import TestClient
from pyproj import Transformer
import pytest
from shapely.geometry import shape
from shapely.ops import transform as shapely_transform

from app.main import app
from app.services.svg_parser import (
    AnchorPointData,
    compute_utm_epsg,
    parse_svg_to_geojson,
)

FIXTURE_PATH = Path(__file__).parent / "fixtures" / "sample_floorplan.svg"

# Sudirman CBD Jakarta Building GKP bounding box: ~66.4m x 44.2m
GKP_BBOX = (106.8225, -6.2091, 106.8231, -6.2087)


def test_parse_sample_svg_with_bbox_and_utm_area():
    svg_xml = FIXTURE_PATH.read_text(encoding="utf-8")
    fc = parse_svg_to_geojson(
        svg_xml,
        bbox=GKP_BBOX,
        building_code="GKP",
        floor_code="GKP-L2",
    )

    assert fc["type"] == "FeatureCollection"
    assert fc["metadata"]["srid"] == 4326
    assert fc["metadata"]["utm_epsg"] == 32748  # Jakarta = UTM Zone 48S
    assert fc["metadata"]["feature_count"] == 4
    assert len(fc["features"]) == 4

    by_id = {f["properties"]["svg_polygon_id"]: f for f in fc["features"]}
    assert set(by_id.keys()) == {
        "poly_gkp_l2_01",
        "poly_gkp_l2_02",
        "poly_gkp_l2_03",
        "poly_gkp_l2_04",
    }

    # Verify Y-axis inversion: SVG y=20..180 (top) maps to Northern latitudes (> -6.2089)
    # while SVG y=220..380 (bottom) maps to Southern latitudes (< -6.2089)
    sw_geom = shape(by_id["poly_gkp_l2_01"]["geometry"])
    nw_geom = shape(by_id["poly_gkp_l2_03"]["geometry"])
    ne_geom = shape(by_id["poly_gkp_l2_04"]["geometry"])

    assert sw_geom.is_valid
    assert nw_geom.is_valid
    assert ne_geom.is_valid
    assert nw_geom.centroid.y > sw_geom.centroid.y
    assert ne_geom.centroid.x > nw_geom.centroid.x

    # Verify analytical UTM area for a 260x160 SVG rect inside 600x400 GKP_BBOX
    # Expected width = (260/600)*0.0006 deg lon, height = (160/400)*0.0004 deg lat
    expected_lon_span = (260 / 600) * (GKP_BBOX[2] - GKP_BBOX[0])
    expected_lat_span = (160 / 400) * (GKP_BBOX[3] - GKP_BBOX[1])
    transformer = Transformer.from_crs("EPSG:4326", "EPSG:32748", always_xy=True)
    expected_poly = shapely_transform(
        transformer.transform,
        shape(
            {
                "type": "Polygon",
                "coordinates": [
                    [
                        [106.82252, -6.20908],
                        [106.82252 + expected_lon_span, -6.20908],
                        [106.82252 + expected_lon_span, -6.20908 + expected_lat_span],
                        [106.82252, -6.20908 + expected_lat_span],
                        [106.82252, -6.20908],
                    ]
                ],
            }
        ),
    )

    for fid in by_id:
        area = by_id[fid]["properties"]["area_sqm"]
        assert area == pytest.approx(expected_poly.area, rel=0.01)


def test_parse_svg_with_affine_anchors_and_make_valid_bowtie():
    # Contains a self-intersecting bowtie polygon that must be repaired via make_valid
    bowtie_svg = """
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <polygon id="bowtie_unit" points="10,10 90,90 90,10 10,90" />
      <path id="curved_unit" d="M 10 10 L 50 10 Q 60 30 50 50 L 10 50 Z" />
    </svg>
    """
    anchors = [
        AnchorPointData(svg_x=0.0, svg_y=0.0, lon=106.8225, lat=-6.2087),
        AnchorPointData(svg_x=100.0, svg_y=0.0, lon=106.8231, lat=-6.2087),
        AnchorPointData(svg_x=0.0, svg_y=100.0, lon=106.8225, lat=-6.2091),
    ]

    fc = parse_svg_to_geojson(bowtie_svg, anchors=anchors)
    assert fc["metadata"]["transform_mode"] == "affine"
    assert len(fc["features"]) == 2

    for feature in fc["features"]:
        geom = shape(feature["geometry"])
        assert geom.is_valid
        assert geom.geom_type == "Polygon"
        assert feature["properties"]["area_sqm"] > 0


def test_compute_utm_epsg_zones():
    # Jakarta (106.82 E, 6.21 S) -> UTM 48S (32748)
    assert compute_utm_epsg(106.8228, -6.2089) == 32748
    # Zurich (8.54 E, 47.37 N) -> UTM 32N (32632)
    assert compute_utm_epsg(8.5417, 47.3769) == 32632


def test_fastapi_parse_svg_multipart_and_json_endpoints():
    client = TestClient(app)
    svg_bytes = FIXTURE_PATH.read_bytes()

    # 1. Multipart file upload + bbox
    multipart_res = client.post(
        "/spatial/parse-svg",
        files={"file": ("sample_floorplan.svg", svg_bytes, "image/svg+xml")},
        data={
            "bbox": "[106.8225, -6.2091, 106.8231, -6.2087]",
            "building_code": "GKP",
            "floor_code": "GKP-L2",
        },
    )
    assert multipart_res.status_code == 200
    body = multipart_res.json()
    assert body["type"] == "FeatureCollection"
    assert len(body["features"]) == 4
    assert body["features"][0]["properties"]["svg_polygon_id"] == "poly_gkp_l2_01"

    # 2. JSON payload with anchors
    json_res = client.post(
        "/spatial/parse-svg",
        json={
            "svg_content": svg_bytes.decode("utf-8"),
            "building_code": "GKP",
            "floor_code": "GKP-L2",
            "anchors": [
                {"svg_x": 0, "svg_y": 0, "lon": 106.8225, "lat": -6.2087},
                {"svg_x": 600, "svg_y": 0, "lon": 106.8231, "lat": -6.2087},
                {"svg_x": 0, "svg_y": 400, "lon": 106.8225, "lat": -6.2091},
            ],
        },
    )
    assert json_res.status_code == 200
    json_body = json_res.json()
    assert json_body["metadata"]["transform_mode"] == "affine"
    assert len(json_body["features"]) == 4
