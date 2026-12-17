export type TargetProfile =
  | 'photoshop'
  | 'illustrator'
  | 'affinity'
  | 'inkscape'
  | 'procreate';

export type FileKind = 'png' | 'svg';

export type DesignCategory =
  | 'flat_vector'
  | 'typography'
  | 'illustration'
  | 'photorealistic'
  | 'hybrid';

export type AlphaMode =
  | 'transparent-subject'
  | 'white-solid-opaque'
  | 'opaque';

export interface ImageAnalysisMetrics {
  width: number;
  height: number;
  aspectRatio: number;
  uniqueColorsQuantized: number;
  flatnessRatio: number; // 0..1
  edgeSharpness: number; // Laplacian variance
  sharpEdgeRatio: number; // 0..1
  hasTextLikely: boolean;
  textAreaRatio: number; // 0..1
  noiseEstimate: number; // 0..255 scale
  alphaMode: AlphaMode;
  hasTrueTransparency: boolean;
  gradientTextureScore: number; // 0..1
}

export interface ClassificationResult {
  category: DesignCategory;
  labelAr: string;
  labelEn: string;
  confidence: number; // 0..1
  reasons: string[];
}

export interface GuardrailThresholds {
  minSsim: number;
  maxBytes: number;
  forbidRotation: boolean;
  forbidWarp: boolean;
  preferRgbOpaque: boolean;
}

export interface AutoPilotPlan {
  seed: number;
  analysis: ImageAnalysisMetrics;
  classification: ClassificationResult;
  recommendedProfile: TargetProfile;
  presetReason: string;
  options: HumanizeOptions;
  thresholds: GuardrailThresholds;
}

export interface AutoPilotAuditDetails {
  enabled: boolean;
  seed: number;
  analysis: ImageAnalysisMetrics;
  classification: ClassificationResult;
  presetReason: string;
  appliedParameters: {
    cropPercent: number;
    rotationDeg: number;
    grainStrength: number;
    grainBlendMode: 'overlay' | 'multiply';
    saturationShift: number;
    contrastShift: number;
    hueShiftDeg: number;
    microWarpPx: number;
    vignetteStrength: number;
    paperTextureStrength: number;
  };
  thresholds: GuardrailThresholds;
  retryCount: number;
  colorTypeOutput: 'RGB (ColorType 2)' | 'RGBA (ColorType 6)' | 'SVG';
  idatChunkMaxSize: number;
}

export interface ProfileDefinition {
  id: TargetProfile;
  label: string;
  vendor: string;
  supportedKinds: FileKind[];
  defaultDpi: 72 | 300;
  summary: string;
}

export interface HumanizeOptions {
  profile: TargetProfile;
  dpi: 72 | 300;
  enableVisualHumanization: boolean;
  cropPercent: number; // 0 to 1.5 (%)
  rotationDeg: number; // 0 to 1.2 (deg)
  grainStrength: number; // 0 to 3 (%)
  grainBlendMode: 'overlay' | 'multiply';
  saturationShift: number; // -5 to 5 (%)
  contrastShift: number; // -5 to 5 (%)
  hueShiftDeg: number; // -2 to 2 (deg)
  microWarpPx: number; // 0 to 2 (px)
  vignetteStrength: number; // 0 to 4 (%)
  paperTextureStrength: number; // 0 to 2 (%)
  preserveExactDimensions: boolean;
  convertWhiteOpaqueToRgb?: boolean;
  zlibLevel?: number;
  // Profile-specific toggles
  includeIllustratorXmp: boolean;
  affinityIncludeSoftwareTag: boolean;
  affinitySoftwareLabel: string;
  inkscapeDocName?: string;
  seed?: number;
}

export interface PngChunk {
  length: number;
  type: string;
  data: Uint8Array;
  crc: number;
  offset: number;
}

export interface MetadataEntry {
  source: string;
  key: string;
  valuePreview: string;
  category: 'ai-suspicious' | 'metadata' | 'profile' | 'technical';
  reason?: string;
}

export interface ChunkSummary {
  type: string;
  length: number;
  crcHex: string;
  status: 'kept' | 'removed' | 'injected' | 'reencoded';
  note: string;
}

export interface ImageDimensions {
  width: number;
  height: number;
}

export interface AuditReport {
  fileKind: FileKind;
  profile: TargetProfile;
  fileName: string;
  outputFileName: string;
  dimensionsBefore: ImageDimensions;
  dimensionsAfter: ImageDimensions;
  dpiBefore: number | null;
  dpiAfter: number;
  fileSizeBefore: number;
  fileSizeAfter: number;
  sha256Before: string;
  sha256After: string;
  ssimScore: number | null;
  alphaPreserved: boolean;
  aiIndicatorsDetected: number;
  removedMetadata: MetadataEntry[];
  injectedMetadata: MetadataEntry[];
  chunksBefore: ChunkSummary[];
  chunksAfter: ChunkSummary[];
  visualStepsApplied: string[];
  guardrailsTriggered: string[];
  processedAtIso: string;
  autoPilot?: AutoPilotAuditDetails;
}

export interface ProcessResult {
  outputBytes: Uint8Array;
  mimeType: 'image/png' | 'image/svg+xml';
  audit: AuditReport;
}
