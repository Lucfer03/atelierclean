import { zlibSync } from 'fflate';

function writeU32BE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

function writeS15Fixed16(buf: Uint8Array, offset: number, value: number): void {
  const fixed = Math.round(value * 65536);
  writeU32BE(buf, offset, fixed >>> 0);
}

function asciiBytes(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0x7f;
  }
  return out;
}

/**
 * Generates a compact, standards-compliant ICC v2.1 sRGB IEC61966-2.1 profile
 * with valid header, tag table, D65 whitepoint, sRGB XYZ primaries, and gamma 2.2 TRC.
 */
export function buildSrgbIccProfile(): Uint8Array {
  const encoder = new TextEncoder();
  const descText = 'sRGB IEC61966-2.1';
  const descBytes = encoder.encode(descText);
  // 'desc' tag: 4('desc') + 4(0) + 4(len+1) + len+1 + 4(0) + 4(0) + 2(0) + 1(0) + 67(0) = 90 + len+1 padded to 4
  const descRawLen = 12 + descBytes.length + 1 + 78;
  const descLen = (descRawLen + 3) & ~3;
  const descTag = new Uint8Array(descLen);
  descTag.set(asciiBytes('desc'), 0);
  writeU32BE(descTag, 8, descBytes.length + 1);
  descTag.set(descBytes, 12);

  // 'cprt' tag
  const cprtText = 'Public Domain sRGB IEC61966-2.1';
  const cprtBytes = encoder.encode(cprtText);
  const cprtLen = (8 + cprtBytes.length + 1 + 3) & ~3;
  const cprtTag = new Uint8Array(cprtLen);
  cprtTag.set(asciiBytes('text'), 0);
  cprtTag.set(cprtBytes, 8);

  const makeXyzTag = (x: number, y: number, z: number): Uint8Array => {
    const tag = new Uint8Array(20);
    tag.set(asciiBytes('XYZ '), 0);
    writeS15Fixed16(tag, 8, x);
    writeS15Fixed16(tag, 12, y);
    writeS15Fixed16(tag, 16, z);
    return tag;
  };

  // 'curv' tag: gamma 2.2 (~563 in u8Fixed8 = 0x0233)
  const makeCurvTag = (): Uint8Array => {
    const tag = new Uint8Array(16);
    tag.set(asciiBytes('curv'), 0);
    writeU32BE(tag, 8, 1); // count = 1 => u8Fixed8 gamma
    const gammaU8F8 = Math.round(2.2 * 256);
    tag[12] = (gammaU8F8 >>> 8) & 0xff;
    tag[13] = gammaU8F8 & 0xff;
    return tag;
  };

  const wtptTag = makeXyzTag(0.9505, 1.0, 1.089);
  const rXyzTag = makeXyzTag(0.43607, 0.2225, 0.01393);
  const gXyzTag = makeXyzTag(0.38515, 0.71687, 0.0971);
  const bXyzTag = makeXyzTag(0.14307, 0.06061, 0.7141);
  const trcTag = makeCurvTag();

  const tags: Array<{ sig: string; data: Uint8Array; sharedOffset?: number }> = [
    { sig: 'desc', data: descTag },
    { sig: 'wtpt', data: wtptTag },
    { sig: 'rXYZ', data: rXyzTag },
    { sig: 'gXYZ', data: gXyzTag },
    { sig: 'bXYZ', data: bXyzTag },
    { sig: 'rTRC', data: trcTag },
    { sig: 'gTRC', data: trcTag },
    { sig: 'bTRC', data: trcTag },
    { sig: 'cprt', data: cprtTag },
  ];

  const headerSize = 128;
  const tagTableSize = 4 + tags.length * 12;
  let offset = headerSize + tagTableSize;

  // Deduplicate identical TRC data
  let trcOffset = -1;
  const offsets: number[] = [];
  const dataBlocks: Uint8Array[] = [];

  for (const t of tags) {
    if (t.sig.endsWith('TRC')) {
      if (trcOffset === -1) {
        trcOffset = offset;
        offsets.push(offset);
        dataBlocks.push(t.data);
        offset += t.data.length;
      } else {
        offsets.push(trcOffset);
      }
    } else {
      offsets.push(offset);
      dataBlocks.push(t.data);
      offset += t.data.length;
    }
  }

  const totalSize = offset;
  const profile = new Uint8Array(totalSize);

  // ICC Header (128 bytes)
  writeU32BE(profile, 0, totalSize);
  profile.set(asciiBytes('lcms'), 4); // Preferred CMM
  writeU32BE(profile, 8, 0x02100000); // Version 2.1.0
  profile.set(asciiBytes('mntr'), 12); // Display device class
  profile.set(asciiBytes('RGB '), 16); // Color space
  profile.set(asciiBytes('XYZ '), 20); // PCS
  // Date: 2024-01-01 00:00:00
  profile[24] = 0x07;
  profile[25] = 0xe8;
  profile[26] = 0x00;
  profile[27] = 0x01;
  profile[28] = 0x00;
  profile[29] = 0x01;
  profile.set(asciiBytes('acsp'), 36); // Profile file signature
  profile.set(asciiBytes('APPL'), 40); // Primary platform
  writeU32BE(profile, 44, 0); // Flags
  profile.set(asciiBytes('IEC '), 48); // Device manufacturer
  profile.set(asciiBytes('sRGB'), 52); // Device model
  // Illuminant D50 PCS (0.9642, 1.0, 0.8249)
  writeS15Fixed16(profile, 68, 0.9642);
  writeS15Fixed16(profile, 72, 1.0);
  writeS15Fixed16(profile, 76, 0.8249);

  // Tag table
  writeU32BE(profile, headerSize, tags.length);
  for (let i = 0; i < tags.length; i++) {
    const entryOff = headerSize + 4 + i * 12;
    profile.set(asciiBytes(tags[i].sig), entryOff);
    writeU32BE(profile, entryOff + 4, offsets[i]);
    writeU32BE(profile, entryOff + 8, tags[i].data.length);
  }

  let writePos = headerSize + tagTableSize;
  for (const blk of dataBlocks) {
    profile.set(blk, writePos);
    writePos += blk.length;
  }

  return profile;
}

export function buildIccpChunkData(profileName = 'sRGB IEC61966-2.1'): Uint8Array {
  const iccRaw = buildSrgbIccProfile();
  const compressed = zlibSync(iccRaw, { level: 6 });
  const nameBytes = new TextEncoder().encode(profileName);
  // name + null byte + compression method (0 = deflate) + compressed ICC profile
  const chunkData = new Uint8Array(nameBytes.length + 2 + compressed.length);
  chunkData.set(nameBytes, 0);
  chunkData[nameBytes.length] = 0;
  chunkData[nameBytes.length + 1] = 0;
  chunkData.set(compressed, nameBytes.length + 2);
  return chunkData;
}
