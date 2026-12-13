"""Photo -> line art (CUS-4, CUS-5). D6 (the line-art model) is undecided, so this is a deterministic
classical baseline behind the `OutlineConverter` interface; a model can replace it without changing
callers.

Baseline: resize to ~1.3 MP -> edge-preserving smoothing -> colour clustering in Lab (seeded k-means)
-> label clean-up -> regions = connected components of each cluster, split further by strong Canny
edges -> small and sliver regions merged into neighbours -> region boundaries drawn at one line weight.
Because lines are the boundaries of a partition of the picture, every region is closed by
construction; merging before drawing means there are no specks. Detail level sets the cluster count
and the minimum region size, which is what changes the number of regions (CUS-5).

The raster this produces is an intermediate: it is traced to centerline strokes (bb_imaging.vector)
and the SVG is the master (DECISIONS 2026-12-13).
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, Optional, Protocol

import cv2
import numpy as np


@dataclass(frozen=True)
class DetailParams:
    clusters: int
    min_region_frac: float  # of the picture area
    smoothing_passes: int
    label_median: int
    use_edges: bool


DETAIL: Dict[str, DetailParams] = {
    "simple": DetailParams(clusters=5, min_region_frac=1 / 220, smoothing_passes=4, label_median=9, use_edges=False),
    "medium": DetailParams(clusters=8, min_region_frac=1 / 900, smoothing_passes=3, label_median=7, use_edges=True),
    "intricate": DetailParams(clusters=13, min_region_frac=1 / 3500, smoothing_passes=2, label_median=5, use_edges=True),
}

WORKING_LONG_SIDE = 1400


@dataclass
class LineArt:
    ink: np.ndarray  # bool, True = black line: the cleaned pure black/white raster (CUS-4 checks)
    centerline: np.ndarray  # bool, 1-px region boundaries: what gets traced to the SVG master
    line_px: int
    regions: int
    min_region_px: int
    params: Dict[str, float]
    ids: Optional[np.ndarray] = None  # final region map (debug / tests)


class OutlineConverter(Protocol):
    name: str

    def convert(self, rgb: np.ndarray, *, detail: str, variant: int = 0, seed: int = 0) -> LineArt: ...


def _variant_params(base: DetailParams, variant: int) -> DetailParams:
    """Variants differ visibly but stay inside the detail level: 0 = base, 1 = bolder/simpler, 2 = finer."""
    if variant == 1:
        return DetailParams(max(3, base.clusters - 1), base.min_region_frac * 1.6, base.smoothing_passes + 1, base.label_median + 2, base.use_edges)
    if variant == 2:
        return DetailParams(base.clusters + 2, base.min_region_frac * 0.75, max(1, base.smoothing_passes - 1), max(3, base.label_median - 2), base.use_edges)
    return base


def resize_long_side(rgb: np.ndarray, long_side: int) -> np.ndarray:
    h, w = rgb.shape[:2]
    s = long_side / max(h, w)
    if abs(s - 1) < 1e-3:
        return rgb
    return cv2.resize(rgb, (max(1, round(w * s)), max(1, round(h * s))), interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)


def _fill_unknown(ids: np.ndarray) -> np.ndarray:
    """Give every 0 pixel the id of the nearest known pixel (one distance transform with labels)."""
    unknown = ids == 0
    if not unknown.any():
        return ids
    if unknown.all():
        return np.ones_like(ids)
    _, lab = cv2.distanceTransformWithLabels(unknown.astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    known_ids = ids[~unknown]  # raster order = the order DIST_LABEL_PIXEL numbers the zero pixels
    out = ids.copy()
    out[unknown] = known_ids[lab[unknown] - 1]
    return out


def _relabel(ids: np.ndarray) -> np.ndarray:
    """Split every id into 4-connected regions numbered 1..n (0 stays unknown until filled)."""
    inner = ~boundaries(ids) & (ids != 0)
    _, comp = cv2.connectedComponents(inner.astype(np.uint8), connectivity=4)
    return _fill_unknown(comp.astype(np.int32))


def _open_regions(ids: np.ndarray, radius: int) -> np.ndarray:
    """Morphological opening of every region at once: cuts necks narrower than 2*radius and dissolves
    lobes with no colourable core, so drawing the lines cannot pinch off paper pockets."""
    dt = cv2.distanceTransform((~boundaries(ids)).astype(np.uint8), cv2.DIST_L2, 3)
    core = (dt >= radius).astype(np.uint8)
    if not core.any():
        return ids
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * radius + 1, 2 * radius + 1))
    opened = cv2.dilate(core, k) > 0
    return _fill_unknown(np.where(opened, ids, 0))


def boundaries(ids: np.ndarray) -> np.ndarray:
    b = np.zeros(ids.shape, bool)
    b[:, :-1] |= ids[:, :-1] != ids[:, 1:]
    b[:-1, :] |= ids[:-1, :] != ids[1:, :]
    return b


class BaselineOutlineConverter:
    name = "baseline-cv-1"

    def __init__(self, working_long_side: int = WORKING_LONG_SIDE) -> None:
        self.working_long_side = working_long_side

    def convert(self, rgb: np.ndarray, *, detail: str, variant: int = 0, seed: int = 0) -> LineArt:
        if detail not in DETAIL:
            raise ValueError(f"unknown detail level {detail!r}")
        p = _variant_params(DETAIL[detail], variant)
        img = resize_long_side(rgb, self.working_long_side)
        h, w = img.shape[:2]
        area = h * w
        line_px = max(2, int(round(max(h, w) / 450)))

        # 1. Edge-preserving smoothing (removes texture and sensor noise, keeps shape edges).
        sm = img
        for _ in range(p.smoothing_passes):
            sm = cv2.bilateralFilter(sm, d=9, sigmaColor=45, sigmaSpace=7)

        # 2. Colour clustering in Lab on a deterministic subsample, then nearest-centre for every pixel.
        lab = cv2.cvtColor(sm, cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)
        stride = max(1, int(np.sqrt(area / 60_000)))
        offset = seed % stride
        sample = cv2.cvtColor(sm[offset::stride, offset::stride], cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)
        k = int(min(p.clusters + (seed % 3) - 1 if seed else p.clusters, max(2, len(np.unique(sample, axis=0)))))
        cv2.setRNGSeed(1_000 + seed * 7919 + variant * 104_729)
        criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 30, 0.5)
        _, _, centres = cv2.kmeans(sample, k, None, criteria, 2, cv2.KMEANS_PP_CENTERS)
        d = ((lab[:, None, :] - centres[None, :, :]) ** 2).sum(axis=2)
        labels = d.argmin(axis=1).astype(np.uint8).reshape(h, w)

        # 3. Label clean-up (median on labels removes salt-and-pepper assignments).
        labels = cv2.medianBlur(labels, p.label_median)

        # 4. Strong edges split regions where colour alone does not (e.g. a face against similar skin tones).
        barrier = np.zeros((h, w), bool)
        if p.use_edges:
            grey = cv2.cvtColor(sm, cv2.COLOR_RGB2GRAY)
            med = float(np.median(grey))
            edges = cv2.Canny(grey, int(max(10, 0.66 * med)), int(min(255, 1.33 * med + 40)))
            n, comp, stats, _ = cv2.connectedComponentsWithStats(edges, connectivity=8)
            long_edges = np.isin(comp, np.flatnonzero(stats[:, cv2.CC_STAT_AREA] >= max(h, w) // 20)) & (comp > 0)
            barrier = long_edges

        ids = np.where(barrier, 0, labels.astype(np.int32) + 1)
        ids = _relabel(ids)

        # 5. Merge regions that are too small, or too thin to colour once lines are drawn (slivers), and
        # dissolve paper pockets that drawing the lines would pinch shut at a short narrow neck. Repeat until a
        # pass changes nothing, so the final map satisfies every rule at once.
        min_area = max(int(area * p.min_region_frac), 12 * line_px * line_px)
        min_width = 1.6 * line_px
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (line_px, line_px))
        ring = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * line_px + 1, 2 * line_px + 1))
        # Pocket test uses lines 2 px heavier than drawn, so a vector render (or a heavier print weight) can't
        # pinch a neck that the raster left open.
        heavy = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (line_px + 2, line_px + 2))
        for _ in range(12):
            ids = _relabel(_open_regions(_relabel(ids), line_px))
            ink = cv2.dilate(boundaries(ids).astype(np.uint8), heavy) > 0
            _, comp, stats, _ = cv2.connectedComponentsWithStats((~ink).astype(np.uint8), connectivity=4)
            pockets = np.flatnonzero(stats[:, cv2.CC_STAT_AREA] < 0.5 * min_area)
            pockets = pockets[pockets > 0]
            if pockets.size:
                mask = cv2.dilate(np.isin(comp, pockets).astype(np.uint8), ring) > 0
                ids = _relabel(np.where(mask, 0, ids))
            n = int(ids.max()) + 1
            areas = np.bincount(ids.ravel(), minlength=n)
            dt = cv2.distanceTransform((~boundaries(ids)).astype(np.uint8), cv2.DIST_L2, 3)
            widest = np.zeros(n, np.float32)
            np.maximum.at(widest, ids.ravel(), dt.ravel())
            # Colourable core: pixels at least min_width from any line. Long thin snakes have almost none.
            core = np.bincount(ids[dt >= min_width].ravel(), minlength=n)
            small = (areas < min_area) | (widest < min_width) | (core < 0.25 * min_area)
            small[0] = False
            if n > 2 and small[1:].all():  # never erase everything: keep the biggest region
                small[int(areas[1:].argmax()) + 1] = False
            if not pockets.size and (n <= 2 or not small[1:].any()):
                break
            ids = _fill_unknown(np.where(small[ids], 0, ids))
        ids = _relabel(ids)

        # 6. Lines: region boundaries, thickened to one weight.
        ink = cv2.dilate(boundaries(ids).astype(np.uint8), kernel) > 0
        ink = despeckle(ink, min_stroke_px=6 * line_px * line_px, min_region_px=min_area // 4)
        return LineArt(ink=ink, centerline=boundaries(ids), line_px=line_px, regions=int(ids.max()), min_region_px=min_area, params={"clusters": k, "min_region_px": min_area, "line_px": line_px}, ids=ids)


def despeckle(ink: np.ndarray, *, min_stroke_px: int, min_region_px: int) -> np.ndarray:
    """Remove isolated black specks and fill paper pockets too small to colour."""
    ink = ink.copy()
    n, comp, stats, _ = cv2.connectedComponentsWithStats(ink.astype(np.uint8), connectivity=8)
    tiny = np.flatnonzero(stats[:, cv2.CC_STAT_AREA] < min_stroke_px)
    tiny = tiny[tiny > 0]
    if tiny.size:
        ink[np.isin(comp, tiny)] = False
    n, comp, stats, _ = cv2.connectedComponentsWithStats((~ink).astype(np.uint8), connectivity=4)
    pockets = np.flatnonzero(stats[:, cv2.CC_STAT_AREA] < min_region_px)
    pockets = pockets[pockets > 0]
    if pockets.size:
        ink[np.isin(comp, pockets)] = True
    return ink


def check_line_art(img: np.ndarray, *, line_px: float, min_region_px: int) -> Dict[str, float]:
    """CUS-4 checks on a rendered outline: pure black/white, no specks, every region colourable, even line weight."""
    values = np.unique(img)
    pure = bool(np.isin(values, [0, 255]).all())
    ink = img < 128
    n_b, _, bstats, _ = cv2.connectedComponentsWithStats(ink.astype(np.uint8), connectivity=8)
    specks = int((bstats[1:, cv2.CC_STAT_AREA] < 4 * line_px * line_px).sum())
    n_w, _, wstats, _ = cv2.connectedComponentsWithStats((~ink).astype(np.uint8), connectivity=4)
    small = int((wstats[1:, cv2.CC_STAT_AREA] < min_region_px).sum())
    # Line weight: half-widths on the stroke ridge. Junctions are allowed to be a little wider.
    dt = cv2.distanceTransform(ink.astype(np.uint8), cv2.DIST_L2, 3)
    ridge = dt[(dt > 0) & (dt >= cv2.dilate(dt, np.ones((3, 3), np.uint8)))]
    # distance to the nearest paper pixel centre is ~half the width + 0.5 px
    p50 = float(np.percentile(ridge, 50) * 2 - 1) if ridge.size else 0.0
    p99 = float(np.percentile(ridge, 99) * 2 - 1) if ridge.size else 0.0
    return {
        "pure_black_white": pure,
        "specks": specks,
        "regions": int(n_w - 1),
        "small_regions": small,
        "line_width_p50": round(p50, 2),
        "line_width_p99": round(p99, 2),
        "even_line_weight": bool(p50 > 0 and p99 <= max(2.0 * p50, p50 + 3)),
        "ok": bool(pure and specks == 0 and small == 0 and p50 > 0 and p99 <= max(2.0 * p50, p50 + 3)),
    }


def fill_pinholes(img: np.ndarray, line_px: float) -> np.ndarray:
    """Ink paper specks smaller than ~1.5 line widths squared. They appear where two strokes leave a junction
    at a shallow angle and are not colourable regions, just stray white dots."""
    paper = (img >= 128).astype(np.uint8)
    n, comp, stats, _ = cv2.connectedComponentsWithStats(paper, connectivity=4)
    limit = max(4.0, 1.5 * max(1.0, line_px) ** 2)
    holes = np.flatnonzero(stats[:, cv2.CC_STAT_AREA] < limit)
    holes = holes[holes > 0]
    if not holes.size:
        return img
    out = img.copy()
    out[np.isin(comp, holes)] = 0
    return out


def render_clean(art, *, width_px: int, height_px: int, line_px: float) -> np.ndarray:
    """Pure black/white render of the vector master with pinholes filled (previews, checks, size gate)."""
    from .. import vector

    return fill_pinholes(vector.render(art, width_px=width_px, height_px=height_px, line_px=line_px), line_px)


def smallest_region_mm2(art, width_in: float, height_in: float, line_pt: float, *, dpi: float = 100.0) -> float:
    from .. import vector

    line_px = vector.line_px_for(dpi, line_pt)
    img = render_clean(art, width_px=int(round(width_in * dpi)), height_px=int(round(height_in * dpi)), line_px=line_px)
    smallest = vector.region_stats(img)["smallest_region_px"]
    px_mm = dpi / 25.4
    return float(smallest / (px_mm * px_mm))
