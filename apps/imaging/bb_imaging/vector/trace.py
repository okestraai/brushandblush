"""Centerline tracing: pure black/white line art -> skeleton -> stroke graph -> cubic Béziers.

Why centerlines: a filled-outline trace (plain potrace) scales line thickness with the print, while
centerline strokes let print rendering choose line weight per size in physical units (DECISIONS
2026-12-13). Edges that meet at a junction share the junction's exact point, so regions that were
closed in the raster stay closed in the vector.
"""
from __future__ import annotations

from array import array
from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np

from .model import Path, Segment, VectorArt


def ink_mask(img: np.ndarray) -> np.ndarray:
    """True where there is ink. Accepts bool (True = ink), grey uint8 or RGB uint8 (dark = ink)."""
    if img.dtype == bool:
        return img
    if img.ndim == 3:
        img = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
    return img < 128


def skeletonize(ink: np.ndarray) -> np.ndarray:
    sk = cv2.ximgproc.thinning(ink.astype(np.uint8) * 255, thinningType=cv2.ximgproc.THINNING_ZHANGSUEN)
    return sk > 0


def estimate_line_px(ink: np.ndarray, skel: Optional[np.ndarray] = None) -> float:
    """Typical stroke width of the raster, from the distance transform sampled on the skeleton."""
    if not ink.any():
        return 0.0
    skel = skeletonize(ink) if skel is None else skel
    dt = cv2.distanceTransform(ink.astype(np.uint8), cv2.DIST_L2, 3)
    vals = dt[skel]
    return float(2.0 * np.median(vals)) if vals.size else 0.0


# Circular 8-neighbourhood order for crossing numbers: N, NE, E, SE, S, SW, W, NW.
_RING = [(-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)]


def _neighbour_stats(pad: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
    h, w = pad.shape
    p = pad.astype(np.uint8)
    ring = []
    for dy, dx in _RING:
        shifted = np.zeros_like(p)
        ys = slice(max(0, -dy), h - max(0, dy))
        xs = slice(max(0, -dx), w - max(0, dx))
        yd = slice(max(0, dy), h - max(0, -dy))
        xd = slice(max(0, dx), w - max(0, -dx))
        shifted[ys, xs] = p[yd, xd]
        ring.append(shifted)
    count = sum(r.astype(np.int16) for r in ring)
    crossing = sum(((ring[i] == 0) & (ring[(i + 1) % 8] == 1)).astype(np.int16) for i in range(8))
    return count, crossing


def _rdp(points: np.ndarray, tol: float, closed: bool) -> np.ndarray:
    if len(points) <= 2:
        return points
    approx = cv2.approxPolyDP(points.reshape(-1, 1, 2).astype(np.float32), tol, closed)
    return approx.reshape(-1, 2).astype(np.float64)


CORNER_DEG = 50.0  # a turn sharper than this is a corner: no smoothing across it


def _catmull_rom(points: np.ndarray, closed: bool) -> List[Segment]:
    """Catmull-Rom through the simplified points, as cubic Béziers.

    Corners (turns sharper than CORNER_DEG) get zero tangents so a rectangle stays a rectangle instead of
    bulging into a blob, and tangents are clamped to a third of the shorter neighbouring chord so a curve
    never overshoots its neighbours (both found by the render-back overlap gate on framed line art).
    """
    n = len(points)
    segs: List[Segment] = []
    if n < 2:
        return segs
    tangents = np.zeros_like(points)
    for i in range(n):
        if not closed and (i == 0 or i == n - 1):
            continue
        prev, nxt = points[(i - 1) % n], points[(i + 1) % n]
        d_in, d_out = points[i] - prev, nxt - points[i]
        l_in, l_out = np.linalg.norm(d_in), np.linalg.norm(d_out)
        if l_in < 1e-9 or l_out < 1e-9:
            continue
        cos = float(np.dot(d_in, d_out) / (l_in * l_out))
        if np.degrees(np.arccos(np.clip(cos, -1.0, 1.0))) > CORNER_DEG:
            continue  # corner
        t = (nxt - prev) / 2.0
        lt = np.linalg.norm(t)
        cap = min(l_in, l_out)
        if lt > cap:
            t = t * (cap / lt)
        tangents[i] = t
    count = n if closed else n - 1
    for i in range(count):
        j = (i + 1) % n
        p1, p2 = points[i], points[j]
        c1 = p1 + tangents[i] / 3.0
        c2 = p2 - tangents[j] / 3.0
        segs.append(((float(c1[0]), float(c1[1])), (float(c2[0]), float(c2[1])), (float(p2[0]), float(p2[1]))))
    return segs


def _fit(points: np.ndarray, closed: bool, tol: float) -> Optional[Path]:
    if closed and len(points) > 3 and np.allclose(points[0], points[-1]):
        points = points[:-1]
    simple = _rdp(points, tol, closed)
    if len(simple) < 2:
        return None
    if closed and len(simple) < 3:
        closed = False
    start = (float(simple[0][0]), float(simple[0][1]))
    return Path(start=start, segments=_catmull_rom(simple, closed), closed=closed)


def trace_centerlines(binary: np.ndarray, *, spur_px: Optional[float] = None, tolerance_px: float = 1.0) -> VectorArt:
    """Trace the centerlines of black line art. Returns strokes in source-pixel units (pixel centres at +0.5)."""
    ink = ink_mask(binary)
    h, w = ink.shape
    skel = skeletonize(ink)
    if spur_px is None:
        spur_px = max(2.0, 1.5 * estimate_line_px(ink, skel))

    pad = np.pad(skel, 1)
    W = w + 2
    count, crossing = _neighbour_stats(pad)
    # Crossing number only: 4-connected staircases left by thinning have 4 neighbours but are not junctions.
    junction = pad & (crossing >= 3)
    endpoint = pad & ~junction & (crossing <= 1) & (count >= 1) & (count <= 2)
    n_nodes, node_lab = cv2.connectedComponents((junction | endpoint).astype(np.uint8), connectivity=8)

    # Node positions: centroid of each cluster, in source-pixel coordinates.
    ys, xs = np.nonzero(node_lab)
    labs = node_lab[ys, xs]
    sums_x = np.bincount(labs, weights=xs, minlength=n_nodes)
    sums_y = np.bincount(labs, weights=ys, minlength=n_nodes)
    cnt = np.maximum(np.bincount(labs, minlength=n_nodes), 1)
    node_pos = np.stack([sums_x / cnt - 1 + 0.5, sums_y / cnt - 1 + 0.5], axis=1)
    is_junction = np.zeros(n_nodes, bool)
    is_junction[np.unique(node_lab[junction])] = True

    flat = pad.ravel().astype(np.uint8).tobytes()
    lab = array("i", node_lab.ravel().astype(np.int32).tobytes())
    visited = bytearray(len(flat))
    offs = (-W, 1, W, -1, -W + 1, W + 1, W - 1, -W - 1)  # 4-neighbours first

    edges: Dict[int, List] = {}  # id -> [nodeA, nodeB, [flat indices]]
    next_id = 0
    seen_pairs = set()
    extra_nodes: List[Tuple[float, float]] = []

    def add_edge(a: int, b: int, chain: List[int]) -> None:
        nonlocal next_id
        edges[next_id] = [a, b, chain]
        next_id += 1

    for p in np.flatnonzero(node_lab.ravel()).tolist():
        a = lab[p]
        for d in offs:
            q = p + d
            if not flat[q]:
                continue
            b = lab[q]
            if b == a:
                continue
            if b > 0:
                key = (p, q) if p < q else (q, p)
                if key not in seen_pairs:
                    seen_pairs.add(key)
                    add_edge(a, b, [p, q])
                continue
            if visited[q]:
                continue
            chain = [p, q]
            visited[q] = 1
            prev, cur = p, q
            end = -1
            while True:
                nxt = -1
                for d2 in offs:
                    r = cur + d2
                    if r == prev or not flat[r]:
                        continue
                    lb = lab[r]
                    if lb > 0 and (lb != a or len(chain) > 3):
                        nxt = r
                        break
                if nxt >= 0:
                    chain.append(nxt)
                    end = lab[nxt]
                    break
                for d2 in offs:
                    r = cur + d2
                    if flat[r] and not visited[r] and lab[r] == 0:
                        nxt = r
                        break
                if nxt < 0:
                    break
                visited[nxt] = 1
                chain.append(nxt)
                prev, cur = cur, nxt
            if end < 0:  # dead end without a detected endpoint: make one
                extra_nodes.append(((cur % W) - 1 + 0.5, (cur // W) - 1 + 0.5))
                end = n_nodes + len(extra_nodes) - 1
            add_edge(a, end, chain)

    # Pure cycles (no junction, no endpoint).
    loops: List[List[int]] = []
    for s in np.flatnonzero(pad.ravel()).tolist():
        if visited[s] or lab[s]:
            continue
        chain = [s]
        visited[s] = 1
        cur = s
        while True:
            nxt = -1
            for d in offs:
                r = cur + d
                if flat[r] and not visited[r] and lab[r] == 0:
                    nxt = r
                    break
            if nxt < 0:
                break
            visited[nxt] = 1
            chain.append(nxt)
            cur = nxt
        if len(chain) >= 3:
            loops.append(chain)

    all_pos = np.vstack([node_pos, np.array(extra_nodes).reshape(-1, 2)]) if extra_nodes else node_pos

    # Strokes that run into the paper edge close their regions against it: snap those ends onto the edge
    # (so the region stays closed at any print scale) and never prune them as spurs.
    margin = max(2.0, float(spur_px))
    near_border = (all_pos[:, 0] < margin) | (all_pos[:, 0] > w - margin) | (all_pos[:, 1] < margin) | (all_pos[:, 1] > h - margin)
    snapped = all_pos.copy()
    snapped[all_pos[:, 0] < margin, 0] = 0.0
    snapped[all_pos[:, 0] > w - margin, 0] = float(w)
    snapped[all_pos[:, 1] < margin, 1] = 0.0
    snapped[all_pos[:, 1] > h - margin, 1] = float(h)

    def chain_points(a: int, b: int, chain: List[int]) -> np.ndarray:
        pts = np.array([((c % W) - 1 + 0.5, (c // W) - 1 + 0.5) for c in chain], dtype=np.float64)
        pts[0] = all_pos[a]
        if b >= 0:
            pts[-1] = all_pos[b]
        # Only stroke ends (not junctions) are snapped; a junction near the edge keeps its place.
        if inc0.get(a, 0) == 1 and near_border[a]:
            pts = np.vstack([snapped[a], pts]) if not np.allclose(snapped[a], pts[0]) else pts
        if b >= 0 and inc0.get(b, 0) == 1 and near_border[b]:
            pts = np.vstack([pts, snapped[b]]) if not np.allclose(snapped[b], pts[-1]) else pts
        return pts

    inc0: Dict[int, int] = {}
    for a0, b0, _ in edges.values():
        inc0[a0] = inc0.get(a0, 0) + 1
        inc0[b0] = inc0.get(b0, 0) + 1

    # Edge records with geometry: id -> [a, b, pts]
    geo: Dict[int, List] = {eid: [a, b, chain_points(a, b, ch)] for eid, (a, b, ch) in edges.items()}

    def length(pts: np.ndarray) -> float:
        return float(np.linalg.norm(np.diff(pts, axis=0), axis=1).sum()) if len(pts) > 1 else 0.0

    def degrees() -> Dict[int, List[int]]:
        inc: Dict[int, List[int]] = {}
        for eid, (a, b, _) in geo.items():
            inc.setdefault(a, []).append(eid)
            inc.setdefault(b, []).append(eid)
        return inc

    # Spur pruning: short branches hanging off a junction are thinning artefacts; short isolated strokes are specks.
    for _ in range(3):
        inc = degrees()
        removed = False
        for eid in list(geo):
            a, b, pts = geo[eid]
            if a == b:
                continue
            da, db = len(inc.get(a, [])), len(inc.get(b, []))
            if (da == 1 and near_border[a]) or (db == 1 and near_border[b]):
                continue  # anchored on the paper edge
            short = length(pts) < spur_px
            if short and ((da == 1 and db >= 3) or (db == 1 and da >= 3) or (da == 1 and db == 1)):
                del geo[eid]
                removed = True
        if not removed:
            break

    # Merge through degree-2 nodes so strokes run junction to junction.
    closed_paths: List[np.ndarray] = []
    changed = True
    while changed:
        changed = False
        inc = degrees()
        for node, eids in inc.items():
            if len(eids) != 2:
                continue
            e1, e2 = eids
            if e1 not in geo or e2 not in geo:
                continue
            if e1 == e2:  # a loop through a single degree-2 node
                closed_paths.append(geo.pop(e1)[2])
                changed = True
                break
            a1, b1, p1 = geo[e1]
            a2, b2, p2 = geo[e2]
            if b1 != node:
                a1, b1, p1 = b1, a1, p1[::-1]
            if a2 != node:
                a2, b2, p2 = b2, a2, p2[::-1]
            del geo[e1], geo[e2]
            merged = np.vstack([p1, p2[1:]])
            geo[next_id] = [a1, b2, merged]
            next_id += 1
            changed = True
            break

    paths: List[Path] = []
    for a, b, pts in geo.values():
        if len(pts) < 2:
            continue
        path = _fit(pts, closed=(a == b and len(pts) > 3), tol=tolerance_px)
        if path:
            paths.append(path)
    for pts in closed_paths:
        path = _fit(pts, closed=True, tol=tolerance_px)
        if path:
            paths.append(path)
    for chain in loops:
        pts = np.array([((c % W) - 1 + 0.5, (c // W) - 1 + 0.5) for c in chain], dtype=np.float64)
        if length(pts) < spur_px:
            continue
        path = _fit(pts, closed=True, tol=tolerance_px)
        if path:
            paths.append(path)
    return VectorArt(width=float(w), height=float(h), paths=paths)

