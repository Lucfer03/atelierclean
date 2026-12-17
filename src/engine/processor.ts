import { analyzeRgbaImage, analyzeSvgText } from './analyzer';
import { classifyDesign } from './classifier';
import { sha256Hex } from './crc32';
import {
  encodeRgbaToPngBytes,
  IDAT_CHUNK_MAX_SIZE,
  isPngBytes,
  parsePngChunks,
  rebuildPngWithProfile,
} from './pngEngine';
import { buildAutoPilotPlan } from './presetEngine';
import { isSvgText, extractSvgDimensions, processSvgDocument } from './svgEngine';
import {
  AutoPilotAuditDetails,
  AutoPilotPlan,
  FileKind,
  HumanizeOptions,
  ProcessResult,
  TargetProfile,
} from './types';
import { computeSsim, humanizeRgbaPixels } from './visualHumanizer';

export const DEFAULT_HUMANIZE_OPTIONS: HumanizeOptions = {
  profile: 'photoshop',
  dpi: 300,
  enableVisualHumanization: true,
  cropPercent: 0.4,
  rotationDeg: 0.2,
  grainStrength: 0.6,
  grainBlendMode: 'overlay',
  saturationShift: 1,
  contrastShift: 1,
  hueShiftDeg: 0.5,
  microWarpPx: 0.6,
  vignetteStrength: 0.5,
  paperTextureStrength: 0,
  preserveExactDimensions: true,
  convertWhiteOpaqueToRgb: false,
  zlibLevel: 6,
  includeIllustratorXmp: true,
  affinityIncludeSoftwareTag: true,
  affinitySoftwareLabel: 'Affinity Designer 2.5',
  inkscapeDocName: '',
  seed: 74219,
};

export interface DecodedRaster {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

export type RasterCodec = {
  decodePngToRgba: (pngBytes: Uint8Array) => Promise<DecodedRaster>;
  encodeRgbaToPng: (
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    opts?: { colorType?: 2 | 6; zlibLevel?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 }
  ) => Promise<Uint8Array>;
};

export async function browserDecodePngToRgba(pngBytes: Uint8Array): Promise<DecodedRaster> {
  const copy = new Uint8Array(pngBytes.byteLength);
  copy.set(pngBytes);
  const blob = new Blob([copy.buffer], { type: 'image/png' });
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('تعذر تهيئة سياق الرسم 2D Canvas.');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { rgba: imgData.data, width: canvas.width, height: canvas.height };
}

export async function defaultEncodePng(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  opts?: { colorType?: 2 | 6; zlibLevel?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 }
): Promise<Uint8Array> {
  return encodeRgbaToPngBytes(rgba, width, height, {
    colorType: opts?.colorType ?? 6,
    zlibLevel: opts?.zlibLevel ?? 6,
    maxIdatChunkSize: IDAT_CHUNK_MAX_SIZE,
  });
}

export function detectFileKind(bytes: Uint8Array, fileName?: string): FileKind {
  if (isPngBytes(bytes)) return 'png';
  const textSample = new TextDecoder('utf-8', { fatal: false }).decode(
    bytes.slice(0, Math.min(bytes.length, 65536))
  );
  if (textSample.includes('<svg')) {
    const fullText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    if (isSvgText(fullText)) return 'svg';
  }
  throw new Error(
    `تم رفض الملف "${fileName ?? 'unknown'}": يجب أن يكون ملف PNG أو SVG صالحاً.`
  );
}

export function getDefaultProfileForKind(kind: FileKind): TargetProfile {
  return kind === 'svg' ? 'illustrator' : 'photoshop';
}

export function buildOutputFileName(originalName: string, profile: TargetProfile, kind: FileKind): string {
  const base = originalName.replace(/\.[^.]+$/, '') || 'design';
  return `${base}_${profile}_clean.${kind}`;
}

/**
 * Analyzes an input PNG or SVG and generates a complete AutoPilotPlan
 * (metrics, category classification, safe per-image jittered preset, target profile, and guardrails).
 */
export async function analyzeMediaAndBuildPlan(
  rawBytes: Uint8Array,
  fileName: string,
  seed?: number,
  codec?: RasterCodec
): Promise<AutoPilotPlan> {
  const kind = detectFileKind(rawBytes, fileName);

  if (kind === 'svg') {
    const svgText = new TextDecoder('utf-8', { fatal: false }).decode(rawBytes);
    const dims = extractSvgDimensions(svgText);
    const analysis = analyzeSvgText(svgText, dims.width, dims.height);
    const classification = classifyDesign(analysis, 'svg');
    return buildAutoPilotPlan(analysis, classification, 'svg', seed);
  }

  const decodeFn = codec?.decodePngToRgba ?? browserDecodePngToRgba;
  const decoded = await decodeFn(rawBytes);
  const analysis = analyzeRgbaImage(decoded.rgba, decoded.width, decoded.height);
  const classification = classifyDesign(analysis, 'png');
  return buildAutoPilotPlan(analysis, classification, 'png', seed);
}

function dampenedOptions(opts: HumanizeOptions, factor: number): HumanizeOptions {
  const round2 = (v: number) => Math.round(v * factor * 100) / 100;
  return {
    ...opts,
    cropPercent: round2(opts.cropPercent),
    rotationDeg: round2(opts.rotationDeg),
    grainStrength: round2(opts.grainStrength),
    microWarpPx: round2(opts.microWarpPx),
    saturationShift: round2(opts.saturationShift),
    contrastShift: round2(opts.contrastShift),
    hueShiftDeg: round2(opts.hueShiftDeg),
    vignetteStrength: round2(opts.vignetteStrength),
    paperTextureStrength: round2(opts.paperTextureStrength),
  };
}

export interface ProcessMediaExtra {
  autoPilotPlan?: AutoPilotPlan;
  autoPilotEnabled?: boolean;
}

export async function processMediaFile(
  rawBytes: Uint8Array,
  fileName: string,
  options: HumanizeOptions,
  codec?: RasterCodec,
  extra?: ProcessMediaExtra
): Promise<ProcessResult> {
  const kind = detectFileKind(rawBytes, fileName);
  const shaBefore = await sha256Hex(rawBytes);

  if (kind === 'svg') {
    const svgOut = processSvgDocument(rawBytes, fileName, options);
    const shaAfter = await sha256Hex(svgOut.outputBytes);
    const outName = buildOutputFileName(fileName, options.profile, 'svg');

    const autoPilotAudit: AutoPilotAuditDetails | undefined = extra?.autoPilotPlan
      ? {
          enabled: extra.autoPilotEnabled ?? true,
          seed: extra.autoPilotPlan.seed,
          analysis: extra.autoPilotPlan.analysis,
          classification: extra.autoPilotPlan.classification,
          presetReason: extra.autoPilotPlan.presetReason,
          appliedParameters: {
            cropPercent: options.cropPercent,
            rotationDeg: options.rotationDeg,
            grainStrength: options.grainStrength,
            grainBlendMode: options.grainBlendMode,
            saturationShift: options.saturationShift,
            contrastShift: options.contrastShift,
            hueShiftDeg: options.hueShiftDeg,
            microWarpPx: options.microWarpPx,
            vignetteStrength: options.vignetteStrength,
            paperTextureStrength: options.paperTextureStrength,
          },
          thresholds: extra.autoPilotPlan.thresholds,
          retryCount: 0,
          colorTypeOutput: 'SVG',
          idatChunkMaxSize: IDAT_CHUNK_MAX_SIZE,
        }
      : undefined;

    return {
      outputBytes: svgOut.outputBytes,
      mimeType: 'image/svg+xml',
      audit: {
        fileKind: 'svg',
        profile: options.profile,
        fileName,
        outputFileName: outName,
        dimensionsBefore: svgOut.dimensionsBefore,
        dimensionsAfter: svgOut.dimensionsAfter,
        dpiBefore: null,
        dpiAfter: options.dpi,
        fileSizeBefore: rawBytes.length,
        fileSizeAfter: svgOut.outputBytes.length,
        sha256Before: shaBefore,
        sha256After: shaAfter,
        ssimScore: null,
        alphaPreserved: true,
        aiIndicatorsDetected: svgOut.removedMetadata.filter(
          (m) => m.category === 'ai-suspicious'
        ).length,
        removedMetadata: svgOut.removedMetadata,
        injectedMetadata: svgOut.injectedMetadata,
        chunksBefore: svgOut.chunksBefore,
        chunksAfter: svgOut.chunksAfter,
        visualStepsApplied: svgOut.visualStepsApplied,
        guardrailsTriggered: svgOut.guardrailsTriggered,
        processedAtIso: new Date().toISOString(),
        autoPilot: autoPilotAudit,
      },
    };
  }

  // PNG Flow
  if (
    options.profile !== 'photoshop' &&
    options.profile !== 'affinity' &&
    options.profile !== 'procreate'
  ) {
    throw new Error(
      'ملف PNG يدعم فقط أوضاع Adobe Photoshop أو Affinity Designer أو Procreate.'
    );
  }

  const parsedOrig = parsePngChunks(rawBytes);
  const activeCodec: RasterCodec = codec ?? {
    decodePngToRgba: browserDecodePngToRgba,
    encodeRgbaToPng: defaultEncodePng,
  };

  // Obtain analysis if not precomputed
  let decodedCache: DecodedRaster | null = null;
  let plan = extra?.autoPilotPlan;
  if (!plan && extra?.autoPilotEnabled) {
    decodedCache = await activeCodec.decodePngToRgba(rawBytes);
    const analysis = analyzeRgbaImage(decodedCache.rgba, decodedCache.width, decodedCache.height);
    const classification = classifyDesign(analysis, 'png');
    plan = buildAutoPilotPlan(analysis, classification, 'png', options.seed);
  }

  let activeOpts: HumanizeOptions = { ...options };
  const guardrailNotes: string[] = [];

  // Enforce text protection guardrail
  if (plan?.thresholds.forbidRotation || plan?.analysis.hasTextLikely) {
    if (Math.abs(activeOpts.rotationDeg) > 0) {
      activeOpts.rotationDeg = 0;
      guardrailNotes.push('حماية النصوص: تم تصفير زاوية الدوران (0°) تلقائياً.');
    }
  }
  if (plan?.thresholds.forbidWarp || plan?.analysis.hasTextLikely) {
    if (activeOpts.microWarpPx > 0) {
      activeOpts.microWarpPx = 0;
      guardrailNotes.push('حماية النصوص: تم تعطيل Micro-Warp (0px) لتفادي تشويه الحروف.');
    }
  }

  let reencodedPngBytes: Uint8Array | undefined;
  let visualStepsApplied: string[] = [];
  let ssimScore: number | null = null;
  let alphaPreserved = true;
  let retryCount = 0;
  let outputColorType: 2 | 6 =
    activeOpts.convertWhiteOpaqueToRgb && !parsedOrig.hasAlpha ? 2 : 6;

  if (activeOpts.enableVisualHumanization) {
    const decoded = decodedCache ?? (await activeCodec.decodePngToRgba(rawBytes));
    const minSsim = plan?.thresholds.minSsim ?? 0.96;
    const maxBytes = plan?.thresholds.maxBytes ?? 6 * 1024 * 1024;

    const analysis =
      plan?.analysis ?? analyzeRgbaImage(decoded.rgba, decoded.width, decoded.height);
    if (
      (activeOpts.convertWhiteOpaqueToRgb || plan?.thresholds.preferRgbOpaque) &&
      !analysis.hasTrueTransparency
    ) {
      outputColorType = 2;
    } else {
      outputColorType = 6;
    }

    const dampeningSchedule = [1.0, 0.5, 0.2, 0.0];
    let zlibLevel = (activeOpts.zlibLevel ?? 6) as 6 | 9;

    for (let attempt = 0; attempt < dampeningSchedule.length; attempt++) {
      const factor = dampeningSchedule[attempt];
      const attemptOpts = factor === 1.0 ? activeOpts : dampenedOptions(activeOpts, factor);

      if (factor === 0.0) {
        // Safe metadata-only fallback while still re-encoding clean RGB/RGBA 65536 IDAT chunks
        reencodedPngBytes = await activeCodec.encodeRgbaToPng(
          decoded.rgba,
          decoded.width,
          decoded.height,
          { colorType: outputColorType, zlibLevel: 9 }
        );
        ssimScore = 1.0;
        visualStepsApplied = ['Auto-Dampening Safe Fallback (Lossless Re-encode without distortion)'];
        alphaPreserved = true;
        activeOpts = attemptOpts;
        break;
      }

      const humanized = humanizeRgbaPixels(
        decoded.rgba,
        decoded.width,
        decoded.height,
        attemptOpts
      );
      const currentSsim = computeSsim(
        decoded.rgba,
        decoded.width,
        decoded.height,
        humanized.rgba,
        humanized.width,
        humanized.height
      );

      let encoded = await activeCodec.encodeRgbaToPng(
        humanized.rgba,
        humanized.width,
        humanized.height,
        { colorType: outputColorType, zlibLevel }
      );

      // Check size guardrail: if exceeded, boost zlib=9 and switch opaque to RGB before retrying
      if (encoded.length > maxBytes && zlibLevel < 9) {
        zlibLevel = 9;
        if (!analysis.hasTrueTransparency) outputColorType = 2;
        encoded = await activeCodec.encodeRgbaToPng(
          humanized.rgba,
          humanized.width,
          humanized.height,
          { colorType: outputColorType, zlibLevel: 9 }
        );
      }

      const ssimOk = currentSsim >= minSsim;
      const sizeOk = encoded.length <= maxBytes;

      reencodedPngBytes = encoded;
      ssimScore = currentSsim;
      visualStepsApplied = [...humanized.stepsApplied];
      if (outputColorType === 2 && parsedOrig.colorType === 6) {
        visualStepsApplied.push('RGB ColorType 2 Optimization (تحويل الخلفية المصمتة لتقليل الحجم)');
      }
      guardrailNotes.push(...humanized.guardrailsTriggered);
      alphaPreserved = humanized.alphaPreserved;
      activeOpts = attemptOpts;

      if (ssimOk && sizeOk) {
        break;
      }

      retryCount++;
      if (!ssimOk) {
        guardrailNotes.push(
          `Auto-Dampening #${retryCount}: SSIM (${currentSsim.toFixed(4)}) أقل من الحد (${minSsim})، تم تقليص الشدة تلقائياً.`
        );
      } else if (!sizeOk) {
        guardrailNotes.push(
          `Auto-Dampening #${retryCount}: الحجم (${(encoded.length / 1024).toFixed(0)}KB) تجاوز الحد، تم تقليص الـ Grain ورفع ضغط zlib.`
        );
      }
    }
  }

  const rebuilt = rebuildPngWithProfile(rawBytes, {
    profile: activeOpts.profile,
    dpi: activeOpts.dpi,
    affinityIncludeSoftwareTag: activeOpts.affinityIncludeSoftwareTag,
    affinitySoftwareLabel: activeOpts.affinitySoftwareLabel,
    reencodedPngBytes,
    originalParsed: parsedOrig,
  });

  const shaAfter = await sha256Hex(rebuilt.outputBytes);
  const outName = buildOutputFileName(fileName, activeOpts.profile, 'png');
  const finalParsed = parsePngChunks(rebuilt.outputBytes);
  const trueTransparencyPreserved =
    finalParsed.hasAlpha || !(plan?.analysis.hasTrueTransparency ?? false);

  const autoPilotAudit: AutoPilotAuditDetails | undefined = plan
    ? {
        enabled: extra?.autoPilotEnabled ?? true,
        seed: plan.seed,
        analysis: plan.analysis,
        classification: plan.classification,
        presetReason: plan.presetReason,
        appliedParameters: {
          cropPercent: activeOpts.cropPercent,
          rotationDeg: activeOpts.rotationDeg,
          grainStrength: activeOpts.grainStrength,
          grainBlendMode: activeOpts.grainBlendMode,
          saturationShift: activeOpts.saturationShift,
          contrastShift: activeOpts.contrastShift,
          hueShiftDeg: activeOpts.hueShiftDeg,
          microWarpPx: activeOpts.microWarpPx,
          vignetteStrength: activeOpts.vignetteStrength,
          paperTextureStrength: activeOpts.paperTextureStrength,
        },
        thresholds: plan.thresholds,
        retryCount,
        colorTypeOutput: finalParsed.colorType === 2 ? 'RGB (ColorType 2)' : 'RGBA (ColorType 6)',
        idatChunkMaxSize: IDAT_CHUNK_MAX_SIZE,
      }
    : undefined;

  return {
    outputBytes: rebuilt.outputBytes,
    mimeType: 'image/png',
    audit: {
      fileKind: 'png',
      profile: activeOpts.profile,
      fileName,
      outputFileName: outName,
      dimensionsBefore: rebuilt.dimensionsBefore,
      dimensionsAfter: rebuilt.dimensionsAfter,
      dpiBefore: rebuilt.dpiBefore,
      dpiAfter: activeOpts.dpi,
      fileSizeBefore: rawBytes.length,
      fileSizeAfter: rebuilt.outputBytes.length,
      sha256Before: shaBefore,
      sha256After: shaAfter,
      ssimScore,
      alphaPreserved: alphaPreserved && trueTransparencyPreserved,
      aiIndicatorsDetected: rebuilt.removedMetadata.filter(
        (m) => m.category === 'ai-suspicious'
      ).length,
      removedMetadata: rebuilt.removedMetadata,
      injectedMetadata: rebuilt.injectedMetadata,
      chunksBefore: rebuilt.chunksBefore,
      chunksAfter: rebuilt.chunksAfter,
      visualStepsApplied,
      guardrailsTriggered: Array.from(new Set(guardrailNotes)),
      processedAtIso: new Date().toISOString(),
      autoPilot: autoPilotAudit,
    },
  };
}
