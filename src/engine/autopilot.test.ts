import test from 'node:test';
import assert from 'node:assert/strict';
import { unzlibSync } from 'fflate';
import { analyzeRgbaImage } from './analyzer';
import { classifyDesign } from './classifier';
import { buildAutoPilotPlan } from './presetEngine';
import {
  createFlatVectorSamplePng,
  createSyntheticAiPng,
  createTypographySamplePng,
  encodeRgbaToPngBytes,
  IDAT_CHUNK_MAX_SIZE,
  parsePngChunks,
} from './pngEngine';
import {
  analyzeMediaAndBuildPlan,
  defaultEncodePng,
  processMediaFile,
  RasterCodec,
} from './processor';

/**
 * Pure TypeScript RGBA PNG decoder for Node unit tests (supports RGB ColorType 2 & RGBA ColorType 6 with Filter 0/1).
 */
function nodeDecodePng(pngBytes: Uint8Array): {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
} {
  const parsed = parsePngChunks(pngBytes);
  const idatTotal = parsed.chunks
    .filter((c) => c.type === 'IDAT')
    .reduce((sum, c) => sum + c.data.length, 0);
  const combined = new Uint8Array(idatTotal);
  let pos = 0;
  for (const c of parsed.chunks) {
    if (c.type === 'IDAT') {
      combined.set(c.data, pos);
      pos += c.data.length;
    }
  }
  const raw = unzlibSync(combined);
  const bpp = parsed.colorType === 2 ? 3 : 4;
  const stride = parsed.width * bpp;
  const rgba = new Uint8ClampedArray(parsed.width * parsed.height * 4);

  for (let y = 0; y < parsed.height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    const row = new Uint8Array(stride);
    for (let i = 0; i < stride; i++) {
      const x = raw[rowStart + 1 + i];
      if (filter === 0) {
        row[i] = x;
      } else if (filter === 1) {
        row[i] = (x + (i >= bpp ? row[i - bpp] : 0)) & 0xff;
      } else {
        row[i] = x;
      }
    }
    for (let px = 0; px < parsed.width; px++) {
      const outIdx = (y * parsed.width + px) * 4;
      const inIdx = px * bpp;
      rgba[outIdx] = row[inIdx];
      rgba[outIdx + 1] = row[inIdx + 1];
      rgba[outIdx + 2] = row[inIdx + 2];
      rgba[outIdx + 3] = bpp === 4 ? row[inIdx + 3] : 255;
    }
  }
  return { rgba, width: parsed.width, height: parsed.height };
}

const nodeCodec: RasterCodec = {
  decodePngToRgba: async (bytes) => nodeDecodePng(bytes),
  encodeRgbaToPng: defaultEncodePng,
};

test('Flat Vector sample classifies as flat_vector, converts opaque RGBA to ColorType 2 RGB, and keeps SSIM >= 0.985', async () => {
  const flatPng = createFlatVectorSamplePng(320, 320);
  const plan = await analyzeMediaAndBuildPlan(flatPng, 'mascot.png', 112233, nodeCodec);

  assert.equal(plan.classification.category, 'flat_vector');
  assert.equal(plan.analysis.alphaMode, 'white-solid-opaque');
  assert.equal(plan.recommendedProfile, 'affinity');
  assert.ok(plan.options.grainStrength <= 0.25);
  assert.ok(plan.options.cropPercent <= 0.3);

  const res = await processMediaFile(
    flatPng,
    'mascot.png',
    plan.options,
    nodeCodec,
    { autoPilotPlan: plan, autoPilotEnabled: true }
  );

  const parsedOut = parsePngChunks(res.outputBytes);
  assert.equal(parsedOut.colorType, 2); // Optimized RGB
  assert.equal(res.audit.autoPilot?.colorTypeOutput, 'RGB (ColorType 2)');
  assert.ok((res.audit.ssimScore ?? 0) >= 0.985, `Expected SSIM >= 0.985, got ${res.audit.ssimScore}`);
  assert.ok(res.outputBytes.length < 2 * 1024 * 1024);
  assert.equal(res.audit.alphaPreserved, true);
});

test('Typography sample classifies as typography and enforces 0 deg rotation and 0px warp', async () => {
  const typoPng = createTypographySamplePng(320, 200);
  const plan = await analyzeMediaAndBuildPlan(typoPng, 'headline.png', 445566, nodeCodec);

  assert.equal(plan.classification.category, 'typography');
  assert.equal(plan.analysis.hasTextLikely, true);
  assert.equal(plan.options.rotationDeg, 0);
  assert.equal(plan.options.microWarpPx, 0);
  assert.equal(plan.thresholds.forbidRotation, true);
  assert.equal(plan.thresholds.forbidWarp, true);

  const res = await processMediaFile(
    typoPng,
    'headline.png',
    plan.options,
    nodeCodec,
    { autoPilotPlan: plan, autoPilotEnabled: true }
  );

  assert.ok((res.audit.ssimScore ?? 0) >= 0.99, `Expected SSIM >= 0.99, got ${res.audit.ssimScore}`);
});

test('Photorealistic high-color gradient classifies as photorealistic and selects Adobe Photoshop exclusively', () => {
  const w = 160;
  const h = 160;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      rgba[i] = Math.round(((x + y * 0.5) / (w * 1.5)) * 255);
      rgba[i + 1] = Math.round((Math.sin(x * 0.05) * 0.5 + 0.5) * 200 + (y / h) * 55);
      rgba[i + 2] = Math.round((Math.cos(y * 0.06) * 0.5 + 0.5) * 210 + (x / w) * 45);
      rgba[i + 3] = 255;
    }
  }
  const analysis = analyzeRgbaImage(rgba, w, h);
  const cls = classifyDesign(analysis, 'png');
  assert.equal(cls.category, 'photorealistic');

  const plan = buildAutoPilotPlan(analysis, cls, 'png', 998877);
  assert.equal(plan.recommendedProfile, 'photoshop');
  assert.equal(plan.thresholds.minSsim, 0.96);
});

test('Complex art with transparency keeps Alpha channel intact (ColorType 6) and splits IDAT <= 65536 bytes', async () => {
  const complexPng = createSyntheticAiPng(320, 320);
  const plan = await analyzeMediaAndBuildPlan(complexPng, 'emblem.png', 771199, nodeCodec);

  assert.equal(plan.analysis.hasTrueTransparency, true);
  assert.equal(plan.analysis.alphaMode, 'transparent-subject');

  const res = await processMediaFile(
    complexPng,
    'emblem.png',
    plan.options,
    nodeCodec,
    { autoPilotPlan: plan, autoPilotEnabled: true }
  );

  const parsedOut = parsePngChunks(res.outputBytes);
  assert.equal(parsedOut.colorType, 6);
  assert.equal(res.audit.alphaPreserved, true);
  for (const ch of parsedOut.chunks) {
    if (ch.type === 'IDAT') {
      assert.ok(ch.length <= IDAT_CHUNK_MAX_SIZE);
    }
  }
});

test('Auto-Dampening retry loop triggers when aggressive overrides violate category SSIM threshold', async () => {
  const flatPng = createFlatVectorSamplePng(200, 200);
  const plan = await analyzeMediaAndBuildPlan(flatPng, 'strict_flat.png', 123456, nodeCodec);

  // Force overly aggressive options on flat_vector (requires SSIM >= 0.985)
  const aggressiveOpts = {
    ...plan.options,
    cropPercent: 1.5,
    rotationDeg: 1.2,
    grainStrength: 3.0,
    microWarpPx: 2.0,
    saturationShift: 5,
    contrastShift: 5,
  };

  const res = await processMediaFile(
    flatPng,
    'strict_flat.png',
    aggressiveOpts,
    nodeCodec,
    { autoPilotPlan: plan, autoPilotEnabled: true }
  );

  assert.ok((res.audit.autoPilot?.retryCount ?? 0) >= 1);
  assert.ok((res.audit.ssimScore ?? 0) >= 0.985);
  assert.ok(res.audit.guardrailsTriggered.length >= 1);
});

test('Per-image Seed jitter yields distinct, non-negative safe parameters across different seeds', () => {
  const w = 128;
  const h = 128;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 240;
    rgba[i + 1] = 240;
    rgba[i + 2] = 240;
    rgba[i + 3] = 255;
  }
  const encoded = encodeRgbaToPngBytes(rgba, w, h);
  const { rgba: dec } = nodeDecodePng(encoded);
  const analysis = analyzeRgbaImage(dec, w, h);
  const cls = classifyDesign(analysis, 'png');

  const seeds = [111111, 445566, 778899, 999999];
  const signatures = new Set<string>();
  for (const s of seeds) {
    const p = buildAutoPilotPlan(analysis, cls, 'png', s);
    assert.ok(p.options.cropPercent >= 0, `cropPercent must be >= 0 for seed ${s}`);
    assert.ok(p.options.grainStrength >= 0, `grainStrength must be >= 0 for seed ${s}`);
    assert.ok(p.options.microWarpPx >= 0, `microWarpPx must be >= 0 for seed ${s}`);
    assert.ok(p.options.vignetteStrength >= 0, `vignetteStrength must be >= 0 for seed ${s}`);
    signatures.add(`${p.options.cropPercent}-${p.options.grainStrength}`);
  }
  assert.ok(signatures.size >= 2);
});
