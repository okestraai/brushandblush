"""SIZE-1 (DECISIONS 2026-12-13): one rule for placing a design on a print size, shared by the size gate, the
per-size masters and the print files, so the gate measures exactly what is printed.

- Orientation: a size is stored portrait (5 x 7). A landscape design is printed on the same paper turned
  sideways (7 x 5); a square design keeps the stored orientation.
- Fit: the art is scaled uniformly to fit inside the page (contain, centred), never stretched. Sizes whose aspect
  differs from the art (5x7 and 11x14 against 4:5 art) get white margins on the short axis.
- Footer: print files reserve a 16 pt band at the foot of the trim area for the order ID; the gate reserves it too.
"""
from __future__ import annotations

from typing import Tuple

PT_PER_IN = 72.0
FOOTER_BAND_PT = 16.0
FOOTER_BAND_IN = FOOTER_BAND_PT / PT_PER_IN


def orient_size(art_w: float, art_h: float, width_in: float, height_in: float) -> Tuple[float, float]:
    """Page size turned to match the art: landscape art gets the long side across."""
    short, long = min(width_in, height_in), max(width_in, height_in)
    if art_w > art_h:
        return long, short
    if art_h > art_w:
        return short, long
    return width_in, height_in


def fit_scale(art_w: float, art_h: float, box_w: float, box_h: float) -> float:
    """Uniform scale that fits the art inside the box (contain)."""
    return min(box_w / art_w, box_h / art_h)


def fitted_art_in(art_w: float, art_h: float, width_in: float, height_in: float, footer_in: float = FOOTER_BAND_IN) -> Tuple[float, float]:
    """Printed width and height of the art, in inches, on this size after orienting and fitting."""
    w, h = orient_size(art_w, art_h, width_in, height_in)
    s = fit_scale(art_w, art_h, w, h - footer_in)
    return art_w * s, art_h * s


__all__ = ["orient_size", "fit_scale", "fitted_art_in", "FOOTER_BAND_IN", "FOOTER_BAND_PT", "PT_PER_IN"]
