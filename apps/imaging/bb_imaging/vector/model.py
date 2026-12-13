"""Vector art model: open or closed paths made of cubic Bézier segments, in source-pixel units."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import List, Tuple

Point = Tuple[float, float]
# One cubic segment: (control1, control2, end). The start is the previous segment's end (or Path.start).
Segment = Tuple[Point, Point, Point]


@dataclass
class Path:
    start: Point
    segments: List[Segment] = field(default_factory=list)
    closed: bool = False

    def points(self) -> List[Point]:
        return [self.start] + [s[2] for s in self.segments]


@dataclass
class VectorArt:
    width: float
    height: float
    paths: List[Path] = field(default_factory=list)

    @property
    def segment_count(self) -> int:
        return sum(len(p.segments) for p in self.paths)
