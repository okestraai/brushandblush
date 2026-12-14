"""Catalog seeding tasks (PRD §18 steps 4, 5, 7, 8; MOD-2; DECISIONS "Every outline master is a vector").

Pipeline per candidate:  clean_lineart -> quality_check -> vector_trace   (the vector is the master)
Per chosen design:       render_master (per-size SVG / optional 300 DPI PNG), watermark_preview, coloured_example

Images travel inline as base64 in `params` (the worker has no access to the API's storage); results come back
as base64 too. Everything a shopper can see is rendered from the vector, never from the generated raster.
Payload shape = `ImagingJob` in packages/contracts/src/jobs.ts.
"""
from __future__ import annotations

import base64
import hashlib
import io
from typing import Any, Dict, List, Optional

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from .vector import compare, line_px_for, parse_svg, region_stats, render, to_svg, trace_centerlines
from .vector.render import DEFAULT_LINE_PT
from .vector.trace import estimate_line_px
from .sizing import fit_scale, fitted_art_in, orient_size

# ── defaults (overridable per job through params) ─────────────────────────────
MIN_PIXELS = 800_000  # "generate at about 1 MP"
INK_MIN, INK_MAX = 0.01, 0.40  # share of ink: below = blank, above = cluttered
GREY_MAX = 0.06  # share of mid-grey pixels before clean-up: above = shaded art (EC-SEED-02)
COLOUR_MAX = 0.03  # share of saturated pixels: above = coloured art
SPECK_PX = 12  # ink blobs smaller than this many px are specks
DUP_HAMMING = 8  # of 64 bits: closer than this = near-duplicate (EC-GEN-05, EC-SEED-05)
OVERLAP_MIN = 0.85  # render-back precision and recall
# SIZE-1 calibration (DECISIONS 2026-12-13): printed regions smaller than this are pockets (between fingers, an ear,
# a raindrop tip) that take one dab of colour or stay as line; they never decide whether a size is colourable.
POCKET_MAX_MM2 = 4.0
# A size stays colourable with a few narrow strips (a horizon band, a gap beside a wall): it fails only when a region
# is narrower than HARD_FLOOR_SHARE x MIN_REGION (no tool fits) or narrow regions cover more than NARROW_SHARE_MAX of
# the printed art.
HARD_FLOOR_SHARE = 0.5
NARROW_SHARE_MAX = 0.015


class TaskError(ValueError):
    pass


# ── image io ──────────────────────────────────────────────────────────────────
def _decode(b64: Optional[str]) -> np.ndarray:
    if not b64:
        raise TaskError("params.imageB64 is required")
    try:
        img = Image.open(io.BytesIO(base64.b64decode(b64)))
        img.load()
    except Exception as exc:  # noqa: BLE001 - any decode failure is a bad payload
        raise TaskError(f"cannot decode image: {exc}") from exc
    # Providers may return line art on a transparent background (GPT Image does). A plain convert("RGB") turns
    # transparent pixels black, so the page reads as solid ink ("cluttered"). Flatten onto white paper instead.
    if img.mode in ("RGBA", "LA", "PA") or (img.mode == "P" and "transparency" in img.info):
        rgba = img.convert("RGBA")
        paper = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
        img = Image.alpha_composite(paper, rgba)
    return np.asarray(img.convert("RGB"))


def png_b64(arr: np.ndarray) -> str:
    """PNG with no text chunks or EXIF (L-15: nothing about prompts or generators in served files)."""
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="PNG", optimize=True)
    return base64.b64encode(buf.getvalue()).decode("ascii")


# ── perceptual hash (DCT pHash, 64 bits as 16 hex chars) ─────────────────────
def phash(grey: np.ndarray) -> str:
    small = cv2.resize(grey.astype(np.float32), (32, 32), interpolation=cv2.INTER_AREA)
    dct = cv2.dct(small)[:8, :8]
    med = np.median(dct.flatten()[1:])
    bits = (dct > med).flatten()
    return f"{int(''.join('1' if b else '0' for b in bits), 2):016x}"


def hamming(a: str, b: str) -> int:
    return bin(int(a, 16) ^ int(b, 16)).count("1")


# ── step 4: clean-up ──────────────────────────────────────────────────────────
def clean(rgb: np.ndarray, speck_px: int = SPECK_PX) -> Dict[str, Any]:
    grey = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    total = grey.size
    grey_share = float(((grey > 60) & (grey < 200)).sum() / total)
    colour_share = float(((hsv[..., 1] > 60) & (hsv[..., 2] > 60)).sum() / total)
    _, bw = cv2.threshold(grey, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    ink = (bw == 0).astype(np.uint8)
    # Despeckle: drop tiny ink blobs, then fill tiny paper holes inside strokes.
    n, labels, stats, _ = cv2.connectedComponentsWithStats(ink, connectivity=8)
    keep = np.zeros(n, bool)
    keep[1:] = stats[1:, cv2.CC_STAT_AREA] >= speck_px
    ink = keep[labels].astype(np.uint8)
    paper = 1 - ink
    n2, labels2, stats2, _ = cv2.connectedComponentsWithStats(paper, connectivity=4)
    holes = np.zeros(n2, bool)
    holes[1:] = stats2[1:, cv2.CC_STAT_AREA] < max(4, speck_px // 3)
    ink[holes[labels2]] = 1
    cleaned = np.where(ink > 0, 0, 255).astype(np.uint8)
    return {"cleaned": cleaned, "grey_share": grey_share, "colour_share": colour_share, "specks_removed": int((~keep[1:]).sum())}


def bridge_gaps(cleaned: np.ndarray, close_px: Optional[int] = None, max_area_kernels: float = 3.0) -> Dict[str, Any]:
    """Draw the small bridges a line drawing is missing (EC-GEN-02), so near-touching line ends become closed shapes
    and paint cannot bleed through. Uses the same closing as `gap_leaks`, but keeps only small bridge components
    (at most `max_area_kernels` kernel areas); a long open stretch is a real gap, stays open and still fails the check.
    Callers can escalate the strength (0.5, 1, 3): bigger bridges close more but blur thin details."""
    ink = (cleaned < 128).astype(np.uint8)
    line_px = max(1.0, estimate_line_px(ink.astype(bool)))
    k_px = close_px or gap_close_px(line_px)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k_px, k_px))
    added = (cv2.morphologyEx(ink, cv2.MORPH_CLOSE, k) & (1 - ink)).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(added, connectivity=8)
    max_area = max_area_kernels * k_px * k_px
    keep = np.zeros(n, bool)
    keep[1:] = stats[1:, cv2.CC_STAT_AREA] <= max_area
    bridged = ink | keep[labels].astype(np.uint8)
    return {"cleaned": np.where(bridged > 0, 0, 255).astype(np.uint8), "bridges": int(keep[1:].sum())}


def task_clean_lineart(job: Dict[str, Any]) -> Dict[str, Any]:
    p = job["params"]
    rgb = _decode(p.get("imageB64"))
    out = clean(rgb, int(p.get("speckPx", SPECK_PX)))
    bridges = 0
    strength = p.get("bridgeGaps")
    if strength:
        b = bridge_gaps(out["cleaned"], max_area_kernels=3.0 if strength is True else float(strength))
        out["cleaned"], bridges = b["cleaned"], b["bridges"]
    shaded = out["grey_share"] > float(p.get("greyMax", GREY_MAX))
    coloured = out["colour_share"] > float(p.get("colourMax", COLOUR_MAX))
    reasons = (["shaded"] if shaded else []) + (["coloured"] if coloured else [])
    return {
        "status": "ok",
        "task": "clean_lineart",
        "passed": not reasons,
        "reasons": reasons,
        "greyShare": round(out["grey_share"], 4),
        "colourShare": round(out["colour_share"], 4),
        "specksRemoved": out["specks_removed"],
        "bridgesAdded": bridges,
        "widthPx": int(rgb.shape[1]),
        "heightPx": int(rgb.shape[0]),
        "phash": phash(out["cleaned"]),
        "cleanedB64": png_b64(out["cleaned"]),
    }


# ── step 5: raster checks ─────────────────────────────────────────────────────
def _big_regions(ink: np.ndarray, min_area: int) -> int:
    paper = (ink == 0).astype(np.uint8)
    n, _, stats, _ = cv2.connectedComponentsWithStats(paper, connectivity=4)
    return int((stats[1:, cv2.CC_STAT_AREA] >= min_area).sum()) if n > 1 else 0


def gap_leaks(cleaned: np.ndarray, close_px: int, min_area_share: float = 0.002) -> int:
    """EC-GEN-02: bridge gaps up to `close_px` and count the colourable regions that appear. A new region of
    real size means two areas were joined by a gap, so paint would bleed. Slivers created by joining two
    nearby lines are ignored (they are below `min_area_share` of the image)."""
    ink = (cleaned < 128).astype(np.uint8)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (close_px, close_px))
    closed = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, k)
    min_area = max(16, int(ink.size * min_area_share))
    return max(0, _big_regions(closed, min_area) - _big_regions(ink, min_area))


def region_profile(art, width_in: float, height_in: float, line_pt: float, dpi: float = 150.0, pocket_mm2: float = POCKET_MAX_MM2):
    """Closed paper regions once printed at this size and line weight: (width_mm, area_mm2) per region, where width
    is the widest circle that fits inside (a sliver has a big area but cannot be coloured), plus the printed art
    area in mm2. Regions touching the edge and pockets smaller than `pocket_mm2` (one dab of colour fills them) are
    left out. The art is placed as the print file places it (SIZE-1: oriented, uniformly fitted, footer band
    reserved), never stretched to the page."""
    art_w_in, art_h_in = fitted_art_in(art.width, art.height, width_in, height_in)
    img = render(art, width_px=max(1, int(round(art_w_in * dpi))), height_px=max(1, int(round(art_h_in * dpi))), line_px=line_px_for(dpi, line_pt))
    paper = (img > 127).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(paper, connectivity=4)
    px_mm = dpi / 25.4
    dist = cv2.distanceTransform(paper, cv2.DIST_L2, 5)
    border = set(np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]])).tolist())
    min_px = pocket_mm2 * px_mm * px_mm
    maxima = np.zeros(n, np.float32)
    np.maximum.at(maxima, labels.ravel(), dist.ravel())
    regions = []
    for lab in range(1, n):
        if lab in border or stats[lab, cv2.CC_STAT_AREA] < min_px:
            continue
        regions.append((2.0 * float(maxima[lab]) / px_mm, float(stats[lab, cv2.CC_STAT_AREA]) / (px_mm * px_mm)))
    return regions, (art_w_in * 25.4) * (art_h_in * 25.4)


def smallest_region_width_mm(art, width_in: float, height_in: float, line_pt: float, dpi: float = 150.0, pocket_mm2: float = POCKET_MAX_MM2) -> float:
    """Narrowest closed paper region (not a pocket) once printed at this size; 0 when there is none."""
    regions, _ = region_profile(art, width_in, height_in, line_pt, dpi, pocket_mm2)
    return min((w for w, _ in regions), default=0.0)


def gap_close_px(line_px: float) -> int:
    return max(5, int(round(line_px * 2.5)) | 1)


def task_quality_check(job: Dict[str, Any]) -> Dict[str, Any]:
    p = job["params"]
    cleaned = cv2.cvtColor(_decode(p.get("imageB64")), cv2.COLOR_RGB2GRAY)
    h, w = cleaned.shape
    ink = cleaned < 128
    ink_share = float(ink.sum() / ink.size)
    line_px = estimate_line_px(ink)
    leaks = gap_leaks(cleaned, gap_close_px(line_px))
    regions = region_stats(cleaned)["regions"]
    own = p.get("phash") or phash(cleaned)
    dup_of = None
    dup_dist = 65
    for ref in p.get("existingHashes", []) or []:
        d = hamming(own, ref["hash"] if isinstance(ref, dict) else ref)
        if d < dup_dist:
            dup_dist, dup_of = d, (ref.get("id") if isinstance(ref, dict) else ref)
    reasons: List[str] = []
    if w * h < int(p.get("minPixels", MIN_PIXELS)):
        reasons.append("low_resolution")
    if ink_share < float(p.get("inkMin", INK_MIN)):
        reasons.append("blank")
    if ink_share > float(p.get("inkMax", INK_MAX)):
        reasons.append("cluttered")
    if line_px < 1.5:
        reasons.append("lines_too_thin")
    if leaks > int(p.get("maxLeaks", 0)):
        reasons.append("open_regions")
    if regions < int(p.get("minRegions", 4)):
        reasons.append("too_few_regions")
    if dup_dist < int(p.get("dupHamming", DUP_HAMMING)):
        reasons.append("duplicate")
    return {
        "status": "ok",
        "task": "quality_check",
        "passed": not reasons,
        "reasons": reasons,
        "inkShare": round(ink_share, 4),
        "linePx": round(line_px, 2),
        "gapLeaks": leaks,
        "regions": regions,
        "phash": own,
        "duplicateOf": dup_of if dup_dist < int(p.get("dupHamming", DUP_HAMMING)) else None,
        "duplicateDistance": dup_dist if dup_of is not None else None,
    }


# ── step 4b + gate: centerline trace and the vector quality gate ─────────────
def size_gate(art, sizes: List[Dict[str, Any]], min_region_mm: float, required: Optional[List[str]] = None, pocket_mm2: float = POCKET_MAX_MM2) -> List[Dict[str, Any]]:
    """Per size: is the art still colourable at that size's line weight (no region under the hard floor, narrow
    regions under NARROW_SHARE_MAX of the art)? A failing size is not offered. `required` (SIZE-1) marks the sizes the design must be sellable at; the trace task fails on any of them."""
    req = set(required or [])
    out = []
    for s in sizes:
        pt = float(s.get("linePt") or DEFAULT_LINE_PT.get(s["code"], 1.5))
        regions, art_mm2 = region_profile(art, float(s["widthIn"]), float(s["heightIn"]), pt, pocket_mm2=pocket_mm2)
        mm = min((w for w, _ in regions), default=0.0)
        narrow = sum(a for w, a in regions if w < min_region_mm) / max(art_mm2, 1e-9)
        offered = bool(regions) and mm >= min_region_mm * HARD_FLOOR_SHARE and narrow <= NARROW_SHARE_MAX
        out.append({"code": s["code"], "linePt": pt, "smallestRegionMm": round(mm, 2), "narrowShare": round(narrow, 4), "offered": offered, "required": s["code"] in req})
    return out


def task_vector_trace(job: Dict[str, Any]) -> Dict[str, Any]:
    p = job["params"]
    cleaned = cv2.cvtColor(_decode(p.get("imageB64")), cv2.COLOR_RGB2GRAY)
    h, w = cleaned.shape
    ink = cleaned < 128
    art = trace_centerlines(ink, tolerance_px=float(p.get("tolerancePx", 1.0)))
    line_px = max(1.0, estimate_line_px(ink))
    back = render(art, width_px=w, height_px=h, line_px=line_px)
    cmp = compare(cleaned, back)
    leaks = gap_leaks(back, gap_close_px(line_px))
    # SIZE-1: `requiredSizes` lists size codes the design must be colourable at. Absent = old rule (any one size).
    required = p.get("requiredSizes")
    sizes = size_gate(art, p.get("sizes") or [], float(p.get("minRegionMm", 2.5)), required, float(p.get("pocketMm2", POCKET_MAX_MM2)))
    reasons: List[str] = []
    overlap_min = float(p.get("overlapMin", OVERLAP_MIN))
    if cmp["precision"] < overlap_min or cmp["recall"] < overlap_min:
        reasons.append("trace_mismatch")
    if leaks > int(p.get("maxLeaks", 0)):
        reasons.append("vector_open_regions")
    if sizes and not any(s["offered"] for s in sizes):
        reasons.append("no_colourable_size")
    if required is not None:
        known = {s["code"] for s in sizes}
        missing = [c for c in required if c not in known]
        if missing:
            raise TaskError(f"requiredSizes not in sizes: {', '.join(missing)}")
        for s in sizes:
            if s["required"] and not s["offered"]:
                reasons.append(f"size_not_colourable:{s['code']}")
    svg = to_svg(art, stroke_px=line_px, title=str(p.get("title", "Outline"))[:120])
    return {
        "status": "ok",
        "task": "vector_trace",
        "passed": not reasons,
        "reasons": reasons,
        "overlap": cmp,
        "vectorGapLeaks": leaks,
        "paths": len(art.paths),
        "segments": art.segment_count,
        "sizes": sizes,
        "svg": svg,
    }


# ── step 8: assets, all rendered from the vector ─────────────────────────────
def sized_svg(svg_text: str, width_in: float, height_in: float, line_pt: float, colour: str = "#000") -> str:
    """Per-size master: same paths, physical size in inches, stroke width in viewBox units = line_pt at that size."""
    art = parse_svg(svg_text)
    # SIZE-1: page turned to the art's orientation; with "meet" the art scales by the tighter axis, so the stroke
    # is computed from that same scale (in/unit), not from the width alone.
    width_in, height_in = orient_size(art.width, art.height, width_in, height_in)
    units_per_in = 1.0 / fit_scale(art.width, art.height, width_in, height_in)
    stroke = line_pt / 72.0 * units_per_in
    body = to_svg(art, stroke_px=stroke)
    body = body.replace(f'width="{_num(art.width)}" height="{_num(art.height)}"', f'width="{_num(width_in)}in" height="{_num(height_in)}in" preserveAspectRatio="xMidYMid meet"', 1)
    return body.replace('stroke="#000"', f'stroke="{colour}"', 1)


def _num(v: float) -> str:
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return s or "0"


def render_size(svg_text: str, width_in: float, height_in: float, line_pt: float, dpi: float = 300.0, ink: int = 0, antialias: bool = True) -> np.ndarray:
    """Print raster rendered from the vector at exact size; the stroke is line_pt wide in print at any size.
    SIZE-1: the page is turned to the art's orientation and the art is fitted and centred, never stretched."""
    art = parse_svg(svg_text)
    width_in, height_in = orient_size(art.width, art.height, width_in, height_in)
    page_w, page_h = int(round(width_in * dpi)), int(round(height_in * dpi))
    s = fit_scale(art.width, art.height, page_w, page_h)
    box_w, box_h = min(page_w, max(1, int(round(art.width * s)))), min(page_h, max(1, int(round(art.height * s))))
    art_img = render(art, width_px=box_w, height_px=box_h, line_px=line_px_for(dpi, line_pt), ink=ink, antialias=antialias)
    page = np.full((page_h, page_w), 255, np.uint8)
    x0, y0 = (page_w - box_w) // 2, (page_h - box_h) // 2
    page[y0 : y0 + box_h, x0 : x0 + box_w] = art_img
    return page


def task_render_master(job: Dict[str, Any]) -> Dict[str, Any]:
    p = job["params"]
    svg_text = p.get("svg")
    if not svg_text:
        raise TaskError("params.svg is required")
    colour = str(p.get("strokeColour", "#000"))
    masters = []
    for s in p.get("sizes") or []:
        pt = float(s.get("linePt") or DEFAULT_LINE_PT.get(s["code"], 1.5))
        item = {"code": s["code"], "linePt": pt, "svg": sized_svg(svg_text, float(s["widthIn"]), float(s["heightIn"]), pt, colour)}
        if p.get("png"):
            ink = int(p.get("inkGrey", 0))
            item["pngB64"] = png_b64(render_size(svg_text, float(s["widthIn"]), float(s["heightIn"]), pt, float(p.get("dpi", 300)), ink))
        masters.append(item)
    return {"status": "ok", "task": "render_master", "masters": masters}


def _font(size: int):
    try:
        return ImageFont.truetype("DejaVuSans-Bold.ttf", size)
    except OSError:
        return ImageFont.load_default()


def watermark(rgb: np.ndarray, text: str) -> np.ndarray:
    """Tiled diagonal watermark (CAT-5); visible on white paper and on colour."""
    base = Image.fromarray(rgb).convert("RGBA")
    w, h = base.size
    tile = Image.new("RGBA", (w * 2, h * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(tile)
    font = _font(max(14, w // 22))
    step_y = max(40, h // 6)
    for y in range(0, h * 2, step_y):
        offset = (y // step_y % 2) * (w // 4)
        for x in range(-w, w * 2, max(120, w // 2)):
            d.text((x + offset, y), text, fill=(150, 60, 90, 70), font=font)
    tile = tile.rotate(30, resample=Image.BICUBIC)
    left, top = w // 2, h // 2
    out = Image.alpha_composite(base, tile.crop((left, top, left + w, top + h)))
    return np.asarray(out.convert("RGB"))


def task_watermark_preview(job: Dict[str, Any]) -> Dict[str, Any]:
    p = job["params"]
    art = parse_svg(p.get("svg") or "")
    long_side = int(p.get("longSidePx", 900))
    scale = long_side / max(art.width, art.height)
    w, h = int(round(art.width * scale)), int(round(art.height * scale))
    # Preview line weight: the 8x10 weight at the preview's effective DPI.
    dpi = max(w, h) / 10.0
    img = render(art, width_px=w, height_px=h, line_px=max(1.0, line_px_for(dpi, float(p.get("linePt", DEFAULT_LINE_PT["8x10"])))), antialias=True)
    rgb = cv2.cvtColor(img, cv2.COLOR_GRAY2RGB)
    out = watermark(rgb, str(p.get("watermarkText", "Brush & Blush preview")))
    return {"status": "ok", "task": "watermark_preview", "widthPx": w, "heightPx": h, "pngB64": png_b64(out)}


def _hex(c: str):
    c = c.lstrip("#")
    return tuple(int(c[i : i + 2], 16) for i in (0, 2, 4))


def task_coloured_example(job: Dict[str, Any]) -> Dict[str, Any]:
    """Step 7: a coloured example (preview only, so raster is fine), always downsized and watermarked.

    With `imageB64` (a model-coloured image from the image generator) that image is used; otherwise closed
    regions are filled from the colour guide palette (deterministic fallback)."""
    p = job["params"]
    if p.get("imageB64"):
        src = _decode(p["imageB64"])
        long_side = int(p.get("longSidePx", 900))
        scale = long_side / max(src.shape[:2])
        small = cv2.resize(src, (int(round(src.shape[1] * scale)), int(round(src.shape[0] * scale))), interpolation=cv2.INTER_AREA)
        out = watermark(small, str(p.get("watermarkText", "Brush & Blush preview")))
        return {"status": "ok", "task": "coloured_example", "source": "model", "widthPx": int(small.shape[1]), "heightPx": int(small.shape[0]), "pngB64": png_b64(out)}
    art = parse_svg(p.get("svg") or "")
    long_side = int(p.get("longSidePx", 900))
    scale = long_side / max(art.width, art.height)
    w, h = int(round(art.width * scale)), int(round(art.height * scale))
    line = render(art, width_px=w, height_px=h, line_px=max(2.0, w / 300.0))
    palette = [_hex(c) for c in (p.get("palette") or ["#e8a0a8", "#f6ead2", "#a8c3a0", "#9cc5e0", "#f4d06f"])]
    paper = (line > 127).astype(np.uint8)
    n, labels = cv2.connectedComponents(paper, connectivity=4)
    rgb = np.full((h, w, 3), 255, np.uint8)
    border = set(np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]])).tolist())
    seed = int(hashlib.sha256((p.get("svg") or "")[:2000].encode()).hexdigest()[:8], 16)
    for lab in range(1, n):
        if lab in border:
            continue  # leave the background white
        rgb[labels == lab] = palette[(lab * 7 + seed) % len(palette)]
    rgb[line < 128] = (40, 30, 40)
    out = watermark(rgb, str(p.get("watermarkText", "Brush & Blush preview")))
    return {"status": "ok", "task": "coloured_example", "widthPx": w, "heightPx": h, "pngB64": png_b64(out)}


def _guard(fn):
    def run(job: Dict[str, Any]) -> Dict[str, Any]:
        try:
            return fn(job)
        except (ValueError, KeyError) as exc:  # bad svg / missing size fields = producer bug
            if isinstance(exc, TaskError):
                raise
            raise TaskError(str(exc)) from exc

    return run


CATALOG_HANDLERS = {
    name: _guard(fn)
    for name, fn in {
        "clean_lineart": task_clean_lineart,
        "quality_check": task_quality_check,
        "vector_trace": task_vector_trace,
        "render_master": task_render_master,
        "watermark_preview": task_watermark_preview,
        "coloured_example": task_coloured_example,
    }.items()
}
