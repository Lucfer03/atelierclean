import { ClassificationResult, DesignCategory, FileKind, ImageAnalysisMetrics } from './types';

const CATEGORY_LABELS: Record<DesignCategory, { ar: string; en: string }> = {
  flat_vector: { ar: 'فيكتور مسطح / كرتون', en: 'Flat Vector / Cartoon / Mascot' },
  typography: { ar: 'تايبوجرافي / نصوص وشعارات', en: 'Typography / Text-Heavy' },
  illustration: { ar: 'رسم توضيحي / لوحة يدوية', en: 'Illustration / Painterly / Hand-drawn' },
  photorealistic: { ar: 'واقعي / 3D / فن ذكاء اصطناعي معقد', en: 'Photorealistic / 3D / Complex AI Art' },
  hybrid: { ar: 'تصميم هجين (فيكتور + تدرجات)', en: 'Hybrid' },
};

/**
 * Classifies a design into one of 5 categories based on ImageAnalysisMetrics.
 */
export function classifyDesign(
  metrics: ImageAnalysisMetrics,
  fileKind: FileKind = 'png'
): ClassificationResult {
  const reasons: string[] = [];

  // 1. Typography / Text-Heavy
  if (
    (fileKind === 'svg' && metrics.hasTextLikely) ||
    (metrics.hasTextLikely &&
      metrics.textAreaRatio >= 0.09 &&
      metrics.flatnessRatio >= 0.5 &&
      metrics.gradientTextureScore < 0.25)
  ) {
    reasons.push(
      `نسبة مناطق النص والحروف المرتفعة (${(metrics.textAreaRatio * 100).toFixed(1)}%) مع تباين حاد.`
    );
    reasons.push(
      `مساحات مسطحة بنسبة ${(metrics.flatnessRatio * 100).toFixed(0)}% تتطلب تدوير 0° و Warp 0px لحماية الحروف.`
    );
    return {
      category: 'typography',
      labelAr: CATEGORY_LABELS.typography.ar,
      labelEn: CATEGORY_LABELS.typography.en,
      confidence: Number(Math.min(0.97, 0.72 + metrics.textAreaRatio * 1.1).toFixed(2)),
      reasons,
    };
  }

  // 2. Flat Vector / Cartoon / Mascot
  if (
    (fileKind === 'svg' && metrics.gradientTextureScore < 0.25) ||
    (metrics.flatnessRatio >= 0.68 &&
      metrics.gradientTextureScore <= 0.16 &&
      metrics.uniqueColorsQuantized <= 450)
  ) {
    reasons.push(
      `مساحات لونية مسطحة عالية (${(metrics.flatnessRatio * 100).toFixed(1)}%) وعدد ألوان محدود (${metrics.uniqueColorsQuantized} لون مكمّى).`
    );
    reasons.push('حواف حادة وتدرجات قليلة جداً، مما يطابق تصاميم الفيكتور والماسكات.');
    return {
      category: 'flat_vector',
      labelAr: CATEGORY_LABELS.flat_vector.ar,
      labelEn: CATEGORY_LABELS.flat_vector.en,
      confidence: Number(Math.min(0.96, 0.65 + metrics.flatnessRatio * 0.32).toFixed(2)),
      reasons,
    };
  }

  // 3. Photorealistic / 3D / Complex AI Art
  if (
    metrics.uniqueColorsQuantized >= 1800 &&
    metrics.flatnessRatio < 0.35 &&
    metrics.gradientTextureScore >= 0.32
  ) {
    reasons.push(
      `ثراء لوني عالٍ (${metrics.uniqueColorsQuantized} لون مكمّى) وتدرجات ناعمة (${(metrics.gradientTextureScore * 100).toFixed(1)}%).`
    );
    reasons.push('انخفاض المساحات المسطحة يشير إلى إضاءة ثلاثية الأبعاد أو عمل فني معقد.');
    return {
      category: 'photorealistic',
      labelAr: CATEGORY_LABELS.photorealistic.ar,
      labelEn: CATEGORY_LABELS.photorealistic.en,
      confidence: Number(Math.min(0.95, 0.68 + metrics.gradientTextureScore * 0.45).toFixed(2)),
      reasons,
    };
  }

  // 4. Illustration / Painterly / Hand-drawn
  if (
    metrics.gradientTextureScore >= 0.2 &&
    metrics.uniqueColorsQuantized >= 350 &&
    metrics.flatnessRatio < 0.62
  ) {
    reasons.push(
      `توازن بين التدرجات والملمس (${(metrics.gradientTextureScore * 100).toFixed(1)}%) و${metrics.uniqueColorsQuantized} لون مكمّى.`
    );
    reasons.push('نمط ضربات فرشاة وتظليل رسومي يلائم Procreate أو Photoshop.');
    return {
      category: 'illustration',
      labelAr: CATEGORY_LABELS.illustration.ar,
      labelEn: CATEGORY_LABELS.illustration.en,
      confidence: 0.84,
      reasons,
    };
  }

  // 5. Hybrid fallback
  reasons.push(
    `مزيج متقارب بين المساحات المسطحة (${(metrics.flatnessRatio * 100).toFixed(1)}%) والتدرجات (${(metrics.gradientTextureScore * 100).toFixed(1)}%).`
  );
  if (metrics.hasTextLikely) {
    reasons.push('تم رصد عناصر نصية مدمجة؛ تم تفعيل حماية النص تلقائياً.');
  }
  return {
    category: 'hybrid',
    labelAr: CATEGORY_LABELS.hybrid.ar,
    labelEn: CATEGORY_LABELS.hybrid.en,
    confidence: 0.78,
    reasons,
  };
}
