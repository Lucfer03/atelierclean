import { AlphaMode, ImageAnalysisMetrics } from './types';

function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * Pure RGBA Image Analyzer.
 * Downsamples large images onto an analysis grid (up to 256px max side) so even 6200x6800
 * analyzes in a few milliseconds while accurately capturing flatness, color quantization,
 * Laplacian edge sharpness, text stroke density, noise floor, alpha mode, and gradients.
 */
export function analyzeRgbaImage(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): ImageAnalysisMetrics {
  // First pass: check alpha & white-background across a dense stride
  const stride = Math.max(1, Math.floor((width * height) / 65536));
  let hasTrueTransparency = false;
  let totalSampled = 0;
  let whiteCornerOrBorder = 0;
  let borderSamples = 0;

  for (let i = 0; i < width * height; i += stride) {
    const p = i * 4;
    const a = rgba[p + 3];
    if (a < 250) {
      hasTrueTransparency = true;
    }
    totalSampled++;
  }

  // Sample border pixels for solid white opaque detection
  for (let x = 0; x < width; x += Math.max(1, Math.floor(width / 64))) {
    for (const y of [0, height - 1]) {
      const p = (y * width + x) * 4;
      borderSamples++;
      if (rgba[p + 3] >= 250 && rgba[p] >= 248 && rgba[p + 1] >= 248 && rgba[p + 2] >= 248) {
        whiteCornerOrBorder++;
      }
    }
  }

  let alphaMode: AlphaMode = 'opaque';
  if (hasTrueTransparency) {
    alphaMode = 'transparent-subject';
  } else if (borderSamples > 0 && whiteCornerOrBorder / borderSamples >= 0.85) {
    alphaMode = 'white-solid-opaque';
  }

  // Downsample to analysis grid (max 256px) for spatial/frequency metrics
  const maxSide = 256;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const aw = Math.max(16, Math.round(width * scale));
  const ah = Math.max(16, Math.round(height * scale));

  const gridRgb = new Uint8Array(aw * ah * 3);
  const gridLum = new Float32Array(aw * ah);
  const quantizedSet = new Set<number>();

  for (let y = 0; y < ah; y++) {
    const sy = Math.min(height - 1, Math.round((y / (ah - 1 || 1)) * (height - 1)));
    for (let x = 0; x < aw; x++) {
      const sx = Math.min(width - 1, Math.round((x / (aw - 1 || 1)) * (width - 1)));
      const srcIdx = (sy * width + sx) * 4;
      const a = rgba[srcIdx + 3] / 255;
      // Composite over white for consistent structural analysis
      const r = Math.round(rgba[srcIdx] * a + 255 * (1 - a));
      const g = Math.round(rgba[srcIdx + 1] * a + 255 * (1 - a));
      const b = Math.round(rgba[srcIdx + 2] * a + 255 * (1 - a));

      const gIdx = y * aw + x;
      gridRgb[gIdx * 3] = r;
      gridRgb[gIdx * 3 + 1] = g;
      gridRgb[gIdx * 3 + 2] = b;
      gridLum[gIdx] = luminance(r, g, b);

      // 5-bit per channel color quantization (32^3 = 32768 buckets)
      const q = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      quantizedSet.add(q);
    }
  }

  // Spatial neighborhood metrics: Flatness, Gradient/Texture, Sharp Edges, Laplacian Variance, Noise
  let flatPixels = 0;
  let gradientPixels = 0;
  let sharpEdgePixels = 0;
  let totalInner = 0;

  let lapSum = 0;
  let lapSqSum = 0;
  const flatDiffs: number[] = [];

  for (let y = 1; y < ah - 1; y++) {
    for (let x = 1; x < aw - 1; x++) {
      const idx = y * aw + x;
      const c = idx * 3;
      const r = gridRgb[c];
      const g = gridRgb[c + 1];
      const b = gridRgb[c + 2];

      const rR = gridRgb[(idx + 1) * 3];
      const gR = gridRgb[(idx + 1) * 3 + 1];
      const bR = gridRgb[(idx + 1) * 3 + 2];

      const rD = gridRgb[(idx + aw) * 3];
      const gD = gridRgb[(idx + aw) * 3 + 1];
      const bD = gridRgb[(idx + aw) * 3 + 2];

      const diffR = Math.max(Math.abs(r - rR), Math.abs(g - gR), Math.abs(b - bR));
      const diffD = Math.max(Math.abs(r - rD), Math.abs(g - gD), Math.abs(b - bD));
      const maxDiff = Math.max(diffR, diffD);

      if (maxDiff <= 3) {
        flatPixels++;
        flatDiffs.push(maxDiff);
      } else if (maxDiff >= 42) {
        sharpEdgePixels++;
      } else {
        gradientPixels++;
      }

      const lap =
        gridLum[idx - 1] +
        gridLum[idx + 1] +
        gridLum[idx - aw] +
        gridLum[idx + aw] -
        4 * gridLum[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      totalInner++;
    }
  }

  const flatnessRatio = totalInner > 0 ? flatPixels / totalInner : 1;
  const sharpEdgeRatio = totalInner > 0 ? sharpEdgePixels / totalInner : 0;
  const gradientTextureScore = totalInner > 0 ? gradientPixels / totalInner : 0;

  const lapMean = totalInner > 0 ? lapSum / totalInner : 0;
  const edgeSharpness =
    totalInner > 0 ? Math.max(0, lapSqSum / totalInner - lapMean * lapMean) : 0;

  // Noise estimate from smooth regions / median-like residual
  let noiseEstimate = 0;
  if (flatDiffs.length > 0) {
    let sumF = 0;
    for (let i = 0; i < flatDiffs.length; i++) sumF += flatDiffs[i];
    noiseEstimate = sumF / flatDiffs.length;
  }

  // Lightweight Text / Typography block detector (8x8 blocks with bimodal high contrast + frequent horizontal/vertical transitions)
  const blockSize = 8;
  let textLikeBlocks = 0;
  let totalBlocks = 0;

  for (let by = 0; by <= ah - blockSize; by += blockSize) {
    for (let bx = 0; bx <= aw - blockSize; bx += blockSize) {
      let minL = 255;
      let maxL = 0;
      let transitions = 0;
      let prevHigh = false;

      for (let y = 0; y < blockSize; y++) {
        for (let x = 0; x < blockSize; x++) {
          const l = gridLum[(by + y) * aw + (bx + x)];
          if (l < minL) minL = l;
          if (l > maxL) maxL = l;
        }
      }

      const contrast = maxL - minL;
      const mid = (maxL + minL) * 0.5;
      if (contrast >= 65) {
        let nearExtrema = 0;
        for (let y = 0; y < blockSize; y++) {
          for (let x = 0; x < blockSize; x++) {
            const l = gridLum[(by + y) * aw + (bx + x)];
            const isHigh = l >= mid;
            if (x > 0 && isHigh !== prevHigh) transitions++;
            prevHigh = isHigh;
            if (Math.abs(l - minL) < contrast * 0.25 || Math.abs(l - maxL) < contrast * 0.25) {
              nearExtrema++;
            }
          }
        }
        const bimodalRatio = nearExtrema / (blockSize * blockSize);
        // Text blocks have high contrast, crisp bimodal glyph strokes, and repeated transitions
        if (bimodalRatio >= 0.55 && transitions >= 6 && transitions <= 32) {
          textLikeBlocks++;
        }
      }
      totalBlocks++;
    }
  }

  const textAreaRatio = totalBlocks > 0 ? textLikeBlocks / totalBlocks : 0;
  const hasTextLikely = textAreaRatio >= 0.06 && flatnessRatio >= 0.42;

  return {
    width,
    height,
    aspectRatio: Number((width / Math.max(1, height)).toFixed(3)),
    uniqueColorsQuantized: quantizedSet.size,
    flatnessRatio: Number(flatnessRatio.toFixed(4)),
    edgeSharpness: Number(edgeSharpness.toFixed(2)),
    sharpEdgeRatio: Number(sharpEdgeRatio.toFixed(4)),
    hasTextLikely,
    textAreaRatio: Number(textAreaRatio.toFixed(4)),
    noiseEstimate: Number(noiseEstimate.toFixed(3)),
    alphaMode,
    hasTrueTransparency,
    gradientTextureScore: Number(gradientTextureScore.toFixed(4)),
  };
}

/**
 * Analyzes SVG DOM text directly without needing rasterization.
 */
export function analyzeSvgText(svgText: string, width: number, height: number): ImageAnalysisMetrics {
  const hasTextElement = /<text\b|<tspan\b/i.test(svgText);
  const pathCount = (svgText.match(/<(?:path|rect|circle|polygon|polyline|ellipse)\b/gi) ?? []).length;
  const gradientCount = (svgText.match(/<(?:linearGradient|radialGradient|filter)\b/gi) ?? []).length;
  const colorMatches = new Set(
    (svgText.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).map((c) => c.toLowerCase())
  );

  const textAreaRatio = hasTextElement ? 0.35 : pathCount > 0 ? 0.02 : 0.1;

  return {
    width,
    height,
    aspectRatio: Number((width / Math.max(1, height)).toFixed(3)),
    uniqueColorsQuantized: Math.max(2, colorMatches.size),
    flatnessRatio: gradientCount > 2 ? 0.68 : 0.92,
    edgeSharpness: 3200,
    sharpEdgeRatio: 0.18,
    hasTextLikely: hasTextElement,
    textAreaRatio: Number(textAreaRatio.toFixed(4)),
    noiseEstimate: 0,
    alphaMode: 'transparent-subject',
    hasTrueTransparency: true,
    gradientTextureScore: gradientCount > 0 ? Math.min(0.45, gradientCount * 0.08) : 0.02,
  };
}
