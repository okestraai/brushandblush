"""Print files from the vector master (FUL-1, DIG-2; DECISIONS "Every outline master is a vector").

Task `render_print_file` (commerce-engineer). Input = `ImagingJob` with `sourceKey` / `container` pointing at the
design's SVG master and `params` = `RenderFileParams` (packages/contracts/src/commerce.ts). Output, written to the
`print-files` container at `params.pdfKey` / `params.pngKey`:

* a **vector PDF**: one page of exactly (size + 2 x bleed) inches; the master's Bézier paths become PDF path
  operators (no raster anywhere), stroked at `lineWeightPt` points (the per-size LINE_WEIGHT_* setting, passed by
  the API), round caps and joins; light-grey ink profile strokes at 60 % grey. Footer ID + PDF metadata (DIG-11).
  Downloads (`includeGuides`) get a 1-inch check mark (EC-DIG-03) and a guide page with `guideLines`.
* a **300 DPI PNG** rasterised from the same vector at that exact pixel size (`vector.render`, 4x supersampled):
  pure black/white apart from anti-aliased stroke edges. Never upscaled from a smaller raster.

The art is fitted inside the trim area preserving its aspect ratio and centred; bleed is white margin around it.
"""
from __future__ import annotations

import io
import zlib
from typing import Any, Dict, List, Tuple

import cv2
import numpy as np
from PIL import Image, PngImagePlugin

from .vector import DEFAULT_LINE_PT, line_px_for, parse_svg, render
from .sizing import orient_size
from .vector.model import VectorArt
from .vector.render import polylines

PT_PER_IN = 72.0
GREY_INK = {"light_grey": 0.6, "standard": 0.0, "waterproof": 0.0}


class PrintFileError(ValueError):
    pass


def _num(v: float) -> str:
    s = f"{v:.3f}".rstrip("0").rstrip(".")
    return s if s not in ("", "-0") else "0"


def _pdf_text(s: str) -> str:
    # WinAnsi-safe literal string: drop non-latin-1, escape the PDF specials.
    s = s.encode("latin-1", "replace").decode("latin-1")
    return "(" + s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)") + ")"


def fit(art: VectorArt, box_w: float, box_h: float) -> Tuple[float, float, float]:
    """Uniform scale + offsets that fit the art inside a box (contain, centred)."""
    scale = min(box_w / art.width, box_h / art.height)
    return scale, (box_w - art.width * scale) / 2.0, (box_h - art.height * scale) / 2.0


def _art_ops(art: VectorArt, *, ox: float, oy: float, scale: float, page_h: float) -> List[str]:
    """PDF path operators in points; y is flipped (PDF origin is bottom-left)."""
    def pt(p) -> str:
        return f"{_num(ox + p[0] * scale)} {_num(page_h - (oy + p[1] * scale))}"

    ops: List[str] = []
    for p in art.paths:
        ops.append(f"{pt(p.start)} m")
        for c1, c2, e in p.segments:
            ops.append(f"{pt(c1)} {pt(c2)} {pt(e)} c")
        if p.closed:
            ops.append("h")
        ops.append("S")
    return ops


def build_pdf(art: VectorArt, params: Dict[str, Any]) -> bytes:
    w_in, h_in, bleed = float(params["widthIn"]), float(params["heightIn"]), float(params.get("bleedIn", 0))
    # SIZE-1: a landscape design prints on the sheet turned sideways, not shrunk onto a portrait page.
    w_in, h_in = orient_size(art.width, art.height, w_in, h_in)
    line_pt = float(params["lineWeightPt"])
    page_w, page_h = (w_in + 2 * bleed) * PT_PER_IN, (h_in + 2 * bleed) * PT_PER_IN
    trim_x, trim_y = bleed * PT_PER_IN, bleed * PT_PER_IN
    footer = str(params.get("footerText", ""))
    # Keep the art clear of the footer band (8 pt text + margins) inside the trim area.
    footer_band = 16.0 if footer else 0.0
    scale, dx, dy = fit(art, w_in * PT_PER_IN, h_in * PT_PER_IN - footer_band)
    grey = GREY_INK.get(str(params.get("inkProfile", "standard")), 0.0)

    ops = ["q", f"{_num(grey)} G", f"{_num(line_pt)} w", "1 J", "1 j"]
    ops += _art_ops(art, ox=trim_x + dx, oy=trim_y + dy, scale=scale, page_h=page_h)
    ops.append("Q")
    if params.get("includeGuides"):
        # EC-DIG-03: 1-inch check mark, bottom-left, so the customer can verify "actual size, no scaling".
        x0, y0 = trim_x + 12, trim_y + footer_band + 6
        ops += ["q", "0 G", "0.5 w", f"{_num(x0)} {_num(y0)} m {_num(x0 + 72)} {_num(y0)} l S",
                f"{_num(x0)} {_num(y0 - 3)} m {_num(x0)} {_num(y0 + 3)} l S",
                f"{_num(x0 + 72)} {_num(y0 - 3)} m {_num(x0 + 72)} {_num(y0 + 3)} l S", "Q",
                f"BT /F1 6 Tf {_num(x0)} {_num(y0 + 5)} Td {_pdf_text('1 inch')} Tj ET"]
    if footer:
        ops.append(f"BT /F1 8 Tf 0 g {_num(trim_x + 12)} {_num(trim_y + 5)} Td {_pdf_text(footer)} Tj ET")
    pages = [("\n".join(ops)).encode("latin-1")]

    if params.get("includeGuides"):
        lines = [str(s) for s in params.get("guideLines", [])] or ["Print at actual size (100 %, no scaling)."]
        g = [f"BT /F1 14 Tf 0 g 54 {_num(page_h - 60)} Td {_pdf_text('Colour and print guide')} Tj ET"]
        y = page_h - 88
        for line in lines:
            for chunk in _wrap(line, int((page_w - 108) / 5.0)):
                if y < 40:
                    break
                g.append(f"BT /F1 10 Tf 54 {_num(y)} Td {_pdf_text(chunk)} Tj ET")
                y -= 14
        if footer:
            g.append(f"BT /F1 8 Tf 54 24 Td {_pdf_text(footer)} Tj ET")
        pages.append("\n".join(g).encode("latin-1"))

    meta = params.get("metadata") or {}
    return _assemble_pdf(pages, page_w, page_h, {
        "Title": str(meta.get("title", "Outline")),
        "Subject": str(meta.get("subject", "")),
        "Keywords": ", ".join(str(k) for k in meta.get("keywords", [])),
        "Creator": "Brush and Blush",
        "Producer": f"Brush and Blush print renderer. {meta.get('licence', '')}".strip(),
    })


def _wrap(text: str, width: int) -> List[str]:
    out, cur = [], ""
    for word in text.split():
        if len(cur) + len(word) + 1 > max(10, width):
            out.append(cur)
            cur = word
        else:
            cur = f"{cur} {word}".strip()
    if cur:
        out.append(cur)
    return out or [""]


def _assemble_pdf(contents: List[bytes], page_w: float, page_h: float, info: Dict[str, str]) -> bytes:
    """Minimal PDF 1.4 writer: catalog, pages, one Helvetica font, Flate content streams, info, xref."""
    objs: List[bytes] = []
    n_pages = len(contents)
    # 1 catalog, 2 pages, 3 font, 4 info, then per page: page obj, content obj
    page_ids = [5 + 2 * i for i in range(n_pages)]
    objs.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    objs.append(f"<< /Type /Pages /Count {n_pages} /Kids [{' '.join(f'{p} 0 R' for p in page_ids)}] >>".encode())
    objs.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
    objs.append(("<< " + " ".join(f"/{k} {_pdf_text(v)}" for k, v in info.items()) + " >>").encode("latin-1"))
    for i, content in enumerate(contents):
        stream = zlib.compress(content)
        objs.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {_num(page_w)} {_num(page_h)}] "
            f"/Resources << /Font << /F1 3 0 R >> >> /Contents {page_ids[i] + 1} 0 R >>".encode()
        )
        objs.append(f"<< /Length {len(stream)} /Filter /FlateDecode >>\nstream\n".encode() + stream + b"\nendstream")
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = []
    for i, body in enumerate(objs, start=1):
        offsets.append(out.tell())
        out.write(f"{i} 0 obj\n".encode() + body + b"\nendobj\n")
    xref = out.tell()
    out.write(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode())
    for off in offsets:
        out.write(f"{off:010d} 00000 n \n".encode())
    out.write(f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R /Info 4 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return out.getvalue()


def build_png(art: VectorArt, params: Dict[str, Any]) -> bytes:
    dpi = int(params.get("dpi", 300))
    w_in, h_in, bleed = float(params["widthIn"]), float(params["heightIn"]), float(params.get("bleedIn", 0))
    # SIZE-1: a landscape design prints on the sheet turned sideways, not shrunk onto a portrait page.
    w_in, h_in = orient_size(art.width, art.height, w_in, h_in)
    full_w, full_h = round((w_in + 2 * bleed) * dpi), round((h_in + 2 * bleed) * dpi)
    trim_w, trim_h = round(w_in * dpi), round(h_in * dpi)
    footer = str(params.get("footerText", ""))
    footer_band = round(16 / PT_PER_IN * dpi) if footer else 0
    scale, dx, dy = fit(art, trim_w, trim_h - footer_band)
    box_w, box_h = max(1, round(art.width * scale)), max(1, round(art.height * scale))
    ink = round(GREY_INK.get(str(params.get("inkProfile", "standard")), 0.0) * 255)
    line_px = line_px_for(dpi, float(params["lineWeightPt"]))
    # Rendered straight from the vector at the final pixel size (no raster is ever scaled up).
    art_img = render(art, width_px=box_w, height_px=box_h, line_px=line_px, ink=ink, antialias=True)
    page = np.full((full_h, full_w), 255, np.uint8)
    x0, y0 = round(bleed * dpi + dx), round(bleed * dpi + dy)
    page[y0 : y0 + box_h, x0 : x0 + box_w] = art_img
    if footer:
        # DIG-11 visible ID. LINE_8 = no anti-aliasing, so the footer is pure black.
        font_scale = dpi / 300 * 0.9
        ascii_footer = footer.encode("ascii", "replace").decode("ascii")
        # putText still smooths glyphs in some builds, so draw on a scratch canvas and threshold to two tones.
        text = np.full_like(page, 255)
        cv2.putText(text, ascii_footer, (round(bleed * dpi + 0.17 * dpi), round(bleed * dpi + trim_h - 0.08 * dpi)), cv2.FONT_HERSHEY_SIMPLEX, font_scale, 0, max(1, round(dpi / 300 * 2)), cv2.LINE_8)
        page = np.minimum(page, np.where(text < 128, 0, 255).astype(np.uint8))
    meta = params.get("metadata") or {}
    info = PngImagePlugin.PngInfo()
    info.add_text("Title", str(meta.get("title", "Outline")))
    info.add_text("Description", str(meta.get("subject", "")))
    info.add_text("Comment", f"{', '.join(str(k) for k in meta.get('keywords', []))}. {meta.get('licence', '')}")
    buf = io.BytesIO()
    Image.fromarray(page).save(buf, format="PNG", dpi=(dpi, dpi), pnginfo=info, optimize=True)
    return buf.getvalue()


REQUIRED = ("widthIn", "heightIn", "lineWeightPt", "pdfKey", "pngKey")


def render_print_file(job: Dict[str, Any], storage=None) -> Dict[str, Any]:  # noqa: ANN001
    params = dict(job.get("params") or {})
    for f in REQUIRED:
        if f not in params:
            raise PrintFileError(f"params.{f} is required")
    if params.get("outputContainer", "print-files") != "print-files":
        raise PrintFileError("output container must be print-files")
    if not params.get("lineWeightPt"):
        params["lineWeightPt"] = DEFAULT_LINE_PT.get(str(params.get("sizeCode", "8x10")), 1.5)
    if storage is None:
        from .custom.storage import default_storage

        storage = default_storage()
    svg = storage.get(job["container"], job["sourceKey"]).decode("utf-8")
    try:
        art = parse_svg(svg)
    except ValueError as exc:
        raise PrintFileError(f"master is not a centerline SVG: {exc}") from exc
    if not art.paths:
        raise PrintFileError("master has no paths")
    pdf = build_pdf(art, params)
    png = build_png(art, params)
    storage.put("print-files", params["pdfKey"], pdf, "application/pdf")
    storage.put("print-files", params["pngKey"], png, "image/png")
    return {"status": "ok", "task": "render_print_file", "pdfKey": params["pdfKey"], "pngKey": params["pngKey"], "pdfBytes": len(pdf), "pngBytes": len(png)}


__all__ = ["render_print_file", "build_pdf", "build_png", "fit", "PrintFileError", "polylines"]
