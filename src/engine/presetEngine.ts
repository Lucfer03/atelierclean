import {
  AutoPilotPlan,
  ClassificationResult,
  FileKind,
  GuardrailThresholds,
  HumanizeOptions,
  ImageAnalysisMetrics,
  TargetProfile,
} from './types';

function createSeededRng(seed: number): () => number {
  let s = (seed >>> 0) || 48271;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 0x100000000;
  };
}

function jitterRange(rng: () => number, min: number, max: number, decimals = 2): number {
  const val = min + rng() * (max - min);
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function jitterSigned(rng: () => number, minAbs: number, maxAbs: number, decimals = 2): number {
  const sign = rng() >= 0.5 ? 1 : -1;
  return sign * jitterRange(rng, minAbs, maxAbs, decimals);
}

export function generateRandomSeed(): number {
  if (globalThis.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    return (arr[0] % 899999) + 100000;
  }
  return Math.floor(100000 + Math.random() * 899999);
}

/**
 * Generates an Adaptive Preset + safe per-image jitter + strict Guardrails + automatic Target Profile.
 */
export function buildAutoPilotPlan(
  analysis: ImageAnalysisMetrics,
  classification: ClassificationResult,
  fileKind: FileKind,
  seedInput?: number
): AutoPilotPlan {
  const seed = seedInput ?? generateRandomSeed();
  const rng = createSeededRng(seed);
  const cat = classification.category;

  let recommendedProfile: TargetProfile = 'photoshop';
  let presetReason = '';
  let thresholds: GuardrailThresholds;

  const baseOptions: HumanizeOptions = {
    profile: 'photoshop',
    dpi: 300,
    enableVisualHumanization: true,
    cropPercent: 0,
    rotationDeg: 0,
    grainStrength: 0,
    grainBlendMode: 'overlay',
    saturationShift: 0,
    contrastShift: 0,
    hueShiftDeg: 0,
    microWarpPx: 0,
    vignetteStrength: 0,
    paperTextureStrength: 0,
    preserveExactDimensions: true,
    convertWhiteOpaqueToRgb: false,
    zlibLevel: 6,
    includeIllustratorXmp: true,
    affinityIncludeSoftwareTag: true,
    affinitySoftwareLabel: 'Affinity Designer 2.5',
    inkscapeDocName: '',
    seed,
  };

  if (cat === 'flat_vector') {
    recommendedProfile = fileKind === 'svg' ? 'illustrator' : 'affinity';
    const preferRgb = analysis.alphaMode !== 'transparent-subject';
    baseOptions.profile = recommendedProfile;
    baseOptions.cropPercent = jitterRange(rng, 0.0, 0.3, 2);
    baseOptions.rotationDeg = jitterSigned(rng, 0.0, 0.15, 2);
    baseOptions.grainStrength = jitterRange(rng, 0.0, 0.25, 2);
    baseOptions.grainBlendMode = 'overlay';
    baseOptions.microWarpPx = jitterRange(rng, 0.0, 0.3, 2);
    baseOptions.saturationShift = jitterSigned(rng, 0.0, 0.5, 2);
    baseOptions.contrastShift = jitterSigned(rng, 0.0, 0.5, 2);
    baseOptions.hueShiftDeg = 0;
    baseOptions.vignetteStrength = 0;
    baseOptions.paperTextureStrength = 0;
    baseOptions.convertWhiteOpaqueToRgb = preferRgb;
    thresholds = {
      minSsim: 0.985,
      maxBytes: 2 * 1024 * 1024,
      forbidRotation: false,
      forbidWarp: false,
      preferRgbOpaque: preferRgb,
    };
    presetReason =
      fileKind === 'svg'
        ? 'فيكتور مسطح (SVG): تم اختيار Adobe Illustrator مع تعديل طفيف جداً للمحافظة على نقاء المسارات.'
        : 'فيكتور مسطح (PNG): تم اختيار Affinity Designer بتعديل مجهري وتقليل الحجم عبر RGB عند عدم وجود شفافية.';
  } else if (cat === 'typography') {
    recommendedProfile = fileKind === 'svg' ? 'illustrator' : 'photoshop';
    const preferRgb = analysis.alphaMode !== 'transparent-subject';
    baseOptions.profile = recommendedProfile;
    baseOptions.cropPercent = jitterRange(rng, 0.0, 0.2, 2);
    baseOptions.rotationDeg = 0; // Strictly forbidden for text
    baseOptions.grainStrength = jitterRange(rng, 0.0, 0.15, 2);
    baseOptions.grainBlendMode = 'overlay';
    baseOptions.microWarpPx = 0; // Strictly forbidden for text
    baseOptions.saturationShift = 0;
    baseOptions.contrastShift = 0;
    baseOptions.hueShiftDeg = 0;
    baseOptions.vignetteStrength = 0;
    baseOptions.paperTextureStrength = 0;
    baseOptions.convertWhiteOpaqueToRgb = preferRgb;
    thresholds = {
      minSsim: 0.99,
      maxBytes: 2 * 1024 * 1024,
      forbidRotation: true,
      forbidWarp: true,
      preferRgbOpaque: preferRgb,
    };
    presetReason =
      'تصميم نصي (Typography): تم تعطيل الدوران والـ Warp نهائياً لحماية استقامة الحروف وضمان SSIM > 0.99.';
  } else if (cat === 'illustration') {
    recommendedProfile = fileKind === 'svg' ? 'inkscape' : 'procreate';
    baseOptions.profile = recommendedProfile;
    baseOptions.cropPercent = jitterRange(rng, 0.3, 0.7, 2);
    baseOptions.rotationDeg = analysis.hasTextLikely ? 0 : jitterSigned(rng, 0.2, 0.5, 2);
    baseOptions.grainStrength = jitterRange(rng, 0.4, 0.8, 2);
    baseOptions.grainBlendMode = 'overlay';
    baseOptions.microWarpPx = analysis.hasTextLikely ? 0 : jitterRange(rng, 0.5, 1.0, 2);
    baseOptions.saturationShift = jitterSigned(rng, 0.5, 1.5, 2);
    baseOptions.contrastShift = jitterSigned(rng, 0.5, 1.5, 2);
    baseOptions.hueShiftDeg = jitterSigned(rng, 0.0, 0.5, 2);
    baseOptions.vignetteStrength = jitterRange(rng, 0.0, 0.5, 2);
    baseOptions.paperTextureStrength = 0;
    thresholds = {
      minSsim: 0.97,
      maxBytes: 3 * 1024 * 1024,
      forbidRotation: analysis.hasTextLikely,
      forbidWarp: analysis.hasTextLikely,
      preferRgbOpaque: analysis.alphaMode !== 'transparent-subject',
    };
    presetReason =
      fileKind === 'svg'
        ? 'رسم توضيحي (SVG): تم اختيار Inkscape 1.3.2 مع معالجة متوازنة تحافظ على التفاصيل.'
        : 'رسم توضيحي / لوحة يدوية: تم اختيار Procreate مع Grain وملمس فرشاة خفيف وتعديل لوني دقيق.';
  } else if (cat === 'photorealistic') {
    recommendedProfile = fileKind === 'svg' ? 'illustrator' : 'photoshop';
    baseOptions.profile = recommendedProfile;
    baseOptions.cropPercent = jitterRange(rng, 0.5, 1.2, 2);
    baseOptions.rotationDeg = analysis.hasTextLikely ? 0 : jitterSigned(rng, 0.3, 0.8, 2);
    baseOptions.grainStrength = jitterRange(rng, 0.5, 1.0, 2);
    baseOptions.grainBlendMode = 'overlay';
    baseOptions.microWarpPx = analysis.hasTextLikely ? 0 : jitterRange(rng, 0.8, 1.5, 2);
    baseOptions.saturationShift = jitterSigned(rng, 1.0, 2.0, 2);
    baseOptions.contrastShift = jitterSigned(rng, 1.0, 2.0, 2);
    baseOptions.hueShiftDeg = jitterSigned(rng, 0.0, 1.0, 2);
    baseOptions.vignetteStrength = jitterRange(rng, 0.5, 1.5, 2);
    baseOptions.paperTextureStrength = 0;
    baseOptions.convertWhiteOpaqueToRgb = analysis.alphaMode !== 'transparent-subject';
    thresholds = {
      minSsim: 0.96,
      maxBytes: 4 * 1024 * 1024,
      forbidRotation: analysis.hasTextLikely,
      forbidWarp: analysis.hasTextLikely,
      preferRgbOpaque: analysis.alphaMode !== 'transparent-subject',
    };
    presetReason =
      'عمل واقعي / ثلاثي الأبعاد معقد: تم اختيار Adobe Photoshop (XMP كامل + 300 DPI) لكسر بصمة الذكاء الاصطناعي بدقة عالية.';
  } else {
    // hybrid
    recommendedProfile = fileKind === 'svg' ? 'illustrator' : 'photoshop';
    const preferRgb = analysis.alphaMode !== 'transparent-subject';
    baseOptions.profile = recommendedProfile;
    baseOptions.cropPercent = jitterRange(rng, 0.15, 0.45, 2);
    baseOptions.rotationDeg = analysis.hasTextLikely ? 0 : jitterSigned(rng, 0.1, 0.3, 2);
    baseOptions.grainStrength = jitterRange(rng, 0.15, 0.4, 2);
    baseOptions.grainBlendMode = 'overlay';
    baseOptions.microWarpPx = analysis.hasTextLikely ? 0 : jitterRange(rng, 0.2, 0.5, 2);
    baseOptions.saturationShift = jitterSigned(rng, 0.2, 0.8, 2);
    baseOptions.contrastShift = jitterSigned(rng, 0.2, 0.8, 2);
    baseOptions.hueShiftDeg = jitterSigned(rng, 0.0, 0.3, 2);
    baseOptions.vignetteStrength = jitterRange(rng, 0.0, 0.3, 2);
    baseOptions.convertWhiteOpaqueToRgb = preferRgb;
    thresholds = {
      minSsim: 0.985,
      maxBytes: 3 * 1024 * 1024,
      forbidRotation: analysis.hasTextLikely,
      forbidWarp: analysis.hasTextLikely,
      preferRgbOpaque: preferRgb,
    };
    presetReason =
      'تصميم هجين: تم اختيار Adobe Photoshop بقيم متوازنة تحفظ العناصر الحادة وتكسر البصمة في التدرجات.';
  }

  return {
    seed,
    analysis,
    classification,
    recommendedProfile,
    presetReason,
    options: baseOptions,
    thresholds,
  };
}
