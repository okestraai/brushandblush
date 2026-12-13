"""`custom-outlines` queue handlers. Payload = `CustomOutlineJob` in packages/contracts/src/jobs.ts.

The API decides everything about safety and access; this worker only touches pixels:
- `scan`: normalise the upload (orientation, strip metadata) and measure photo quality. The API runs the
  ContentClassifier/HashMatcher on the normalised copy when this returns (MOD-8/9). Hash matching on
  the original bytes already happened at intake, before this job was queued.
- `convert`: crop to the print aspect ratio, convert to line art (baseline OpenCV converter), clean to
  pure black/white, trace to centerline strokes, save the SVG master, and render watermarked previews
  from the vector. The API rescans the outline (MOD-11) when this returns.

CUS-9: customer photos never leave our own infrastructure. This package imports no network client
other than our blob storage; `test_custom.py` enforces that.
"""
from __future__ import annotations

import io
import json
import time
from typing import Any, Callable, Dict, List, Optional

import numpy as np
from PIL import Image

from .. import vector
from .converter import BaselineOutlineConverter, OutlineConverter, check_line_art, render_clean, smallest_region_mm2
from .prepare import UnreadableImage, prepare
from .storage import Storage, default_storage
from .watermark import watermark

STEPS = ("scan", "convert")
DETAIL_LEVELS = ("simple", "medium", "intricate")
MAX_VARIANTS = 3
MIN_REGION_MM2 = 12.0  # smallest colourable area at print size (about 3.5 x 3.5 mm)
PREVIEW_LONG_SIDE = 1000

Progress = Callable[[int], None]


class InvalidCustomJob(ValueError):
    pass


def _require_str(d: Dict[str, Any], key: str) -> str:
    v = d.get(key)
    if not isinstance(v, str) or not v:
        raise InvalidCustomJob(f"{key} is required")
    return v


def validate(data: Any) -> Dict[str, Any]:
    if not isinstance(data, dict) or data.get("step") not in STEPS:
        raise InvalidCustomJob(f"unknown step {data.get('step') if isinstance(data, dict) else data!r}")
    _require_str(data, "uploadId")
    params = data.get("params")
    if not isinstance(params, dict):
        raise InvalidCustomJob("params is required")
    _require_str(params, "sourceKey")
    _require_str(params, "container")
    if data["step"] == "scan":
        _require_str(params, "outputKey")
    else:
        _require_str(data, "conversionJobId")
        _require_str(params, "outputPrefix")
        if params.get("detailLevel") not in DETAIL_LEVELS:
            raise InvalidCustomJob("detailLevel must be simple, medium or intricate")
        aspect = params.get("aspect")
        if not isinstance(aspect, dict) or not all(isinstance(aspect.get(k), (int, float)) and aspect[k] > 0 for k in ("w", "h")):
            raise InvalidCustomJob("aspect {w,h} is required")
        crop = params.get("crop")
        if not isinstance(crop, dict) or not all(isinstance(crop.get(k), (int, float)) for k in ("x", "y", "w", "h")):
            raise InvalidCustomJob("crop {x,y,w,h} is required")
        n = params.get("variants", MAX_VARIANTS)
        if not isinstance(n, int) or not 1 <= n <= MAX_VARIANTS:
            raise InvalidCustomJob("variants must be 1..3")
    return data


def run_scan(job: Dict[str, Any], storage: Storage) -> Dict[str, Any]:
    p = job["params"]
    t0 = time.perf_counter()
    raw = storage.get(p["container"], p["sourceKey"])
    try:
        jpeg, info = prepare(raw)
    except UnreadableImage as exc:
        return {"step": "scan", "uploadId": job["uploadId"], "status": "unreadable", "error": str(exc)[:200]}
    storage.put(p["container"], p["outputKey"], jpeg, "image/jpeg")
    return {
        "step": "scan",
        "uploadId": job["uploadId"],
        "status": "ok",
        "normalizedKey": p["outputKey"],
        **info,
        "timings": {"totalMs": round((time.perf_counter() - t0) * 1000)},
    }


def crop_to_aspect(rgb: np.ndarray, crop: Dict[str, float], aspect_w: float, aspect_h: float) -> np.ndarray:
    """Crop by fractions of the image, then trim the longer side so the result has exactly aspect w:h."""
    h, w = rgb.shape[:2]
    x0 = int(round(min(max(crop["x"], 0.0), 1.0) * w))
    y0 = int(round(min(max(crop["y"], 0.0), 1.0) * h))
    x1 = int(round(min(max(crop["x"] + crop["w"], 0.0), 1.0) * w))
    y1 = int(round(min(max(crop["y"] + crop["h"], 0.0), 1.0) * h))
    if x1 - x0 < 16 or y1 - y0 < 16:
        x0, y0, x1, y1 = 0, 0, w, h
    cw, ch = x1 - x0, y1 - y0
    target = aspect_w / aspect_h
    if cw / ch > target:
        nw = int(round(ch * target))
        x0 += (cw - nw) // 2
        cw = nw
    else:
        nh = int(round(cw / target))
        y0 += (ch - nh) // 2
        ch = nh
    return rgb[y0 : y0 + ch, x0 : x0 + cw]


def _png(img: np.ndarray, *, bilevel: bool = False) -> bytes:
    out = io.BytesIO()
    pil = Image.fromarray(img)
    if bilevel:
        pil = pil.convert("1", dither=Image.Dither.NONE)
    pil.save(out, "PNG", optimize=True)
    return out.getvalue()


def upload_prefix(upload_id: str) -> str:
    return f"custom/{upload_id}/"


def clearance_key(upload_id: str) -> str:
    return f"{upload_prefix(upload_id)}clearance.json"


def is_cleared(storage: Storage, upload_id: str) -> bool:
    """Defence in depth (QA review-custom #1): the API writes a clearance marker only after both safety scans
    passed (or a moderator approved). Without it this worker refuses to convert, whatever the queue says."""
    try:
        marker = json.loads(storage.get("uploads", clearance_key(upload_id)).decode("utf8"))
    except Exception:
        return False
    return marker.get("uploadId") == upload_id and marker.get("status") == "accepted"


def run_convert(job: Dict[str, Any], storage: Storage, converter: Optional[OutlineConverter] = None, progress: Optional[Progress] = None) -> Dict[str, Any]:
    p = job["params"]
    base = {"step": "convert", "uploadId": job["uploadId"], "conversionJobId": job["conversionJobId"]}
    prefix = upload_prefix(job["uploadId"])
    if p["container"] != "uploads" or not p["sourceKey"].startswith(prefix) or not p["outputPrefix"].startswith(prefix):
        return {**base, "status": "refused", "error": "keys_outside_upload"}
    if not is_cleared(storage, job["uploadId"]):
        return {**base, "status": "refused", "error": "not_cleared"}
    converter = converter or BaselineOutlineConverter()
    report = progress or (lambda _pct: None)
    t_start = time.perf_counter()
    raw = storage.get(p["container"], p["sourceKey"])
    rgb = np.asarray(Image.open(io.BytesIO(raw)).convert("RGB"))
    rgb = crop_to_aspect(rgb, p["crop"], float(p["aspect"]["w"]), float(p["aspect"]["h"]))
    report(10)
    n = int(p.get("variants", MAX_VARIANTS))
    seed = int(p.get("seed", 0))
    sizes: List[Dict[str, Any]] = list(p.get("sizes", []))
    variants = []
    for i in range(n):
        t0 = time.perf_counter()
        art_raster = converter.convert(rgb, detail=p["detailLevel"], variant=i, seed=seed)
        t1 = time.perf_counter()
        clean = np.where(art_raster.ink, 0, 255).astype(np.uint8)
        raster_checks = check_line_art(clean, line_px=art_raster.line_px, min_region_px=art_raster.min_region_px // 4)
        # Trace the 1-px region boundaries (the cleaned raster's centerlines) to Bézier strokes.
        art = vector.trace_centerlines(art_raster.centerline, spur_px=2.0 * art_raster.line_px)
        t2 = time.perf_counter()
        h, w = clean.shape
        back = render_clean(art, width_px=w, height_px=h, line_px=art_raster.line_px)
        overlap = vector.compare(clean, back)
        vector_checks = check_line_art(back, line_px=art_raster.line_px, min_region_px=art_raster.min_region_px // 4)
        region_drift = abs(overlap["regions_rendered"] - overlap["regions_cleaned"]) / max(1, overlap["regions_cleaned"])
        vector_ok = bool(
            vector_checks["pure_black_white"]
            and vector_checks["specks"] == 0
            and vector_checks["even_line_weight"]
            and overlap["precision"] >= 0.98
            and overlap["recall"] >= 0.98
            and region_drift <= 0.02
        )
        size_results = []
        for s in sizes:
            line_pt = float(s.get("linePt") or vector.DEFAULT_LINE_PT.get(s["code"], 1.5))
            mm2 = smallest_region_mm2(art, float(s["widthIn"]), float(s["heightIn"]), line_pt)
            size_results.append({"code": s["code"], "smallestRegionMm2": round(mm2, 1), "ok": mm2 >= MIN_REGION_MM2})
        svg = vector.to_svg(art, stroke_px=float(art_raster.line_px), title="Custom outline")
        long_side = PREVIEW_LONG_SIDE
        ps = long_side / max(w, h)
        pw, ph = max(1, round(w * ps)), max(1, round(h * ps))
        preview = watermark(render_clean(art, width_px=pw, height_px=ph, line_px=max(2.0, long_side / 450)))
        t3 = time.perf_counter()
        prefix = p["outputPrefix"].rstrip("/")
        keys = {"svgKey": f"{prefix}/v{i}.svg", "cleanKey": f"{prefix}/v{i}-clean.png", "previewKey": f"{prefix}/v{i}-preview.png"}
        storage.put(p["container"], keys["svgKey"], svg.encode("utf8"), "image/svg+xml")
        storage.put(p["container"], keys["cleanKey"], _png(clean, bilevel=True), "image/png")
        storage.put(p["container"], keys["previewKey"], _png(preview), "image/png")
        variants.append(
            {
                "index": i,
                **keys,
                "widthPx": int(w),
                "heightPx": int(h),
                "regions": int(raster_checks["regions"]),
                "paths": len(art.paths),
                "checks": raster_checks,
                "vectorChecks": {**vector_checks, **overlap, "ok": vector_ok},
                "sizes": size_results,
                "ok": bool(raster_checks["ok"] and vector_ok),
                "timings": {"convertMs": round((t1 - t0) * 1000), "traceMs": round((t2 - t1) * 1000), "renderMs": round((t3 - t2) * 1000)},
            }
        )
        report(10 + int(85 * (i + 1) / n))
    return {
        "step": "convert",
        "uploadId": job["uploadId"],
        "conversionJobId": job["conversionJobId"],
        "status": "ok",
        "converter": getattr(converter, "name", "unknown"),
        "detailLevel": p["detailLevel"],
        "seed": seed,
        "variants": variants,
        "timings": {"totalMs": round((time.perf_counter() - t_start) * 1000)},
    }


def handle(data: Any, *, storage: Optional[Storage] = None, progress: Optional[Progress] = None) -> Dict[str, Any]:
    job = validate(data)
    store = storage or default_storage()
    if job["step"] == "scan":
        return run_scan(job, store)
    return run_convert(job, store, progress=progress)


__all__ = ["handle", "validate", "run_scan", "run_convert", "crop_to_aspect", "InvalidCustomJob"]
