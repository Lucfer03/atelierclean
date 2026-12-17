import React, { useState } from 'react';
import { Upload, Download, AlertTriangle, CheckCircle2, FileJson } from 'lucide-react';
import { AuditReport, AutoPilotPlan, FileKind, ImageDimensions } from '../engine/types';
import { PROFILE_DEFINITIONS } from '../engine/xmpProfiles';

interface BeforeAfterPreviewProps {
  fileName: string | null;
  fileKind: FileKind | null;
  fileSize: number;
  beforeDimensions: ImageDimensions | null;
  preScanAiCount: number;
  autoPilotPlan: AutoPilotPlan | null;
  autoPilotEnabled: boolean;
  beforeUrl: string | null;
  afterUrl: string | null;
  audit: AuditReport | null;
  errorMessage: string | null;
  onFileSelected: (file: File) => void;
  onGenerateFlatSample: () => void;
  onGenerateTypoSample: () => void;
  onGenerateComplexSample: () => void;
  onGenerateSampleSvg: () => void;
  onRunAutoPilot: () => void;
  onDownloadOutput: () => void;
  onDownloadJsonAudit: () => void;
  onOpenAudit: () => void;
}

type PreviewMode = 'split' | 'before' | 'after';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const BeforeAfterPreview: React.FC<BeforeAfterPreviewProps> = ({
  fileName,
  fileKind,
  fileSize,
  beforeDimensions,
  preScanAiCount,
  autoPilotPlan,
  autoPilotEnabled,
  beforeUrl,
  afterUrl,
  audit,
  errorMessage,
  onFileSelected,
  onGenerateFlatSample,
  onGenerateTypoSample,
  onGenerateComplexSample,
  onGenerateSampleSvg,
  onRunAutoPilot,
  onDownloadOutput,
  onDownloadJsonAudit,
  onOpenAudit,
}) => {
  const [previewMode, setPreviewMode] = useState<PreviewMode>('split');
  const [splitPercent, setSplitPercent] = useState(50);
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onFileSelected(file);
  };

  if (!beforeUrl || !fileName) {
    return (
      <section className="flex-1 p-6 space-y-6">
        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
            <div>
              <p className="font-semibold">تم رفض الملف بواسطة نظام الحماية</p>
              <p className="mt-0.5 text-red-700">{errorMessage}</p>
            </div>
          </div>
        )}

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`flex min-h-[460px] flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
            isDragging
              ? 'border-blue-700 bg-blue-50/40'
              : 'border-slate-300 bg-white'
          }`}
        >
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700">
            <Upload className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">
            استوديو التنظيف الذكي Auto-Pilot (Human-Safe)
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-600">
            ارفع أي ملف PNG أو SVG، وستقوم الأداة تلقائياً بتحليل التصميم وتصنيفه، واختيار أداة التصميم المناسبة وإعدادات آمنة تحمي النصوص والفيكتور وتكسر بصمة الذكاء الاصطناعي.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <label
              htmlFor="media-file-input"
              className="cursor-pointer rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800"
            >
              اختيار ملف من جهازك
            </label>
            <button
              type="button"
              onClick={onGenerateFlatSample}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
            >
              توليد Flat Vector للاختبار
            </button>
            <button
              type="button"
              onClick={onGenerateTypoSample}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
            >
              توليد Typography للاختبار
            </button>
            <button
              type="button"
              onClick={onGenerateComplexSample}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
            >
              توليد Complex Art للاختبار
            </button>
            <button
              type="button"
              onClick={onGenerateSampleSvg}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
            >
              توليد SVG للاختبار
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="flex-1 p-5 sm:p-6 space-y-5 min-w-0">
      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Unboxed Header Metadata Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="min-w-0 space-y-1">
          <h1 className="truncate text-lg font-bold text-slate-900 font-mono">
            {fileName}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 font-mono tabular-nums">
            <span>{fileKind?.toUpperCase()}</span>
            <span aria-hidden="true">·</span>
            <span dir="ltr" className="inline-block">
              {beforeDimensions
                ? `${beforeDimensions.width} × ${beforeDimensions.height} px`
                : '—'}
            </span>
            <span aria-hidden="true">·</span>
            <span dir="ltr" className="inline-block">{formatBytes(fileSize)}</span>
            <span aria-hidden="true">·</span>
            <span
              className={
                preScanAiCount > 0 ? 'font-semibold text-amber-700' : 'text-slate-600'
              }
            >
              {preScanAiCount > 0
                ? `${preScanAiCount} آثار AI مكتشفة`
                : 'لم تُرصد نصوص AI ظاهرة'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: 'split', label: 'مقارنة منزلقة' },
                { id: 'before', label: 'الأصل' },
                { id: 'after', label: 'النتيجة' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                disabled={tab.id !== 'before' && !afterUrl}
                onClick={() => setPreviewMode(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
                  previewMode === tab.id && (afterUrl || tab.id === 'before')
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {audit && (
            <>
              <button
                type="button"
                onClick={onDownloadJsonAudit}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Audit JSON</span>
              </button>
              <button
                type="button"
                onClick={onDownloadOutput}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>تحميل</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Auto-Pilot Pre-Flight Analysis & Classification Strip */}
      {autoPilotPlan && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-slate-900">
                  التصنيف التلقائي: {autoPilotPlan.classification.labelAr}
                </span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="font-mono tabular-nums text-blue-700 font-medium">
                  ثقة {Math.round(autoPilotPlan.classification.confidence * 100)}%
                </span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="font-mono text-slate-700">
                  {PROFILE_DEFINITIONS[autoPilotPlan.recommendedProfile].label}
                </span>
              </div>
              <p className="text-xs text-slate-600">{autoPilotPlan.presetReason}</p>
            </div>

            {!audit && (
              <button
                type="button"
                onClick={onRunAutoPilot}
                className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
              >
                {autoPilotEnabled ? 'تشغيل Auto-Pilot الآن' : 'معالجة الآن'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-slate-100 text-xs font-mono tabular-nums">
            <div>
              <span className="font-sans text-[11px] text-slate-500 block">الألوان / التسطح</span>
              <span dir="ltr" className="inline-block font-semibold text-slate-900">
                {autoPilotPlan.analysis.uniqueColorsQuantized} · {(autoPilotPlan.analysis.flatnessRatio * 100).toFixed(0)}%
              </span>
            </div>
            <div>
              <span className="font-sans text-[11px] text-slate-500 block">النصوص / الحروف</span>
              <span className="font-semibold text-slate-900">
                {autoPilotPlan.analysis.hasTextLikely
                  ? `مرصود (${(autoPilotPlan.analysis.textAreaRatio * 100).toFixed(0)}%)`
                  : 'غير نصي'}
              </span>
            </div>
            <div>
              <span className="font-sans text-[11px] text-slate-500 block">القص / الدوران</span>
              <span dir="ltr" className="inline-block font-semibold text-slate-900">
                {autoPilotPlan.options.cropPercent}% · {autoPilotPlan.options.rotationDeg}°
              </span>
            </div>
            <div>
              <span className="font-sans text-[11px] text-slate-500 block">Grain / Warp</span>
              <span dir="ltr" className="inline-block font-semibold text-slate-900">
                {autoPilotPlan.options.grainStrength}% · {autoPilotPlan.options.microWarpPx}px
              </span>
            </div>
            <div>
              <span className="font-sans text-[11px] text-slate-500 block">الشفافية / Seed</span>
              <span dir="ltr" className="inline-block font-semibold text-slate-900">
                {autoPilotPlan.analysis.hasTrueTransparency ? 'Alpha' : 'RGB'} · #{autoPilotPlan.seed}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Main Before / After Stage */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`relative overflow-hidden rounded-xl border border-slate-200 transparency-checker min-h-[360px] sm:min-h-[420px] flex items-center justify-center p-4 ${
          isDragging ? 'ring-2 ring-blue-600' : ''
        }`}
      >
        {!afterUrl || previewMode === 'before' ? (
          <img
            src={beforeUrl}
            alt="معاينة الملف الأصلي قبل المعالجة"
            className="max-h-[400px] max-w-full object-contain select-none"
          />
        ) : previewMode === 'after' ? (
          <img
            src={afterUrl}
            alt="معاينة الملف النظيف بعد المعالجة"
            className="max-h-[400px] max-w-full object-contain select-none"
          />
        ) : (
          <div className="relative inline-flex items-center justify-center max-h-[400px] max-w-full select-none">
            <img
              src={beforeUrl}
              alt="الأصل"
              className="block max-h-[400px] max-w-full object-contain"
            />
            <div
              className="absolute inset-0 overflow-hidden"
              style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
            >
              <img
                src={afterUrl}
                alt="بعد المعالجة"
                className="block h-full w-full object-contain"
              />
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white shadow"
              style={{ left: `${splitPercent}%` }}
            />
            <div className="pointer-events-none absolute top-2.5 left-2.5 rounded bg-slate-900/80 px-2 py-1 text-[11px] font-medium text-white">
              بعد التنظيف
            </div>
            <div className="pointer-events-none absolute top-2.5 right-2.5 rounded bg-slate-900/80 px-2 py-1 text-[11px] font-medium text-white">
              قبل (الأصل)
            </div>
          </div>
        )}
      </div>

      {afterUrl && previewMode === 'split' && (
        <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5">
          <label
            htmlFor="split-compare-slider"
            className="text-xs font-medium text-slate-700 whitespace-nowrap"
          >
            منزلق المقارنة (قبل / بعد)
          </label>
          <input
            id="split-compare-slider"
            type="range"
            min={0}
            max={100}
            value={splitPercent}
            onChange={(e) => setSplitPercent(Number(e.target.value))}
            className="w-full accent-blue-700"
          />
          <span className="font-mono text-xs tabular-nums text-slate-700 w-10 text-left">
            {splitPercent}%
          </span>
        </div>
      )}

      {/* 4-Column Metric Strip */}
      {audit && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-200 rounded-xl border border-slate-200 bg-white">
            <div className="p-4 space-y-1">
              <div className="text-xs text-slate-500">الأبعاد والدقة</div>
              <div dir="ltr" className="inline-block font-mono text-sm font-semibold tabular-nums text-slate-900">
                {audit.dimensionsAfter.width}×{audit.dimensionsAfter.height} · {audit.dpiAfter} DPI
              </div>
            </div>
            <div className="p-4 space-y-1">
              <div className="text-xs text-slate-500">الحجم والترميز</div>
              <div dir="ltr" className="inline-block font-mono text-sm font-semibold tabular-nums text-slate-900">
                {formatBytes(audit.fileSizeAfter)} · {audit.autoPilot?.colorTypeOutput ?? audit.fileKind.toUpperCase()}
              </div>
            </div>
            <div className="p-4 space-y-1">
              <div className="text-xs text-slate-500">معامل الجودة SSIM</div>
              <div dir="ltr" className="inline-block font-mono text-sm font-semibold tabular-nums text-emerald-700">
                {audit.ssimScore !== null ? audit.ssimScore.toFixed(4) : 'Vector Lossless'}
              </div>
            </div>
            <div className="p-4 space-y-1">
              <div className="text-xs text-slate-500">التدقيق (حُذف / حُقن)</div>
              <div dir="ltr" className="inline-block font-mono text-sm font-semibold tabular-nums text-slate-900">
                {audit.removedMetadata.length} / {audit.injectedMetadata.length}
                {audit.autoPilot && audit.autoPilot.retryCount > 0
                  ? ` (${audit.autoPilot.retryCount} retry)`
                  : ''}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-start gap-2.5 text-sm text-slate-800">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">
                  تم إخراج الملف النظيف بنجاح ({audit.outputFileName})
                </p>
                <p className="text-xs text-slate-600">
                  {audit.visualStepsApplied.length > 0
                    ? audit.visualStepsApplied.join(' · ')
                    : 'وضع Lossless: تم الحفاظ على بيانات البكسل الأصلية دون تعديل بصري.'}
                </p>
                {audit.guardrailsTriggered.length > 0 && (
                  <p className="text-xs text-amber-700">
                    الحماية والتصحيح التلقائي: {audit.guardrailsTriggered.join(' · ')}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenAudit}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              عرض تقرير Audit الكامل
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
