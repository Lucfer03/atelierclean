# Changelog

## [2.0.0] - 2026-12-17
### Added
- **Auto-Pilot / Adaptive Preset Engine**: Automatically analyzes uploaded PNG/SVG assets (quantized color count, flatness ratio, Laplacian edge sharpness, 8x8 text block detection, gradient/texture score, and alpha mode).
- **5-Category Classifier**: Classifies designs into `flat_vector`, `typography`, `illustration`, `photorealistic`, or `hybrid`, selecting an optimal target creative-suite profile and safe per-image jittered parameters (`Seed`).
- **Mandatory Guardrails & Auto-Dampening**: Automatically enforces `rotation=0°` and `warp=0px` on text-heavy designs, converts opaque white backgrounds from `RGBA` to `RGB (ColorType 2)`, splits `IDAT` into `65536`-byte chunks, and runs automatic dampening retries when SSIM or file size thresholds are violated.
- **UI Auto-Pilot Mode**: One-click `Auto-Pilot (Human-Safe)` workflow with automatic seed randomization, live classification preview, and collapsible advanced manual override.

## [1.0.0] - 2026-12-17
### Added
- **PNG Chunk Engine (TS & Python)**: Binary parser & lossless rebuilder supporting `IHDR`, `PLTE`, `pHYs`, `iCCP`, `iTXt`, `tEXt`, `zTXt`, `eXIf`, `caBX`, `jUMD`, `IDAT`, `IEND` with IEEE 802.3 CRC32 verification.
- **AI Provenance Sanitizer**: Strips C2PA/JUMBF, EXIF/IPTC `trainedAlgorithmicMedia`, Stable Diffusion/ComfyUI parameters, Midjourney/DALL-E/Gemini/SynthID markers.
- **5 Creative-Suite Target Profiles**: Adobe Photoshop (PNG), Adobe Illustrator (SVG), Affinity Designer (PNG), Inkscape (SVG), and Procreate (PNG).
- **Single-Pass Visual Humanization**: Alpha-weighted bilinear sampling, asymmetric micro-crop, corner-safe micro-rotation, edge-only micro-warp (`1-2px`), Gaussian/Perlin grain (`Overlay`/`Multiply`), subtle HSL/Contrast shift, optional vignette & paper texture, and windowed luminance SSIM verification.
