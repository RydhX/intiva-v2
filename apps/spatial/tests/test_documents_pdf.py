"""Pytest verification for Swiss-styled A4 PDF rendering (`POST /documents/render`)."""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_render_invoice_pdf_returns_valid_pdf_bytes() -> None:
    payload = {
        "doc_type": "invoice",
        "data": {
            "invoice_number": "INV/GKP-BDG/2026/0003",
            "contract_number": "CTR/GKP-BDG/2026/001",
            "installment_no": 2,
            "issue_date": "2026-11-10",
            "due_date": "2026-12-10",
            "payment_scheme": "TERMIN",
            "effective_status": "PARTIAL",
            "tenant_name": "PT Nusantara Teknologi Digital",
            "tenant_legal_entity": "PT",
            "tenant_pic_name": "Andi Wijaya",
            "tenant_pic_email": "andi.wijaya@nusantaratech.co.id",
            "tenant_pic_phone": "+62-811-2201-8840",
            "tenant_npwp": "01.345.678.9-423.000",
            "tenant_address": "Jl. Moch. Toha No. 77, Gedung GKP Lt. 2, Bandung 40253",
            "subtotal_idr": 180_000_000,
            "tax_idr": 19_800_000,
            "total_idr": 199_800_000,
            "paid_idr": 100_000_000,
            "remaining_idr": 99_800_000,
            "items": [
                {
                    "description": "Sewa Suite GKP-L2-R01..R03 — Termin 2/4",
                    "quantity": 1,
                    "unit_price_idr": 180_000_000,
                    "amount_idr": 180_000_000,
                }
            ],
            "payments": [
                {
                    "payment_date": "2026-11-24",
                    "payment_method": "BANK_TRANSFER",
                    "reference_no": "BNI-TRF-2026-441092",
                    "amount_idr": 100_000_000,
                }
            ],
        },
    }

    res = client.post("/documents/render", json=payload)
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("application/pdf")
    assert res.content.startswith(b"%PDF")
    assert len(res.content) > 1500
    assert "INTIVA_INVOICE" in res.headers.get("content-disposition", "")


def test_render_contract_pdf_returns_valid_pdf_bytes() -> None:
    payload = {
        "doc_type": "contract",
        "data": {
            "contract_number": "CTR/GKP-BDG/2026/003",
            "status": "ACTIVE",
            "start_date": "2026-09-01",
            "end_date": "2027-08-31",
            "total_value_idr": 480_000_000,
            "scheme": "DP",
            "installment_count": 3,
            "dp_percentage": 30.0,
            "utilities_included": False,
            "notes": "Studio GKP Lantai 3 dengan skema DP 30% dan 3 angsuran pelunasan.",
            "tenant_name": "PT Cipta Karya Arsitektur",
            "tenant_legal_entity": "PT",
            "tenant_pic_name": "Ir. Hendra Pratama",
            "tenant_pic_email": "hendra@ciptakarya-arch.co.id",
            "tenant_pic_phone": "+62-813-2209-7712",
            "tenant_npwp": "03.882.190.4-423.000",
            "tenant_address": "Jl. Asia Afrika No. 112, Bandung 40261",
            "total_area_sqm": 215.5,
            "assets": [
                {
                    "code": "GKP-L3-R01",
                    "name": "Ruang Operasional L3 R01",
                    "location_name": "Gedung Kantor Pusat · Lantai 3",
                    "area_sqm": 110.25,
                    "agreed_price_idr": 240_000_000,
                },
                {
                    "code": "GKP-L3-R02",
                    "name": "Ruang Operasional L3 R02",
                    "location_name": "Gedung Kantor Pusat · Lantai 3",
                    "area_sqm": 105.25,
                    "agreed_price_idr": 240_000_000,
                },
            ],
            "schedule": [
                {
                    "installment_no": 1,
                    "label": "Down Payment (30%)",
                    "issue_date": "2026-09-01",
                    "due_date": "2026-09-08",
                    "amount_idr": 144_000_000,
                },
                {
                    "installment_no": 2,
                    "label": "Installment 1/3",
                    "issue_date": "2026-12-01",
                    "due_date": "2026-12-15",
                    "amount_idr": 112_000_000,
                },
            ],
        },
    }

    res = client.post("/documents/render", json=payload)
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("application/pdf")
    assert res.content.startswith(b"%PDF")
    assert len(res.content) > 1500
    assert "INTIVA_CONTRACT" in res.headers.get("content-disposition", "")


def test_render_rejects_invalid_doc_type() -> None:
    res = client.post("/documents/render", json={"doc_type": "unknown", "data": {}})
    assert res.status_code == 422
