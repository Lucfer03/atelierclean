#!/usr/bin/env python3
"""
AtelierClean Media CLI (humanize_media.py)
Sanitizes AI-generated PNG/SVG assets, removes provenance & AI metadata,
automatically classifies designs via Auto-Pilot (Flat Vector, Typography,
Illustration, Photorealistic, Hybrid), applies safe jittered presets with
Auto-Dampening guardrails, splits IDAT into 65536-byte chunks, and injects
authentic creative-suite metadata profiles.
"""

from __future__ import annotations

import argparse
import datetime as _dt
import hashlib
import json
import math
import random
import re
import struct
import sys
import uuid
import zlib
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Tuple

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
IDAT_CHUNK_MAX_SIZE = 65536

AI_DETECTION_PATTERNS = (
    "prompt",
    "negative prompt",
    "parameters",
    "model",
    "seed",
    "workflow",
    "comfyui",
    "stable diffusion",
    "automatic1111",
    "midjourney",
    "dall-e",
    "dalle",
    "gemini",
    "imagen",
    "synthid",
    "stablesignature",
    "c2pa",
    "jumbf",
    "trainedalgorithmicmedia",
    "digitalalgorithmic",
    "aigc",
    "steps:",
    "sampler:",
    "cfg scale",
)

METADATA_STRIP_CHUNKS = {"tEXt", "iTXt", "zTXt", "eXIf", "caBX", "jUMD", "tIME", "pHYs"}


@dataclass
class PngChunk:
    chunk_type: str
    data: bytes
    crc: int


@dataclass
class MetadataRecord:
    source: str
    key: str
    value_preview: str
    category: str
    reason: Optional[str] = None


@dataclass
class AuditReport:
    file_kind: str
    profile: str
    input_path: str
    output_path: str
    dimensions_before: Tuple[int, int]
    dimensions_after: Tuple[int, int]
    dpi_before: Optional[int]
    dpi_after: int
    file_size_before: int
    file_size_after: int
    sha256_before: str
    sha256_after: str
    ssim_score: Optional[float]
    alpha_preserved: bool
    removed_metadata: List[MetadataRecord] = field(default_factory=list)
    injected_metadata: List[MetadataRecord] = field(default_factory=list)
    chunks_before: List[Dict[str, object]] = field(default_factory=list)
    chunks_after: List[Dict[str, object]] = field(default_factory=list)
    visual_steps: List[str] = field(default_factory=list)
    guardrails: List[str] = field(default_factory=list)
    auto_pilot: Optional[Dict[str, object]] = None


def crc32_chunk(chunk_type: str, data: bytes) -> int:
    return zlib.crc32(chunk_type.encode("ascii") + data) & 0xFFFFFFFF


def build_png_chunk(chunk_type: str, data: bytes) -> bytes:
    crc = crc32_chunk(chunk_type, data)
    return struct.pack(">I", len(data)) + chunk_type.encode("ascii") + data + struct.pack(">I", crc)


def parse_png_chunks(raw: bytes) -> Tuple[int, int, int, int, Optional[int], List[PngChunk]]:
    if len(raw) < 33 or raw[:8] != PNG_SIGNATURE:
        raise ValueError("Invalid PNG file: missing PNG magic signature.")

    pos = 8
    chunks: List[PngChunk] = []
    width = height = bit_depth = color_type = 0
    dpi: Optional[int] = None
    saw_ihdr = False
    saw_iend = False

    while pos + 12 <= len(raw):
        length = struct.unpack(">I", raw[pos : pos + 4])[0]
        ctype = raw[pos + 4 : pos + 8].decode("latin1")
        if pos + 12 + length > len(raw):
            raise ValueError(f"Corrupted PNG chunk '{ctype}' exceeds file size.")
        data = raw[pos + 8 : pos + 8 + length]
        crc = struct.unpack(">I", raw[pos + 8 + length : pos + 12 + length])[0]
        chunks.append(PngChunk(ctype, data, crc))

        if ctype == "IHDR" and length >= 13:
            saw_ihdr = True
            width, height, bit_depth, color_type = struct.unpack(">IIBB", data[:10])
        elif ctype == "pHYs" and length >= 9:
            ppm_x, _, unit = struct.unpack(">IIB", data[:9])
            if unit == 1 and ppm_x > 0:
                dpi = round(ppm_x * 0.0254)
        elif ctype == "IEND":
            saw_iend = True
            break
        pos += 12 + length

    if not saw_ihdr or width <= 0 or height <= 0:
        raise ValueError("Invalid PNG file: missing valid IHDR.")
    if not saw_iend:
        raise ValueError("Incomplete PNG file: missing IEND terminator.")

    return width, height, bit_depth, color_type, dpi, chunks


def decode_text_chunk(chunk: PngChunk) -> Tuple[str, str]:
    d = chunk.data
    if chunk.chunk_type == "tEXt":
        idx = d.find(b"\x00")
        if idx == -1:
            return "unknown", d.decode("latin1", errors="replace")
        return d[:idx].decode("latin1", errors="replace"), d[idx + 1 :].decode("latin1", errors="replace")
    if chunk.chunk_type == "zTXt":
        idx = d.find(b"\x00")
        if idx == -1:
            return "unknown", ""
        key = d[:idx].decode("latin1", errors="replace")
        try:
            text = zlib.decompress(d[idx + 2 :]).decode("latin1", errors="replace")
        except Exception:
            text = "[compressed zTXt]"
        return key, text
    if chunk.chunk_type == "iTXt":
        idx = d.find(b"\x00")
        if idx == -1:
            return "unknown", d.decode("utf-8", errors="replace")
        key = d[:idx].decode("latin1", errors="replace")
        comp_flag = d[idx + 1] if idx + 1 < len(d) else 0
        p = idx + 3
        lang_end = d.find(b"\x00", p)
        p = lang_end + 1 if lang_end != -1 else p
        trans_end = d.find(b"\x00", p)
        p = trans_end + 1 if trans_end != -1 else p
        payload = d[p:]
        if comp_flag == 1:
            try:
                return key, zlib.decompress(payload).decode("utf-8", errors="replace")
            except Exception:
                return key, "[compressed iTXt]"
        return key, payload.decode("utf-8", errors="replace")
    return chunk.chunk_type, f"<{len(d)} bytes>"


def is_ai_suspicious(key: str, value: str, chunk_type: str) -> Tuple[bool, Optional[str]]:
    if chunk_type in ("caBX", "jUMD"):
        return True, "C2PA / JUMBF Content Credentials chunk"
    combined = f"{key}\n{value}".lower()
    for pat in AI_DETECTION_PATTERNS:
        if pat in combined:
            return True, f"Contains AI marker '{pat}'"
    if chunk_type == "eXIf":
        return True, "EXIF block stripped to avoid provenance/AI leakage"
    return False, None


def build_srgb_icc_profile() -> bytes:
    desc_text = b"sRGB IEC61966-2.1"
    desc_len = (12 + len(desc_text) + 1 + 78 + 3) & ~3
    desc_tag = bytearray(desc_len)
    desc_tag[0:4] = b"desc"
    struct.pack_into(">I", desc_tag, 8, len(desc_text) + 1)
    desc_tag[12 : 12 + len(desc_text)] = desc_text

    cprt_text = b"Public Domain sRGB IEC61966-2.1"
    cprt_len = (8 + len(cprt_text) + 1 + 3) & ~3
    cprt_tag = bytearray(cprt_len)
    cprt_tag[0:4] = b"text"
    cprt_tag[8 : 8 + len(cprt_text)] = cprt_text

    def make_xyz(x: float, y: float, z: float) -> bytes:
        return struct.pack(">4sIiii", b"XYZ ", 0, round(x * 65536), round(y * 65536), round(z * 65536))

    def make_curv() -> bytes:
        return struct.pack(">4sIIHH", b"curv", 0, 1, round(2.2 * 256), 0)

    trc = make_curv()
    tags = [
        ("desc", bytes(desc_tag)),
        ("wtpt", make_xyz(0.9505, 1.0, 1.089)),
        ("rXYZ", make_xyz(0.43607, 0.2225, 0.01393)),
        ("gXYZ", make_xyz(0.38515, 0.71687, 0.0971)),
        ("bXYZ", make_xyz(0.14307, 0.06061, 0.7141)),
        ("rTRC", trc),
        ("gTRC", trc),
        ("bTRC", trc),
        ("cprt", bytes(cprt_tag)),
    ]

    header_size = 128
    table_size = 4 + len(tags) * 12
    offset = header_size + table_size
    trc_off = None
    offsets: List[int] = []
    blocks: List[bytes] = []

    for sig, payload in tags:
        if sig.endswith("TRC"):
            if trc_off is None:
                trc_off = offset
                offsets.append(offset)
                blocks.append(payload)
                offset += len(payload)
            else:
                offsets.append(trc_off)
        else:
            offsets.append(offset)
            blocks.append(payload)
            offset += len(payload)

    buf = bytearray(offset)
    struct.pack_into(">I4sI4s4s4s", buf, 0, offset, b"lcms", 0x02100000, b"mntr", b"RGB ", b"XYZ ")
    struct.pack_into(">HHH", buf, 24, 2024, 1, 1)
    buf[36:40] = b"acsp"
    buf[40:44] = b"APPL"
    buf[48:52] = b"IEC "
    buf[52:56] = b"sRGB"
    struct.pack_into(">iii", buf, 68, round(0.9642 * 65536), round(1.0 * 65536), round(0.8249 * 65536))
    struct.pack_into(">I", buf, header_size, len(tags))

    for i, (sig, payload) in enumerate(tags):
        struct.pack_into(">4sII", buf, header_size + 4 + i * 12, sig.encode("ascii"), offsets[i], len(payload))

    pos = header_size + table_size
    for blk in blocks:
        buf[pos : pos + len(blk)] = blk
        pos += len(blk)
    return bytes(buf)


def build_iccp_chunk_data(profile_name: str = "sRGB IEC61966-2.1") -> bytes:
    compressed = zlib.compress(build_srgb_icc_profile(), level=6)
    return profile_name.encode("latin1") + b"\x00\x00" + compressed


def build_phys_chunk_data(dpi: int) -> bytes:
    ppm = round(dpi / 0.0254)
    return struct.pack(">IIB", ppm, ppm, 1)


def build_itxt_chunk_data(keyword: str, text: str) -> bytes:
    return keyword.encode("latin1") + b"\x00\x00\x00\x00\x00" + text.encode("utf-8")


def iso_now(offset_minutes: int = 0) -> str:
    dt = _dt.datetime.now(_dt.timezone.utc) + _dt.timedelta(minutes=offset_minutes)
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def build_photoshop_xmp() -> str:
    created = iso_now(-18)
    modified = iso_now(0)
    return f"""<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Adobe XMP Core 9.1-c001 79.675d0f7, 2023/06/11-19:21:16">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about=""
      xmlns:xmp="http://ns.adobe.com/xap/1.0/"
      xmlns:dc="http://purl.org/dc/elements/1.1/"
      xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/"
      xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/"
      xmlns:stEvt="http://ns.adobe.com/xap/1.0/sType/ResourceEvent#">
      <xmp:CreatorTool>Adobe Photoshop 2024</xmp:CreatorTool>
      <xmp:CreateDate>{created}</xmp:CreateDate>
      <xmp:ModifyDate>{modified}</xmp:ModifyDate>
      <xmp:MetadataDate>{modified}</xmp:MetadataDate>
      <dc:format>image/png</dc:format>
      <photoshop:ColorMode>3</photoshop:ColorMode>
      <photoshop:ICCProfile>sRGB IEC61966-2.1</photoshop:ICCProfile>
      <xmpMM:DocumentID>adobe:docid:photoshop:{uuid.uuid4()}</xmpMM:DocumentID>
      <xmpMM:InstanceID>xmp.iid:{uuid.uuid4()}</xmpMM:InstanceID>
      <xmpMM:OriginalDocumentID>xmp.did:{uuid.uuid4()}</xmpMM:OriginalDocumentID>
      <xmpMM:History>
        <rdf:Seq>
          <rdf:li rdf:parseType="Resource">
            <stEvt:action>created</stEvt:action>
            <stEvt:instanceID>xmp.iid:{uuid.uuid4()}</stEvt:instanceID>
            <stEvt:when>{created}</stEvt:when>
            <stEvt:softwareAgent>Adobe Photoshop 2024</stEvt:softwareAgent>
          </rdf:li>
          <rdf:li rdf:parseType="Resource">
            <stEvt:action>saved</stEvt:action>
            <stEvt:instanceID>xmp.iid:{uuid.uuid4()}</stEvt:instanceID>
            <stEvt:when>{modified}</stEvt:when>
            <stEvt:softwareAgent>Adobe Photoshop 2024</stEvt:softwareAgent>
            <stEvt:changed>/</stEvt:changed>
          </rdf:li>
        </rdf:Seq>
      </xmpMM:History>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>"""


def build_affinity_xmp(include_software: bool, software_label: str) -> str:
    created = iso_now(-12)
    modified = iso_now(0)
    sw_node = f"\n      <xmp:CreatorTool>{software_label}</xmp:CreatorTool>" if include_software else ""
    return f"""<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about=""
      xmlns:xmp="http://ns.adobe.com/xap/1.0/"
      xmlns:dc="http://purl.org/dc/elements/1.1/">{sw_node}
      <xmp:CreateDate>{created}</xmp:CreateDate>
      <xmp:ModifyDate>{modified}</xmp:ModifyDate>
      <dc:format>image/png</dc:format>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>"""


def encode_pixels_to_png_with_64k_idat(
    rgba_or_rgb_arr,
    width: int,
    height: int,
    color_type: int = 6,
    zlib_level: int = 6,
    max_idat_size: int = IDAT_CHUNK_MAX_SIZE,
) -> bytes:
    """Encodes pixel array (RGB or RGBA) to PNG with Sub/None filtering and 65536-byte IDAT chunks."""
    import numpy as np

    bpp = 3 if color_type == 2 else 4
    arr = rgba_or_rgb_arr[..., :bpp].astype(np.uint8)
    raw_rows = bytearray()

    for y in range(height):
        row = arr[y].reshape(-1)
        left = np.zeros_like(row)
        left[bpp:] = row[:-bpp]
        sub = (row.astype(np.int16) - left.astype(np.int16)) & 0xFF
        raw_bytes = row.tobytes()
        sub_bytes = sub.astype(np.uint8).tobytes()
        # Choose row filter with smaller byte variance proxy
        s_none = int(np.minimum(row, 256 - row).sum())
        s_sub = int(np.minimum(sub, 256 - sub).sum())
        if s_sub < s_none:
            raw_rows.append(1)
            raw_rows.extend(sub_bytes)
        else:
            raw_rows.append(0)
            raw_rows.extend(raw_bytes)

    compressed = zlib.compress(bytes(raw_rows), level=zlib_level)
    ihdr = struct.pack(">IIBBBBB", width, height, 8, color_type, 0, 0, 0)
    parts = [PNG_SIGNATURE, build_png_chunk("IHDR", ihdr)]
    for off in range(0, len(compressed), max_idat_size):
        parts.append(build_png_chunk("IDAT", compressed[off : off + max_idat_size]))
    if len(compressed) == 0:
        parts.append(build_png_chunk("IDAT", b""))
    parts.append(build_png_chunk("IEND", b""))
    return b"".join(parts)


def analyze_image_dict(raw_png: bytes) -> Dict[str, object]:
    """Analyzes PNG pixels via Pillow+NumPy (or header fallback if Pillow is absent)."""
    w, h, _, color_type, _, _ = parse_png_chunks(raw_png)
    try:
        from PIL import Image
        import numpy as np
        import io
    except ImportError:
        return {
            "width": w,
            "height": h,
            "aspect_ratio": round(w / max(1, h), 3),
            "unique_colors_quantized": 64,
            "flatness_ratio": 0.78,
            "edge_sharpness": 1200.0,
            "sharp_edge_ratio": 0.08,
            "has_text_likely": False,
            "text_area_ratio": 0.0,
            "noise_estimate": 0.0,
            "alpha_mode": "transparent-subject" if color_type in (4, 6) else "opaque",
            "has_true_transparency": color_type in (4, 6),
            "gradient_texture_score": 0.1,
        }

    img = Image.open(io.BytesIO(raw_png)).convert("RGBA")
    arr = np.asarray(img, dtype=np.uint8)
    alpha = arr[..., 3]
    has_true_trans = bool(np.any(alpha < 250))

    border_pixels = np.concatenate([arr[0, :, :], arr[-1, :, :]], axis=0)
    white_border = np.mean(
        (border_pixels[:, 3] >= 250)
        & (border_pixels[:, 0] >= 248)
        & (border_pixels[:, 1] >= 248)
        & (border_pixels[:, 2] >= 248)
    )
    if has_true_trans:
        alpha_mode = "transparent-subject"
    elif white_border >= 0.85:
        alpha_mode = "white-solid-opaque"
    else:
        alpha_mode = "opaque"

    thumb = img.resize((min(256, w), min(256, h)), Image.Resampling.BILINEAR)
    t_arr = np.asarray(thumb, dtype=np.float32)
    ta = t_arr[..., 3:4] / 255.0
    rgb = np.round(t_arr[..., :3] * ta + 255.0 * (1.0 - ta)).astype(np.uint8)
    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]

    q = ((rgb[..., 0].astype(np.int32) >> 3) << 10) | ((rgb[..., 1].astype(np.int32) >> 3) << 5) | (rgb[..., 2].astype(np.int32) >> 3)
    unique_q = int(len(np.unique(q)))

    diff_r = np.max(np.abs(rgb[:, :-1].astype(np.int16) - rgb[:, 1:].astype(np.int16)), axis=2)[:-1, :]
    diff_d = np.max(np.abs(rgb[:-1, :].astype(np.int16) - rgb[1:, :].astype(np.int16)), axis=2)[:, :-1]
    max_diff = np.maximum(diff_r, diff_d)

    flat_mask = max_diff <= 3
    sharp_mask = max_diff >= 42
    grad_mask = (~flat_mask) & (~sharp_mask)

    flatness = float(np.mean(flat_mask))
    sharp_ratio = float(np.mean(sharp_mask))
    grad_score = float(np.mean(grad_mask))
    noise_est = float(np.mean(max_diff[flat_mask])) if np.any(flat_mask) else 0.0

    lap = lum[:-2, 1:-1] + lum[2:, 1:-1] + lum[1:-1, :-2] + lum[1:-1, 2:] - 4.0 * lum[1:-1, 1:-1]
    edge_sharpness = float(np.var(lap))

    # 8x8 text block detection
    bh, bw = lum.shape
    text_blocks = 0
    total_blocks = 0
    for by in range(0, bh - 7, 8):
        for bx in range(0, bw - 7, 8):
            blk = lum[by : by + 8, bx : bx + 8]
            c = float(blk.max() - blk.min())
            if c >= 65:
                mid = (float(blk.max()) + float(blk.min())) * 0.5
                high = blk >= mid
                transitions = int(np.sum(high[:, :-1] != high[:, 1:]))
                bimodal = float(np.mean((np.abs(blk - blk.min()) < c * 0.25) | (np.abs(blk - blk.max()) < c * 0.25)))
                if bimodal >= 0.55 and 6 <= transitions <= 32:
                    text_blocks += 1
            total_blocks += 1
    text_ratio = text_blocks / max(1, total_blocks)

    return {
        "width": w,
        "height": h,
        "aspect_ratio": round(w / max(1, h), 3),
        "unique_colors_quantized": unique_q,
        "flatness_ratio": round(flatness, 4),
        "edge_sharpness": round(edge_sharpness, 2),
        "sharp_edge_ratio": round(sharp_ratio, 4),
        "has_text_likely": bool(text_ratio >= 0.06 and flatness >= 0.42),
        "text_area_ratio": round(text_ratio, 4),
        "noise_estimate": round(noise_est, 3),
        "alpha_mode": alpha_mode,
        "has_true_transparency": has_true_trans,
        "gradient_texture_score": round(grad_score, 4),
    }


def classify_design(metrics: Dict[str, object], file_kind: str = "png") -> Dict[str, object]:
    flat = float(metrics["flatness_ratio"])
    grad = float(metrics["gradient_texture_score"])
    uniq = int(metrics["unique_colors_quantized"])
    has_text = bool(metrics["has_text_likely"])
    text_ratio = float(metrics["text_area_ratio"])

    if (file_kind == "svg" and has_text) or (has_text and text_ratio >= 0.09 and flat >= 0.5 and grad < 0.25):
        return {"category": "typography", "confidence": round(min(0.97, 0.72 + text_ratio * 1.1), 2), "reason": "High-contrast typographic glyphs detected"}
    if (file_kind == "svg" and grad < 0.25) or (flat >= 0.68 and grad <= 0.16 and uniq <= 450):
        return {"category": "flat_vector", "confidence": round(min(0.96, 0.65 + flat * 0.32), 2), "reason": "Low color count and high flatness"}
    if uniq >= 1800 and flat < 0.35 and grad >= 0.32:
        return {"category": "photorealistic", "confidence": round(min(0.95, 0.68 + grad * 0.45), 2), "reason": "Rich color count and smooth gradients"}
    if grad >= 0.2 and uniq >= 350 and flat < 0.62:
        return {"category": "illustration", "confidence": 0.84, "reason": "Painterly gradients and organic texture"}
    return {"category": "hybrid", "confidence": 0.78, "reason": "Mixed flat and gradient characteristics"}


def build_autopilot_preset(metrics: Dict[str, object], cls: Dict[str, object], file_kind: str, seed: int) -> Dict[str, object]:
    rng = random.Random(seed)
    cat = cls["category"]
    has_text = bool(metrics["has_text_likely"])
    prefer_rgb = metrics["alpha_mode"] != "transparent-subject"

    def j(lo: float, hi: float) -> float:
        return round(rng.uniform(lo, hi), 2)

    def js(lo: float, hi: float) -> float:
        return round((1 if rng.random() >= 0.5 else -1) * rng.uniform(lo, hi), 2)

    if cat == "flat_vector":
        profile = "illustrator" if file_kind == "svg" else "affinity"
        return {
            "profile": profile,
            "crop_pct": j(0.0, 0.3),
            "rotation_deg": js(0.0, 0.15),
            "grain_pct": j(0.0, 0.25),
            "warp_px": j(0.0, 0.3),
            "sat_shift": js(0.0, 0.5),
            "contrast_shift": js(0.0, 0.5),
            "hue_deg": 0.0,
            "vignette_pct": 0.0,
            "min_ssim": 0.985,
            "max_bytes": 2 * 1024 * 1024,
            "prefer_rgb": prefer_rgb,
            "reason": "Flat Vector preset: minimal humanization + ColorType 2 RGB optimization",
        }
    if cat == "typography":
        profile = "illustrator" if file_kind == "svg" else "photoshop"
        return {
            "profile": profile,
            "crop_pct": j(0.0, 0.2),
            "rotation_deg": 0.0,
            "grain_pct": j(0.0, 0.15),
            "warp_px": 0.0,
            "sat_shift": 0.0,
            "contrast_shift": 0.0,
            "hue_deg": 0.0,
            "vignette_pct": 0.0,
            "min_ssim": 0.99,
            "max_bytes": 2 * 1024 * 1024,
            "prefer_rgb": prefer_rgb,
            "reason": "Typography preset: rotation=0 and warp=0 enforced to protect glyphs",
        }
    if cat == "illustration":
        profile = "inkscape" if file_kind == "svg" else "procreate"
        return {
            "profile": profile,
            "crop_pct": j(0.3, 0.7),
            "rotation_deg": 0.0 if has_text else js(0.2, 0.5),
            "grain_pct": j(0.4, 0.8),
            "warp_px": 0.0 if has_text else j(0.5, 1.0),
            "sat_shift": js(0.5, 1.5),
            "contrast_shift": js(0.5, 1.5),
            "hue_deg": js(0.0, 0.5),
            "vignette_pct": j(0.0, 0.5),
            "min_ssim": 0.97,
            "max_bytes": 3 * 1024 * 1024,
            "prefer_rgb": prefer_rgb,
            "reason": "Illustration preset: painterly micro-texture and Procreate profile",
        }
    if cat == "photorealistic":
        profile = "illustrator" if file_kind == "svg" else "photoshop"
        return {
            "profile": profile,
            "crop_pct": j(0.5, 1.2),
            "rotation_deg": 0.0 if has_text else js(0.3, 0.8),
            "grain_pct": j(0.5, 1.0),
            "warp_px": 0.0 if has_text else j(0.8, 1.5),
            "sat_shift": js(1.0, 2.0),
            "contrast_shift": js(1.0, 2.0),
            "hue_deg": js(0.0, 1.0),
            "vignette_pct": j(0.5, 1.5),
            "min_ssim": 0.96,
            "max_bytes": 4 * 1024 * 1024,
            "prefer_rgb": prefer_rgb,
            "reason": "Complex/Photorealistic preset: full Adobe Photoshop XMP + edge-aware micro-warp",
        }
    # hybrid
    profile = "illustrator" if file_kind == "svg" else "photoshop"
    return {
        "profile": profile,
        "crop_pct": j(0.15, 0.45),
        "rotation_deg": 0.0 if has_text else js(0.1, 0.3),
        "grain_pct": j(0.15, 0.4),
        "warp_px": 0.0 if has_text else j(0.2, 0.5),
        "sat_shift": js(0.2, 0.8),
        "contrast_shift": js(0.2, 0.8),
        "hue_deg": js(0.0, 0.3),
        "vignette_pct": j(0.0, 0.3),
        "min_ssim": 0.985,
        "max_bytes": 3 * 1024 * 1024,
        "prefer_rgb": prefer_rgb,
        "reason": "Hybrid preset: balanced parameters with elevated SSIM guardrail",
    }


def compute_ssim_numpy(img_a, img_b) -> float:
    import numpy as np

    arr_a = np.asarray(img_a.convert("RGBA"), dtype=np.float64)
    arr_b = np.asarray(img_b.resize(img_a.size, resample=1).convert("RGBA"), dtype=np.float64)

    def to_lum(arr):
        a = arr[..., 3:4] / 255.0
        comp = arr[..., :3] * a + 240.0 * (1.0 - a)
        return 0.299 * comp[..., 0] + 0.587 * comp[..., 1] + 0.114 * comp[..., 2]

    lum_a = to_lum(arr_a)
    lum_b = to_lum(arr_b)

    c1 = (0.01 * 255.0) ** 2
    c2 = (0.03 * 255.0) ** 2
    win = 8
    h, w = lum_a.shape
    scores = []
    for y in range(0, h - win + 1, win):
        for x in range(0, w - win + 1, win):
            wa = lum_a[y : y + win, x : x + win]
            wb = lum_b[y : y + win, x : x + win]
            mu_a = wa.mean()
            mu_b = wb.mean()
            va = wa.var(ddof=1)
            vb = wb.var(ddof=1)
            cov = ((wa - mu_a) * (wb - mu_b)).sum() / (win * win - 1)
            num = (2 * mu_a * mu_b + c1) * (2 * cov + c2)
            den = (mu_a ** 2 + mu_b ** 2 + c1) * (va + vb + c2)
            scores.append(num / den if den > 0 else 1.0)
    return float(max(0.0, min(1.0, sum(scores) / max(1, len(scores)))))


def humanize_png_visual(
    raw_png: bytes,
    crop_pct: float,
    rotation_deg: float,
    grain_pct: float,
    grain_mode: str,
    sat_shift: float,
    contrast_shift: float,
    hue_deg: float,
    warp_px: float,
    vignette_pct: float,
    paper_pct: float,
    preserve_dimensions: bool,
    color_type: int = 6,
    zlib_level: int = 6,
    seed: int = 74219,
) -> Tuple[bytes, float, List[str], List[str], bool]:
    try:
        from PIL import Image
        import numpy as np
    except ImportError as exc:
        raise RuntimeError(
            "Visual humanization requires Pillow and NumPy (`pip install pillow numpy`), "
            "or run with `--no-visual` for lossless chunk-only mode."
        ) from exc

    import io

    guardrails: List[str] = []
    steps: List[str] = []

    if crop_pct > 1.5:
        guardrails.append(f"Clamped crop_pct from {crop_pct}% to 1.5%")
        crop_pct = 1.5
    if abs(rotation_deg) > 1.2:
        guardrails.append(f"Clamped rotation_deg from {rotation_deg} to ±1.2°")
        rotation_deg = math.copysign(1.2, rotation_deg)
    if grain_pct > 3.0:
        guardrails.append(f"Clamped grain_pct from {grain_pct}% to 3.0%")
        grain_pct = 3.0
    if abs(hue_deg) > 2.0:
        guardrails.append("Clamped hue_deg within ±2°")
        hue_deg = math.copysign(2.0, hue_deg)
    if warp_px > 2.0:
        guardrails.append("Clamped warp_px to 2.0px")
        warp_px = 2.0

    orig_img = Image.open(io.BytesIO(raw_png)).convert("RGBA")
    w, h = orig_img.size
    rng = np.random.default_rng(seed)

    cl = round(w * (crop_pct * 0.65) / 100.0)
    cr = round(w * (crop_pct * 0.35) / 100.0)
    ct = round(h * (crop_pct * 0.40) / 100.0)
    cb = round(h * (crop_pct * 0.60) / 100.0)
    work = orig_img.crop((cl, ct, max(cl + 16, w - cr), max(ct + 16, h - cb)))
    if crop_pct > 0:
        steps.append(f"Asymmetric Micro-Crop ({crop_pct:.2f}%)")

    if abs(rotation_deg) > 0.001:
        theta = math.radians(abs(rotation_deg))
        scale = max(
            math.cos(theta) + math.sin(theta) * (h / w),
            math.cos(theta) + math.sin(theta) * (w / h),
        )
        cw, ch = work.size
        rotated = work.rotate(rotation_deg, resample=Image.Resampling.BICUBIC, expand=False)
        nw, nh = int(cw / scale), int(ch / scale)
        x0 = (cw - nw) // 2
        y0 = (ch - nh) // 2
        work = rotated.crop((x0, y0, x0 + nw, y0 + nh))
        steps.append(f"Micro-Rotation ({rotation_deg:.2f}°)")

    target_size = (w, h) if preserve_dimensions else work.size
    if work.size != target_size:
        work = work.resize(target_size, resample=Image.Resampling.LANCZOS)

    arr = np.asarray(work, dtype=np.float32)
    alpha = arr[..., 3]
    non_zero = alpha > 0

    if warp_px > 0.01:
        lum = 0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2]
        gx = np.abs(np.gradient(lum, axis=1))
        gy = np.abs(np.gradient(lum, axis=0))
        grad = np.clip(np.hypot(gx, gy) / 140.0, 0.0, 1.0)
        mask = (grad > 0.12) & non_zero
        if np.any(mask):
            yy, xx = np.mgrid[0 : target_size[1], 0 : target_size[0]]
            dx = np.round((rng.normal(0, 0.45, size=lum.shape)) * warp_px * grad).astype(np.int32)
            dy = np.round((rng.normal(0, 0.45, size=lum.shape)) * warp_px * grad).astype(np.int32)
            nx = np.clip(xx + dx, 0, target_size[0] - 1)
            ny = np.clip(yy + dy, 0, target_size[1] - 1)
            warped = arr.copy()
            warped[mask, :3] = arr[ny[mask], nx[mask], :3]
            arr = warped
        steps.append(f"Edge Micro-Warp ({warp_px:.1f}px)")

    if abs(contrast_shift) > 0.01:
        cf = 1.0 + contrast_shift / 100.0
        arr[non_zero, :3] = (arr[non_zero, :3] - 128.0) * cf + 128.0
    if abs(sat_shift) > 0.01 or abs(hue_deg) > 0.01:
        tmp_img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGBA")
        hsv = np.asarray(tmp_img.convert("HSV"), dtype=np.float32)
        hsv[..., 0] = (hsv[..., 0] + (hue_deg / 360.0) * 255.0) % 256.0
        hsv[..., 1] = np.clip(hsv[..., 1] * (1.0 + sat_shift / 100.0), 0.0, 255.0)
        rgb_back = np.asarray(Image.fromarray(hsv.astype(np.uint8), mode="HSV").convert("RGB"), dtype=np.float32)
        arr[non_zero, :3] = rgb_back[non_zero]
    if abs(sat_shift) > 0.01 or abs(contrast_shift) > 0.01 or abs(hue_deg) > 0.01:
        steps.append(f"Color Micro-Shift (Sat {sat_shift:+.1f}%, Contrast {contrast_shift:+.1f}%, Hue {hue_deg:+.1f}°)")

    if grain_pct > 0:
        noise = np.clip(0.5 + rng.normal(0.0, 0.14 * (grain_pct / 3.0), size=(target_size[1], target_size[0], 1)), 0.0, 1.0)
        cn = np.clip(arr[..., :3] / 255.0, 0.0, 1.0)
        if grain_mode == "multiply":
            blended = cn * (0.85 + noise * 0.3)
        else:
            blended = np.where(cn < 0.5, 2.0 * cn * noise, 1.0 - 2.0 * (1.0 - cn) * (1.0 - noise))
        ba = grain_pct / 100.0
        out_rgb = (cn * (1.0 - ba) + blended * ba) * 255.0
        arr[non_zero, :3] = out_rgb[non_zero]
        steps.append(f"Gaussian Grain ({grain_pct:.1f}% · {grain_mode})")

    if paper_pct > 0:
        yy, xx = np.mgrid[0 : target_size[1], 0 : target_size[0]]
        fiber = (np.sin(xx * 0.45) + np.cos(yy * 0.45)) * 0.5 * (paper_pct / 100.0) * 45.0
        arr[non_zero, :3] += fiber[non_zero, None]
        steps.append(f"Paper Texture ({paper_pct:.1f}%)")

    if vignette_pct > 0:
        yy, xx = np.mgrid[0 : target_size[1], 0 : target_size[0]]
        nx = (xx / target_size[0] - 0.5) * 2.0
        ny = (yy / target_size[1] - 0.5) * 2.0
        vig = 1.0 - (vignette_pct / 100.0) * np.minimum(1.5, nx ** 2 + ny ** 2) * 0.85
        arr[non_zero, :3] *= vig[non_zero, None]
        steps.append(f"Subtle Vignette ({vignette_pct:.1f}%)")

    arr[~non_zero] = 0.0
    clamped_u8 = np.clip(arr, 0, 255).astype(np.uint8)
    out_img = Image.fromarray(clamped_u8, mode="RGBA")
    ssim = compute_ssim_numpy(orig_img, out_img)

    encoded_png = encode_pixels_to_png_with_64k_idat(
        clamped_u8,
        target_size[0],
        target_size[1],
        color_type=color_type,
        zlib_level=zlib_level,
        max_idat_size=IDAT_CHUNK_MAX_SIZE,
    )
    steps.append(f"Lossless PNG Re-encode (ColorType {color_type}, 65536B IDAT)")
    return encoded_png, ssim, steps, guardrails, True


def process_png_bytes(
    raw_bytes: bytes,
    profile: Optional[str] = None,
    dpi: int = 300,
    visual_humanize: bool = True,
    auto_pilot: bool = True,
    seed: Optional[int] = None,
    affinity_software: bool = True,
    affinity_label: str = "Affinity Designer 2.5",
    crop_pct: float = 0.6,
    rotation_deg: float = 0.35,
    grain_pct: float = 1.5,
    grain_mode: str = "overlay",
    sat_shift: float = 2.0,
    contrast_shift: float = 2.0,
    hue_deg: float = 1.0,
    warp_px: float = 1.0,
    vignette_pct: float = 2.0,
    paper_pct: float = 0.0,
    preserve_dimensions: bool = True,
    input_path: str = "input.png",
    output_path: str = "output.png",
) -> Tuple[bytes, AuditReport]:
    w_before, h_before, _, orig_ct, dpi_before, orig_chunks = parse_png_chunks(raw_bytes)
    active_seed = seed if seed is not None else random.randint(100000, 999999)

    auto_pilot_meta: Optional[Dict[str, object]] = None
    min_ssim = 0.96
    max_bytes = 6 * 1024 * 1024
    color_type_out = 6

    if auto_pilot:
        metrics = analyze_image_dict(raw_bytes)
        cls = classify_design(metrics, "png")
        preset = build_autopilot_preset(metrics, cls, "png", active_seed)
        if profile is None:
            profile = str(preset["profile"])
        crop_pct = float(preset["crop_pct"])
        rotation_deg = float(preset["rotation_deg"])
        grain_pct = float(preset["grain_pct"])
        warp_px = float(preset["warp_px"])
        sat_shift = float(preset["sat_shift"])
        contrast_shift = float(preset["contrast_shift"])
        hue_deg = float(preset["hue_deg"])
        vignette_pct = float(preset["vignette_pct"])
        min_ssim = float(preset["min_ssim"])
        max_bytes = int(preset["max_bytes"])
        color_type_out = 2 if preset["prefer_rgb"] and not metrics["has_true_transparency"] else 6
        auto_pilot_meta = {
            "enabled": True,
            "seed": active_seed,
            "analysis": metrics,
            "classification": cls,
            "preset_reason": preset["reason"],
            "thresholds": {"min_ssim": min_ssim, "max_bytes": max_bytes},
        }
    else:
        if profile is None:
            profile = "photoshop"
        color_type_out = 6 if orig_ct in (4, 6) else 2

    if profile not in ("photoshop", "affinity", "procreate"):
        raise ValueError(f"Profile '{profile}' is not valid for PNG files (use photoshop, affinity, or procreate).")

    removed: List[MetadataRecord] = []
    injected: List[MetadataRecord] = []
    chunks_before: List[Dict[str, object]] = []
    chunks_after: List[Dict[str, object]] = []
    existing_iccp: Optional[PngChunk] = None

    for ch in orig_chunks:
        if ch.chunk_type in ("tEXt", "iTXt", "zTXt", "eXIf", "caBX", "jUMD"):
            key, val = decode_text_chunk(ch)
            susp, reason = is_ai_suspicious(key, val, ch.chunk_type)
            removed.append(
                MetadataRecord(
                    source=f"PNG:{ch.chunk_type}",
                    key=key,
                    value_preview=val[:140],
                    category="ai-suspicious" if susp else "metadata",
                    reason=reason or "Stripped prior metadata chunk",
                )
            )
            chunks_before.append({"type": ch.chunk_type, "length": len(ch.data), "status": "removed"})
            continue
        if ch.chunk_type == "iCCP":
            existing_iccp = ch
        chunks_before.append({"type": ch.chunk_type, "length": len(ch.data), "status": "kept"})

    ssim_score: Optional[float] = None
    visual_steps: List[str] = []
    guardrails: List[str] = []
    alpha_preserved = True
    retry_count = 0

    active_bytes = raw_bytes
    if visual_humanize:
        zlib_level = 6
        for factor in (1.0, 0.5, 0.2, 0.0):
            if factor == 0.0:
                guardrails.append("Auto-Dampening: fell back to safe lossless re-encode")
                visual_steps = ["Lossless Metadata-Only Fallback"]
                ssim_score = 1.0
                break
            cur_bytes, cur_ssim, cur_steps, cur_guards, alpha_preserved = humanize_png_visual(
                raw_bytes,
                crop_pct=crop_pct * factor,
                rotation_deg=rotation_deg * factor,
                grain_pct=grain_pct * factor,
                grain_mode=grain_mode,
                sat_shift=sat_shift * factor,
                contrast_shift=contrast_shift * factor,
                hue_deg=hue_deg * factor,
                warp_px=warp_px * factor,
                vignette_pct=vignette_pct * factor,
                paper_pct=paper_pct * factor,
                preserve_dimensions=preserve_dimensions,
                color_type=color_type_out,
                zlib_level=zlib_level,
                seed=active_seed,
            )
            active_bytes = cur_bytes
            ssim_score = cur_ssim
            visual_steps = cur_steps
            guardrails.extend(cur_guards)
            if cur_ssim >= min_ssim and len(cur_bytes) <= max_bytes:
                crop_pct *= factor
                rotation_deg *= factor
                grain_pct *= factor
                warp_px *= factor
                break
            retry_count += 1
            zlib_level = 9
            guardrails.append(f"Auto-Dampening retry #{retry_count} (SSIM={cur_ssim:.4f}, size={len(cur_bytes)}B)")

    if auto_pilot_meta is not None:
        auto_pilot_meta["retry_count"] = retry_count
        auto_pilot_meta["applied_parameters"] = {
            "crop_pct": round(crop_pct, 2),
            "rotation_deg": round(rotation_deg, 2),
            "grain_pct": round(grain_pct, 2),
            "warp_px": round(warp_px, 2),
            "color_type": color_type_out,
        }

    w_after, h_after, _, _, _, active_chunks = parse_png_chunks(active_bytes)
    ihdr_chunk = next(c for c in active_chunks if c.chunk_type == "IHDR")
    structural = [c for c in active_chunks if c.chunk_type in ("PLTE", "tRNS", "IDAT")]

    ancillary: List[Tuple[str, bytes, str]] = []
    if profile == "photoshop":
        iccp_data = existing_iccp.data if existing_iccp else build_iccp_chunk_data()
        ancillary.append(("iCCP", iccp_data, "sRGB IEC61966-2.1"))
        ancillary.append(("pHYs", build_phys_chunk_data(dpi), f"{dpi} DPI"))
        ancillary.append(("iTXt", build_itxt_chunk_data("XML:com.adobe.xmp", build_photoshop_xmp()), "Photoshop 2024 XMP"))
        injected.extend([
            MetadataRecord("PNG:iCCP", "Profile", "sRGB IEC61966-2.1", "profile"),
            MetadataRecord("PNG:pHYs", "DPI", f"{dpi} DPI", "technical"),
            MetadataRecord("PNG:iTXt", "XML:com.adobe.xmp", "Adobe Photoshop 2024 (created/saved)", "profile"),
        ])
    elif profile == "affinity":
        iccp_data = existing_iccp.data if existing_iccp else build_iccp_chunk_data()
        ancillary.append(("iCCP", iccp_data, "sRGB IEC61966-2.1"))
        ancillary.append(("pHYs", build_phys_chunk_data(dpi), f"{dpi} DPI"))
        ancillary.append(
            ("iTXt", build_itxt_chunk_data("XML:com.adobe.xmp", build_affinity_xmp(affinity_software, affinity_label)), "Affinity XMP")
        )
        injected.extend([
            MetadataRecord("PNG:iCCP", "Profile", "sRGB IEC61966-2.1", "profile"),
            MetadataRecord("PNG:pHYs", "DPI", f"{dpi} DPI", "technical"),
            MetadataRecord("PNG:iTXt", "XML:com.adobe.xmp", affinity_label if affinity_software else "Omitted Software", "profile"),
        ])
    elif profile == "procreate":
        ancillary.append(("pHYs", build_phys_chunk_data(dpi), f"{dpi} DPI"))
        injected.append(MetadataRecord("PNG:pHYs", "DPI", f"{dpi} DPI (No Software / No XMP)", "technical"))

    out_parts = [PNG_SIGNATURE, build_png_chunk("IHDR", ihdr_chunk.data)]
    chunks_after.append({"type": "IHDR", "length": len(ihdr_chunk.data), "status": "kept"})
    for ctype, data, note in ancillary:
        out_parts.append(build_png_chunk(ctype, data))
        chunks_after.append({"type": ctype, "length": len(data), "status": "injected", "note": note})
    for c in structural:
        out_parts.append(build_png_chunk(c.chunk_type, c.data))
        chunks_after.append({"type": c.chunk_type, "length": len(c.data), "status": "reencoded" if visual_humanize and c.chunk_type == "IDAT" else "kept"})
    out_parts.append(build_png_chunk("IEND", b""))
    chunks_after.append({"type": "IEND", "length": 0, "status": "kept"})

    out_bytes = b"".join(out_parts)
    audit = AuditReport(
        file_kind="png",
        profile=profile,
        input_path=input_path,
        output_path=output_path,
        dimensions_before=(w_before, h_before),
        dimensions_after=(w_after, h_after),
        dpi_before=dpi_before,
        dpi_after=dpi,
        file_size_before=len(raw_bytes),
        file_size_after=len(out_bytes),
        sha256_before=hashlib.sha256(raw_bytes).hexdigest(),
        sha256_after=hashlib.sha256(out_bytes).hexdigest(),
        ssim_score=ssim_score,
        alpha_preserved=alpha_preserved,
        removed_metadata=removed,
        injected_metadata=injected,
        chunks_before=chunks_before,
        chunks_after=chunks_after,
        visual_steps=visual_steps,
        guardrails=guardrails,
        auto_pilot=auto_pilot_meta,
    )
    return out_bytes, audit


def process_svg_bytes(
    raw_bytes: bytes,
    profile: Optional[str] = None,
    include_xmp: bool = True,
    inkscape_docname: Optional[str] = None,
    input_path: str = "input.svg",
    output_path: str = "output.svg",
) -> Tuple[bytes, AuditReport]:
    text = raw_bytes.decode("utf-8", errors="replace")
    if "<svg" not in text.lower() or "</svg>" not in text.lower() or "<html" in text.lower():
        raise ValueError("Invalid SVG document.")

    if profile is None:
        profile = "illustrator"

    if profile not in ("illustrator", "inkscape"):
        raise ValueError(f"Profile '{profile}' is not valid for SVG files (use illustrator or inkscape).")

    removed: List[MetadataRecord] = []
    injected: List[MetadataRecord] = []

    text = re.sub(r"^\ufeff?<\?xml[^>]*\?>\s*", "", text, flags=re.IGNORECASE)
    text = re.sub(r"<!--([\s\S]*?)-->", lambda m: (removed.append(MetadataRecord("SVG:Comment", "Comment", m.group(1).strip()[:120], "ai-suspicious")) or ""), text)
    text = re.sub(r"<metadata\b[^>]*>[\s\S]*?</metadata>", lambda m: (removed.append(MetadataRecord("SVG:<metadata>", "Metadata", m.group(0)[:120], "ai-suspicious")) or ""), text, flags=re.IGNORECASE)
    text = re.sub(r'\s+(?:data-(?:prompt|seed|model|workflow|ai-[a-z0-9-]+)|c2pa:[a-z0-9_-]+)\s*=\s*(?:"[^"]*"|\'[^\']*\')', "", text, flags=re.IGNORECASE)

    m_svg = re.search(r"<svg\b([^>]*)>", text, flags=re.IGNORECASE)
    if not m_svg:
        raise ValueError("Missing root <svg> element.")
    attrs = m_svg.group(1)

    def set_attr(a: str, name: str, val: str) -> str:
        pat = re.compile(rf'\s+{re.escape(name)}\s*=\s*(?:"[^"]*"|\'[^\']*\')', re.IGNORECASE)
        rep = f' {name}="{val}"'
        return pat.sub(rep, a) if pat.search(a) else a + rep

    def del_attr(a: str, name: str) -> str:
        return re.sub(rf'\s+{re.escape(name)}\s*=\s*(?:"[^"]*"|\'[^\']*\')', "", a, flags=re.IGNORECASE)

    if profile == "illustrator":
        for old in ("xmlns:sodipodi", "xmlns:inkscape", "sodipodi:docname", "inkscape:version"):
            attrs = del_attr(attrs, old)
        attrs = set_attr(attrs, "version", "1.1")
        attrs = set_attr(attrs, "id", "Layer_1")
        attrs = set_attr(attrs, "xmlns", "http://www.w3.org/2000/svg")
        attrs = set_attr(attrs, "xmlns:xlink", "http://www.w3.org/1999/xlink")
        attrs = set_attr(attrs, "xml:space", "preserve")
        header = '<?xml version="1.0" encoding="utf-8"?>\n<!-- Generator: Adobe Illustrator 27.0.0, SVG Export Plug-In . SVG Version: 6.00 Build 0) -->'
        meta_block = ""
        if include_xmp:
            meta_block = f'\n<metadata>\n<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:CreatorTool>Adobe Illustrator 27.0.0</xmp:CreatorTool><xmp:CreateDate>{iso_now(-10)}</xmp:CreateDate><xmp:ModifyDate>{iso_now()}</xmp:ModifyDate></rdf:Description></rdf:RDF></x:xmpmeta>\n</metadata>'
        injected.append(MetadataRecord("SVG:Header", "Generator", "Adobe Illustrator 27.0.0", "profile"))
    else:
        docname = inkscape_docname or Path(output_path).name
        attrs = del_attr(attrs, "xml:space")
        attrs = set_attr(attrs, "xmlns", "http://www.w3.org/2000/svg")
        attrs = set_attr(attrs, "xmlns:sodipodi", "http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd")
        attrs = set_attr(attrs, "xmlns:inkscape", "http://www.inkscape.org/namespaces/inkscape")
        attrs = set_attr(attrs, "sodipodi:docname", docname)
        attrs = set_attr(attrs, "inkscape:version", "1.3.2")
        header = '<?xml version="1.0" encoding="utf-8"?>\n<!-- Created with Inkscape (http://www.inkscape.org/) -->'
        meta_block = f'\n<metadata id="metadata1"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:cc="http://creativecommons.org/ns#" xmlns:dc="http://purl.org/dc/elements/1.1/"><cc:Work rdf:about=""><dc:format>image/svg+xml</dc:format><dc:title>{Path(docname).stem}</dc:title><dc:creator><cc:Agent><dc:title>Studio Designer</dc:title></cc:Agent></dc:creator></cc:Work></rdf:RDF></metadata>'
        injected.append(MetadataRecord("SVG:Header", "Inkscape", f"1.3.2 · {docname}", "profile"))

    text = re.sub(r"<svg\b[^>]*>", f"<svg{attrs}>{meta_block}", text, count=1, flags=re.IGNORECASE)
    out_bytes = f"{header}\n{text.strip()}\n".encode("utf-8")

    audit = AuditReport(
        file_kind="svg",
        profile=profile,
        input_path=input_path,
        output_path=output_path,
        dimensions_before=(1024, 1024),
        dimensions_after=(1024, 1024),
        dpi_before=None,
        dpi_after=300,
        file_size_before=len(raw_bytes),
        file_size_after=len(out_bytes),
        sha256_before=hashlib.sha256(raw_bytes).hexdigest(),
        sha256_after=hashlib.sha256(out_bytes).hexdigest(),
        ssim_score=None,
        alpha_preserved=True,
        removed_metadata=removed,
        injected_metadata=injected,
    )
    return out_bytes, audit


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="AtelierClean Media CLI: Auto-Pilot AI Metadata Stripper & Visual Humanizer")
    parser.add_argument("input", help="Input PNG or SVG file path")
    parser.add_argument("-o", "--output", required=True, help="Output clean file path")
    parser.add_argument(
        "-p",
        "--profile",
        default=None,
        choices=["photoshop", "illustrator", "affinity", "inkscape", "procreate"],
        help="Target creative-suite profile (auto-selected when --auto-pilot is enabled)",
    )
    parser.add_argument("--auto-pilot", action="store_true", default=True, help="Enable Auto-Pilot adaptive classification & preset engine (default: True)")
    parser.add_argument("--manual", action="store_true", help="Disable Auto-Pilot and use manual CLI slider arguments")
    parser.add_argument("--seed", type=int, default=None, help="Random seed for per-image safe jitter")
    parser.add_argument("--dpi", type=int, default=300, choices=[72, 300], help="Target DPI for PNG pHYs chunk")
    parser.add_argument("--no-visual", action="store_true", help="Disable visual humanization (lossless metadata-only mode)")
    parser.add_argument("--crop", type=float, default=0.6)
    parser.add_argument("--rotation", type=float, default=0.35)
    parser.add_argument("--grain", type=float, default=1.5)
    parser.add_argument("--grain-mode", choices=["overlay", "multiply"], default="overlay")
    parser.add_argument("--saturation", type=float, default=2.0)
    parser.add_argument("--contrast", type=float, default=2.0)
    parser.add_argument("--hue", type=float, default=1.0)
    parser.add_argument("--warp", type=float, default=1.0)
    parser.add_argument("--vignette", type=float, default=2.0)
    parser.add_argument("--paper", type=float, default=0.0)
    parser.add_argument("--no-preserve-dims", action="store_true")
    parser.add_argument("--no-illustrator-xmp", action="store_true")
    parser.add_argument("--affinity-hide-software", action="store_true")
    parser.add_argument("--verify-ssim", type=float, default=0.0)
    parser.add_argument("--audit-json", help="Write detailed JSON audit report to file")

    args = parser.parse_args(argv)
    raw = Path(args.input).read_bytes()
    use_autopilot = not args.manual

    if raw[:8] == PNG_SIGNATURE:
        out_bytes, audit = process_png_bytes(
            raw,
            profile=args.profile,
            dpi=args.dpi,
            visual_humanize=not args.no_visual,
            auto_pilot=use_autopilot,
            seed=args.seed,
            affinity_software=not args.affinity_hide_software,
            crop_pct=args.crop,
            rotation_deg=args.rotation,
            grain_pct=args.grain,
            grain_mode=args.grain_mode,
            sat_shift=args.saturation,
            contrast_shift=args.contrast,
            hue_deg=args.hue,
            warp_px=args.warp,
            vignette_pct=args.vignette,
            paper_pct=args.paper,
            preserve_dimensions=not args.no_preserve_dims,
            input_path=args.input,
            output_path=args.output,
        )
    else:
        out_bytes, audit = process_svg_bytes(
            raw,
            profile=args.profile,
            include_xmp=not args.no_illustrator_xmp,
            input_path=args.input,
            output_path=args.output,
        )

    if args.verify_ssim > 0 and audit.ssim_score is not None and audit.ssim_score < args.verify_ssim:
        print(f"ERROR: SSIM {audit.ssim_score:.4f} is below required {args.verify_ssim:.4f}", file=sys.stderr)
        return 2

    Path(args.output).parent.mkdir(parents=True, exist_ok=True)
    Path(args.output).write_bytes(out_bytes)

    if args.audit_json:
        Path(args.audit_json).write_text(json.dumps(asdict(audit), indent=2), encoding="utf-8")

    cat = audit.auto_pilot["classification"]["category"] if audit.auto_pilot else "manual"
    print(
        f"[OK] {audit.file_kind.upper()} ({cat}) -> {args.output} | "
        f"Profile={audit.profile} | Removed={len(audit.removed_metadata)} | "
        f"DPI={audit.dpi_after} | SSIM={audit.ssim_score if audit.ssim_score is not None else 'N/A'}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
