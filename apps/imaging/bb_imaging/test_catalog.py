"""Catalog tasks (M7). Run in the container:
docker compose run --rm -v "$PWD/apps/imaging/bb_imaging:/app/bb_imaging" imaging python -m unittest bb_imaging.test_catalog
"""
import base64
import io
import unittest

import cv2
import numpy as np
from PIL import Image

from . import catalog
from .tasks import InvalidJob, handle
from .vector import Path, VectorArt, to_svg

W, H = 896, 1120  # about 1 MP, portrait 4:5


def line_art(seed: int = 1, gap: bool = False, stroke: int = 6) -> np.ndarray:
    rng = np.random.default_rng(seed)
    img = np.full((H, W), 255, np.uint8)
    cv2.rectangle(img, (40, 40), (W - 40, H - 40), 0, stroke)
    for _ in range(5):
        cx, cy = int(rng.integers(200, W - 200)), int(rng.integers(200, H - 200))
        r = int(rng.integers(60, 140))
        if gap:
            cv2.ellipse(img, (cx, cy), (r, r), 0, 8, 360, 0, stroke)  # small opening: paint would leak
        else:
            cv2.circle(img, (cx, cy), r, 0, stroke)
    cv2.line(img, (40, H // 2), (W - 40, H // 2), 0, stroke)
    return img


def b64(arr: np.ndarray) -> str:
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode()


def job(task: str, **params):
    return handle({"task": task, "sourceKey": "inline", "container": "masters", "params": params})


def unb64(s: str) -> np.ndarray:
    return np.asarray(Image.open(io.BytesIO(base64.b64decode(s))))


SIZES = [
    {"code": "5x7", "widthIn": 5, "heightIn": 7, "linePt": 1.0},
    {"code": "8x10", "widthIn": 8, "heightIn": 10, "linePt": 1.5},
    {"code": "11x14", "widthIn": 11, "heightIn": 14, "linePt": 2.0},
    {"code": "16x20", "widthIn": 16, "heightIn": 20, "linePt": 2.5},
]


class CleanAndCheckTest(unittest.TestCase):
    def test_clean_removes_specks_and_outputs_pure_black_white(self):
        img = line_art()
        noisy = img.copy()
        rng = np.random.default_rng(3)
        for _ in range(200):
            y, x = int(rng.integers(0, H - 2)), int(rng.integers(0, W - 2))
            noisy[y : y + 2, x : x + 2] = 0
        out = job("clean_lineart", imageB64=b64(noisy))
        self.assertTrue(out["passed"])
        self.assertGreater(out["specksRemoved"], 150)
        cleaned = unb64(out["cleanedB64"])
        self.assertEqual(set(np.unique(cleaned).tolist()), {0, 255})

    def test_ec_seed_02_shaded_and_coloured_art_are_rejected(self):
        shaded = line_art()
        shaded[200:700, 200:700] = 128
        self.assertIn("shaded", job("clean_lineart", imageB64=b64(shaded))["reasons"])
        coloured = cv2.cvtColor(line_art(), cv2.COLOR_GRAY2RGB)
        coloured[100:600, 100:600] = (220, 40, 40)
        self.assertIn("coloured", job("clean_lineart", imageB64=b64(coloured))["reasons"])

    def test_mod_2_good_art_passes_raster_checks(self):
        out = job("quality_check", imageB64=b64(line_art()))
        self.assertEqual(out["reasons"], [])
        self.assertGreater(out["linePx"], 4)

    def test_ec_gen_02_gaps_fail_the_closed_region_check(self):
        out = job("quality_check", imageB64=b64(line_art(gap=True)))
        self.assertIn("open_regions", out["reasons"])

    def test_blank_low_resolution_and_duplicates(self):
        blank = np.full((H, W), 255, np.uint8)
        self.assertIn("blank", job("quality_check", imageB64=b64(blank))["reasons"])
        small = cv2.resize(line_art(), (400, 500), interpolation=cv2.INTER_NEAREST)
        self.assertIn("low_resolution", job("quality_check", imageB64=b64(small))["reasons"])
        h = catalog.phash(line_art(seed=7))
        dup = job("quality_check", imageB64=b64(line_art(seed=7)), existingHashes=[{"id": "d1", "hash": h}])
        self.assertIn("duplicate", dup["reasons"])
        self.assertEqual(dup["duplicateOf"], "d1")
        other = job("quality_check", imageB64=b64(line_art(seed=8)), existingHashes=[{"id": "d1", "hash": h}])
        self.assertNotIn("duplicate", other["reasons"])


class VectorGateTest(unittest.TestCase):
    def test_trace_gate_passes_and_offers_sizes(self):
        out = job("vector_trace", imageB64=b64(line_art()), sizes=SIZES, minRegionMm=2.5)
        self.assertTrue(out["passed"], out["reasons"])
        self.assertGreaterEqual(out["overlap"]["precision"], 0.85)
        self.assertGreaterEqual(out["overlap"]["recall"], 0.85)
        self.assertTrue(all(s["offered"] for s in out["sizes"]))
        self.assertIn('fill="none"', out["svg"])
        self.assertNotIn("<image", out["svg"])  # strokes only, no embedded raster

    def test_a_size_whose_smallest_region_is_too_small_is_not_offered(self):
        img = line_art()
        # two lines 6 px apart: a sliver region that is fine at 16x20 but not at 5x7
        cv2.line(img, (300, 900), (600, 900), 0, 3)
        cv2.line(img, (300, 909), (600, 909), 0, 3)
        cv2.line(img, (300, 900), (300, 909), 0, 3)
        cv2.line(img, (600, 900), (600, 909), 0, 3)
        out = job("vector_trace", imageB64=b64(img), sizes=SIZES, minRegionMm=1.5)
        offered = {s["code"]: s["offered"] for s in out["sizes"]}
        self.assertFalse(offered["5x7"])
        self.assertTrue(offered["16x20"])


def straight_line_svg() -> str:
    """One horizontal stroke across a 4:5 canvas plus a frame, in source px."""
    art = VectorArt(width=W, height=H, paths=[Path(start=(50.0, 560.0), segments=[((300.0, 560.0), (600.0, 560.0), (846.0, 560.0))])])
    return to_svg(art, stroke_px=6)


def stroke_pt(img: np.ndarray, dpi: float, ink: int = 0) -> float:
    """Printed stroke width: total ink coverage across one column (edge pixels count by their coverage)."""
    col = img[:, img.shape[1] // 2].astype(np.float64)
    return float(((255 - col) / (255 - ink)).sum()) / dpi * 72.0


def assert_no_blur(test, img: np.ndarray, ink: int = 0):
    """Only paper and ink, plus anti-aliasing pixels that sit on a stroke edge (at most one per side)."""
    grey = (img > ink) & (img < 255)
    core = (img == ink).astype(np.uint8)
    near_core = cv2.dilate(core, np.ones((3, 3), np.uint8)) > 0
    test.assertFalse((grey & ~near_core).any(), "grey pixels away from a stroke edge: blur")
    test.assertLessEqual(int(grey[:, img.shape[1] // 2].sum()), 2)
    test.assertGreater(int(core.sum()), 0)


class PrintRenderTest(unittest.TestCase):
    """DECISIONS 'Every outline master is a vector': line weight per size in physical units, no blur."""

    def test_stroke_width_in_points_matches_the_setting_at_5x7_and_16x20(self):
        svg = straight_line_svg()
        for code, w_in, h_in, pt in (("5x7", 5, 7, 1.0), ("16x20", 16, 20, 2.5)):
            img = catalog.render_size(svg, w_in, h_in, pt, dpi=300)
            self.assertEqual(img.shape, (h_in * 300, w_in * 300))
            self.assertAlmostEqual(stroke_pt(img, 300), pt, delta=0.15, msg=code)
            assert_no_blur(self, img)
            # the two-tone renderer (no anti-aliasing) stays within one pixel of the setting and is pure B/W
            hard = catalog.render_size(svg, w_in, h_in, pt, dpi=300, antialias=False)
            self.assertEqual(set(np.unique(hard).tolist()), {0, 255}, code)
            self.assertAlmostEqual(stroke_pt(hard, 300), pt, delta=72 / 300 + 0.01, msg=code)

    def test_changing_the_admin_setting_changes_printed_weight_not_with_print_size(self):
        svg = straight_line_svg()
        a = stroke_pt(catalog.render_size(svg, 5, 7, 2.0), 300)
        b = stroke_pt(catalog.render_size(svg, 16, 20, 2.0), 300)
        self.assertAlmostEqual(a, b, delta=0.15)  # a filled-outline trace would grow ~3x here

    def test_render_master_writes_per_size_svgs_and_optional_print_png(self):
        out = job("render_master", svg=straight_line_svg(), sizes=SIZES[:1], png=True, dpi=300)
        m = out["masters"][0]
        self.assertIn('width="5in" height="7in"', m["svg"])
        # stroke-width in viewBox units = 1 pt at 5 in across 896 units
        self.assertIn(f'stroke-width="{896 / 5 / 72:.2f}"'.rstrip("0"), m["svg"])
        png = unb64(m["pngB64"])
        self.assertEqual(png.shape[:2], (2100, 1500))
        assert_no_blur(self, png)

    def test_pencil_ink_profile_renders_light_grey_strokes(self):
        out = job("render_master", svg=straight_line_svg(), sizes=SIZES[:1], png=True, inkGrey=154, strokeColour="#9a9a9a")
        png = unb64(out["masters"][0]["pngB64"])
        self.assertEqual(int(png.min()), 154)
        assert_no_blur(self, png, ink=154)
        self.assertAlmostEqual(stroke_pt(png, 300, ink=154), 1.0, delta=0.15)
        self.assertIn('stroke="#9a9a9a"', out["masters"][0]["svg"])


class PreviewTest(unittest.TestCase):
    def test_cat_5_preview_is_low_res_watermarked_and_has_no_metadata(self):
        trace = job("vector_trace", imageB64=b64(line_art()), sizes=SIZES)
        out = job("watermark_preview", svg=trace["svg"], longSidePx=900)
        raw = base64.b64decode(out["pngB64"])
        self.assertLessEqual(max(out["widthPx"], out["heightPx"]), 900)
        for chunk in (b"tEXt", b"iTXt", b"zTXt", b"eXIf"):
            self.assertNotIn(chunk, raw)  # L-15
        rgb = unb64(out["pngB64"])
        self.assertTrue(((rgb[..., 0].astype(int) - rgb[..., 1]) > 10).any())  # watermark tint is present

    def test_coloured_example_fills_regions(self):
        trace = job("vector_trace", imageB64=b64(line_art()), sizes=SIZES)
        out = job("coloured_example", svg=trace["svg"], palette=["#e8a0a8", "#a8c3a0", "#9cc5e0"])
        rgb = unb64(out["pngB64"])
        self.assertGreater(len(np.unique(rgb.reshape(-1, 3), axis=0)), 3)

    def test_bad_payload_is_invalid(self):
        with self.assertRaises(InvalidJob):
            job("watermark_preview")


if __name__ == "__main__":
    unittest.main()
