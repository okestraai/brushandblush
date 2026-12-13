"""Rasterise vector art at an exact pixel size with a chosen stroke width.

No anti-aliasing: with `ink=0` the output is pure black/white (CUS-4, print files). `ink` > 0 draws grey
strokes for the pencil ink profile. Print PNGs: `render(art, width_px=round(w_in*300), ...,
line_px=line_px_for(300, DEFAULT_LINE_PT[size]))`.
"""
from __future__ import annotations

from typing import Dict, List

import cv2
import numpy as np

from .model import VectorArt

# DECISIONS 2026-12-13: default stroke weights per print size, in points (admin-editable upstream).
DEFAULT_LINE_PT: Dict[str, float] = {"5x7": 1.0, "8x10": 1.5, "11x14": 2.0, "16x20": 2.5}

_SHIFT = 4  # sub-pixel precision for cv2 drawing (1/16 px)


def line_px_for(dpi: float, line_pt: float) -> float:
    return line_pt / 72.0 * dpi


def _flatten(p0, c1, c2, p3, px_per_unit: float) -> np.ndarray:
    p0, c1, c2, p3 = (np.asarray(v, dtype=np.float64) for v in (p0, c1, c2, p3))
    approx_len = (np.linalg.norm(c1 - p0) + np.linalg.norm(c2 - c1) + np.linalg.norm(p3 - c2)) * px_per_unit
    n = int(min(200, max(2, approx_len / 2.0)))
    t = np.linspace(0.0, 1.0, n + 1)[:, None]
    mt = 1 - t
    return mt**3 * p0 + 3 * mt**2 * t * c1 + 3 * mt * t**2 * c2 + t**3 * p3


def polylines(art: VectorArt, sx: float, sy: float) -> List[np.ndarray]:
    out: List[np.ndarray] = []
    scale = np.array([sx, sy])
    for p in art.paths:
        pts = [np.array([p.start], dtype=np.float64)]
        prev = p.start
        for c1, c2, e in p.segments:
            pts.append(_flatten(prev, c1, c2, e, max(sx, sy))[1:])
            prev = e
        out.append(np.vstack(pts) * scale)
    return out


def cv_thickness(line_px: float) -> int:
    """cv2 draws only odd stroke widths (thickness t -> about 2*ceil(t/2)+1 px, t=1 -> 1 px).
    Pick the thickness whose drawn width is nearest to `line_px` (the old round() over-drew by up to 1 px)."""
    if line_px < 2.0:
        return 1
    odd = max(3, 2 * int(round((line_px - 1) / 2.0)) + 1)
    return odd - 1


def _draw(img: np.ndarray, art: VectorArt, sx: float, sy: float, line_px: float, ink: int, offset_y: float = 0.0) -> None:
    thickness = cv_thickness(line_px)
    f = float(1 << _SHIFT)
    for i, pl in enumerate(polylines(art, sx, sy)):
        pts = np.round((pl - [0.5, 0.5 + offset_y]) * f).astype(np.int32).reshape(-1, 1, 2)
        cv2.polylines(img, [pts], art.paths[i].closed, int(ink), thickness=thickness, lineType=cv2.LINE_8, shift=_SHIFT)


def render(art: VectorArt, *, width_px: int, height_px: int, line_px: float, ink: int = 0, antialias: bool = False) -> np.ndarray:
    """Greyscale uint8 image, white background, strokes of `line_px` pixels in colour `ink`.

    antialias=False: pure two-tone output (stroke width within +-1 px of `line_px`).
    antialias=True: 4x supersampled in horizontal bands, then area-averaged, so the printed stroke width
    matches `line_px` to about 0.25 px; grey appears only at stroke edges (print files, previews).
    """
    width_px, height_px = int(width_px), int(height_px)
    sx, sy = width_px / art.width, height_px / art.height
    if not antialias:
        img = np.full((height_px, width_px), 255, np.uint8)
        _draw(img, art, sx, sy, line_px, ink)
        return img
    ss = 4
    out = np.empty((height_px, width_px), np.uint8)
    band = max(16, int(4_000_000 // max(1, width_px * ss * ss)))  # keep each supersampled band near 16 MB
    margin = int(np.ceil(line_px)) + 2
    for y0 in range(0, height_px, band):
        y1 = min(height_px, y0 + band)
        top = max(0, y0 - margin)
        bottom = min(height_px, y1 + margin)
        big = np.full(((bottom - top) * ss, width_px * ss), 255, np.uint8)
        _draw(big, art, sx * ss, sy * ss, line_px * ss, ink, offset_y=top * ss)
        small = cv2.resize(big, (width_px, bottom - top), interpolation=cv2.INTER_AREA)
        out[y0:y1] = small[y0 - top : y1 - top]
    return out
