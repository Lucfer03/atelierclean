import { useCallback, useEffect, useRef, useState } from 'react';
import { TopBar, StudioView } from './components/TopBar';
import { ControlSidebar } from './components/ControlSidebar';
import { BeforeAfterPreview } from './components/BeforeAfterPreview';
import { AuditReportView } from './components/AuditReportView';
import { CliAndDocsView } from './components/CliAndDocsView';
import {
  analyzeMediaAndBuildPlan,
  DEFAULT_HUMANIZE_OPTIONS,
  detectFileKind,
  getDefaultProfileForKind,
  processMediaFile,
} from './engine/processor';
import {
  createFlatVectorSamplePng,
  createSyntheticAiPng,
  createTypographySamplePng,
  isAiSuspicious,
  parsePngChunks,
  parseTextChunk,
} from './engine/pngEngine';
import { generateRandomSeed } from './engine/presetEngine';
import { createSyntheticAiSvg, extractSvgDimensions } from './engine/svgEngine';
import {
  AutoPilotPlan,
  FileKind,
  HumanizeOptions,
  ImageDimensions,
  ProcessResult,
} from './engine/types';

function makeBlobUrl(bytes: Uint8Array, mime: string): string {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return URL.createObjectURL(new Blob([copy.buffer], { type: mime }));
}

function countSvgAiIndicators(svgText: string): number {
  const markers = [
    'midjourney',
    'dall-e',
    'dalle',
    'gemini',
    'imagen',
    'stable diffusion',
    'comfyui',
    'trainedalgorithmicmedia',
    'c2pa',
    'synthid',
    'data-prompt',
    'data-model',
    'data-seed',
  ];
  const lower = svgText.toLowerCase();
  return markers.reduce((acc, m) => (lower.includes(m) ? acc + 1 : acc), 0);
}

export default function App() {
  const [activeView, setActiveView] = useState<StudioView>('studio');
  const [autoPilotEnabled, setAutoPilotEnabled] = useState<boolean>(true);
  const [randomizeSeedOnUpload, setRandomizeSeedOnUpload] = useState<boolean>(true);
  const [autoPilotPlan, setAutoPilotPlan] = useState<AutoPilotPlan | null>(null);
  const [options, setOptions] = useState<HumanizeOptions>(DEFAULT_HUMANIZE_OPTIONS);

  const [sourceBytes, setSourceBytes] = useState<Uint8Array | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileKind, setFileKind] = useState<FileKind | null>(null);
  const [beforeDims, setBeforeDims] = useState<ImageDimensions | null>(null);
  const [preScanAiCount, setPreScanAiCount] = useState<number>(0);

  const [beforeUrl, setBeforeUrl] = useState<string | null>(null);
  const [afterUrl, setAfterUrl] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessResult | null>(null);
  const [outputPreviewText, setOutputPreviewText] = useState<string | null>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const beforeUrlRef = useRef<string | null>(null);
  const afterUrlRef = useRef<string | null>(null);
  const analysisSeqRef = useRef<number>(0);
  const autoPilotEnabledRef = useRef<boolean>(autoPilotEnabled);
  autoPilotEnabledRef.current = autoPilotEnabled;

  useEffect(() => {
    return () => {
      if (beforeUrlRef.current) URL.revokeObjectURL(beforeUrlRef.current);
      if (afterUrlRef.current) URL.revokeObjectURL(afterUrlRef.current);
    };
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [activeView]);

  const loadRawBytes = useCallback(
    async (bytes: Uint8Array, name: string, explicitSeed?: number): Promise<AutoPilotPlan | null> => {
      setErrorMessage(null);
      const seq = ++analysisSeqRef.current;

      try {
        const kind = detectFileKind(bytes, name);
        let dims: ImageDimensions;
        let aiCount = 0;

        if (kind === 'png') {
          const parsed = parsePngChunks(bytes);
          dims = { width: parsed.width, height: parsed.height };
          for (const ch of parsed.chunks) {
            if (
              ch.type === 'tEXt' ||
              ch.type === 'iTXt' ||
              ch.type === 'zTXt' ||
              ch.type === 'eXIf' ||
              ch.type === 'caBX' ||
              ch.type === 'jUMD'
            ) {
              const txt =
                ch.type === 'eXIf' || ch.type === 'caBX' || ch.type === 'jUMD'
                  ? {
                      key: ch.type,
                      value: new TextDecoder('utf-8', { fatal: false }).decode(ch.data),
                    }
                  : parseTextChunk(ch);
              if (isAiSuspicious(txt.key, txt.value, ch.type).suspicious) {
                aiCount++;
              }
            }
          }
        } else {
          const svgStr = new TextDecoder().decode(bytes);
          dims = extractSvgDimensions(svgStr);
          aiCount = countSvgAiIndicators(svgStr);
        }

        const nextMime = kind === 'png' ? 'image/png' : 'image/svg+xml';
        const nextUrl = makeBlobUrl(bytes, nextMime);

        if (beforeUrlRef.current) URL.revokeObjectURL(beforeUrlRef.current);
        beforeUrlRef.current = nextUrl;
        setBeforeUrl(nextUrl);

        if (afterUrlRef.current) {
          URL.revokeObjectURL(afterUrlRef.current);
          afterUrlRef.current = null;
        }
        setAfterUrl(null);

        setSourceBytes(bytes);
        setFileName(name);
        setFileKind(kind);
        setBeforeDims(dims);
        setPreScanAiCount(aiCount);
        setResult(null);
        setOutputPreviewText(null);
        setAutoPilotPlan(null);
        setActiveView('studio');

        const seedForFile =
          explicitSeed ?? (randomizeSeedOnUpload ? generateRandomSeed() : options.seed ?? 74219);

        const plan = await analyzeMediaAndBuildPlan(bytes, name, seedForFile);
        if (analysisSeqRef.current !== seq) {
          return null;
        }

        setAutoPilotPlan(plan);
        setOptions((prev) => {
          if (autoPilotEnabledRef.current) {
            return plan.options;
          }
          const isCurrentCompatible =
            kind === 'png'
              ? prev.profile === 'photoshop' ||
                prev.profile === 'affinity' ||
                prev.profile === 'procreate'
              : prev.profile === 'illustrator' || prev.profile === 'inkscape';
          return {
            ...prev,
            seed: plan.seed,
            profile: isCurrentCompatible ? prev.profile : getDefaultProfileForKind(kind),
          };
        });

        return plan;
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'تعذر قراءة الملف المحدد.'
        );
        return null;
      }
    },
    [options.seed, randomizeSeedOnUpload]
  );

  const handleFileSelected = useCallback(
    async (file: File) => {
      try {
        const buf = await file.arrayBuffer();
        await loadRawBytes(new Uint8Array(buf), file.name);
      } catch {
        setErrorMessage('تعذر قراءة بيانات الملف من المتصفح.');
      }
    },
    [loadRawBytes]
  );

  const runProcessing = useCallback(
    async (
      bytesOverride?: Uint8Array,
      nameOverride?: string,
      optsOverride?: HumanizeOptions,
      planOverride?: AutoPilotPlan | null
    ) => {
      const targetBytes = bytesOverride ?? sourceBytes;
      const targetName = nameOverride ?? fileName;
      const activePlan = planOverride !== undefined ? planOverride : autoPilotPlan;
      const activeOpts = optsOverride ?? options;
      if (!targetBytes || !targetName) return;

      setIsProcessing(true);
      setErrorMessage(null);
      try {
        const res = await processMediaFile(targetBytes, targetName, activeOpts, undefined, {
          autoPilotPlan: activePlan ?? undefined,
          autoPilotEnabled,
        });
        const outUrl = makeBlobUrl(res.outputBytes, res.mimeType);
        if (afterUrlRef.current) URL.revokeObjectURL(afterUrlRef.current);
        afterUrlRef.current = outUrl;
        setAfterUrl(outUrl);
        setResult(res);

        if (res.audit.fileKind === 'svg') {
          setOutputPreviewText(new TextDecoder().decode(res.outputBytes));
        } else {
          const parsedOut = parsePngChunks(res.outputBytes);
          const xmpChunk = parsedOut.chunks.find((c) => c.type === 'iTXt');
          setOutputPreviewText(
            xmpChunk
              ? parseTextChunk(xmpChunk).value
              : 'Profile Procreate: لا توجد مقاطع XMP أو Software (تم حقن pHYs فقط).'
          );
        }
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'حدث خطأ أثناء معالجة الملف.'
        );
      } finally {
        setIsProcessing(false);
      }
    },
    [sourceBytes, fileName, autoPilotPlan, options, autoPilotEnabled]
  );

  const handleRerollSeed = useCallback(async () => {
    const nextSeed = generateRandomSeed();
    if (sourceBytes && fileName) {
      const seq = ++analysisSeqRef.current;
      try {
        const plan = await analyzeMediaAndBuildPlan(sourceBytes, fileName, nextSeed);
        if (analysisSeqRef.current !== seq) return;
        setAutoPilotPlan(plan);
        setOptions((prev) =>
          autoPilotEnabledRef.current ? plan.options : { ...prev, seed: plan.seed }
        );
        if (afterUrlRef.current) {
          URL.revokeObjectURL(afterUrlRef.current);
          afterUrlRef.current = null;
        }
        setAfterUrl(null);
        setResult(null);
        setOutputPreviewText(null);
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'تعذر تحديث Seed للملف الحالي.'
        );
      }
    } else {
      setOptions((prev) => ({ ...prev, seed: nextSeed }));
    }
  }, [sourceBytes, fileName]);

  const handleToggleAutoPilot = useCallback(
    (enabled: boolean) => {
      setAutoPilotEnabled(enabled);
      if (enabled && autoPilotPlan) {
        setOptions(autoPilotPlan.options);
      }
    },
    [autoPilotPlan]
  );

  const handleGenerateFlatSample = useCallback(() => {
    const sample = createFlatVectorSamplePng(640, 640);
    void loadRawBytes(sample, 'ai_flat_mascot_sample.png');
  }, [loadRawBytes]);

  const handleGenerateTypoSample = useCallback(() => {
    const sample = createTypographySamplePng(640, 400);
    void loadRawBytes(sample, 'ai_typography_poster_sample.png');
  }, [loadRawBytes]);

  const handleGenerateComplexSample = useCallback(() => {
    const sample = createSyntheticAiPng(640, 640);
    void loadRawBytes(sample, 'ai_complex_3d_sample.png');
  }, [loadRawBytes]);

  const handleGenerateSampleSvg = useCallback(() => {
    const sample = createSyntheticAiSvg();
    void loadRawBytes(sample, 'ai_vector_emblem_sample.svg');
  }, [loadRawBytes]);

  const handleDownloadOutput = useCallback(() => {
    if (!result) return;
    const url = makeBlobUrl(result.outputBytes, result.mimeType);
    const a = document.createElement('a');
    a.href = url;
    a.download = result.audit.outputFileName;
    a.click();
    URL.revokeObjectURL(url);
  }, [result]);

  const handleDownloadJsonAudit = useCallback(() => {
    if (!result) return;
    const jsonBytes = new TextEncoder().encode(JSON.stringify(result.audit, null, 2));
    const url = makeBlobUrl(jsonBytes, 'application/json');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${result.audit.outputFileName}.audit.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [result]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1' && !sourceBytes) {
      const sample = createFlatVectorSamplePng(640, 640);
      void (async () => {
        const plan = await loadRawBytes(sample, 'ai_flat_mascot_sample.png', 74219);
        if (plan) {
          await runProcessing(sample, 'ai_flat_mascot_sample.png', plan.options, plan);
        }
      })();
    }
  }, [loadRawBytes, runProcessing, sourceBytes]);

  const handleTopPrimaryAction = () => {
    if (result) {
      handleDownloadOutput();
    } else if (sourceBytes) {
      void runProcessing();
    } else {
      handleGenerateFlatSample();
    }
  };

  return (
    <div id="top" className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <TopBar
        activeView={activeView}
        onSelectView={setActiveView}
        canDownload={Boolean(result)}
        hasFile={Boolean(sourceBytes)}
        isProcessing={isProcessing}
        onPrimaryAction={handleTopPrimaryAction}
      />

      <main className="flex-1 mx-auto w-full max-w-[1440px]">
        {activeView === 'studio' && (
          <div className="flex flex-col lg:flex-row min-h-[calc(100vh-61px)]">
            <ControlSidebar
              autoPilotEnabled={autoPilotEnabled}
              randomizeSeedOnUpload={randomizeSeedOnUpload}
              autoPilotPlan={autoPilotPlan}
              options={options}
              fileKind={fileKind}
              hasFile={Boolean(sourceBytes)}
              isProcessing={isProcessing}
              onToggleAutoPilot={handleToggleAutoPilot}
              onToggleRandomizeSeed={setRandomizeSeedOnUpload}
              onRerollSeed={() => void handleRerollSeed()}
              onChangeOptions={setOptions}
              onResetOptions={() => {
                if (autoPilotEnabled && autoPilotPlan) {
                  setOptions(autoPilotPlan.options);
                } else {
                  setOptions({
                    ...DEFAULT_HUMANIZE_OPTIONS,
                    profile: fileKind
                      ? getDefaultProfileForKind(fileKind)
                      : DEFAULT_HUMANIZE_OPTIONS.profile,
                  });
                }
              }}
              onFileSelected={handleFileSelected}
              onGenerateFlatSample={handleGenerateFlatSample}
              onGenerateTypoSample={handleGenerateTypoSample}
              onGenerateComplexSample={handleGenerateComplexSample}
              onGenerateSampleSvg={handleGenerateSampleSvg}
              onProcess={() => void runProcessing()}
            />

            <BeforeAfterPreview
              fileName={fileName}
              fileKind={fileKind}
              fileSize={sourceBytes?.length ?? 0}
              beforeDimensions={beforeDims}
              preScanAiCount={preScanAiCount}
              autoPilotPlan={autoPilotPlan}
              autoPilotEnabled={autoPilotEnabled}
              beforeUrl={beforeUrl}
              afterUrl={afterUrl}
              audit={result?.audit ?? null}
              errorMessage={errorMessage}
              onFileSelected={handleFileSelected}
              onGenerateFlatSample={handleGenerateFlatSample}
              onGenerateTypoSample={handleGenerateTypoSample}
              onGenerateComplexSample={handleGenerateComplexSample}
              onGenerateSampleSvg={handleGenerateSampleSvg}
              onRunAutoPilot={() => void runProcessing()}
              onDownloadOutput={handleDownloadOutput}
              onDownloadJsonAudit={handleDownloadJsonAudit}
              onOpenAudit={() => setActiveView('audit')}
            />
          </div>
        )}

        {activeView === 'audit' && (
          <AuditReportView
            audit={result?.audit ?? null}
            outputPreviewText={outputPreviewText}
            onBackToStudio={() => setActiveView('studio')}
            onDownloadOutput={handleDownloadOutput}
            onDownloadJsonAudit={handleDownloadJsonAudit}
          />
        )}

        {(activeView === 'cli' || activeView === 'docs') && (
          <CliAndDocsView
            mode={activeView}
            options={options}
            fileName={fileName}
            autoPilotEnabled={autoPilotEnabled}
          />
        )}
      </main>
    </div>
  );
}
