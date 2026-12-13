"""Upload normalisation and photo-quality assessment (CUS-1, NFR-7, EC-CUS-01..03).

- Decode by content (JPEG, PNG, WebP, HEIC/HEIF); anything else is unreadable.
- Apply the EXIF orientation, then re-encode as a fresh JPEG with no metadata at all (drops GPS/location,
  camera serials, thumbnails).
- Measure: blur (variance of the Laplacian), brightness, contrast, edge density (is there a subject?)
  and a face count (Haar cascade) for the many-faces warning.
These are photo checks, not safety checks: safety (MOD-8/9) runs in the API on the normalised image.
"""
from __future__ import annotations

import io
from dataclasses import asdict, dataclass, field
from typing import List, Tuple

import cv2
import numpy as np
from PIL import Image, ImageOps

try:  # HEIC/HEIF (iPhone default)
    from pillow_heif import register_heif_opener

    register_heif_opener()
    HEIF = True
except Exception:  # pragma: no cover - the Docker image always has it
    HEIF = False

# Decompression-bomb guard: 25 MB files never legitimately exceed ~100 MP.
Image.MAX_IMAGE_PIXELS = 120_000_000
ACCEPTED_FORMATS = {"JPEG", "PNG", "WEBP", "HEIF", "HEIC"}
NORMALISED_MAX_LONG_SIDE = 6000  # keeps the stored copy bounded; enough for any print size


class UnreadableImage(ValueError):
    pass


@dataclass
class Quality:
    blur: float
    brightness: float
    dark_fraction: float
    contrast: float
    edge_density: float
    faces: int
    issues: List[str] = field(default_factory=list)
    warnings: List[str] = field(default_factory=list)


# Thresholds (tuned on synthetic and sample photos; see test_custom.py). Issues refuse before any job runs.
BLUR_MIN = 25.0
BRIGHTNESS_MIN = 40.0
DARK_FRACTION_MAX = 0.85
CONTRAST_MIN = 14.0
EDGE_DENSITY_MIN = 0.001
MANY_FACES = 5


def decode(data: bytes) -> Tuple[Image.Image, str]:
    try:
        im = Image.open(io.BytesIO(data))
        fmt = (im.format or "").upper()
        if fmt not in ACCEPTED_FORMATS:
            raise UnreadableImage(f"unsupported format {fmt or 'unknown'}")
        im.load()
    except UnreadableImage:
        raise
    except Exception as exc:  # truncated, corrupt, bomb, ...
        raise UnreadableImage(str(exc)) from exc
    return im, fmt


def normalise(data: bytes) -> Tuple[bytes, np.ndarray, str]:
    """Returns (clean JPEG bytes without metadata, RGB array, source format)."""
    im, fmt = decode(data)
    im = ImageOps.exif_transpose(im)
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
        im = Image.alpha_composite(bg, im)
    im = im.convert("RGB")
    if max(im.size) > NORMALISED_MAX_LONG_SIDE:
        im.thumbnail((NORMALISED_MAX_LONG_SIDE, NORMALISED_MAX_LONG_SIDE), Image.LANCZOS)
    out = io.BytesIO()
    # A new Image from raw pixels carries no info dict, so nothing (EXIF, XMP, ICC, GPS) can leak through.
    clean = Image.frombytes("RGB", im.size, im.tobytes())
    clean.save(out, "JPEG", quality=92, optimize=True)
    return out.getvalue(), np.asarray(clean), fmt


_face_cascade = None


def _faces(grey: np.ndarray) -> int:
    global _face_cascade
    if _face_cascade is None:
        _face_cascade = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    if _face_cascade.empty():  # pragma: no cover
        return 0
    min_side = max(24, min(grey.shape) // 30)
    found = _face_cascade.detectMultiScale(grey, scaleFactor=1.15, minNeighbors=6, minSize=(min_side, min_side))
    return int(len(found))


def assess(rgb: np.ndarray) -> Quality:
    h, w = rgb.shape[:2]
    s = 1024 / max(h, w)
    small = cv2.resize(rgb, (max(1, round(w * s)), max(1, round(h * s))), interpolation=cv2.INTER_AREA) if s < 1 else rgb
    grey = cv2.cvtColor(small, cv2.COLOR_RGB2GRAY)
    blur = float(cv2.Laplacian(grey, cv2.CV_64F).var())
    brightness = float(grey.mean())
    dark = float((grey < 40).mean())
    contrast = float(grey.std())
    med = float(np.median(grey))
    edges = cv2.Canny(cv2.GaussianBlur(grey, (5, 5), 0), int(max(10, 0.66 * med)), int(min(255, 1.33 * med + 30)))
    density = float((edges > 0).mean())
    faces = _faces(cv2.equalizeHist(grey))
    q = Quality(round(blur, 2), round(brightness, 2), round(dark, 4), round(contrast, 2), round(density, 5), faces)
    if brightness < BRIGHTNESS_MIN or dark > DARK_FRACTION_MAX:
        q.issues.append("too_dark")
    if contrast < CONTRAST_MIN:
        q.issues.append("no_clear_subject")
    elif blur < BLUR_MIN:
        q.issues.append("too_blurry")
    elif density < EDGE_DENSITY_MIN:
        q.issues.append("no_clear_subject")
    if faces >= MANY_FACES:
        q.warnings.append("many_faces")
    return q


def prepare(data: bytes) -> Tuple[bytes, dict]:
    jpeg, rgb, fmt = normalise(data)
    q = assess(rgb)
    h, w = rgb.shape[:2]
    return jpeg, {"width": int(w), "height": int(h), "sourceFormat": fmt, "quality": asdict(q)}
