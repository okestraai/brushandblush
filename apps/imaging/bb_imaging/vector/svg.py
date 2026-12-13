"""SVG master read/write. Strokes only (`fill="none"`); line weight is chosen at render time per size."""
from __future__ import annotations

import re
from typing import List, Optional

from .model import Path, VectorArt


def _f(v: float) -> str:
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return s if s not in ("-0", "") else "0"


def path_d(p: Path) -> str:
    parts = [f"M{_f(p.start[0])} {_f(p.start[1])}"]
    for c1, c2, e in p.segments:
        parts.append(f"C{_f(c1[0])} {_f(c1[1])} {_f(c2[0])} {_f(c2[1])} {_f(e[0])} {_f(e[1])}")
    if p.closed:
        parts.append("Z")
    return "".join(parts)


def to_svg(art: VectorArt, *, stroke_px: Optional[float] = None, title: str = "Outline") -> str:
    """Serialise to SVG. `stroke_px` (viewBox units) is the default weight for viewers; renderers override it."""
    sw = _f(stroke_px if stroke_px else max(1.0, art.width / 500.0))
    paths = "\n".join(f'    <path d="{path_d(p)}"/>' for p in art.paths)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {_f(art.width)} {_f(art.height)}" '
        f'width="{_f(art.width)}" height="{_f(art.height)}" data-bb-format="centerline-v1">\n'
        f"  <title>{title}</title>\n"
        f'  <g fill="none" stroke="#000" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round">\n'
        f"{paths}\n"
        "  </g>\n</svg>\n"
    )


_NUM = r"-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?"


def parse_svg(text: str) -> VectorArt:
    """Parse the subset we write (absolute M/L/C/Z in `d`). Raises ValueError on anything else."""
    vb = re.search(r'viewBox="\s*(' + _NUM + r")\s+(" + _NUM + r")\s+(" + _NUM + r")\s+(" + _NUM + r')\s*"', text)
    if not vb:
        raise ValueError("svg: missing viewBox")
    art = VectorArt(width=float(vb.group(3)), height=float(vb.group(4)))
    for d in re.findall(r'<path[^>]*\sd="([^"]*)"', text):
        tokens = re.findall(r"[MLCZmlcz]|" + _NUM, d)
        i = 0
        cur: Optional[Path] = None
        last = (0.0, 0.0)

        def nums(n: int) -> List[float]:
            nonlocal i
            vals = [float(t) for t in tokens[i : i + n]]
            if len(vals) != n:
                raise ValueError("svg: truncated path")
            i += n
            return vals

        cmd = ""
        while i < len(tokens):
            t = tokens[i]
            if t.isalpha():
                cmd = t
                i += 1
                if cmd in "Zz":
                    if cur:
                        cur.closed = True
                    continue
            if cmd not in "MLC":
                raise ValueError(f"svg: unsupported command {cmd!r}")
            if cmd == "M":
                x, y = nums(2)
                cur = Path(start=(x, y))
                art.paths.append(cur)
                last = (x, y)
                cmd = "L"  # implicit lineto after moveto
            elif cmd == "L":
                x, y = nums(2)
                if cur is None:
                    raise ValueError("svg: L before M")
                lx, ly = last
                cur.segments.append(((lx + (x - lx) / 3, ly + (y - ly) / 3), (lx + 2 * (x - lx) / 3, ly + 2 * (y - ly) / 3), (x, y)))
                last = (x, y)
            else:
                v = nums(6)
                if cur is None:
                    raise ValueError("svg: C before M")
                cur.segments.append(((v[0], v[1]), (v[2], v[3]), (v[4], v[5])))
                last = (v[4], v[5])
    return art
