"""FastAPI router for Swiss-styled A4 PDF generation (invoices and contracts)."""

from __future__ import annotations

import re
from typing import Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.services.pdf_renderer import render_document_pdf

router = APIRouter(prefix="/documents", tags=["documents"])


class InvoiceItemPayload(BaseModel):
    description: str
    quantity: float = 1.0
    unit_price_idr: int = 0
    amount_idr: int = 0


class InvoicePaymentPayload(BaseModel):
    payment_date: str
    payment_method: str
    reference_no: str | None = None
    amount_idr: int


class InvoiceDocumentData(BaseModel):
    invoice_number: str
    contract_number: str
    installment_no: int = 1
    issue_date: str
    due_date: str
    payment_scheme: str = "LUNAS"
    effective_status: str = "ISSUED"
    tenant_name: str
    tenant_legal_entity: str | None = None
    tenant_pic_name: str
    tenant_pic_email: str
    tenant_pic_phone: str
    tenant_npwp: str | None = None
    tenant_address: str | None = None
    subtotal_idr: int
    tax_idr: int = 0
    total_idr: int
    paid_idr: int = 0
    remaining_idr: int = 0
    items: list[InvoiceItemPayload] = Field(default_factory=list)
    payments: list[InvoicePaymentPayload] = Field(default_factory=list)


class ContractAssetPayload(BaseModel):
    code: str
    name: str
    location_name: str
    area_sqm: float | None = None
    agreed_price_idr: int = 0


class ContractSchedulePayload(BaseModel):
    installment_no: int
    label: str
    issue_date: str
    due_date: str
    amount_idr: int


class ContractDocumentData(BaseModel):
    contract_number: str
    status: str = "DRAFT"
    start_date: str
    end_date: str
    total_value_idr: int
    scheme: str
    installment_count: int = 1
    dp_percentage: float = 0.0
    utilities_included: bool = False
    notes: str | None = None
    tenant_name: str
    tenant_legal_entity: str | None = None
    tenant_pic_name: str
    tenant_pic_email: str
    tenant_pic_phone: str
    tenant_npwp: str | None = None
    tenant_address: str | None = None
    total_area_sqm: float = 0.0
    assets: list[ContractAssetPayload] = Field(default_factory=list)
    schedule: list[ContractSchedulePayload] = Field(default_factory=list)


class RenderDocumentRequest(BaseModel):
    doc_type: Literal["invoice", "contract"]
    data: dict[str, object]


def _safe_filename(raw: str, prefix: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "_", raw).strip("_")
    return f"{prefix}_{cleaned or 'document'}.pdf"


@router.post("/render")
async def render_document(req: RenderDocumentRequest) -> Response:
    try:
        if req.doc_type == "invoice":
            validated = InvoiceDocumentData.model_validate(req.data)
            filename = _safe_filename(validated.invoice_number, "INTIVA_INVOICE")
            payload = validated.model_dump()
        else:
            validated = ContractDocumentData.model_validate(req.data)
            filename = _safe_filename(validated.contract_number, "INTIVA_CONTRACT")
            payload = validated.model_dump()
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid document payload: {exc}") from exc

    try:
        pdf_bytes, engine = render_document_pdf(req.doc_type, payload)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"PDF render failed: {exc}") from exc

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'inline; filename="{filename}"',
            "X-PDF-Engine": engine,
            "Cache-Control": "no-store",
        },
    )
