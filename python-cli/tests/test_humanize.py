import struct
import sys
import unittest
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import humanize_media as hm


def make_test_png(width: int = 6200, height: int = 6800) -> bytes:
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(b"\x00\x00\x00\x00\xff", level=1)
    return b"".join([
        hm.PNG_SIGNATURE,
        hm.build_png_chunk("IHDR", ihdr),
        hm.build_png_chunk("tEXt", b"parameters\x00Steps: 30, Model: sd_xl, Seed: 42"),
        hm.build_png_chunk("eXIf", b"Exif\x00\x00trainedAlgorithmicMedia"),
        hm.build_png_chunk("caBX", b"c2pa.jumbf.ai"),
        hm.build_png_chunk("IDAT", idat),
        hm.build_png_chunk("IEND", b""),
    ])


class TestHumanizeMediaCLI(unittest.TestCase):
    def test_6200x6800_photoshop_chunk_cleanup(self):
        raw = make_test_png(6200, 6800)
        out_bytes, audit = hm.process_png_bytes(raw, profile="photoshop", dpi=300, visual_humanize=False, auto_pilot=False)
        w, h, _, _, dpi, chunks = hm.parse_png_chunks(out_bytes)
        self.assertEqual((w, h), (6200, 6800))
        self.assertEqual(dpi, 300)
        types = [c.chunk_type for c in chunks]
        self.assertNotIn("tEXt", types)
        self.assertNotIn("eXIf", types)
        self.assertNotIn("caBX", types)
        self.assertIn("iCCP", types)
        self.assertIn("pHYs", types)
        self.assertIn("iTXt", types)
        self.assertEqual(len(audit.removed_metadata), 3)
        for ch in chunks:
            self.assertEqual(ch.crc, hm.crc32_chunk(ch.chunk_type, ch.data))

    def test_autopilot_classification_and_presets(self):
        flat_metrics = {
            "width": 1024, "height": 1024, "aspect_ratio": 1.0,
            "unique_colors_quantized": 18, "flatness_ratio": 0.88,
            "edge_sharpness": 1800.0, "sharp_edge_ratio": 0.09,
            "has_text_likely": False, "text_area_ratio": 0.01,
            "noise_estimate": 0.0, "alpha_mode": "white-solid-opaque",
            "has_true_transparency": False, "gradient_texture_score": 0.04,
        }
        cls = hm.classify_design(flat_metrics, "png")
        self.assertEqual(cls["category"], "flat_vector")
        preset = hm.build_autopilot_preset(flat_metrics, cls, "png", seed=123456)
        self.assertEqual(preset["profile"], "affinity")
        self.assertLessEqual(preset["grain_pct"], 0.25)
        self.assertEqual(preset["min_ssim"], 0.985)

        typo_metrics = {
            **flat_metrics,
            "has_text_likely": True,
            "text_area_ratio": 0.24,
        }
        cls_t = hm.classify_design(typo_metrics, "png")
        self.assertEqual(cls_t["category"], "typography")
        preset_t = hm.build_autopilot_preset(typo_metrics, cls_t, "png", seed=123456)
        self.assertEqual(preset_t["rotation_deg"], 0.0)
        self.assertEqual(preset_t["warp_px"], 0.0)
        self.assertEqual(preset_t["min_ssim"], 0.99)

    def test_procreate_no_software_no_xmp(self):
        raw = make_test_png(100, 100)
        out_bytes, _ = hm.process_png_bytes(raw, profile="procreate", dpi=72, visual_humanize=False, auto_pilot=False)
        _, _, _, _, dpi, chunks = hm.parse_png_chunks(out_bytes)
        self.assertEqual(dpi, 72)
        types = [c.chunk_type for c in chunks]
        self.assertNotIn("iTXt", types)
        self.assertNotIn("tEXt", types)
        self.assertNotIn(b"software", out_bytes.lower())
        self.assertNotIn(b"xmp", out_bytes.lower())

    def test_svg_illustrator_and_inkscape(self):
        svg = b'<!-- Midjourney AI prompt --><svg xmlns="http://www.w3.org/2000/svg" data-prompt="hero" viewBox="0 0 100 100"><metadata>trainedAlgorithmicMedia</metadata><rect width="100" height="100"/></svg>'
        ill_bytes, _ = hm.process_svg_bytes(svg, profile="illustrator", include_xmp=True)
        ill_str = ill_bytes.decode("utf-8")
        self.assertIn("Adobe Illustrator 27.0.0", ill_str)
        self.assertIn('id="Layer_1"', ill_str)
        self.assertNotIn("Midjourney", ill_str)
        self.assertNotIn("trainedAlgorithmicMedia", ill_str)

        ink_bytes, _ = hm.process_svg_bytes(svg, profile="inkscape", inkscape_docname="brand.svg")
        ink_str = ink_bytes.decode("utf-8")
        self.assertIn('inkscape:version="1.3.2"', ink_str)
        self.assertIn('sodipodi:docname="brand.svg"', ink_str)
        self.assertIn("<dc:format>image/svg+xml</dc:format>", ink_str)


if __name__ == "__main__":
    unittest.main()
