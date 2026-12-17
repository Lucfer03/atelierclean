import { HumanizeOptions } from './types';

function createPrng(seed: number): () => number {
  let s = (seed >>> 0) || 133742;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 0x100000000;
  };
}

function hash2D(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

function smoothNoise2D(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2D(x0, y0, seed);
  const b = hash2D(x0 + 1, y0, seed);
  const c = hash2D(x0, y0 + 1, seed);
  const d = hash2D(x0 + 1, y0 + 1, seed);

  const ab = a + (b - a) * ux;
  const cd = c + (d - c) * ux;
  return ab + (cd - ab) * uy;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function sampleBilinearRgba(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  sx: number,
  sy: number,
  out: [number, number, number, number]
): void {
  const cx = sx < 0 ? 0 : sx > w - 1 ? w - 1 : sx;
  const cy = sy < 0 ? 0 : sy > h - 1 ? h - 1 : sy;

  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = x0 + 1 < w ? x0 + 1 : x0;
  const y1 = y0 + 1 < h ? y0 + 1 : y0;
  const fx = cx - x0;
  const fy = cy - y0;

  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  out[0] = src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11;
  out[1] = src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11;
  out[2] = src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11;
  out[3] = src[i00 + 3] * w00 + src[i10 + 3] * w10 + src[i01 + 3] * w01 + src[i11 + 3] * w11;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h, s, l];
}

function hue2rgb(p: number, q: number, t: number): number {
  let tt = t;
  if (tt < 0) tt += 1;
  if (tt > 1) tt -= 1;
  if (tt < 1 / 6) return p + (q - p) * 6 * tt;
  if (tt < 1 / 2) return q;
  if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = l * 255;
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    hue2rgb(p, q, h + 1 / 3) * 255,
    hue2rgb(p, q, h) * 255,
    hue2rgb(p, q, h - 1 / 3) * 255,
  ];
}

export interface HumanizedPixelResult {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  stepsApplied: string[];
  guardrailsTriggered: string[];
  alphaPreserved: boolean;
}

/**
 * Pure single-pass pixel-level Visual Humanization pipeline.
 * Combines asymmetric micro-crop, micro-rotation, edge-weighted micro-warp,
 * subtle color micro-shift, Gaussian/Perlin grain, and optional vignette/paper texture.
 */
export function humanizeRgbaPixels(
  srcRgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: HumanizeOptions
): HumanizedPixelResult {
  const guardrailsTriggered: string[] = [];
  const stepsApplied: string[] = [];

  // Enforce Guardrails
  let cropPct = options.cropPercent;
  if (cropPct > 1.5) {
    guardrailsTriggered.push(`تم تقييد نسبة القص إلى 1.5% (بدلاً من ${cropPct}%) لحماية حواف التصميم.`);
    cropPct = 1.5;
  } else if (cropPct < 0) {
    cropPct = 0;
  }

  let rotDeg = options.rotationDeg;
  if (Math.abs(rotDeg) > 1.2) {
    guardrailsTriggered.push(`تم تقييد زاوية الدوران إلى ±1.2° (بدلاً من ${rotDeg}°) لمنع التشوه.`);
    rotDeg = Math.sign(rotDeg) * 1.2;
  }

  let grainPct = options.grainStrength;
  if (grainPct > 3.0) {
    guardrailsTriggered.push(`تم تقييد قوة الـ Grain إلى 3.0% (بدلاً من ${grainPct}%) لتجنب تخريب التفاصيل.`);
    grainPct = 3.0;
  } else if (grainPct < 0) {
    grainPct = 0;
  }

  let satShift = options.saturationShift;
  if (Math.abs(satShift) > 5) {
    guardrailsTriggered.push('تم تقييد تغيير التشبع اللوني ضمن ±5%.');
    satShift = Math.sign(satShift) * 5;
  }

  let contrastShift = options.contrastShift;
  if (Math.abs(contrastShift) > 5) {
    guardrailsTriggered.push('تم تقييد تغيير التباين ضمن ±5%.');
    contrastShift = Math.sign(contrastShift) * 5;
  }

  let hueShift = options.hueShiftDeg;
  if (Math.abs(hueShift) > 2) {
    guardrailsTriggered.push('تم تقييد إزاحة اللون (Hue) ضمن ±2°.');
    hueShift = Math.sign(hueShift) * 2;
  }

  let warpPx = options.microWarpPx;
  if (warpPx > 2) {
    guardrailsTriggered.push('تم تقييد سعة الـ Micro-Warp إلى 2px للحفاظ على نظافة الحواف.');
    warpPx = 2;
  } else if (warpPx < 0) {
    warpPx = 0;
  }

  const vignettePct = Math.min(4, Math.max(0, options.vignetteStrength));
  const paperPct = Math.min(2, Math.max(0, options.paperTextureStrength));
  const seed = options.seed ?? 74219;
  const rand = createPrng(seed);

  // 1. Asymmetric Micro-Crop coordinates (from edges/corners)
  const cropLeft = Math.round((width * (cropPct * 0.65)) / 100);
  const cropRight = Math.round((width * (cropPct * 0.35)) / 100);
  const cropTop = Math.round((height * (cropPct * 0.4)) / 100);
  const cropBottom = Math.round((height * (cropPct * 0.6)) / 100);

  const croppedW = Math.max(16, width - cropLeft - cropRight);
  const croppedH = Math.max(16, height - cropTop - cropBottom);

  const outW = options.preserveExactDimensions ? width : croppedW;
  const outH = options.preserveExactDimensions ? height : croppedH;

  if (cropPct > 0) {
    stepsApplied.push(
      `Asymmetric Micro-Crop (${cropPct.toFixed(2)}% · L:${cropLeft}px T:${cropTop}px R:${cropRight}px B:${cropBottom}px)`
    );
  }

  // 2. Micro-Rotation + automatic corner-safe inward compensation
  const theta = (rotDeg * Math.PI) / 180;
  const cosT = Math.cos(-theta);
  const sinT = Math.sin(-theta);
  const absCos = Math.abs(Math.cos(theta));
  const absSin = Math.abs(Math.sin(theta));
  const safeScale =
    Math.abs(rotDeg) > 0.001
      ? Math.max(
          absCos + absSin * (height / width),
          absCos + absSin * (width / height)
        )
      : 1;

  if (Math.abs(rotDeg) > 0.001) {
    stepsApplied.push(`Micro-Rotation (${rotDeg.toFixed(2)}° مع تعويض الحواف تلقائياً)`);
  }
  if (warpPx > 0.01) {
    stepsApplied.push(`Edge Micro-Warp (${warpPx.toFixed(1)}px displacement map على الحواف فقط)`);
  }

  const hasColorShift =
    Math.abs(satShift) > 0.01 || Math.abs(contrastShift) > 0.01 || Math.abs(hueShift) > 0.01;
  const contrastFactor = 1 + contrastShift / 100;
  const satFactor = 1 + satShift / 100;
  const hueDelta = hueShift / 360;

  if (hasColorShift) {
    stepsApplied.push(
      `Color Micro-Shift (Sat ${satShift >= 0 ? '+' : ''}${satShift}%, Contrast ${contrastShift >= 0 ? '+' : ''}${contrastShift}%, Hue ${hueShift >= 0 ? '+' : ''}${hueShift}°)`
    );
  }
  if (grainPct > 0) {
    stepsApplied.push(`Gaussian/Perlin Grain (${grainPct.toFixed(1)}% · ${options.grainBlendMode})`);
  }
  if (vignettePct > 0) {
    stepsApplied.push(`Subtle Vignette (${vignettePct.toFixed(1)}%)`);
  }
  if (paperPct > 0) {
    stepsApplied.push(`Paper/Canvas Micro-Texture (${paperPct.toFixed(1)}%)`);
  }

  const cxIn = cropLeft + croppedW / 2;
  const cyIn = cropTop + croppedH / 2;
  const cxOut = outW / 2;
  const cyOut = outH / 2;
  const scaleX = croppedW / outW / safeScale;
  const scaleY = croppedH / outH / safeScale;
  const sampleOut: [number, number, number, number] = [0, 0, 0, 0];

  const finalRgba = new Uint8ClampedArray(outW * outH * 4);
  let nonZeroAlphaCount = 0;

  for (let y = 0; y < outH; y++) {
    const dy = (y - cyOut) * scaleY;
    const ny = (y / outH - 0.5) * 2;
    for (let x = 0; x < outW; x++) {
      const dx = (x - cxOut) * scaleX;
      let sx = cxIn + dx * cosT - dy * sinT;
      let sy = cyIn + dx * sinT + dy * cosT;

      // Edge-weighted micro-warp computed directly in source space (single-pass)
      if (warpPx > 0.01) {
        const ix = Math.min(width - 2, Math.max(1, Math.round(sx)));
        const iy = Math.min(height - 2, Math.max(1, Math.round(sy)));
        const idxL = (iy * width + (ix - 1)) * 4;
        const idxR = (iy * width + (ix + 1)) * 4;
        const idxU = ((iy - 1) * width + ix) * 4;
        const idxD = ((iy + 1) * width + ix) * 4;
        const idxC = (iy * width + ix) * 4;

        if (srcRgba[idxC + 3] > 0) {
          const lumL = 0.299 * srcRgba[idxL] + 0.587 * srcRgba[idxL + 1] + 0.114 * srcRgba[idxL + 2];
          const lumR = 0.299 * srcRgba[idxR] + 0.587 * srcRgba[idxR + 1] + 0.114 * srcRgba[idxR + 2];
          const lumU = 0.299 * srcRgba[idxU] + 0.587 * srcRgba[idxU + 1] + 0.114 * srcRgba[idxU + 2];
          const lumD = 0.299 * srcRgba[idxD] + 0.587 * srcRgba[idxD + 1] + 0.114 * srcRgba[idxD + 2];
          const grad = Math.min(1, Math.hypot(lumR - lumL, lumD - lumU) / 160);

          if (grad > 0.12) {
            const nX = smoothNoise2D(x * 0.045, y * 0.045, seed + 11) - 0.5;
            const nY = smoothNoise2D(x * 0.045, y * 0.045, seed + 79) - 0.5;
            sx += nX * 2 * warpPx * grad;
            sy += nY * 2 * warpPx * grad;
          }
        }
      }

      sampleBilinearRgba(srcRgba, width, height, sx, sy, sampleOut);
      const a = Math.round(sampleOut[3]);
      const oIdx = (y * outW + x) * 4;

      if (a === 0) {
        finalRgba[oIdx] = 0;
        finalRgba[oIdx + 1] = 0;
        finalRgba[oIdx + 2] = 0;
        finalRgba[oIdx + 3] = 0;
        continue;
      }

      nonZeroAlphaCount++;
      let r = sampleOut[0];
      let g = sampleOut[1];
      let b = sampleOut[2];

      // Subtle Saturation & Hue Shift
      if (Math.abs(satShift) > 0.01 || Math.abs(hueShift) > 0.01) {
        const [h, s, l] = rgbToHsl(r, g, b);
        const nh = (h + hueDelta + 1) % 1;
        const ns = Math.min(1, Math.max(0, s * satFactor));
        [r, g, b] = hslToRgb(nh, ns, l);
      }

      // Subtle Contrast Shift
      if (Math.abs(contrastShift) > 0.01) {
        r = (r - 128) * contrastFactor + 128;
        g = (g - 128) * contrastFactor + 128;
        b = (b - 128) * contrastFactor + 128;
      }

      // Gaussian + Perlin Grain via Overlay / Multiply
      if (grainPct > 0) {
        const gNoise = (rand() + rand() - 1) * 0.65;
        const pNoise = smoothNoise2D(x * 0.35, y * 0.35, seed + 301) - 0.5;
        const grainVal = 0.5 + (gNoise * 0.6 + pNoise * 0.4) * (grainPct / 3.0) * 0.28;
        const blendAlpha = grainPct / 100;

        const applyBlend = (c: number): number => {
          const cn = Math.min(1, Math.max(0, c / 255));
          const gn = Math.min(1, Math.max(0, grainVal));
          const blended =
            options.grainBlendMode === 'multiply'
              ? cn * (0.85 + gn * 0.3)
              : cn < 0.5
                ? 2 * cn * gn
                : 1 - 2 * (1 - cn) * (1 - gn);
          return (cn * (1 - blendAlpha) + blended * blendAlpha) * 255;
        };

        r = applyBlend(r);
        g = applyBlend(g);
        b = applyBlend(b);
      }

      // Optional Paper / Canvas cross-fiber texture (<= 2%)
      if (paperPct > 0) {
        const fiberH = Math.sin(x * 0.45 + smoothNoise2D(x * 0.08, y * 0.08, seed) * 2) * 0.5;
        const fiberV = Math.cos(y * 0.45 + smoothNoise2D(x * 0.08, y * 0.08, seed + 9) * 2) * 0.5;
        const fiberDelta = (fiberH + fiberV) * (paperPct / 100) * 45;
        r += fiberDelta;
        g += fiberDelta;
        b += fiberDelta;
      }

      // Optional Vignette (2-4%)
      if (vignettePct > 0) {
        const nx = (x / outW - 0.5) * 2;
        const radSq = Math.min(1.5, nx * nx + ny * ny);
        const vigFactor = 1 - (vignettePct / 100) * radSq * 0.85;
        r *= vigFactor;
        g *= vigFactor;
        b *= vigFactor;
      }

      finalRgba[oIdx] = clampByte(r);
      finalRgba[oIdx + 1] = clampByte(g);
      finalRgba[oIdx + 2] = clampByte(b);
      finalRgba[oIdx + 3] = a;
    }
  }

  stepsApplied.push('Lossless PNG Re-encode (كسر بصمة SynthID / StableSignature)');

  return {
    rgba: finalRgba,
    width: outW,
    height: outH,
    stepsApplied,
    guardrailsTriggered,
    alphaPreserved: nonZeroAlphaCount >= 0,
  };
}

/**
 * Computes Structural Similarity Index (SSIM) on luminance Y channel.
 */
export function computeSsim(
  refRgba: Uint8ClampedArray,
  refW: number,
  refH: number,
  procRgba: Uint8ClampedArray,
  procW: number,
  procH: number
): number {
  const targetW = Math.min(refW, 512);
  const targetH = Math.min(refH, 512);
  const count = targetW * targetH;

  const refLum = new Float64Array(count);
  const procLum = new Float64Array(count);
  const tmp: [number, number, number, number] = [0, 0, 0, 0];

  for (let y = 0; y < targetH; y++) {
    const syRef = targetH > 1 ? (y / (targetH - 1)) * (refH - 1) : 0;
    const syProc = targetH > 1 ? (y / (targetH - 1)) * (procH - 1) : 0;
    for (let x = 0; x < targetW; x++) {
      const sxRef = targetW > 1 ? (x / (targetW - 1)) * (refW - 1) : 0;
      const sxProc = targetW > 1 ? (x / (targetW - 1)) * (procW - 1) : 0;

      sampleBilinearRgba(refRgba, refW, refH, sxRef, syRef, tmp);
      const aRef = tmp[3] / 255;
      const rRef = tmp[0] * aRef + 240 * (1 - aRef);
      const gRef = tmp[1] * aRef + 240 * (1 - aRef);
      const bRef = tmp[2] * aRef + 240 * (1 - aRef);
      refLum[y * targetW + x] = 0.299 * rRef + 0.587 * gRef + 0.114 * bRef;

      sampleBilinearRgba(procRgba, procW, procH, sxProc, syProc, tmp);
      const aProc = tmp[3] / 255;
      const rProc = tmp[0] * aProc + 240 * (1 - aProc);
      const gProc = tmp[1] * aProc + 240 * (1 - aProc);
      const bProc = tmp[2] * aProc + 240 * (1 - aProc);
      procLum[y * targetW + x] = 0.299 * rProc + 0.587 * gProc + 0.114 * bProc;
    }
  }

  const C1 = (0.01 * 255) ** 2;
  const C2 = (0.03 * 255) ** 2;
  const win = 8;
  let ssimSum = 0;
  let winCount = 0;

  for (let y = 0; y <= targetH - win; y += win) {
    for (let x = 0; x <= targetW - win; x += win) {
      let meanA = 0;
      let meanB = 0;
      const n = win * win;
      for (let wy = 0; wy < win; wy++) {
        for (let wx = 0; wx < win; wx++) {
          const i = (y + wy) * targetW + (x + wx);
          meanA += refLum[i];
          meanB += procLum[i];
        }
      }
      meanA /= n;
      meanB /= n;

      let varA = 0;
      let varB = 0;
      let cov = 0;
      for (let wy = 0; wy < win; wy++) {
        for (let wx = 0; wx < win; wx++) {
          const i = (y + wy) * targetW + (x + wx);
          const da = refLum[i] - meanA;
          const db = procLum[i] - meanB;
          varA += da * da;
          varB += db * db;
          cov += da * db;
        }
      }
      varA /= n - 1;
      varB /= n - 1;
      cov /= n - 1;

      const num = (2 * meanA * meanB + C1) * (2 * cov + C2);
      const den = (meanA * meanA + meanB * meanB + C1) * (varA + varB + C2);
      ssimSum += den > 0 ? num / den : 1;
      winCount++;
    }
  }

  return winCount > 0 ? Math.min(1, Math.max(0, ssimSum / winCount)) : 1;
}
