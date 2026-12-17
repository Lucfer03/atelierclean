import React, { useState } from 'react';
import { Copy, Check, Download } from 'lucide-react';
import { AuditReport } from '../engine/types';

interface AuditReportViewProps {
  audit: AuditReport | null;
  outputPreviewText: string | null;
  onBackToStudio: () => void;
  onDownloadOutput: () => void;
  onDownloadJsonAudit: () => void;
}

export const AuditReportView: React.FC<AuditReportViewProps> = ({
  audit,
  outputPreviewText,
  onBackToStudio,
  onDownloadOutput,
  onDownloadJsonAudit,
}) => {
  const [copiedHash, setCopiedHash] = useState(false);
  const [expandAllChunks, setExpandAllChunks] = useState(false);

  if (!audit) {
    return (
      <section className="mx-auto max-w-4xl p-6">
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-3">
          <h2 className="text-lg font-bold text-slate-900">لا يوجد تقرير تدقيق بعد</h2>
          <p className="text-sm text-slate-600">
            قم برفع ملف PNG أو SVG وتشغيل المعالجة أولاً لعرض تقرير الـ Chunks، الميتاداتا المحذوفة والمحقونة، وبصمة SHA-256.
          </p>
          <button
            type="button"
            onClick={onBackToStudio}
            className="mt-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          >
            العودة إلى استوديو المعالجة
          </button>
        </div>
      </section>
    );
  }

  const copyJsonReport = async () => {
    await navigator.clipboard.writeText(JSON.stringify(audit, null, 2));
    setCopiedHash(true);
    setTimeout(() => setCopiedHash(false), 1800);
  };

  return (
    <section className="mx-auto max-w-[1200px] p-5 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            تقرير التدقيق الجنائي للملف (Audit Report)
          </h1>
          <p className="mt-1 text-xs text-slate-600 font-mono tabular-nums">
            {audit.fileName} → {audit.outputFileName} · Profile: {audit.profile} · Alpha Preserved:{' '}
            {audit.alphaPreserved ? 'Yes' : 'No'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={copyJsonReport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            {copiedHash ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{copiedHash ? 'تم النسخ' : 'نسخ JSON'}</span>
          </button>
          <button
            type="button"
            onClick={onDownloadJsonAudit}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>تحميل JSON</span>
          </button>
          <button
            type="button"
            onClick={onDownloadOutput}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>تحميل الملف</span>
          </button>
        </div>
      </div>

      {audit.autoPilot && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <h2 className="text-sm font-semibold text-slate-900">
              ملخص قرار Auto-Pilot ({audit.autoPilot.classification.labelAr})
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-600">
              Seed #{audit.autoPilot.seed} · Retries: {audit.autoPilot.retryCount} · {audit.autoPilot.colorTypeOutput} · IDAT ≤ {audit.autoPilot.idatChunkMaxSize}B
            </span>
          </div>
          <p className="text-xs text-slate-600">{audit.autoPilot.presetReason}</p>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs font-mono tabular-nums pt-1">
            <div>
              <span className="font-sans text-[11px] text-slate-500 block">Unique Colors</span>
              <span className="font-semibold text-slate-900">{audit.autoPilot.analysis.uniqueColorsQuantized}</span>
            </div>
            <div>
              <span className="font-sans text-[11px] text-slate-500 block">Flatness</span>
              <span className="font-semibold text-slate-900">{(audit.autoPilot.analysis.flatnessRatio * 100).toFixed(1)}%</span>
            </div>
            <div>
              <span className="font-sans text-[11px] text-slate-500 block">Edge Sharpness</span>
              <span className="font-semibold text-slate-900">{audit.autoPilot.analysis.edgeSharpness}</span>
            </div>
            <div>
              <span className="font-sans text-[11px] text-slate-500 block">Text Area</span>
              <span className="font-semibold text-slate-900">{(audit.autoPilot.analysis.textAreaRatio * 100).toFixed(1)}%</span>
            </div>
            <div>
              <span className="font-sans text-[11px] text-slate-500 block">Crop / Rot</span>
              <span dir="ltr" className="inline-block font-semibold text-slate-900">
                {audit.autoPilot.appliedParameters.cropPercent}% / {audit.autoPilot.appliedParameters.rotationDeg}°
              </span>
            </div>
            <div>
              <span className="font-sans text-[11px] text-slate-500 block">Grain / Warp</span>
              <span dir="ltr" className="inline-block font-semibold text-slate-900">
                {audit.autoPilot.appliedParameters.grainStrength}% / {audit.autoPilot.appliedParameters.microWarpPx}px
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Checksums & Dimensions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
          <h2 className="text-xs font-semibold text-slate-500">قبل المعالجة (الأصل)</h2>
          <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
            <div>
              <span className="text-slate-500 block">الأبعاد</span>
              <span dir="ltr" className="inline-block font-semibold text-slate-900">
                {audit.dimensionsBefore.width}×{audit.dimensionsBefore.height}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">الدقة</span>
              <span dir="ltr" className="inline-block font-semibold text-slate-900">
                {audit.dpiBefore ? `${audit.dpiBefore} DPI` : 'غير محدد'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">الحجم</span>
              <span dir="ltr" className="inline-block font-semibold text-slate-900">
                {audit.fileSizeBefore.toLocaleString()} B
              </span>
            </div>
          </div>
          <div className="pt-1">
            <span className="text-[11px] text-slate-500 block">SHA-256</span>
            <code className="block break-all font-mono text-[11px] text-slate-700">
              {audit.sha256Before}
            </code>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
          <h2 className="text-xs font-semibold text-slate-500">بعد المعالجة (المخرجات النظيفة)</h2>
          <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
            <div>
              <span className="text-slate-500 block">الأبعاد</span>
              <span dir="ltr" className="inline-block font-semibold text-slate-900">
                {audit.dimensionsAfter.width}×{audit.dimensionsAfter.height}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">الدقة</span>
              <span dir="ltr" className="inline-block font-semibold text-slate-900">{audit.dpiAfter} DPI</span>
            </div>
            <div>
              <span className="text-slate-500 block">الحجم</span>
              <span dir="ltr" className="inline-block font-semibold text-slate-900">
                {audit.fileSizeAfter.toLocaleString()} B
              </span>
            </div>
          </div>
          <div className="pt-1">
            <span className="text-[11px] text-slate-500 block">SHA-256</span>
            <code className="block break-all font-mono text-[11px] text-emerald-700">
              {audit.sha256After}
            </code>
          </div>
        </div>
      </div>

      {/* Removed & Injected Metadata Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-4 py-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              الميتاداتا المحذوفة ({audit.removedMetadata.length})
            </h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {audit.aiIndicatorsDetected} مؤشرات AI
            </span>
          </div>
          {audit.removedMetadata.length === 0 ? (
            <p className="p-4 text-xs text-slate-500">
              لم يتم العثور على ميتاداتا قديمة أو آثار ذكاء اصطناعي داخل الملف الأصلي.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">المصدر</th>
                    <th className="px-3 py-2.5 font-medium">المفتاح</th>
                    <th className="px-3 py-2.5 font-medium">المعاينة والسبب</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {audit.removedMetadata.map((item, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/60">
                      <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                        {item.source}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-semibold text-red-700 whitespace-nowrap">
                        {item.key}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 max-w-[260px] break-words">
                        <span
                          dir="ltr"
                          className="font-mono text-[11px] block text-slate-800 text-right"
                        >
                          {item.valuePreview}
                        </span>
                        {item.reason && (
                          <span
                            dir="ltr"
                            className="block text-[11px] text-slate-500 text-right"
                          >
                            {item.reason}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-4 py-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              الميتاداتا المحقونة ({audit.injectedMetadata.length})
            </h2>
            <span className="text-xs text-slate-500 font-mono">{audit.profile}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2.5 font-medium">المصدر</th>
                  <th className="px-3 py-2.5 font-medium">المفتاح</th>
                  <th className="px-3 py-2.5 font-medium">القيمة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {audit.injectedMetadata.map((item, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/60">
                    <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                      {item.source}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-semibold text-emerald-700 whitespace-nowrap">
                      {item.key}
                    </td>
                    <td
                      dir="ltr"
                      className="px-3 py-2.5 font-mono text-[11px] text-slate-700 break-words text-right"
                    >
                      {item.valuePreview}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Chunk Structure Table */}
      {(() => {
        const idatChunks = audit.chunksAfter.filter((c) => c.type === 'IDAT');
        const displayChunks =
          expandAllChunks || idatChunks.length <= 3
            ? audit.chunksAfter
            : [
                ...audit.chunksAfter.filter((c) => c.type !== 'IDAT' && c.type !== 'IEND'),
                {
                  type: `IDAT (×${idatChunks.length})`,
                  status: idatChunks[0].status,
                  length: idatChunks.reduce((s, c) => s + c.length, 0),
                  crcHex: `${idatChunks[0].crcHex} …`,
                  note: `${idatChunks.length} verified pixel chunks combined`,
                },
                ...audit.chunksAfter.filter((c) => c.type === 'IEND'),
              ];

        return (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-4 py-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                قائمة الـ Chunks النهائية ({audit.chunksAfter.length})
              </h2>
              <div className="flex items-center gap-3">
                {idatChunks.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setExpandAllChunks((v) => !v)}
                    className="text-xs font-medium text-blue-700 hover:text-blue-800"
                  >
                    {expandAllChunks ? 'تجميع مقاطع IDAT' : `عرض جميع الـ ${audit.chunksAfter.length} مقطع`}
                  </button>
                )}
                <span className="text-xs text-slate-500">CRC32 Verified</span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Chunk</th>
                    <th className="px-4 py-2.5 font-medium">الحالة</th>
                    <th className="px-4 py-2.5 font-medium">الطول (Bytes)</th>
                    <th className="px-4 py-2.5 font-medium">CRC32</th>
                    <th className="px-4 py-2.5 font-medium">ملاحظة تقنية</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {displayChunks.map((chunk, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/60">
                      <td dir="ltr" className="px-4 py-2.5 font-semibold text-slate-900 text-right">
                        {chunk.type}
                      </td>
                      <td
                        className={`px-4 py-2.5 font-medium ${
                          chunk.status === 'injected'
                            ? 'text-blue-700'
                            : chunk.status === 'reencoded'
                              ? 'text-emerald-700'
                              : 'text-slate-700'
                        }`}
                      >
                        {chunk.status}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {chunk.length.toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{chunk.crcHex}</td>
                      <td dir="ltr" className="px-4 py-2.5 font-sans text-slate-600 text-right">
                        {chunk.note}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {outputPreviewText && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">
              معاينة الميتاداتا / XML المخرجة
            </h2>
          </div>
          <pre
            dir="ltr"
            className="max-h-72 overflow-auto bg-slate-950 p-4 text-left font-mono text-xs leading-relaxed text-slate-200"
          >
            {outputPreviewText}
          </pre>
        </div>
      )}
    </section>
  );
};
