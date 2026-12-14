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

    def test_transparent_background_line_art_is_read_as_white_paper(self):
        # GPT Image returns black lines on a transparent background; it must not read as a black page.
        art = line_art()
        rgba = np.zeros((H, W, 4), np.uint8)
        rgba[..., 3] = np.where(art < 128, 255, 0)  # ink opaque black, paper fully transparent (RGB 0,0,0)
        buf = io.BytesIO()
        Image.fromarray(rgba, "RGBA").save(buf, format="PNG")
        out = job("clean_lineart", imageB64=base64.b64encode(buf.getvalue()).decode())
        self.assertTrue(out["passed"], out["reasons"])
        check = job("quality_check", imageB64=out["cleanedB64"], phash=out["phash"], existingHashes=[])
        self.assertNotIn("cluttered", check["reasons"])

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

    def test_ec_gen_02_bridge_gaps_closes_near_touching_line_ends(self):
        # Opt-in cleanup: small openings are drawn shut so the page is truly closed and passes the check.
        out = job("clean_lineart", imageB64=b64(line_art(gap=True)), bridgeGaps=True)
        self.assertGreater(out["bridgesAdded"], 0)
        check = job("quality_check", imageB64=out["cleanedB64"])
        self.assertNotIn("open_regions", check["reasons"])
        # Off by default: the same art without the flag still fails.
        plain = job("clean_lineart", imageB64=b64(line_art(gap=True)))
        self.assertEqual(plain["bridgesAdded"], 0)
        self.assertIn("open_regions", job("quality_check", imageB64=plain["cleanedB64"])["reasons"])

    def test_ec_gen_02_bridge_gaps_leaves_real_gaps_open(self):
        # A wide opening is a real gap, not a near-touch: it stays open and still fails.
        img = np.full((H, W), 255, np.uint8)
        cv2.rectangle(img, (40, 40), (W - 40, H - 40), 0, 6)
        cv2.ellipse(img, (W // 2, H // 2), (200, 200), 0, 40, 360, 0, 6)  # 40-degree mouth, ~130 px wide
        cv2.line(img, (40, 200), (W - 40, 200), 0, 6)
        bridged = unb64(job("clean_lineart", imageB64=b64(img), bridgeGaps=True)["cleanedB64"])
        plain = unb64(job("clean_lineart", imageB64=b64(img))["cleanedB64"])
        count = lambda a: cv2.connectedComponents((a > 127).astype(np.uint8), connectivity=4)[0]
        self.assertEqual(count(bridged), count(plain))  # the C shape was not closed into a separate region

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



def sliver_art() -> np.ndarray:
    """Good art plus a 6 px sliver: colourable at 16x20, too narrow at 5x7 (see VectorGateTest)."""
    img = line_art()
    cv2.line(img, (300, 900), (600, 900), 0, 3)
    cv2.line(img, (300, 909), (600, 909), 0, 3)
    cv2.line(img, (300, 900), (300, 909), 0, 3)
    cv2.line(img, (600, 900), (600, 909), 0, 3)
    return img


def square_svg(w: float, h: float, side: float) -> str:
    """A frame plus one centred square of `side` source px: its region width is easy to predict."""
    def rect(x0, y0, x1, y1):
        pts = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        p = Path(start=pts[0], closed=True)
        for i in range(4):
            a, b = pts[i], pts[(i + 1) % 4]
            p.segments.append(((a[0] + (b[0] - a[0]) / 3, a[1] + (b[1] - a[1]) / 3), (a[0] + 2 * (b[0] - a[0]) / 3, a[1] + 2 * (b[1] - a[1]) / 3), b))
        return p
    cx, cy = w / 2, h / 2
    art = VectorArt(width=w, height=h, paths=[rect(10, 10, w - 10, h - 10), rect(cx - side / 2, cy - side / 2, cx + side / 2, cy + side / 2)])
    return to_svg(art, stroke_px=4)


class CanvasSizeTest(unittest.TestCase):
    """SIZE-1: every design must be sellable at every required canvas size, measured as it is printed."""

    def test_size_1_required_size_that_is_not_colourable_fails_the_gate(self):
        out = job("vector_trace", imageB64=b64(sliver_art()), sizes=SIZES, minRegionMm=1.5, requiredSizes=[s["code"] for s in SIZES])
        self.assertFalse(out["passed"])
        self.assertIn("size_not_colourable:5x7", out["reasons"])
        self.assertTrue(all(s["required"] for s in out["sizes"]))

    def test_size_1_only_listed_sizes_are_required(self):
        # Intricate designs are never sold at 5x7 (compatibility rule), so the pipeline leaves it out.
        out = job("vector_trace", imageB64=b64(sliver_art()), sizes=SIZES, minRegionMm=1.5, requiredSizes=["16x20"])
        self.assertTrue(out["passed"], out["reasons"])
        self.assertFalse({s["code"]: s["offered"] for s in out["sizes"]}["5x7"])

    def test_size_1_without_required_sizes_any_one_size_is_enough(self):
        out = job("vector_trace", imageB64=b64(sliver_art()), sizes=SIZES, minRegionMm=1.5)
        self.assertTrue(out["passed"], out["reasons"])

    def test_size_1_tiny_pockets_do_not_decide_a_size_but_slivers_do(self):
        # A 4 px dot-like closed pocket (well under 4 mm2 printed at 5x7) must not remove 5x7 ...
        img = line_art()
        cv2.circle(img, (450, 300), 4, 0, 2)
        out = job("vector_trace", imageB64=b64(img), sizes=SIZES, minRegionMm=1.5, requiredSizes=[s["code"] for s in SIZES])
        self.assertTrue(out["passed"], out["reasons"])
        # ... while a long sliver (large area, too narrow) still does.
        out = job("vector_trace", imageB64=b64(sliver_art()), sizes=SIZES, minRegionMm=1.5, requiredSizes=["5x7"])
        self.assertIn("size_not_colourable:5x7", out["reasons"])

    def test_size_1_unknown_required_size_is_a_bad_job(self):
        with self.assertRaises(InvalidJob):
            job("vector_trace", imageB64=b64(line_art()), sizes=SIZES, requiredSizes=["18x24"])

    def test_size_1_landscape_art_is_measured_on_a_turned_page_without_stretching(self):
        # 1120 x 896 landscape art, 200 px square in the middle. On 5x7 turned to 7x5 the art fits by height
        # (5 in minus the footer band), so the square prints 200 * (5 - 16/72) / 896 in wide.
        svg = square_svg(1120.0, 896.0, 200.0)
        art = catalog.parse_svg(svg)
        mm = catalog.smallest_region_width_mm(art, 5, 7, 1.0)
        expected = 200 * (5 - 16 / 72) / 896 * 25.4
        self.assertAlmostEqual(mm, expected, delta=expected * 0.06)
        # The old stretch-to-portrait measure squashed it to about 5/1120 per px across.
        self.assertGreater(mm, 200 * 5 / 1120 * 25.4 * 1.1)  # old stretch-to-portrait measure: 22.7 mm

    def test_size_1_landscape_master_and_print_raster_are_landscape_and_not_stretched(self):
        svg = square_svg(1120.0, 896.0, 300.0)
        m = job("render_master", svg=svg, sizes=SIZES[:1], png=True, dpi=100)["masters"][0]
        self.assertIn('width="7in" height="5in"', m["svg"])
        # stroke = 1 pt at the tighter axis: 896 units across 5 in
        self.assertIn(f'stroke-width="{896 / 5 / 72:.2f}"'.rstrip("0"), m["svg"])
        png = unb64(m["pngB64"])
        self.assertEqual(png.shape[:2], (500, 700))
        # the centre square stays square on paper
        ink = png < 128
        ys, xs = np.where(ink[100:400, 200:500])
        self.assertAlmostEqual(xs.max() - xs.min(), ys.max() - ys.min(), delta=3)


if __name__ == "__main__":
    unittest.main()
