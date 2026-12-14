"""Print files from the vector master (FUL-1, DIG-2, DIG-11, EC-DIG-03).

Run: docker compose run --rm imaging python -m unittest discover -s bb_imaging -p "test_*.py"
"""
from __future__ import annotations

import io
import math
import re
import tempfile
import unittest
import zlib

import numpy as np
from PIL import Image

from . import tasks
from .custom.storage import LocalStorage
from .print_file import PrintFileError, build_pdf, build_png, fit, render_print_file
from .vector import Path, VectorArt, line_px_for, to_svg

W, H = 1000.0, 1250.0  # 4:5 source art


def master() -> VectorArt:
    art = VectorArt(width=W, height=H)
    # One long horizontal stroke through the middle (measured), plus a closed circle away from it.
    a, b = (100.0, 625.0), (900.0, 625.0)
    art.paths.append(Path(start=a, segments=[((a[0] + (b[0] - a[0]) / 3, a[1]), (a[0] + 2 * (b[0] - a[0]) / 3, a[1]), b)]))
    cx, cy, r, k = 750.0, 300.0, 100.0, 0.5523
    pts = [(cx + r, cy), (cx, cy + r), (cx - r, cy), (cx, cy - r)]
    circle = Path(start=pts[0], closed=True)
    for i in range(4):
        p0, p1 = pts[i], pts[(i + 1) % 4]
        t0 = ((p0[1] - cy) * -1, p0[0] - cx)
        t1 = ((p1[1] - cy) * -1, p1[0] - cx)
        circle.segments.append(((p0[0] + k * t0[0], p0[1] + k * t0[1]), (p1[0] - k * t1[0], p1[1] - k * t1[1]), p1))
    art.paths.append(circle)
    return art


def params(size: str, w: float, h: float, line_pt: float, **over):
    p = {
        "purpose": "print", "orderNumber": "BB-TEST123", "orderItemId": "item1", "widthIn": w, "heightIn": h, "bleedIn": 0.125,
        "dpi": 300, "lineWeightPt": line_pt, "inkProfile": "standard", "outputContainer": "print-files",
        "pdfKey": f"orders/BB-TEST123/item1/{size}.pdf", "pngKey": f"orders/BB-TEST123/item1/{size}.png",
        "footerText": "Brush and Blush order BB-TEST123", "includeGuides": False,
        "metadata": {"title": "Pier walk", "subject": "Brush and Blush order BB-TEST123", "keywords": ["order:BB-TEST123"], "licence": "Personal use"},
    }
    p.update(over)
    return p


def pdf_content(pdf: bytes, page: int = 0) -> str:
    streams = re.findall(rb"stream\n(.*?)\nendstream", pdf, re.S)
    return zlib.decompress(streams[page]).decode("latin-1")


# (size, width in, height in, configured LINE_WEIGHT in points)
SIZES = [("5x7", 5.0, 7.0, 1.0), ("16x20", 16.0, 20.0, 2.5)]


class PrintFileTests(unittest.TestCase):
    def test_pdf_is_vector_at_exact_size_with_configured_stroke(self):
        for size, w, h, pt in SIZES:
            with self.subTest(size=size):
                pdf = build_pdf(master(), params(size, w, h, pt))
                self.assertTrue(pdf.startswith(b"%PDF-1.4"))
                box = re.search(rb"/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]", pdf)
                self.assertAlmostEqual(float(box.group(1)), (w + 0.25) * 72, places=2)
                self.assertAlmostEqual(float(box.group(2)), (h + 0.25) * 72, places=2)
                content = pdf_content(pdf)
                widths = [float(x) for x in re.findall(r"(?m)^([\d.]+) w$", content)]
                self.assertEqual(widths, [pt])  # stroke width in points, unscaled (no cm transform)
                self.assertNotIn(" cm", content)
                self.assertGreaterEqual(content.count(" c\n") + content.count(" c"), 5)  # Bézier curves survive
                self.assertNotIn(b"/Image", pdf)  # no raster anywhere
                self.assertIn(b"BB-TEST123", pdf)  # DIG-11 footer + metadata (zlib text is in the stream)
                self.assertIn("BB-TEST123", content)
                self.assertIn(b"/Title (Pier walk)", pdf)

    def test_png_is_300dpi_exact_size_black_white_with_configured_stroke(self):
        for size, w, h, pt in SIZES:
            with self.subTest(size=size):
                p = params(size, w, h, pt)
                png = build_png(master(), p)
                img = Image.open(io.BytesIO(png))
                self.assertEqual(img.size, (round((w + 0.25) * 300), round((h + 0.25) * 300)))
                self.assertEqual(tuple(round(d) for d in img.info["dpi"]), (300, 300))
                a = np.asarray(img)
                # Only black/white, apart from anti-aliased stroke edges: every grey pixel touches white.
                grey = (a > 0) & (a < 255)
                padded = np.pad(a, 1, constant_values=255)
                touches_white = np.zeros_like(grey)
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        touches_white |= padded[1 + dy : 1 + dy + a.shape[0], 1 + dx : 1 + dx + a.shape[1]] == 255
                self.assertTrue(np.all(touches_white[grey]), "grey pixels away from a stroke edge")
                self.assertLess(grey.sum(), (a < 255).sum())  # most ink is solid black
                # Stroke width: integrate ink across the horizontal stroke in one column (left quarter, away from
                # the circle and above the footer band).
                bleed_px = 0.125 * 300
                scale, dx, dy = fit(master(), w * 300, h * 300 - 16 / 72 * 300)
                col = round(bleed_px + dx + 250 * scale)
                y_mid = bleed_px + dy + 625 * scale
                band = a[round(y_mid - 40) : round(y_mid + 40), col].astype(np.float64)
                measured = float(np.sum(255 - band) / 255)
                expected = line_px_for(300, pt)
                self.assertAlmostEqual(measured, expected, delta=max(0.75, expected * 0.1), msg=f"{size}: {measured:.2f}px vs {expected:.2f}px")

    def test_size_1_landscape_design_prints_on_a_turned_sheet(self):
        land = VectorArt(width=H, height=W, paths=master().paths)  # 1250 x 1000: landscape
        pdf = build_pdf(land, params("16x20", 16, 20, 2.5))
        box = re.search(rb"/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]", pdf)
        self.assertAlmostEqual(float(box.group(1)), 20.25 * 72, places=2)
        self.assertAlmostEqual(float(box.group(2)), 16.25 * 72, places=2)
        img = Image.open(io.BytesIO(build_png(land, params("16x20", 16, 20, 2.5))))
        self.assertEqual(img.size, (round(20.25 * 300), round(16.25 * 300)))
        # Portrait art on the stored portrait size is unchanged.
        self.assertEqual(Image.open(io.BytesIO(build_png(master(), params("8x10", 8, 10, 1.5)))).size, (round(8.25 * 300), round(10.25 * 300)))

    def test_light_grey_ink_profile_strokes_grey(self):
        pdf = build_pdf(master(), params("8x10", 8, 10, 1.5, inkProfile="light_grey"))
        self.assertIn("0.6 G", pdf_content(pdf))

    def test_download_gets_guides_and_check_mark(self):
        pdf = build_pdf(master(), params("8x10", 8, 10, 1.5, bleedIn=0, includeGuides=True, guideLines=["Print at actual size."]))
        self.assertIn(b"/Count 2", pdf)
        self.assertIn("1 inch", pdf_content(pdf, 0))
        self.assertIn("Print at actual size.", pdf_content(pdf, 1))

    def test_task_reads_master_from_storage_and_writes_print_files(self):
        with tempfile.TemporaryDirectory() as root:
            storage = LocalStorage(root)
            storage.put("masters", "designs/pier/master.svg", to_svg(master()).encode(), "image/svg+xml")
            job = tasks.validate({"task": "render_print_file", "sourceKey": "designs/pier/master.svg", "container": "masters", "params": params("8x10", 8, 10, 1.5)})
            res = render_print_file(job, storage=storage)
            self.assertEqual(res["status"], "ok")
            self.assertTrue(storage.get("print-files", res["pdfKey"]).startswith(b"%PDF"))
            self.assertEqual(Image.open(io.BytesIO(storage.get("print-files", res["pngKey"]))).size, (round(8.25 * 300), round(10.25 * 300)))

    def test_rejects_bad_jobs(self):
        with tempfile.TemporaryDirectory() as root:
            storage = LocalStorage(root)
            storage.put("masters", "m.svg", b'<svg viewBox="0 0 10 10"><rect width="5" height="5"/></svg>', "image/svg+xml")
            with self.assertRaises(PrintFileError):
                render_print_file({"sourceKey": "m.svg", "container": "masters", "params": params("8x10", 8, 10, 1.5)}, storage=storage)
            with self.assertRaises(PrintFileError):
                render_print_file({"sourceKey": "m.svg", "container": "masters", "params": {"widthIn": 8}}, storage=storage)


if __name__ == "__main__":
    unittest.main()
