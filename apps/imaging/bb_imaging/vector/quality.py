"""Quality gate after tracing (DECISIONS 2026-12-13): vector render vs cleaned raster, closed regions,
and whether the smallest region is still colourable at a given print size."""
from __future__ import annotations

from typing import Dict

import cv2
import numpy as np

from .model import VectorArt
from .render import line_px_for, render
from .trace import ink_mask


def region_stats(img: np.ndarray, *, min_region_px: int = 0) -> Dict[str, float]:
    """White regions (4-connected paper areas) and black components (strokes) of a line-art image."""
    ink = ink_mask(img)
    paper = (~ink).astype(np.uint8)
    n_white, _, wstats, _ = cv2.connectedComponentsWithStats(paper, connectivity=4)
    n_black, _, bstats, _ = cv2.connectedComponentsWithStats(ink.astype(np.uint8), connectivity=8)
    white_areas = wstats[1:, cv2.CC_STAT_AREA] if n_white > 1 else np.array([0])
    black_areas = bstats[1:, cv2.CC_STAT_AREA] if n_black > 1 else np.array([0])
    return {
        "regions": int(n_white - 1),
        "smallest_region_px": int(white_areas.min()),
        "small_regions": int((white_areas < min_region_px).sum()) if min_region_px else 0,
        "stroke_components": int(n_black - 1),
        "smallest_stroke_px": int(black_areas.min()),
    }


def compare(cleaned: np.ndarray, rendered: np.ndarray, *, tolerance_px: int = 2) -> Dict[str, float]:
    """Tolerant overlap: share of rendered ink near cleaned ink (precision) and vice versa (recall)."""
    a, b = ink_mask(cleaned), ink_mask(rendered)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * tolerance_px + 1, 2 * tolerance_px + 1))
    a_d = cv2.dilate(a.astype(np.uint8), k) > 0
    b_d = cv2.dilate(b.astype(np.uint8), k) > 0
    precision = float((b & a_d).sum() / max(1, b.sum()))
    recall = float((a & b_d).sum() / max(1, a.sum()))
    ra, rb = region_stats(a)["regions"], region_stats(b)["regions"]
    return {"precision": round(precision, 4), "recall": round(recall, 4), "regions_cleaned": ra, "regions_rendered": rb}


def smallest_region_mm2(art: VectorArt, width_in: float, height_in: float, line_pt: float, *, dpi: float = 100.0) -> float:
    """Area of the smallest paper region when printed at this size and line weight (rendered at `dpi`)."""
    img = render(art, width_px=int(round(width_in * dpi)), height_px=int(round(height_in * dpi)), line_px=line_px_for(dpi, line_pt))
    smallest_px = region_stats(img)["smallest_region_px"]
    px_mm = dpi / 25.4
    return float(smallest_px / (px_mm * px_mm))
