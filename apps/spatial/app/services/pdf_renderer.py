"""Swiss-styled A4 PDF document rendering engine using Jinja2 + WeasyPrint (with xhtml2pdf fallback)."""

from __future__ import annotations

import contextlib
from datetime import datetime, timezone
import io
from pathlib import Path
from typing import Any, Literal

from jinja2 import Environment, FileSystemLoader, select_autoescape

TEMPLATES_DIR = Path(__file__).resolve().parent.parent / "templates"
_WEASYPRINT_HTML: Any = None
_WEASYPRINT_CHECKED = False


def format_idr(value: int | float | None) -> str:
    if value is None:
        return "Rp 0"
    amount = int(round(float(value)))
    sign = "-" if amount < 0 else ""
    formatted = f"{abs(amount):,}".replace(",", ".")
    return f"{sign}Rp {formatted}"


def format_sqm(value: float | int | None) -> str:
    if value is None:
        return "—"
    return f"{float(value):,.2f} m²"


_jinja_env = Environment(
    loader=FileSystemLoader(str(TEMPLATES_DIR)),
    autoescape=select_autoescape(["html", "xml"]),
)
_jinja_env.filters["idr"] = format_idr
_jinja_env.filters["sqm"] = format_sqm


def render_html(doc_type: Literal["invoice", "contract"], data: dict[str, Any]) -> str:
    template_name = "invoice.html" if doc_type == "invoice" else "contract.html"
    template = _jinja_env.get_template(template_name)
    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M")
    return template.render(data=data, generated_at=generated_at)


def _get_weasyprint_html() -> Any:
    global _WEASYPRINT_HTML, _WEASYPRINT_CHECKED
    if not _WEASYPRINT_CHECKED:
        _WEASYPRINT_CHECKED = True
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            try:
                from weasyprint import HTML  # type: ignore[import-untyped]

                _WEASYPRINT_HTML = HTML
            except (ImportError, OSError):
                _WEASYPRINT_HTML = None
    return _WEASYPRINT_HTML


def _html_to_pdf_bytes(html: str) -> tuple[bytes, str]:
    """Render HTML to A4 PDF bytes via WeasyPrint, falling back to xhtml2pdf if GTK/Pango DLLs are absent."""
    weasy_html = _get_weasyprint_html()
    if weasy_html is not None:
        try:
            pdf_bytes = weasy_html(string=html).write_pdf()
            if pdf_bytes and pdf_bytes.startswith(b"%PDF"):
                return pdf_bytes, "weasyprint"
        except (ImportError, OSError):
            pass

    from xhtml2pdf import pisa  # type: ignore[import-untyped]

    buffer = io.BytesIO()
    status = pisa.CreatePDF(html, dest=buffer, encoding="utf-8")
    if status.err:
        raise RuntimeError(f"PDF generation failed with {status.err} error(s)")
    pdf_bytes = buffer.getvalue()
    if not pdf_bytes.startswith(b"%PDF"):
        raise RuntimeError("Generated PDF output did not contain a valid %PDF header")
    return pdf_bytes, "xhtml2pdf"


def render_document_pdf(
    doc_type: Literal["invoice", "contract"],
    data: dict[str, Any],
) -> tuple[bytes, str]:
    html = render_html(doc_type, data)
    return _html_to_pdf_bytes(html)
