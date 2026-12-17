import React from 'react';
import { Download } from 'lucide-react';

export type StudioView = 'studio' | 'audit' | 'cli' | 'docs';

interface TopBarProps {
  activeView: StudioView;
  onSelectView: (view: StudioView) => void;
  canDownload: boolean;
  hasFile: boolean;
  isProcessing: boolean;
  onPrimaryAction: () => void;
}

const NAV_ITEMS: Array<{ id: StudioView; label: string }> = [
  { id: 'studio', label: 'استوديو المعالجة' },
  { id: 'audit', label: 'تقرير التدقيق والـ Chunks' },
  { id: 'cli', label: 'أداة Python CLI' },
  { id: 'docs', label: 'التوثيق والتغييرات' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onSelectView,
  canDownload,
  hasFile,
  isProcessing,
  onPrimaryAction,
}) => {
  const ctaLabel = canDownload
    ? 'تحميل الملف النهائي'
    : hasFile
      ? isProcessing
        ? 'جاري المعالجة...'
        : 'معالجة وتنظيف الملف'
      : 'توليد عينة PNG اختبارية';

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectView('studio');
          }}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          AtelierClean
        </a>

        <nav
          aria-label="التنقل الرئيسي"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  active
                    ? 'border-blue-700 text-slate-900 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onPrimaryAction}
            disabled={isProcessing}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          >
            {canDownload && <Download className="h-4 w-4" aria-hidden="true" />}
            <span>{ctaLabel}</span>
          </button>
        </div>
      </div>

      <nav
        aria-label="التنقل للجوال"
        className="flex md:hidden items-center justify-between gap-2 border-t border-slate-100 px-3 py-2 text-xs font-medium text-slate-600"
      >
        {(
          [
            { id: 'studio', label: 'الاستوديو' },
            { id: 'audit', label: 'التدقيق' },
            { id: 'cli', label: 'Python CLI' },
            { id: 'docs', label: 'التوثيق' },
          ] as const
        ).map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 ${
                active
                  ? 'border-blue-700 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-600'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
};
