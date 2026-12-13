"""Custom outline worker tests (CUS-1, CUS-2, CUS-4, CUS-5, CUS-6, CUS-9, NFR-7; EC-CUS-01..03).

Run: docker compose run --rm imaging python -m unittest discover -s bb_imaging -p "test_*.py"
"""
from __future__ import annotations

import io
import os
import re
import tempfile
import time
import unittest

import cv2
import numpy as np
from PIL import Image

from .. import vector
from .converter import BaselineOutlineConverter, check_line_art
from .handlers import InvalidCustomJob, crop_to_aspect, handle
from .prepare import UnreadableImage, assess, normalise, prepare
from .storage import LocalStorage


def shapes_image(w: int = 1000, h: int = 800, noise: float = 6.0, seed: int = 1) -> np.ndarray:
    rng = np.random.default_rng(seed)
    img = np.full((h, w, 3), (200, 220, 240), np.uint8)
    cv2.circle(img, (int(w * 0.3), int(h * 0.5)), int(h * 0.19), (200, 40, 40), -1)
    cv2.rectangle(img, (int(w * 0.55), int(h * 0.19)), (int(w * 0.9), int(h * 0.56)), (40, 160, 60), -1)
    cv2.fillPoly(img, [np.array([[int(w * 0.6), int(h * 0.88)], [int(w * 0.9), int(h * 0.88)], [int(w * 0.75), int(h * 0.65)]])], (240, 200, 30))
    return np.clip(img.astype(np.float32) + rng.normal(0, noise, img.shape), 0, 255).astype(np.uint8)


def rich_image(w: int = 1200, h: int = 960, seed: int = 7) -> np.ndarray:
    """Many shapes at many sizes and colours: more detail should find more of them."""
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w]
    img = np.stack([120 + 80 * xx / w, 140 + 60 * yy / h, 200 - 50 * xx / w], axis=2)
    for _ in range(140):
        r = int(rng.choice([6, 10, 16, 28, 45, 70]))
        c = tuple(int(v) for v in rng.integers(0, 255, 3))
        cv2.circle(img, (int(rng.integers(0, w)), int(rng.integers(0, h))), r, c, -1)
    img = np.clip(img + rng.normal(0, 4, img.shape), 0, 255).astype(np.uint8)
    return img


def photo_like(w: int = 4000, h: int = 3000, seed: int = 3) -> np.ndarray:
    """A 12 MP stand-in for a phone photo: sky gradient, ground, people-ish shapes, texture, slight blur."""
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    img = np.zeros((h, w, 3), np.float32)
    img[..., 0] = 120 + 100 * (yy / h)
    img[..., 1] = 160 + 60 * (yy / h)
    img[..., 2] = 235 - 40 * (yy / h)
    ground = yy > h * 0.62
    img[ground] = (90, 140, 70)
    for i in range(3):
        cx = int(w * (0.3 + 0.2 * i))
        cv2.ellipse(img, (cx, int(h * 0.62)), (int(w * 0.07), int(h * 0.22)), 0, 0, 360, (60 + 50 * i, 70, 140 - 30 * i), -1)
        cv2.circle(img, (cx, int(h * 0.33)), int(h * 0.07), (225, 185, 160), -1)
        cv2.circle(img, (cx - int(h * 0.025), int(h * 0.32)), int(h * 0.008), (40, 30, 30), -1)
        cv2.circle(img, (cx + int(h * 0.025), int(h * 0.32)), int(h * 0.008), (40, 30, 30), -1)
    img += rng.normal(0, 9, img.shape).astype(np.float32)
    img = cv2.GaussianBlur(np.clip(img, 0, 255).astype(np.uint8), (5, 5), 0)
    return img


def jpeg_bytes(rgb: np.ndarray, **kw) -> bytes:
    out = io.BytesIO()
    Image.fromarray(rgb).save(out, "JPEG", quality=90, **kw)
    return out.getvalue()


def component_at(img: np.ndarray, pts):
    _, lab = cv2.connectedComponents((img >= 128).astype(np.uint8), connectivity=4)
    return [int(lab[y, x]) for x, y in pts]


class ConverterTest(unittest.TestCase):
    """CUS-4 / CUS-5 properties on synthetic images."""

    @classmethod
    def setUpClass(cls):
        cls.conv = BaselineOutlineConverter()
        cls.img = shapes_image()
        cls.results = {d: cls.conv.convert(cls.img, detail=d) for d in ("simple", "medium", "intricate")}

    def test_cus4_pure_black_and_white(self):
        for d, la in self.results.items():
            clean = np.where(la.ink, 0, 255).astype(np.uint8)
            self.assertTrue(set(np.unique(clean)).issubset({0, 255}), d)
            art = vector.trace_centerlines(la.centerline, spur_px=2 * la.line_px)
            back = vector.render(art, width_px=clean.shape[1], height_px=clean.shape[0], line_px=la.line_px)
            self.assertTrue(set(np.unique(back)).issubset({0, 255}), d)

    def test_cus4_no_specks_no_tiny_regions_even_lines(self):
        for d, la in self.results.items():
            c = check_line_art(np.where(la.ink, 0, 255).astype(np.uint8), line_px=la.line_px, min_region_px=la.min_region_px // 4)
            self.assertEqual(c["specks"], 0, d)
            self.assertEqual(c["small_regions"], 0, d)
            self.assertTrue(c["even_line_weight"], (d, c))
            self.assertTrue(c["ok"], (d, c))

    def test_cus4_closed_regions_survive_vectorising_and_scaling(self):
        la = self.results["simple"]
        h, w = la.ink.shape
        s = w / self.img.shape[1]
        probes = [(300, 400), (725, 280), (750, 640), (60, 60)]  # circle, rectangle, triangle, background
        pts = [(int(x * s), int(y * s)) for x, y in probes]
        raster = np.where(la.ink, 0, 255).astype(np.uint8)
        labels = component_at(raster, pts)
        self.assertEqual(len(set(labels)), 4, "each shape is its own closed region in the raster")
        art = vector.trace_centerlines(la.centerline, spur_px=2 * la.line_px)
        for width_px, line_px in ((w, la.line_px), (w * 2, 2 * la.line_px), (w // 2, 2)):
            height_px = round(width_px * h / w)
            img = vector.render(art, width_px=width_px, height_px=height_px, line_px=line_px)
            k = width_px / w
            lab = component_at(img, [(int(x * k), int(y * k)) for x, y in pts])
            self.assertEqual(len(set(lab)), 4, f"closed at {width_px}px")
            self.assertNotIn(0, lab)

    def test_cus5_detail_level_changes_region_count(self):
        img = rich_image()
        counts = {d: self.conv.convert(img, detail=d).regions for d in ("simple", "medium", "intricate")}
        self.assertLess(counts["simple"], counts["medium"], counts)
        self.assertLess(counts["medium"], counts["intricate"], counts)
        self.assertGreater(counts["intricate"], 1.5 * counts["simple"], counts)

    def test_deterministic_and_variants_differ(self):
        a = self.conv.convert(self.img, detail="medium", variant=0, seed=0)
        b = self.conv.convert(self.img, detail="medium", variant=0, seed=0)
        self.assertTrue(np.array_equal(a.ink, b.ink), "same input + seed -> identical outline")
        img = rich_image()
        v = [self.conv.convert(img, detail="medium", variant=i).ink for i in range(3)]
        self.assertFalse(np.array_equal(v[0], v[1]))
        self.assertFalse(np.array_equal(v[0], v[2]))
        r = self.conv.convert(img, detail="medium", variant=0, seed=1).ink
        self.assertFalse(np.array_equal(v[0], r), "a regeneration (new seed) gives a different outline")


class VectorTest(unittest.TestCase):
    def test_svg_is_strokes_only_and_round_trips(self):
        la = BaselineOutlineConverter().convert(shapes_image(), detail="medium")
        art = vector.trace_centerlines(la.centerline, spur_px=2 * la.line_px)
        svg = vector.to_svg(art)
        self.assertIn('fill="none"', svg)
        self.assertNotRegex(svg, r'fill="#')
        self.assertNotIn("<image", svg)
        back = vector.parse_svg(svg)
        self.assertEqual(len(back.paths), len(art.paths))
        self.assertEqual(back.segment_count, art.segment_count)

    def test_quality_gate_render_back_matches_cleaned_raster(self):
        la = BaselineOutlineConverter().convert(shapes_image(), detail="medium")
        clean = np.where(la.ink, 0, 255).astype(np.uint8)
        art = vector.trace_centerlines(la.centerline, spur_px=2 * la.line_px)
        back = vector.render(art, width_px=clean.shape[1], height_px=clean.shape[0], line_px=la.line_px)
        q = vector.compare(clean, back)
        self.assertGreaterEqual(q["precision"], 0.98, q)
        self.assertGreaterEqual(q["recall"], 0.98, q)
        self.assertLessEqual(abs(q["regions_rendered"] - q["regions_cleaned"]), max(2, q["regions_cleaned"] // 50), q)

    def test_line_weight_is_physical_per_size(self):
        """Centerline strokes: the same art printed bigger keeps the configured point weight (not thicker lines)."""
        la = BaselineOutlineConverter().convert(shapes_image(), detail="simple")
        art = vector.trace_centerlines(la.centerline, spur_px=2 * la.line_px)
        widths = {}
        for code, (w_in, h_in) in {"8x10": (10, 8), "16x20": (20, 16)}.items():
            dpi = 200
            line_px = vector.line_px_for(dpi, vector.DEFAULT_LINE_PT[code])
            img = vector.render(art, width_px=w_in * dpi, height_px=h_in * dpi, line_px=line_px)
            widths[code] = check_line_art(img, line_px=line_px, min_region_px=0)["line_width_p50"]
            self.assertAlmostEqual(widths[code], line_px, delta=1.5)
        self.assertGreater(widths["16x20"], widths["8x10"])  # 2.5 pt vs 1.5 pt, not 2x scaling

    def test_smallest_region_per_size(self):
        la = BaselineOutlineConverter().convert(rich_image(), detail="intricate")
        art = vector.trace_centerlines(la.centerline, spur_px=2 * la.line_px)
        small = vector.smallest_region_mm2(art, 7, 5, 1.0)
        big = vector.smallest_region_mm2(art, 20, 16, 2.5)
        self.assertGreater(big, small)


class PrepareTest(unittest.TestCase):
    def test_cus1_exif_orientation_applied_and_location_stripped(self):
        rgb = shapes_image(400, 200)
        exif = Image.Exif()
        exif[0x0112] = 6  # rotate 90 CW on display
        gps = exif.get_ifd(0x8825)
        gps[1] = "N"
        gps[2] = (29.0, 45.0, 0.0)
        exif[0x010F] = "TestCam"
        src = jpeg_bytes(rgb, exif=exif)
        self.assertIn(0x8825, Image.open(io.BytesIO(src)).getexif())
        out, arr, fmt = normalise(src)
        self.assertEqual(fmt, "JPEG")
        self.assertEqual(arr.shape[:2], (400, 200), "portrait after applying orientation 6")
        clean = Image.open(io.BytesIO(out))
        self.assertEqual(len(clean.getexif()), 0, "no EXIF at all (NFR-7: location stripped)")
        self.assertNotIn(b"Exif", out[:4096])
        self.assertNotIn("icc_profile", clean.info)

    def test_accepts_png_webp_heic_and_flattens_alpha(self):
        rgba = np.dstack([shapes_image(300, 240), np.full((240, 300), 128, np.uint8)])
        buf = io.BytesIO()
        Image.fromarray(rgba, "RGBA").save(buf, "PNG")
        _, arr, fmt = normalise(buf.getvalue())
        self.assertEqual((fmt, arr.shape[2]), ("PNG", 3))
        buf = io.BytesIO()
        Image.fromarray(shapes_image(300, 240)).save(buf, "WEBP")
        self.assertEqual(normalise(buf.getvalue())[2], "WEBP")
        import pillow_heif

        heif = pillow_heif.from_pillow(Image.fromarray(shapes_image(300, 240)))
        buf = io.BytesIO()
        heif.save(buf, quality=80)
        _, arr, fmt = normalise(buf.getvalue())
        self.assertIn(fmt, ("HEIF", "HEIC"))
        self.assertEqual(arr.shape, (240, 300, 3))

    def test_nfr7_content_not_extension(self):
        with self.assertRaises(UnreadableImage):
            normalise(b"GIF89a" + b"\x00" * 100)
        with self.assertRaises(UnreadableImage):
            normalise(b"<html>not an image</html>")
        buf = io.BytesIO()
        Image.fromarray(shapes_image(64, 64)).save(buf, "GIF")
        with self.assertRaises(UnreadableImage):
            normalise(buf.getvalue())  # GIF is decodable but not an accepted format
        with self.assertRaises(UnreadableImage):
            normalise(jpeg_bytes(shapes_image(200, 200))[:500])  # truncated

    def test_ec_cus02_dark_blurry_and_empty_photos_are_flagged(self):
        good = assess(shapes_image(1000, 800))
        self.assertEqual(good.issues, [], good)
        dark = assess((shapes_image(1000, 800) * 0.08).astype(np.uint8))
        self.assertIn("too_dark", dark.issues)
        blurry = assess(cv2.GaussianBlur(shapes_image(1000, 800, noise=0), (0, 0), 12))
        self.assertIn("too_blurry", blurry.issues)
        flat = assess(np.full((600, 800, 3), 180, np.uint8))
        self.assertIn("no_clear_subject", flat.issues)


class HandlerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.storage = LocalStorage(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_scan_then_convert_writes_svg_master_previews_and_reports(self):
        self.storage.put("uploads", "custom/1/original", jpeg_bytes(shapes_image(1200, 900)), "image/jpeg")
        self.storage.put("uploads", "custom/1/clearance.json", b'{"uploadId": "1", "status": "accepted"}', "application/json")
        scan = handle({"step": "scan", "uploadId": "1", "params": {"container": "uploads", "sourceKey": "custom/1/original", "outputKey": "custom/1/normalised.jpg"}}, storage=self.storage)
        self.assertEqual(scan["status"], "ok")
        self.assertEqual((scan["width"], scan["height"]), (1200, 900))
        seen = []
        out = handle(
            {
                "step": "convert",
                "uploadId": "1",
                "conversionJobId": "j1",
                "params": {
                    "container": "uploads",
                    "sourceKey": "custom/1/normalised.jpg",
                    "outputPrefix": "custom/1/jobs/j1",
                    "crop": {"x": 0, "y": 0, "w": 1, "h": 1},
                    "aspect": {"w": 10, "h": 8},
                    "detailLevel": "simple",
                    "variants": 3,
                    "seed": 0,
                    "sizes": [{"code": "8x10", "widthIn": 10, "heightIn": 8}, {"code": "16x20", "widthIn": 20, "heightIn": 16}],
                },
            },
            storage=self.storage,
            progress=seen.append,
        )
        self.assertEqual(len(out["variants"]), 3)
        self.assertEqual(seen[-1], 95)
        for v in out["variants"]:
            self.assertTrue(v["ok"], v)
            svg = self.storage.get("uploads", v["svgKey"]).decode()
            self.assertTrue(svg.startswith("<svg"))
            self.assertIn('data-bb-format="centerline-v1"', svg)
            prev = np.asarray(Image.open(io.BytesIO(self.storage.get("uploads", v["previewKey"]))).convert("RGB")).astype(int)
            self.assertLessEqual(max(prev.shape[:2]), 1000, "previews are low resolution")
            self.assertTrue((np.abs(prev[..., 0] - prev[..., 1]) > 30).any(), "preview carries the coloured watermark")
            clean = np.asarray(Image.open(io.BytesIO(self.storage.get("uploads", v["cleanKey"]))).convert("L"))
            self.assertTrue(set(np.unique(clean)).issubset({0, 255}))
            self.assertEqual({s["code"] for s in v["sizes"]}, {"8x10", "16x20"})

    def test_unreadable_upload_is_reported_not_raised(self):
        self.storage.put("uploads", "custom/2/original", b"definitely not a photo", "application/octet-stream")
        out = handle({"step": "scan", "uploadId": "2", "params": {"container": "uploads", "sourceKey": "custom/2/original", "outputKey": "custom/2/n.jpg"}}, storage=self.storage)
        self.assertEqual(out["status"], "unreadable")

    def test_rejects_bad_payloads(self):
        for bad in ({"step": "scan", "uploadId": "x"}, {"step": "convert", "uploadId": "x", "params": {"sourceKey": "a", "container": "uploads"}}, {"step": "nuke"}):
            with self.assertRaises(InvalidCustomJob):
                handle(bad, storage=self.storage)
        with self.assertRaises(ValueError):
            self.storage.put("uploads", "../escape", b"x", "text/plain")

    def test_convert_refuses_without_clearance_or_outside_the_upload(self):
        """Defence in depth: the worker re-checks that the API cleared this upload (MOD-8/9 before conversion)."""
        self.storage.put("uploads", "custom/9/n.jpg", jpeg_bytes(shapes_image(400, 320)), "image/jpeg")
        job = {
            "step": "convert", "uploadId": "9", "conversionJobId": "j",
            "params": {"container": "uploads", "sourceKey": "custom/9/n.jpg", "outputPrefix": "custom/9/jobs/j",
                       "crop": {"x": 0, "y": 0, "w": 1, "h": 1}, "aspect": {"w": 4, "h": 5}, "detailLevel": "simple", "variants": 1},
        }
        self.assertEqual(handle(job, storage=self.storage)["error"], "not_cleared")
        self.storage.put("uploads", "custom/9/clearance.json", b'{"uploadId": "9", "status": "frozen"}', "application/json")
        self.assertEqual(handle(job, storage=self.storage)["error"], "not_cleared")
        self.storage.put("uploads", "custom/9/clearance.json", b'{"uploadId": "9", "status": "accepted"}', "application/json")
        other = {**job, "params": {**job["params"], "sourceKey": "custom/8/n.jpg"}}
        self.assertEqual(handle(other, storage=self.storage)["error"], "keys_outside_upload")
        self.assertEqual(handle(job, storage=self.storage)["status"], "ok")

    def test_crop_to_aspect_is_exact(self):
        img = np.zeros((900, 1200, 3), np.uint8)
        out = crop_to_aspect(img, {"x": 0.1, "y": 0.0, "w": 0.8, "h": 1.0}, 4, 5)
        self.assertAlmostEqual(out.shape[1] / out.shape[0], 4 / 5, places=2)


class PrivacyGuardTest(unittest.TestCase):
    """CUS-9: customer photos never go to an outside service (no Higgsfield, Together AI or any HTTP client)."""

    def test_custom_and_vector_code_import_no_network_clients(self):
        here = os.path.dirname(__file__)
        roots = [here, os.path.join(os.path.dirname(here), "vector")]
        banned = re.compile(r"^\s*(import|from)\s+(requests|httpx|aiohttp|urllib|http\.client|socket|together|openai|higgsfield)\b", re.M)
        for root in roots:
            for name in os.listdir(root):
                if name.endswith(".py") and not name.startswith("test_"):
                    with open(os.path.join(root, name), encoding="utf8") as fh:
                        src = fh.read()
                    self.assertIsNone(banned.search(src), f"{name} imports a network client")
                    self.assertNotRegex(src.lower(), r"higgsfield|together\.xyz|api\.together", name)


class TimingTest(unittest.TestCase):
    """CUS-6: preview inside 60 s. Measured on a 12 MP photo-sized image (4000 x 3000 JPEG)."""

    def test_cus6_12mp_photo_scan_and_three_variants_under_60s(self):
        tmp = tempfile.TemporaryDirectory()
        storage = LocalStorage(tmp.name)
        storage.put("uploads", "custom/t/original", jpeg_bytes(photo_like()), "image/jpeg")
        storage.put("uploads", "custom/t/clearance.json", b'{"uploadId": "t", "status": "accepted"}', "application/json")
        t0 = time.perf_counter()
        scan = handle({"step": "scan", "uploadId": "t", "params": {"container": "uploads", "sourceKey": "custom/t/original", "outputKey": "custom/t/n.jpg"}}, storage=storage)
        t1 = time.perf_counter()
        out = handle(
            {
                "step": "convert",
                "uploadId": "t",
                "conversionJobId": "tj",
                "params": {
                    "container": "uploads",
                    "sourceKey": "custom/t/n.jpg",
                    "outputPrefix": "custom/t/jobs/tj",
                    "crop": {"x": 0.1, "y": 0, "w": 0.8, "h": 1},
                    "aspect": {"w": 10, "h": 8},
                    "detailLevel": "medium",
                    "variants": 3,
                    "sizes": [{"code": c, "widthIn": w, "heightIn": h} for c, w, h in (("8x10", 10, 8), ("11x14", 14, 11), ("16x20", 20, 16))],
                },
            },
            storage=storage,
        )
        t2 = time.perf_counter()
        tmp.cleanup()
        per = [v["timings"] for v in out["variants"]]
        print(
            f"\n[CUS-6 timing] 12MP scan {t1 - t0:.2f}s, convert 3 variants {t2 - t1:.2f}s, total {t2 - t0:.2f}s; "
            f"per variant convert/trace/render+size-checks ms = {[(p['convertMs'], p['traceMs'], p['renderMs']) for p in per]}; "
            f"regions {[v['regions'] for v in out['variants']]}; quality issues {scan['quality']['issues']}"
        )
        self.assertEqual(scan["status"], "ok")
        self.assertTrue(all(v["ok"] for v in out["variants"]), [v["vectorChecks"] for v in out["variants"]])
        self.assertLess(t2 - t0, 60.0)


if __name__ == "__main__":
    unittest.main()
