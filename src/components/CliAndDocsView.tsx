import React, { useState } from 'react';
import { Copy, Check, Download } from 'lucide-react';
import { HumanizeOptions } from '../engine/types';
import pythonCliCode from '../../python-cli/humanize_media.py?raw';
import readmeDoc from '../../README.md?raw';
import changelogDoc from '../../CHANGELOG.md?raw';

interface CliAndDocsViewProps {
  mode: 'cli' | 'docs';
  options: HumanizeOptions;
  fileName: string | null;
  autoPilotEnabled: boolean;
}

export const CliAndDocsView: React.FC<CliAndDocsViewProps> = ({
  mode,
  options,
  fileName,
  autoPilotEnabled,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [docTab, setDocTab] = useState<'readme' | 'changelog'>('readme');

  const inputArg = fileName ?? 'input_design.' + (options.profile === 'illustrator' || options.profile === 'inkscape' ? 'svg' : 'png');
  const ext = options.profile === 'illustrator' || options.profile === 'inkscape' ? 'svg' : 'png';
  const outputArg = inputArg.replace(/\.[^.]+$/, '') + `_${options.profile}_clean.${ext}`;

  const cliCommand = autoPilotEnabled
    ? [
        `python3 python-cli/humanize_media.py "${inputArg}" -o "${outputArg}"`,
        `--seed ${options.seed ?? 74219}`,
        '--audit-json audit_report.json',
      ].join(' \\\n  ')
    : [
        `python3 python-cli/humanize_media.py "${inputArg}" -o "${outputArg}" --manual`,
        `--profile ${options.profile}`,
        ext === 'png' ? `--dpi ${options.dpi}` : '',
        !options.enableVisualHumanization
          ? '--no-visual'
          : ext === 'png'
            ? `--crop ${options.cropPercent} --rotation ${options.rotationDeg} --grain ${options.grainStrength} --grain-mode ${options.grainBlendMode} --saturation ${options.saturationShift} --contrast ${options.contrastShift} --hue ${options.hueShiftDeg} --warp ${options.microWarpPx} --vignette ${options.vignetteStrength} --paper ${options.paperTextureStrength} --verify-ssim 0.98`
            : '',
        options.profile === 'affinity' && !options.affinityIncludeSoftwareTag
          ? '--affinity-hide-software'
          : '',
        options.profile === 'illustrator' && !options.includeIllustratorXmp
          ? '--no-illustrator-xmp'
          : '',
        '--audit-json audit_report.json',
      ]
        .filter(Boolean)
        .join(' \\\n  ');

  const copyText = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const downloadPythonCli = () => {
    const blob = new Blob([pythonCliCode], { type: 'text/x-python' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'humanize_media.py';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (mode === 'cli') {
    return (
      <section className="mx-auto max-w-[1200px] p-5 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              أداة Python CLI الكاملة (humanize_media.py)
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              أمر التشغيل التالي يتحدث تلقائياً وفق إعداداتك الحالية في الشريط الجانبي.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => copyText('py', pythonCliCode)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              {copiedKey === 'py' ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copiedKey === 'py' ? 'تم النسخ' : 'نسخ الكود'}</span>
            </button>
            <button
              type="button"
              onClick={downloadPythonCli}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>تحميل humanize_media.py</span>
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">
              أمر CLI الموافق لإعداداتك الحالية
            </h2>
            <button
              type="button"
              onClick={() => copyText('cmd', cliCommand)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800"
            >
              {copiedKey === 'cmd' ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copiedKey === 'cmd' ? 'تم النسخ' : 'نسخ الأمر'}</span>
            </button>
          </div>
          <pre
            dir="ltr"
            className="overflow-x-auto bg-slate-950 p-4 text-left font-mono text-xs leading-relaxed text-slate-100"
          >
            {cliCommand}
          </pre>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-4 py-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 font-mono">
              python-cli/humanize_media.py
            </h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {pythonCliCode.split('\n').length} lines
            </span>
          </div>
          <pre
            dir="ltr"
            className="max-h-[520px] overflow-auto bg-slate-950 p-4 text-left font-mono text-xs leading-relaxed text-slate-200"
          >
            {pythonCliCode}
          </pre>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-[1000px] p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <h1 className="text-xl font-bold text-slate-900">التوثيق وسجل التغييرات</h1>
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setDocTab('readme')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              docTab === 'readme'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600'
            }`}
          >
            README.md
          </button>
          <button
            type="button"
            onClick={() => setDocTab('changelog')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              docTab === 'changelog'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600'
            }`}
          >
            CHANGELOG.md
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-800">
          {docTab === 'readme' ? readmeDoc : changelogDoc}
        </pre>
      </div>
    </section>
  );
};
