import React, { useRef, useState } from 'react';
import { Upload, RotateCcw, Play, Shuffle, ChevronDown } from 'lucide-react';
import { PROFILE_DEFINITIONS } from '../engine/xmpProfiles';
import {
  AutoPilotPlan,
  FileKind,
  HumanizeOptions,
  TargetProfile,
} from '../engine/types';

interface ControlSidebarProps {
  autoPilotEnabled: boolean;
  randomizeSeedOnUpload: boolean;
  autoPilotPlan: AutoPilotPlan | null;
  options: HumanizeOptions;
  fileKind: FileKind | null;
  hasFile: boolean;
  isProcessing: boolean;
  onToggleAutoPilot: (enabled: boolean) => void;
  onToggleRandomizeSeed: (enabled: boolean) => void;
  onRerollSeed: () => void;
  onChangeOptions: (next: HumanizeOptions) => void;
  onResetOptions: () => void;
  onFileSelected: (file: File) => void;
  onGenerateFlatSample: () => void;
  onGenerateTypoSample: () => void;
  onGenerateComplexSample: () => void;
  onGenerateSampleSvg: () => void;
  onProcess: () => void;
}

const PROFILE_ORDER: TargetProfile[] = [
  'photoshop',
  'illustrator',
  'affinity',
  'inkscape',
  'procreate',
];

export const ControlSidebar: React.FC<ControlSidebarProps> = ({
  autoPilotEnabled,
  randomizeSeedOnUpload,
  autoPilotPlan,
  options,
  fileKind,
  hasFile,
  isProcessing,
  onToggleAutoPilot,
  onToggleRandomizeSeed,
  onRerollSeed,
  onChangeOptions,
  onResetOptions,
  onFileSelected,
  onGenerateFlatSample,
  onGenerateTypoSample,
  onGenerateComplexSample,
  onGenerateSampleSvg,
  onProcess,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showAdvancedManual, setShowAdvancedManual] = useState(false);

  const update = <K extends keyof HumanizeOptions>(
    key: K,
    val: HumanizeOptions[K]
  ) => {
    onChangeOptions({ ...options, [key]: val });
  };

  const activeDef = PROFILE_DEFINITIONS[options.profile];
  const isSvgProfile =
    options.profile === 'illustrator' || options.profile === 'inkscape';

  const manualControlsVisible = !autoPilotEnabled || showAdvancedManual;

  return (
    <aside className="w-full lg:w-[350px] shrink-0 border-b lg:border-b-0 lg:border-l border-slate-200 bg-white p-5 space-y-5">
      {/* 1. File Source */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">1. مصدر التصميم</h2>
          <button
            type="button"
            onClick={onResetOptions}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>استعادة الافتراضي</span>
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".png,.svg,image/png,image/svg+xml"
          className="sr-only"
          id="media-file-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFileSelected(f);
            e.target.value = '';
          }}
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100"
        >
          <Upload className="h-4 w-4 text-slate-600" aria-hidden="true" />
          <span>رفع ملف PNG أو SVG</span>
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onGenerateFlatSample}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap truncate"
          >
            عينة Flat Vector
          </button>
          <button
            type="button"
            onClick={onGenerateTypoSample}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap truncate"
          >
            عينة Typography
          </button>
          <button
            type="button"
            onClick={onGenerateComplexSample}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap truncate"
          >
            عينة Complex Art
          </button>
          <button
            type="button"
            onClick={onGenerateSampleSvg}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap truncate"
          >
            عينة Vector (SVG)
          </button>
        </div>
      </div>

      <hr className="border-slate-200" />

      {/* 2. Auto-Pilot Engine Control */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            2. نظام Auto-Pilot (Human-Safe)
          </h2>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={autoPilotEnabled}
              onChange={(e) => onToggleAutoPilot(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
            />
            <span>مفعّل</span>
          </label>
        </div>

        <p className="text-xs leading-relaxed text-slate-600">
          يحلل التصميم تلقائياً، يصنف نوعه، يختار الأداة المناسبة ويضبط قيماً آمنة لكل صورة مع Auto-Dampening لحماية الجودة.
        </p>

        <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={randomizeSeedOnUpload}
              onChange={(e) => onToggleRandomizeSeed(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
            />
            <span>تغيير Seed تلقائياً</span>
          </label>
          <div className="flex items-center gap-2">
            <span className="font-mono tabular-nums text-slate-800">
              #{options.seed ?? 74219}
            </span>
            <button
              type="button"
              onClick={onRerollSeed}
              title="توليد Seed عشوائي جديد"
              aria-label="توليد Seed عشوائي جديد"
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              <Shuffle className="h-3 w-3" aria-hidden="true" />
              <span>تبديل</span>
            </button>
          </div>
        </div>

        {autoPilotPlan && (
          <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">التصنيف المكتشف</span>
              <span className="font-semibold text-blue-700">
                {autoPilotPlan.classification.labelAr}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">الأداة المقترحة</span>
              <span className="font-mono font-medium text-slate-900">
                {PROFILE_DEFINITIONS[autoPilotPlan.recommendedProfile].label}
              </span>
            </div>
            <div className="flex items-center justify-between font-mono tabular-nums text-[11px] text-slate-600 pt-1 border-t border-slate-100">
              <span>SSIM ≥ {autoPilotPlan.thresholds.minSsim}</span>
              <span>Max {(autoPilotPlan.thresholds.maxBytes / (1024 * 1024)).toFixed(0)}MB</span>
              <span>{autoPilotPlan.thresholds.preferRgbOpaque ? 'RGB CT2' : 'RGBA CT6'}</span>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onProcess}
          disabled={!hasFile || isProcessing}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
        >
          <Play className="h-4 w-4" aria-hidden="true" />
          <span>
            {isProcessing
              ? 'جاري التحليل والمعالجة...'
              : autoPilotEnabled
                ? 'تشغيل Auto-Pilot (Human-Safe)'
                : 'معالجة وتنظيف الملف'}
          </span>
        </button>

        {autoPilotEnabled && (
          <button
            type="button"
            aria-expanded={showAdvancedManual}
            onClick={() => setShowAdvancedManual((v) => !v)}
            className="w-full inline-flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <span>معاينة / تعديل يدوي متقدم</span>
            <ChevronDown
              className={`h-4 w-4 transition-transform ${
                showAdvancedManual ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>
        )}
      </div>

      {/* 3. Collapsible Advanced Manual Controls */}
      {manualControlsVisible && (
        <>
          <hr className="border-slate-200" />

          <div className="space-y-3">
            <label
              htmlFor="target-profile-select"
              className="block text-sm font-semibold text-slate-900"
            >
              الأداة المستهدفة (Target Profile)
            </label>
            <select
              id="target-profile-select"
              value={options.profile}
              onChange={(e) =>
                update('profile', e.target.value as TargetProfile)
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-700 focus:outline-none"
            >
              {PROFILE_ORDER.map((pid) => {
                const def = PROFILE_DEFINITIONS[pid];
                const compatible =
                  !fileKind || def.supportedKinds.includes(fileKind);
                return (
                  <option key={pid} value={pid}>
                    {def.label}{' '}
                    {!compatible
                      ? '(يتطلب ' + def.supportedKinds[0].toUpperCase() + ')'
                      : ''}
                  </option>
                );
              })}
            </select>
            <p className="text-xs leading-relaxed text-slate-600">
              {activeDef.summary}
            </p>

            {!isSvgProfile && (
              <div className="space-y-2 pt-1">
                <span className="block text-xs font-medium text-slate-700">
                  دقة الطباعة في pHYs (DPI)
                </span>
                <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 p-1">
                  {([300, 72] as const).map((dpiVal) => (
                    <button
                      key={dpiVal}
                      type="button"
                      onClick={() => update('dpi', dpiVal)}
                      className={`rounded-md py-1.5 text-xs font-mono font-medium tabular-nums transition-colors ${
                        options.dpi === dpiVal
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {dpiVal} DPI
                    </button>
                  ))}
                </div>
              </div>
            )}

            {options.profile === 'affinity' && (
              <label className="flex items-center gap-2 pt-1 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.affinityIncludeSoftwareTag}
                  onChange={(e) =>
                    update('affinityIncludeSoftwareTag', e.target.checked)
                  }
                  className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                />
                <span>إضافة حقل Software (Affinity Designer 2.x)</span>
              </label>
            )}

            {options.profile === 'illustrator' && (
              <label className="flex items-center gap-2 pt-1 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.includeIllustratorXmp}
                  onChange={(e) =>
                    update('includeIllustratorXmp', e.target.checked)
                  }
                  className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                />
                <span>حقن XMP نظيف (Adobe Illustrator 27.0.0)</span>
              </label>
            )}

            {options.profile === 'inkscape' && (
              <div className="space-y-1 pt-1">
                <label
                  htmlFor="inkscape-docname"
                  className="block text-xs font-medium text-slate-700"
                >
                  اسم المستند (sodipodi:docname)
                </label>
                <input
                  id="inkscape-docname"
                  type="text"
                  placeholder="اسم الملف التلقائي"
                  value={options.inkscapeDocName ?? ''}
                  onChange={(e) => update('inkscapeDocName', e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
            )}
          </div>

          <hr className="border-slate-200" />

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                التعديل البصري الخفيف
              </h3>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.enableVisualHumanization}
                  onChange={(e) =>
                    update('enableVisualHumanization', e.target.checked)
                  }
                  className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                />
                <span>تفعيل</span>
              </label>
            </div>

            {options.enableVisualHumanization && (
              <div className="space-y-3 pt-1">
                <SliderField
                  id="crop-slider"
                  label="قص غير متماثل (Crop)"
                  value={options.cropPercent}
                  min={0}
                  max={1.5}
                  step={0.05}
                  unit="%"
                  onChange={(v) => update('cropPercent', v)}
                />
                <SliderField
                  id="rotation-slider"
                  label="دوران دقيق (Rotation)"
                  value={options.rotationDeg}
                  min={-1.2}
                  max={1.2}
                  step={0.05}
                  unit="°"
                  onChange={(v) => update('rotationDeg', v)}
                />

                {!isSvgProfile && (
                  <>
                    <SliderField
                      id="grain-slider"
                      label="نسيج حبيبي (Grain)"
                      value={options.grainStrength}
                      min={0}
                      max={3}
                      step={0.05}
                      unit="%"
                      onChange={(v) => update('grainStrength', v)}
                    />

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-700 font-medium">
                        نمط دمج الـ Grain
                      </span>
                      <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5">
                        {(['overlay', 'multiply'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => update('grainBlendMode', mode)}
                            className={`rounded px-2.5 py-1 text-xs font-mono transition-colors ${
                              options.grainBlendMode === mode
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600'
                            }`}
                          >
                            {mode}
                          </button>
                        ))}
                      </div>
                    </div>

                    <SliderField
                      id="warp-slider"
                      label="كسر استقامة الحواف (Micro-Warp)"
                      value={options.microWarpPx}
                      min={0}
                      max={2}
                      step={0.1}
                      unit="px"
                      onChange={(v) => update('microWarpPx', v)}
                    />
                    <SliderField
                      id="sat-slider"
                      label="تعديل التشبع (Saturation)"
                      value={options.saturationShift}
                      min={-5}
                      max={5}
                      step={0.25}
                      unit="%"
                      onChange={(v) => update('saturationShift', v)}
                    />
                    <SliderField
                      id="contrast-slider"
                      label="تعديل التباين (Contrast)"
                      value={options.contrastShift}
                      min={-5}
                      max={5}
                      step={0.25}
                      unit="%"
                      onChange={(v) => update('contrastShift', v)}
                    />
                    <SliderField
                      id="hue-slider"
                      label="إزاحة الصبغة (Hue)"
                      value={options.hueShiftDeg}
                      min={-2}
                      max={2}
                      step={0.1}
                      unit="°"
                      onChange={(v) => update('hueShiftDeg', v)}
                    />
                    <SliderField
                      id="vignette-slider"
                      label="تظليل حواف خفيف (Vignette)"
                      value={options.vignetteStrength}
                      min={0}
                      max={4}
                      step={0.2}
                      unit="%"
                      onChange={(v) => update('vignetteStrength', v)}
                    />
                    <SliderField
                      id="paper-slider"
                      label="ملمس ورق شفاف (Paper)"
                      value={options.paperTextureStrength}
                      min={0}
                      max={2}
                      step={0.2}
                      unit="%"
                      onChange={(v) => update('paperTextureStrength', v)}
                    />
                  </>
                )}

                <label className="flex items-center gap-2 pt-1 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={options.preserveExactDimensions}
                    onChange={(e) =>
                      update('preserveExactDimensions', e.target.checked)
                    }
                    className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                  />
                  <span>الحفاظ على نفس الأبعاد النهائية بالبكسل</span>
                </label>
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
};

interface SliderFieldProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (val: number) => void;
}

const SliderField: React.FC<SliderFieldProps> = ({
  id,
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-xs">
      <label htmlFor={id} className="font-medium text-slate-700">
        {label}
      </label>
      <span className="font-mono tabular-nums text-slate-900">
        {value > 0 && min < 0 ? `+${value}` : value}
        {unit}
      </span>
    </div>
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="w-full accent-blue-700 cursor-pointer"
    />
  </div>
);
