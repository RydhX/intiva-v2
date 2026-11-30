from pathlib import Path
import xml.etree.ElementTree as ET

from fastapi.testclient import TestClient
import pytest

from app.main import app
from app.services.svg_parser import compute_utm_epsg, parse_architectural_svg

REPO_ROOT = Path(__file__).resolve().parents[3]
GKP_DIR = REPO_ROOT / "data" / "seed-spatial" / "gkp"
FIXTURE_PATH = Path(__file__).parent / "fixtures" / "sample_floorplan.svg"


def test_parse_real_gkp_l2_svg_non_georeferenced():
    svg_path = GKP_DIR / "GKP_L2.svg"
    assert svg_path.exists(), f"Expected real seed SVG at {svg_path}"

    res = parse_architectural_svg(
        svg_path.read_text(encoding="utf-8"),
        building_code="GKP",
        floor_code="GKP-L2",
    )

    assert res["viewBox"]["width"] == 6000.0
    assert res["viewBox"]["height"] == 3500.0
    assert res["viewBox"]["raw"] == "0 0 6000 3500"
    assert res["metadata"]["unitCount"] == 17

    units = res["detectedUnits"]
    assert len(units) == 17
    ids = [u["svgPolygonId"] for u in units]
    assert ids == [f"L2_R{i:02d}" for i in range(1, 18)]

    # L2_R17 is a <path>, L2_R01..L2_R16 are <polygon>
    by_id = {u["svgPolygonId"]: u for u in units}
    assert by_id["L2_R17"]["elementTag"] == "path"
    assert by_id["L2_R01"]["elementTag"] == "polygon"

    # Relative area ratios must all be positive and sum to ~1.0
    assert all(u["relativeAreaRatio"] > 0 for u in units)
    assert sum(u["relativeAreaRatio"] for u in units) == pytest.approx(1.0, abs=1e-4)

    # Sanitized SVG preserves embedded raster floorplan image & room polygon IDs, strips metadata
    sanitized = res["sanitizedSvg"]
    assert "data:image/jpg;base64," in sanitized
    assert 'id="L2_R01"' in sanitized
    assert 'id="L2_R17"' in sanitized
    assert "CorelCorpID" not in sanitized


def test_parse_real_gkp_l1_and_l3_svgs():
    l1 = parse_architectural_svg((GKP_DIR / "GKP_L1.svg").read_text(encoding="utf-8"))
    assert [u["svgPolygonId"] for u in l1["detectedUnits"]] == ["L1_R01", "L1_R02"]
    assert sum(u["relativeAreaRatio"] for u in l1["detectedUnits"]) == pytest.approx(1.0, abs=1e-4)

    l3 = parse_architectural_svg((GKP_DIR / "GKP_L3.svg").read_text(encoding="utf-8"))
    assert len(l3["detectedUnits"]) == 32
    assert l3["detectedUnits"][0]["svgPolygonId"] == "L3_R01"
    assert l3["detectedUnits"][-1]["svgPolygonId"] == "L3_R32"
    assert sum(u["relativeAreaRatio"] for u in l3["detectedUnits"]) == pytest.approx(1.0, abs=1e-4)


def test_svg_sanitizer_strips_xss_and_ignores_structural_layers():
    malicious_svg = """
    <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 400 200" onload="alert(1)">
      <script>alert('xss')</script>
      <foreignObject><body xmlns="http://www.w3.org/1999/xhtml"><script>evil()</script></body></foreignObject>
      <g id="Layer_1">
        <rect id="background_frame" x="0" y="0" width="400" height="200" />
        <image id="MASTER_BG" x="0" y="0" width="400" height="200" xlink:href="data:image/png;base64,iVBORw0KGgo=" />
        <image id="EVIL_IMG" x="0" y="0" width="10" height="10" xlink:href="javascript:alert(2)" />
        <polygon id="R01" points="10,10 190,10 190,190 10,190" onclick="steal()" />
        <rect id="R02" x="210" y="10" width="180" height="180" onmouseover="bad()" />
      </g>
    </svg>
    """
    res = parse_architectural_svg(malicious_svg)

    # Structural 'background_frame' must be ignored; only R01 and R02 detected
    assert [u["svgPolygonId"] for u in res["detectedUnits"]] == ["R01", "R02"]
    assert res["detectedUnits"][0]["relativeAreaRatio"] == pytest.approx(0.5, abs=1e-4)

    sanitized = res["sanitizedSvg"]
    assert "<script" not in sanitized.lower()
    assert "foreignobject" not in sanitized.lower()
    assert "onclick" not in sanitized.lower()
    assert "onload" not in sanitized.lower()
    assert "onmouseover" not in sanitized.lower()
    assert "javascript:" not in sanitized.lower()
    assert "data:image/png;base64,iVBORw0KGgo=" in sanitized

    # Valid well-formed XML
    ET.fromstring(sanitized)


def test_compute_utm_epsg_zones():
    # Bandung (107.607 E, 6.938 S) -> UTM 48S (32748)
    assert compute_utm_epsg(107.6071, -6.9386) == 32748
    # Zurich (8.54 E, 47.37 N) -> UTM 32N (32632)
    assert compute_utm_epsg(8.5417, 47.3769) == 32632


def test_fastapi_parse_svg_multipart_and_json_endpoints():
    client = TestClient(app)
    svg_bytes = FIXTURE_PATH.read_bytes()

    # 1. Multipart upload without any bbox or anchors
    multipart_res = client.post(
        "/spatial/parse-svg",
        files={"file": ("sample_floorplan.svg", svg_bytes, "image/svg+xml")},
        data={"building_code": "GKP", "floor_code": "GKP-L2"},
    )
    assert multipart_res.status_code == 200
    body = multipart_res.json()
    assert body["viewBox"]["width"] == 600.0
    assert body["viewBox"]["height"] == 400.0
    assert len(body["detectedUnits"]) == 4
    assert body["sanitizedSvg"].startswith("<svg")

    # 2. JSON payload without any lat/lng
    json_res = client.post(
        "/spatial/parse-svg",
        json={
            "svg_content": svg_bytes.decode("utf-8"),
            "building_code": "GKP",
            "floor_code": "GKP-L2",
        },
    )
    assert json_res.status_code == 200
    json_body = json_res.json()
    assert len(json_body["detectedUnits"]) == 4
