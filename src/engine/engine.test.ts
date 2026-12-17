import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, crc32Chunk } from './crc32';
import {
  buildPngChunk,
  createSyntheticAiPng,
  encodeRgbaToPngBytes,
  parsePngChunks,
  parseTextChunk,
  PNG_SIGNATURE,
  rebuildPngWithProfile,
} from './pngEngine';
import { createSyntheticAiSvg, processSvgDocument } from './svgEngine';
import { computeSsim, humanizeRgbaPixels } from './visualHumanizer';
import { DEFAULT_HUMANIZE_OPTIONS, detectFileKind, processMediaFile } from './processor';

test('CRC32 matches standard IEEE 802.3 vector and PNG chunk CRC', () => {
  const vec = new TextEncoder().encode('123456789');
  assert.equal(crc32(vec), 0xcbf43926);

  const iend = buildPngChunk('IEND', new Uint8Array(0));
  assert.equal(iend.length, 12);
  // IEND CRC32 is always 0xAE426082
  const crc =
    ((iend[8] << 24) | (iend[9] << 16) | (iend[10] << 8) | iend[11]) >>> 0;
  assert.equal(crc, 0xae426082);
  assert.equal(crc32Chunk('IEND', new Uint8Array(0)), 0xae426082);
});

test('PNG engine strips all AI chunks and injects valid Adobe Photoshop profile', () => {
  const aiPng = createSyntheticAiPng(128, 128);
  const parsedBefore = parsePngChunks(aiPng);
  assert.ok(parsedBefore.chunks.some((c) => c.type === 'tEXt'));
  assert.ok(parsedBefore.chunks.some((c) => c.type === 'eXIf'));
  assert.ok(parsedBefore.chunks.some((c) => c.type === 'caBX'));

  const res = rebuildPngWithProfile(aiPng, {
    profile: 'photoshop',
    dpi: 300,
    affinityIncludeSoftwareTag: true,
    affinitySoftwareLabel: 'Affinity Designer 2.5',
  });

  const parsedAfter = parsePngChunks(res.outputBytes);
  assert.equal(parsedAfter.width, 128);
  assert.equal(parsedAfter.height, 128);
  assert.equal(parsedAfter.dpi, 300);

  // Verify no AI chunks remain and CRC32 is valid on every chunk
  for (const ch of parsedAfter.chunks) {
    assert.notEqual(ch.type, 'eXIf');
    assert.notEqual(ch.type, 'caBX');
    assert.notEqual(ch.type, 'tEXt');
    assert.equal(ch.crc, crc32Chunk(ch.type, ch.data));
  }

  const itxt = parsedAfter.chunks.find((c) => c.type === 'iTXt');
  assert.ok(itxt);
  const decoded = parseTextChunk(itxt);
  assert.equal(decoded.key, 'XML:com.adobe.xmp');
  assert.ok(decoded.value.includes('Adobe Photoshop 2024'));
  assert.ok(decoded.value.includes('adobe:docid:photoshop:'));
  assert.ok(decoded.value.includes('<stEvt:action>created</stEvt:action>'));
  assert.ok(decoded.value.includes('<stEvt:action>saved</stEvt:action>'));
  assert.ok(!decoded.value.includes('derived'));
  assert.ok(!decoded.value.includes('converted'));
  assert.ok(!decoded.value.includes('trainedAlgorithmicMedia'));

  assert.ok(parsedAfter.chunks.some((c) => c.type === 'iCCP'));
  assert.ok(res.removedMetadata.length >= 5);
});

test('Procreate profile sets pHYs 72/300 DPI and writes zero Software or XMP', () => {
  const aiPng = createSyntheticAiPng(64, 64);
  const res72 = rebuildPngWithProfile(aiPng, {
    profile: 'procreate',
    dpi: 72,
    affinityIncludeSoftwareTag: false,
    affinitySoftwareLabel: '',
  });

  const parsed = parsePngChunks(res72.outputBytes);
  assert.equal(parsed.dpi, 72);
  assert.equal(parsed.chunks.some((c) => c.type === 'iTXt'), false);
  assert.equal(parsed.chunks.some((c) => c.type === 'tEXt'), false);
  assert.equal(parsed.chunks.some((c) => c.type === 'zTXt'), false);

  const asciiDump = new TextDecoder('latin1').decode(res72.outputBytes);
  assert.equal(asciiDump.toLowerCase().includes('software'), false);
  assert.equal(asciiDump.toLowerCase().includes('xmp'), false);
});

test('Affinity Designer profile respects optional Software tag toggle', () => {
  const aiPng = createSyntheticAiPng(64, 64);
  const withoutSw = rebuildPngWithProfile(aiPng, {
    profile: 'affinity',
    dpi: 300,
    affinityIncludeSoftwareTag: false,
    affinitySoftwareLabel: 'Affinity Designer 2.5',
  });
  const parsedNoSw = parsePngChunks(withoutSw.outputBytes);
  const xmpNoSw = parseTextChunk(parsedNoSw.chunks.find((c) => c.type === 'iTXt')!);
  assert.equal(xmpNoSw.value.includes('Affinity Designer'), false);

  const withSw = rebuildPngWithProfile(aiPng, {
    profile: 'affinity',
    dpi: 300,
    affinityIncludeSoftwareTag: true,
    affinitySoftwareLabel: 'Affinity Designer 2.5',
  });
  const parsedSw = parsePngChunks(withSw.outputBytes);
  const xmpSw = parseTextChunk(parsedSw.chunks.find((c) => c.type === 'iTXt')!);
  assert.ok(xmpSw.value.includes('Affinity Designer 2.5'));
});

test('6200x6800 high-resolution PNG IHDR and 300 DPI pHYs metadata preserve exact dimensions', () => {
  // Build minimal valid 6200x6800 PNG header + 1xIDAT stub for chunk-level lossless test
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, 6200, false);
  dv.setUint32(4, 6800, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const ihdrChunk = buildPngChunk('IHDR', ihdr);
  const idatChunk = buildPngChunk('IDAT', new Uint8Array([0x78, 0x9c, 0x63, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01]));
  const iendChunk = buildPngChunk('IEND', new Uint8Array(0));
  const raw6200 = new Uint8Array(8 + ihdrChunk.length + idatChunk.length + iendChunk.length);
  raw6200.set(PNG_SIGNATURE, 0);
  raw6200.set(ihdrChunk, 8);
  raw6200.set(idatChunk, 8 + ihdrChunk.length);
  raw6200.set(iendChunk, 8 + ihdrChunk.length + idatChunk.length);

  const rebuilt = rebuildPngWithProfile(raw6200, {
    profile: 'photoshop',
    dpi: 300,
    affinityIncludeSoftwareTag: false,
    affinitySoftwareLabel: '',
  });
  const parsed = parsePngChunks(rebuilt.outputBytes);
  assert.equal(parsed.width, 6200);
  assert.equal(parsed.height, 6800);
  assert.equal(parsed.dpi, 300);
});

test('SVG engine supports Adobe Illustrator and Inkscape profiles and strips AI markers', () => {
  const aiSvg = createSyntheticAiSvg();

  const illRes = processSvgDocument(aiSvg, 'emblem.svg', {
    ...DEFAULT_HUMANIZE_OPTIONS,
    profile: 'illustrator',
    includeIllustratorXmp: true,
    enableVisualHumanization: true,
  });
  const illText = new TextDecoder().decode(illRes.outputBytes);
  assert.ok(
    illText.includes(
      '<!-- Generator: Adobe Illustrator 27.0.0, SVG Export Plug-In . SVG Version: 6.00 Build 0) -->'
    )
  );
  assert.ok(illText.includes('id="Layer_1"'));
  assert.ok(illText.includes('xml:space="preserve"'));
  assert.ok(illText.includes('version="1.1"'));
  assert.ok(illText.includes('Adobe Illustrator 27.0.0'));
  assert.equal(illText.toLowerCase().includes('midjourney'), false);
  assert.equal(illText.toLowerCase().includes('trainedalgorithmicmedia'), false);
  assert.equal(illText.toLowerCase().includes('data-prompt'), false);

  const inkRes = processSvgDocument(aiSvg, 'my-logo.svg', {
    ...DEFAULT_HUMANIZE_OPTIONS,
    profile: 'inkscape',
    inkscapeDocName: 'my-logo.svg',
    enableVisualHumanization: false,
  });
  const inkText = new TextDecoder().decode(inkRes.outputBytes);
  assert.ok(inkText.includes('xmlns:sodipodi='));
  assert.ok(inkText.includes('xmlns:inkscape='));
  assert.ok(inkText.includes('sodipodi:docname="my-logo.svg"'));
  assert.ok(inkText.includes('inkscape:version="1.3.2"'));
  assert.ok(inkText.includes('<dc:format>image/svg+xml</dc:format>'));
});

test('Visual humanization preserves Alpha channel, maintains SSIM > 0.98, and enforces guardrails', () => {
  const w = 256;
  const h = 256;
  const srcRgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const dx = (x - w / 2) / (w * 0.42);
      const dy = (y - h / 2) / (h * 0.42);
      const dist = Math.hypot(dx, dy);
      if (dist <= 1.0) {
        const edge = Math.min(1, Math.max(0, (1.0 - dist) / 0.08));
        srcRgba[i] = Math.round(60 + 140 * (x / w));
        srcRgba[i + 1] = Math.round(80 + 120 * (y / h));
        srcRgba[i + 2] = Math.round(180 - 60 * dist);
        srcRgba[i + 3] = Math.round(255 * edge);
      } else {
        srcRgba[i] = 0;
        srcRgba[i + 1] = 0;
        srcRgba[i + 2] = 0;
        srcRgba[i + 3] = 0;
      }
    }
  }

  // Test standard gentle preset -> SSIM > 0.98
  const gentle = humanizeRgbaPixels(srcRgba, w, h, {
    ...DEFAULT_HUMANIZE_OPTIONS,
    cropPercent: 0.5,
    rotationDeg: 0.25,
    grainStrength: 1.2,
    saturationShift: 2,
    contrastShift: 1.5,
    hueShiftDeg: 1,
    microWarpPx: 1,
    vignetteStrength: 1.5,
    paperTextureStrength: 0,
  });

  const ssim = computeSsim(srcRgba, w, h, gentle.rgba, gentle.width, gentle.height);
  assert.ok(ssim > 0.98, `Expected SSIM > 0.98, got ${ssim}`);

  // Corner pixels should stay transparent (Alpha === 0)
  assert.equal(gentle.rgba[3], 0);

  // Test excessive parameters trigger guardrails
  const clamped = humanizeRgbaPixels(srcRgba, w, h, {
    ...DEFAULT_HUMANIZE_OPTIONS,
    cropPercent: 12,
    rotationDeg: 15,
    grainStrength: 40,
    hueShiftDeg: 25,
    microWarpPx: 10,
  });
  assert.ok(clamped.guardrailsTriggered.length >= 4);
});

test('Guardrails reject invalid files and mismatched profile types', async () => {
  const garbage = new TextEncoder().encode('not a png or svg file');
  assert.throws(() => detectFileKind(garbage, 'fake.txt'));

  const aiPng = createSyntheticAiPng(32, 32);
  await assert.rejects(
    () =>
      processMediaFile(aiPng, 'test.png', {
        ...DEFAULT_HUMANIZE_OPTIONS,
        profile: 'illustrator',
        enableVisualHumanization: false,
      }),
    /PNG/
  );
});

test('End-to-end PNG processing with custom RGBA codec re-encodes pixels and outputs valid audit', async () => {
  const w = 64;
  const h = 64;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 90;
    rgba[i + 1] = 140;
    rgba[i + 2] = 210;
    rgba[i + 3] = 255;
  }
  const srcPng = encodeRgbaToPngBytes(rgba, w, h);

  const result = await processMediaFile(
    srcPng,
    'artwork.png',
    {
      ...DEFAULT_HUMANIZE_OPTIONS,
      profile: 'photoshop',
      dpi: 300,
      enableVisualHumanization: true,
    },
    {
      decodePngToRgba: async () => ({ rgba, width: w, height: h }),
      encodeRgbaToPng: async (buf, pw, ph) => encodeRgbaToPngBytes(buf, pw, ph),
    }
  );

  assert.equal(result.mimeType, 'image/png');
  assert.equal(result.audit.dpiAfter, 300);
  assert.ok(result.audit.ssimScore !== null && result.audit.ssimScore > 0.98);
  assert.notEqual(result.audit.sha256Before, result.audit.sha256After);
});
