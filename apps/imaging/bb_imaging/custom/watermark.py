"""Watermarked low-resolution previews (PRD §6 step 5, CAT-5): tiled diagonal text over the outline."""
from __future__ import annotations

import numpy as np
from PIL import Image, ImageDraw, ImageFont

TEXT = "PREVIEW  ·  Brush and Blush"
COLOUR = (200, 80, 110)  # rose; never pure black, so the mark can't be mistaken for a line


def watermark(grey: np.ndarray, *, opacity: float = 0.35) -> np.ndarray:
    base = Image.fromarray(grey).convert("RGBA")
    w, h = base.size
    size = max(14, w // 28)
    try:
        font = ImageFont.load_default(size=size)
    except TypeError:  # pragma: no cover - Pillow < 10.1
        font = ImageFont.load_default()
    tile = Image.new("RGBA", (w * 2, h * 2), (0, 0, 0, 0))
    draw = ImageDraw.Draw(tile)
    step_y = size * 4
    step_x = int(draw.textlength(TEXT, font=font)) + size * 2
    alpha = int(255 * opacity)
    for row, y in enumerate(range(0, h * 2, step_y)):
        offset = (row % 2) * step_x // 2
        for x in range(-step_x, w * 2, step_x):
            draw.text((x + offset, y), TEXT, font=font, fill=(*COLOUR, alpha))
    tile = tile.rotate(30, resample=Image.BICUBIC)
    left, top = (tile.width - w) // 2, (tile.height - h) // 2
    base.alpha_composite(tile.crop((left, top, left + w, top + h)))
    return np.asarray(base.convert("RGB"))
