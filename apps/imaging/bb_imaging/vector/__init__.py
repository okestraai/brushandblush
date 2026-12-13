"""Shared vector module (DECISIONS 2026-12-13 "Every outline master is a vector").

Owner: admin-pipeline-engineer. First version written by custom-outline-engineer; signatures are a
contract between the catalog pipeline and custom outlines (tasks/todo.md "Shared vector module").

Raster line art (pure black/white) -> centerline strokes (cubic Béziers) -> SVG master.
Previews and print rasters are rendered back from the vector at exact size with per-size line weight.
"""
from .model import Path, VectorArt
from .trace import trace_centerlines
from .svg import parse_svg, to_svg
from .render import DEFAULT_LINE_PT, line_px_for, render
from .quality import compare, region_stats, smallest_region_mm2

__all__ = [
    "Path",
    "VectorArt",
    "trace_centerlines",
    "to_svg",
    "parse_svg",
    "render",
    "line_px_for",
    "DEFAULT_LINE_PT",
    "compare",
    "region_stats",
    "smallest_region_mm2",
]
