import { unzlibSync, zlibSync } from 'fflate';
import { crc32Chunk, formatHex32 } from './crc32';
import { buildIccpChunkData } from './iccProfile';
import {
  ChunkSummary,
  ImageDimensions,
  MetadataEntry,
  PngChunk,
  TargetProfile,
} from './types';
import { buildAffinityXmpPacket, buildPhotoshopXmpPacket } from './xmpProfiles';

export const PNG_SIGNATURE = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

const AI_DETECTION_PATTERNS = [
  'prompt',
  'negative prompt',
  'parameters',
  'model',
  'seed',
  'workflow',
  'comfyui',
  'stable diffusion',
  'automatic1111',
  'midjourney',
  'dall-e',
  'dalle',
  'gemini',
  'imagen',
  'synthid',
  'stablesignature',
  'c2pa',
  'jumbf',
  'trainedalgorithmicmedia',
  'digitalalgorithmic',
  'aigc',
  'steps:',
  'sampler:',
  'cfg scale',
];

const METADATA_STRIP_CHUNKS = new Set([
  'tEXt',
  'iTXt',
  'zTXt',
  'eXIf',
  'caBX',
  'jUMD',
  'tIME',
  'pHYs',
]);

function readU32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0
  );
}

function writeU32BE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

export function isPngBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 33) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

export interface ParsedPng {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  hasAlpha: boolean;
  dpi: number | null;
  chunks: PngChunk[];
}

export function parsePngChunks(bytes: Uint8Array): ParsedPng {
  if (!isPngBytes(bytes)) {
    throw new Error('ملف غير صالح: ترويسة PNG Magic Signature مفقودة أو تالفة.');
  }

  const chunks: PngChunk[] = [];
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  let dpi: number | null = null;
  let sawIhdr = false;
  let sawIend = false;

  while (offset + 12 <= bytes.length) {
    const length = readU32BE(bytes, offset);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7]
    );

    if (offset + 12 + length > bytes.length) {
      throw new Error(`تلف في بنية PNG عند الـ Chunk "${type}" (الطول يتجاوز حجم الملف).`);
    }

    const data = bytes.slice(offset + 8, offset + 8 + length);
    const crc = readU32BE(bytes, offset + 8 + length);

    chunks.push({ length, type, data, crc, offset });

    if (type === 'IHDR' && length >= 13) {
      sawIhdr = true;
      width = readU32BE(data, 0);
      height = readU32BE(data, 4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'pHYs' && length >= 9) {
      const ppmX = readU32BE(data, 0);
      const unit = data[8];
      if (unit === 1 && ppmX > 0) {
        dpi = Math.round(ppmX * 0.0254);
      }
    } else if (type === 'IEND') {
      sawIend = true;
      offset += 12 + length;
      break;
    }

    offset += 12 + length;
  }

  if (!sawIhdr || width <= 0 || height <= 0) {
    throw new Error('ملف PNG غير صالح: لم يتم العثور على IHDR بأبعاد صحيحة.');
  }
  if (!sawIend) {
    throw new Error('ملف PNG غير مكتمل: تذييل IEND مفقود.');
  }

  const hasAlpha =
    colorType === 4 ||
    colorType === 6 ||
    chunks.some((c) => c.type === 'tRNS');

  return { width, height, bitDepth, colorType, hasAlpha, dpi, chunks };
}

function decodeLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

export function parseTextChunk(chunk: PngChunk): { key: string; value: string } {
  const d = chunk.data;
  if (chunk.type === 'tEXt') {
    const nullIdx = d.indexOf(0);
    if (nullIdx === -1) return { key: 'unknown', value: decodeLatin1(d) };
    return {
      key: decodeLatin1(d.slice(0, nullIdx)),
      value: decodeLatin1(d.slice(nullIdx + 1)),
    };
  }
  if (chunk.type === 'zTXt') {
    const nullIdx = d.indexOf(0);
    if (nullIdx === -1) return { key: 'unknown', value: '' };
    const key = decodeLatin1(d.slice(0, nullIdx));
    const compressed = d.slice(nullIdx + 2);
    try {
      const raw = unzlibSync(compressed);
      return { key, value: decodeLatin1(raw) };
    } catch {
      return { key, value: '[compressed zTXt payload]' };
    }
  }
  if (chunk.type === 'iTXt') {
    const nullIdx = d.indexOf(0);
    if (nullIdx === -1) return { key: 'unknown', value: decodeUtf8(d) };
    const key = decodeLatin1(d.slice(0, nullIdx));
    const compFlag = d[nullIdx + 1] ?? 0;
    // Skip compression method, language tag, translated keyword
    let pos = nullIdx + 3;
    const langEnd = d.indexOf(0, pos);
    pos = langEnd === -1 ? pos : langEnd + 1;
    const transEnd = d.indexOf(0, pos);
    pos = transEnd === -1 ? pos : transEnd + 1;
    const textBytes = d.slice(pos);
    if (compFlag === 1) {
      try {
        return { key, value: decodeUtf8(unzlibSync(textBytes)) };
      } catch {
        return { key, value: '[compressed iTXt payload]' };
      }
    }
    return { key, value: decodeUtf8(textBytes) };
  }
  return { key: chunk.type, value: decodeUtf8(d.slice(0, 256)) };
}

export function isAiSuspicious(key: string, value: string, chunkType: string): {
  suspicious: boolean;
  reason?: string;
} {
  if (chunkType === 'caBX' || chunkType === 'jUMD') {
    return { suspicious: true, reason: 'C2PA / JUMBF Content Credentials chunk' };
  }
  const combined = `${key}\n${value}`.toLowerCase();
  for (const pat of AI_DETECTION_PATTERNS) {
    if (combined.includes(pat)) {
      return { suspicious: true, reason: `Contains AI marker "${pat}"` };
    }
  }
  if (chunkType === 'eXIf') {
    return { suspicious: true, reason: 'EXIF block stripped to prevent camera/AI provenance leaks' };
  }
  return { suspicious: false };
}

export function buildPngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeU32BE(out, 0, data.length);
  for (let i = 0; i < 4; i++) {
    out[4 + i] = type.charCodeAt(i) & 0xff;
  }
  out.set(data, 8);
  const crc = crc32Chunk(type, data);
  writeU32BE(out, 8 + data.length, crc);
  return out;
}

export function buildPhysChunkData(dpi: 72 | 300): Uint8Array {
  const ppm = Math.round(dpi / 0.0254); // 300 DPI => 11811 px/m, 72 DPI => 2835 px/m
  const data = new Uint8Array(9);
  writeU32BE(data, 0, ppm);
  writeU32BE(data, 4, ppm);
  data[8] = 1; // meters
  return data;
}

export function buildItxtChunkData(keyword: string, text: string): Uint8Array {
  const enc = new TextEncoder();
  const keyBytes = enc.encode(keyword);
  const textBytes = enc.encode(text);
  // keyword + \0 + compFlag(0) + compMethod(0) + lang(\0) + trans(\0) + utf8 text
  const out = new Uint8Array(keyBytes.length + 5 + textBytes.length);
  out.set(keyBytes, 0);
  out[keyBytes.length] = 0;
  out[keyBytes.length + 1] = 0; // uncompressed
  out[keyBytes.length + 2] = 0;
  out[keyBytes.length + 3] = 0; // empty language tag
  out[keyBytes.length + 4] = 0; // empty translated keyword
  out.set(textBytes, keyBytes.length + 5);
  return out;
}

export function buildTextChunkData(keyword: string, text: string): Uint8Array {
  const enc = new TextEncoder();
  const keyBytes = enc.encode(keyword);
  const textBytes = enc.encode(text);
  const out = new Uint8Array(keyBytes.length + 1 + textBytes.length);
  out.set(keyBytes, 0);
  out[keyBytes.length] = 0;
  out.set(textBytes, keyBytes.length + 1);
  return out;
}

export interface PngProcessConfig {
  profile: TargetProfile;
  dpi: 72 | 300;
  affinityIncludeSoftwareTag: boolean;
  affinitySoftwareLabel: string;
  reencodedPngBytes?: Uint8Array;
  originalParsed?: ParsedPng;
}

export function rebuildPngWithProfile(
  sourcePngBytes: Uint8Array,
  config: PngProcessConfig
): {
  outputBytes: Uint8Array;
  removedMetadata: MetadataEntry[];
  injectedMetadata: MetadataEntry[];
  chunksBefore: ChunkSummary[];
  chunksAfter: ChunkSummary[];
  dimensionsBefore: ImageDimensions;
  dimensionsAfter: ImageDimensions;
  dpiBefore: number | null;
  alphaPreserved: boolean;
} {
  const origParsed = config.originalParsed ?? parsePngChunks(sourcePngBytes);
  const activeParsed = config.reencodedPngBytes
    ? parsePngChunks(config.reencodedPngBytes)
    : origParsed;

  const removedMetadata: MetadataEntry[] = [];
  const injectedMetadata: MetadataEntry[] = [];
  const chunksBefore: ChunkSummary[] = [];
  const chunksAfter: ChunkSummary[] = [];

  let existingIccp: PngChunk | null = null;
  const keptCriticalAndDataChunks: PngChunk[] = [];

  // Audit original chunks
  for (const chunk of origParsed.chunks) {
    const crcHex = formatHex32(chunk.crc);
    if (
      chunk.type === 'tEXt' ||
      chunk.type === 'iTXt' ||
      chunk.type === 'zTXt' ||
      chunk.type === 'eXIf' ||
      chunk.type === 'caBX' ||
      chunk.type === 'jUMD'
    ) {
      const parsedText =
        chunk.type === 'eXIf'
          ? { key: 'EXIF', value: `${chunk.length} bytes binary EXIF/IPTC` }
          : chunk.type === 'caBX' || chunk.type === 'jUMD'
            ? { key: chunk.type, value: `${chunk.length} bytes C2PA/JUMBF manifest` }
            : parseTextChunk(chunk);
      const check = isAiSuspicious(parsedText.key, parsedText.value, chunk.type);
      removedMetadata.push({
        source: `PNG:${chunk.type}`,
        key: parsedText.key,
        valuePreview:
          parsedText.value.length > 140
            ? parsedText.value.slice(0, 140) + '...'
            : parsedText.value,
        category: check.suspicious ? 'ai-suspicious' : 'metadata',
        reason: check.reason ?? 'Stripped existing metadata chunk for clean output',
      });
      chunksBefore.push({
        type: chunk.type,
        length: chunk.length,
        crcHex,
        status: 'removed',
        note: check.suspicious ? `AI/Provenance: ${parsedText.key}` : `Old metadata: ${parsedText.key}`,
      });
      continue;
    }

    if (METADATA_STRIP_CHUNKS.has(chunk.type)) {
      chunksBefore.push({
        type: chunk.type,
        length: chunk.length,
        crcHex,
        status: 'removed',
        note: 'Replaced or sanitized',
      });
      continue;
    }

    if (chunk.type === 'iCCP' || chunk.type === 'sRGB' || chunk.type === 'gAMA' || chunk.type === 'cHRM') {
      if (chunk.type === 'iCCP') {
        existingIccp = chunk;
      }
      chunksBefore.push({
        type: chunk.type,
        length: chunk.length,
        crcHex,
        status: config.profile === 'procreate' ? 'removed' : 'kept',
        note: 'Color space chunk',
      });
      continue;
    }

    chunksBefore.push({
      type: chunk.type,
      length: chunk.length,
      crcHex,
      status: config.reencodedPngBytes && chunk.type === 'IDAT' ? 'reencoded' : 'kept',
      note:
        chunk.type === 'IHDR'
          ? `${origParsed.width}x${origParsed.height}`
          : chunk.type === 'IDAT'
            ? 'Pixel payload'
            : 'Structural chunk',
    });
  }

  // Collect structural chunks from activeParsed (either original or re-encoded pixels)
  for (const chunk of activeParsed.chunks) {
    if (
      chunk.type === 'IHDR' ||
      chunk.type === 'PLTE' ||
      chunk.type === 'tRNS' ||
      chunk.type === 'IDAT'
    ) {
      keptCriticalAndDataChunks.push(chunk);
    }
  }

  const ihdrChunk = keptCriticalAndDataChunks.find((c) => c.type === 'IHDR');
  if (!ihdrChunk) {
    throw new Error('تعذر العثور على IHDR بعد إعادة البناء.');
  }

  const ancillaryBeforePlte: Array<{ type: string; data: Uint8Array; note: string }> = [];

  // Profile-specific chunk injection
  if (config.profile === 'photoshop') {
    const iccpData = existingIccp ? existingIccp.data : buildIccpChunkData('sRGB IEC61966-2.1');
    ancillaryBeforePlte.push({
      type: 'iCCP',
      data: iccpData,
      note: 'sRGB IEC61966-2.1 ICC profile',
    });
    injectedMetadata.push({
      source: 'PNG:iCCP',
      key: 'Profile Name',
      valuePreview: 'sRGB IEC61966-2.1 (zlib ICC v2.1)',
      category: 'profile',
    });

    const physData = buildPhysChunkData(config.dpi);
    ancillaryBeforePlte.push({
      type: 'pHYs',
      data: physData,
      note: `${config.dpi} DPI (${Math.round(config.dpi / 0.0254)} px/m)`,
    });
    injectedMetadata.push({
      source: 'PNG:pHYs',
      key: 'Resolution',
      valuePreview: `${config.dpi} DPI (${Math.round(config.dpi / 0.0254)} px/m)`,
      category: 'technical',
    });

    const xmp = buildPhotoshopXmpPacket();
    ancillaryBeforePlte.push({
      type: 'iTXt',
      data: buildItxtChunkData('XML:com.adobe.xmp', xmp),
      note: 'Adobe Photoshop 2024 XMP Packet',
    });
    injectedMetadata.push({
      source: 'PNG:iTXt',
      key: 'XML:com.adobe.xmp',
      valuePreview: 'CreatorTool="Adobe Photoshop 2024" · History=["created","saved"]',
      category: 'profile',
    });
  } else if (config.profile === 'affinity') {
    const iccpData = existingIccp ? existingIccp.data : buildIccpChunkData('sRGB IEC61966-2.1');
    ancillaryBeforePlte.push({
      type: 'iCCP',
      data: iccpData,
      note: 'sRGB IEC61966-2.1 ICC profile',
    });
    injectedMetadata.push({
      source: 'PNG:iCCP',
      key: 'Profile Name',
      valuePreview: 'sRGB IEC61966-2.1',
      category: 'profile',
    });

    ancillaryBeforePlte.push({
      type: 'pHYs',
      data: buildPhysChunkData(config.dpi),
      note: `${config.dpi} DPI`,
    });
    injectedMetadata.push({
      source: 'PNG:pHYs',
      key: 'Resolution',
      valuePreview: `${config.dpi} DPI`,
      category: 'technical',
    });

    const affXmp = buildAffinityXmpPacket(
      config.affinityIncludeSoftwareTag,
      config.affinitySoftwareLabel
    );
    ancillaryBeforePlte.push({
      type: 'iTXt',
      data: buildItxtChunkData('XML:com.adobe.xmp', affXmp),
      note: config.affinityIncludeSoftwareTag
        ? `Technical XMP (${config.affinitySoftwareLabel})`
        : 'Technical XMP (no software signature)',
    });
    injectedMetadata.push({
      source: 'PNG:iTXt',
      key: 'XML:com.adobe.xmp',
      valuePreview: config.affinityIncludeSoftwareTag
        ? `CreatorTool="${config.affinitySoftwareLabel}"`
        : 'Clean technical XMP (Software omitted)',
      category: 'profile',
    });
  } else if (config.profile === 'procreate') {
    // Procreate: pHYs only (72 or 300 DPI). Strictly NO Software field and NO XMP.
    ancillaryBeforePlte.push({
      type: 'pHYs',
      data: buildPhysChunkData(config.dpi),
      note: `${config.dpi} DPI (Procreate profile)`,
    });
    injectedMetadata.push({
      source: 'PNG:pHYs',
      key: 'Resolution',
      valuePreview: `${config.dpi} DPI (No Software / No XMP)`,
      category: 'technical',
    });
  }

  // Assemble final PNG chunk sequence: IHDR -> ancillary(iCCP, pHYs, iTXt) -> PLTE -> tRNS -> IDAT... -> IEND
  const orderedChunks: Array<{ type: string; data: Uint8Array; status: ChunkSummary['status']; note: string }> = [
    {
      type: 'IHDR',
      data: ihdrChunk.data,
      status: 'kept',
      note: `${activeParsed.width}x${activeParsed.height}`,
    },
  ];

  for (const anc of ancillaryBeforePlte) {
    orderedChunks.push({
      type: anc.type,
      data: anc.data,
      status: 'injected',
      note: anc.note,
    });
  }

  for (const c of keptCriticalAndDataChunks) {
    if (c.type === 'IHDR') continue;
    orderedChunks.push({
      type: c.type,
      data: c.data,
      status: config.reencodedPngBytes && c.type === 'IDAT' ? 'reencoded' : 'kept',
      note: c.type === 'IDAT' ? 'Clean pixel payload' : 'Structural chunk',
    });
  }

  orderedChunks.push({
    type: 'IEND',
    data: new Uint8Array(0),
    status: 'kept',
    note: 'End of PNG',
  });

  const encodedChunks = orderedChunks.map((item) => {
    const rawChunk = buildPngChunk(item.type, item.data);
    const crc = readU32BE(rawChunk, 8 + item.data.length);
    chunksAfter.push({
      type: item.type,
      length: item.data.length,
      crcHex: formatHex32(crc),
      status: item.status,
      note: item.note,
    });
    return rawChunk;
  });

  const totalBytes =
    8 + encodedChunks.reduce((sum, arr) => sum + arr.length, 0);
  const outputBytes = new Uint8Array(totalBytes);
  outputBytes.set(PNG_SIGNATURE, 0);
  let pos = 8;
  for (const chunkBytes of encodedChunks) {
    outputBytes.set(chunkBytes, pos);
    pos += chunkBytes.length;
  }

  return {
    outputBytes,
    removedMetadata,
    injectedMetadata,
    chunksBefore,
    chunksAfter,
    dimensionsBefore: { width: origParsed.width, height: origParsed.height },
    dimensionsAfter: { width: activeParsed.width, height: activeParsed.height },
    dpiBefore: origParsed.dpi,
    alphaPreserved: activeParsed.hasAlpha === origParsed.hasAlpha || !origParsed.hasAlpha,
  };
}

export const IDAT_CHUNK_MAX_SIZE = 65536;

export interface PngEncodeOptions {
  colorType?: 2 | 6;
  zlibLevel?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  maxIdatChunkSize?: number;
}

/**
 * Pure TypeScript PNG encoder supporting RGB (ColorType 2) and RGBA (ColorType 6),
 * adaptive Sub/None scanline filtering, configurable zlib compression level (6..9),
 * and 65536-byte IDAT chunk splitting.
 */
export function encodeRgbaToPngBytes(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  encodeOpts: PngEncodeOptions = {}
): Uint8Array {
  const colorType: 2 | 6 = encodeOpts.colorType ?? 6;
  const zlibLevel = encodeOpts.zlibLevel ?? 6;
  const maxIdatSize = encodeOpts.maxIdatChunkSize ?? IDAT_CHUNK_MAX_SIZE;
  const bpp = colorType === 2 ? 3 : 4;

  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, width);
  writeU32BE(ihdr, 4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = colorType; // 2 = RGB, 6 = RGBA
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // adaptive filter
  ihdr[12] = 0; // no interlace

  const stride = width * bpp;
  const raw = new Uint8Array((stride + 1) * height);
  const rowBytes = new Uint8Array(stride);
  const subBytes = new Uint8Array(stride);

  for (let y = 0; y < height; y++) {
    const rowOut = y * (stride + 1);
    const rowInRgba = y * width * 4;

    if (colorType === 2) {
      for (let x = 0; x < width; x++) {
        const s = rowInRgba + x * 4;
        const d = x * 3;
        rowBytes[d] = rgba[s];
        rowBytes[d + 1] = rgba[s + 1];
        rowBytes[d + 2] = rgba[s + 2];
      }
    } else {
      rowBytes.set(rgba.subarray(rowInRgba, rowInRgba + stride));
    }

    // Compare Filter 0 (None) vs Filter 1 (Sub) sum of absolute values to pick better compression
    let scoreNone = 0;
    let scoreSub = 0;
    for (let i = 0; i < stride; i++) {
      const curr = rowBytes[i];
      const left = i >= bpp ? rowBytes[i - bpp] : 0;
      const diff = (curr - left) & 0xff;
      subBytes[i] = diff;
      scoreNone += curr < 128 ? curr : 256 - curr;
      scoreSub += diff < 128 ? diff : 256 - diff;
    }

    if (scoreSub < scoreNone) {
      raw[rowOut] = 1; // Sub filter
      raw.set(subBytes, rowOut + 1);
    } else {
      raw[rowOut] = 0; // None filter
      raw.set(rowBytes, rowOut + 1);
    }
  }

  const idatPayload = zlibSync(raw, { level: zlibLevel });
  const ihdrChunk = buildPngChunk('IHDR', ihdr);

  const idatChunks: Uint8Array[] = [];
  for (let off = 0; off < idatPayload.length; off += maxIdatSize) {
    const slice = idatPayload.subarray(off, Math.min(idatPayload.length, off + maxIdatSize));
    idatChunks.push(buildPngChunk('IDAT', slice));
  }
  if (idatChunks.length === 0) {
    idatChunks.push(buildPngChunk('IDAT', new Uint8Array(0)));
  }

  const iendChunk = buildPngChunk('IEND', new Uint8Array(0));
  const idatTotalLen = idatChunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(8 + ihdrChunk.length + idatTotalLen + iendChunk.length);
  out.set(PNG_SIGNATURE, 0);
  let p = 8;
  out.set(ihdrChunk, p);
  p += ihdrChunk.length;
  for (const chunk of idatChunks) {
    out.set(chunk, p);
    p += chunk.length;
  }
  out.set(iendChunk, p);
  return out;
}

function attachSyntheticAiChunks(basePng: Uint8Array, promptLabel: string): Uint8Array {
  const parsed = parsePngChunks(basePng);
  const ihdr = parsed.chunks.find((c) => c.type === 'IHDR')!;
  const idats = parsed.chunks.filter((c) => c.type === 'IDAT');

  const aiChunks = [
    buildPngChunk('IHDR', ihdr.data),
    buildPngChunk(
      'tEXt',
      buildTextChunkData(
        'parameters',
        `${promptLabel}\nSteps: 28, Sampler: Euler a, CFG scale: 7, Seed: 391847201, Model: sd_xl_base_1.0`
      )
    ),
    buildPngChunk(
      'tEXt',
      buildTextChunkData(
        'workflow',
        '{"nodes":[{"id":1,"type":"ComfyUI_KSampler","seed":391847201}]}'
      )
    ),
    buildPngChunk(
      'iTXt',
      buildItxtChunkData(
        'XML:com.adobe.xmp',
        '<x:xmpmeta><rdf:Description iptcExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia" xmp:CreatorTool="Gemini Imagen 3"/></x:xmpmeta>'
      )
    ),
    buildPngChunk(
      'eXIf',
      new TextEncoder().encode('Exif\0\0trainedAlgorithmicMedia SynthID-watermark-test')
    ),
    buildPngChunk(
      'caBX',
      new TextEncoder().encode('jumb\0c2pa.manifest.ai.generated')
    ),
    ...idats.map((c) => buildPngChunk('IDAT', c.data)),
    buildPngChunk('IEND', new Uint8Array(0)),
  ];

  const total = 8 + aiChunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  out.set(PNG_SIGNATURE, 0);
  let offset = 8;
  for (const c of aiChunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Generates a Flat Vector / Cartoon Mascot sample on crisp white background (tests ColorType 2 & flat_vector).
 */
export function createFlatVectorSamplePng(width = 640, height = 640): Uint8Array {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const dx = (x - width / 2) / (width * 0.34);
      const dy = (y - height / 2) / (height * 0.34);
      const dist = Math.hypot(dx, dy);

      let r = 255;
      let g = 255;
      let b = 255;

      if (dist < 0.92 && dist > 0.85) {
        r = 15;
        g = 23;
        b = 42;
      } else if (dist <= 0.85) {
        r = 37;
        g = 99;
        b = 235;
        if (Math.abs(dx) < 0.38 && Math.abs(dy) < 0.38) {
          r = 248;
          g = 250;
          b = 252;
        }
        if (Math.hypot(dx - 0.14, dy + 0.08) < 0.11 || Math.hypot(dx + 0.14, dy + 0.08) < 0.11) {
          r = 15;
          g = 23;
          b = 42;
        }
      }

      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }
  return attachSyntheticAiChunks(
    encodeRgbaToPngBytes(rgba, width, height),
    'flat vector mascot logo, clean geometric lines, solid white background'
  );
}

/**
 * Generates a Typography / Text-Heavy badge sample (tests typography detection + 0 deg / 0 warp guardrail).
 */
export function createTypographySamplePng(width = 640, height = 400): Uint8Array {
  const rgba = new Uint8ClampedArray(width * height * 4);
  // Fill clean off-white canvas
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 250;
    rgba[i + 1] = 250;
    rgba[i + 2] = 249;
    rgba[i + 3] = 255;
  }

  const drawRect = (x0: number, y0: number, w: number, h: number, r: number, g: number, b: number) => {
    for (let y = Math.max(0, y0); y < Math.min(height, y0 + h); y++) {
      for (let x = Math.max(0, x0); x < Math.min(width, x0 + w); x++) {
        const idx = (y * width + x) * 4;
        rgba[idx] = r;
        rgba[idx + 1] = g;
        rgba[idx + 2] = b;
        rgba[idx + 3] = 255;
      }
    }
  };

  // Draw crisp typographic glyph-like bars & letters across center rows
  const stroke = 10;
  for (let row = 0; row < 4; row++) {
    const baseY = 75 + row * 70;
    for (let col = 0; col < 14; col++) {
      const baseX = 72 + col * 36;
      drawRect(baseX, baseY, stroke, 36, 15, 23, 42);
      drawRect(baseX, baseY, 22, stroke, 15, 23, 42);
      if (col % 2 === 0) {
        drawRect(baseX + 14, baseY, stroke, 36, 15, 23, 42);
      } else {
        drawRect(baseX, baseY + 26, 22, stroke, 15, 23, 42);
      }
    }
  }

  return attachSyntheticAiChunks(
    encodeRgbaToPngBytes(rgba, width, height),
    'minimalist Swiss typography poster, bold geometric letters'
  );
}

/**
 * Generates a realistic Complex Art / 3D-style AI-labeled PNG with alpha transparency.
 */
export function createSyntheticAiPng(width = 640, height = 640): Uint8Array {
  const rgba = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const nx = (x - width / 2) / (width * 0.42);
      const ny = (y - height / 2) / (height * 0.42);
      const dist = Math.hypot(nx, ny);

      if (dist > 1.05) {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
        continue;
      }

      const angle = Math.atan2(ny, nx);
      const ring = Math.sin(dist * 14) * 0.5 + 0.5;
      const wave = Math.cos(angle * 6 + dist * 4) * 0.5 + 0.5;

      const r = Math.round(24 + 170 * (1 - dist * 0.6) * wave + 35 * ring);
      const g = Math.round(52 + 125 * ring + 40 * (1 - dist));
      const b = Math.round(118 + 120 * (1 - wave * 0.5));
      const a = dist > 0.96 ? Math.round(255 * Math.max(0, (1.05 - dist) / 0.09)) : 255;

      rgba[idx] = Math.min(255, Math.max(0, r));
      rgba[idx + 1] = Math.min(255, Math.max(0, g));
      rgba[idx + 2] = Math.min(255, Math.max(0, b));
      rgba[idx + 3] = a;
    }
  }

  return attachSyntheticAiChunks(
    encodeRgbaToPngBytes(rgba, width, height),
    '3D studio gradient emblem, intricate lighting, volumetric shading'
  );
}
