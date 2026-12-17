import { ProfileDefinition, TargetProfile } from './types';

export const PROFILE_DEFINITIONS: Record<TargetProfile, ProfileDefinition> = {
  photoshop: {
    id: 'photoshop',
    label: 'Adobe Photoshop (PNG)',
    vendor: 'Adobe Systems',
    supportedKinds: ['png'],
    defaultDpi: 300,
    summary:
      'يحقن XMP نظيف (Adobe Photoshop 2024)، سجل History من created/saved فقط، iCCP sRGB، و pHYs بدقة 300 DPI.',
  },
  illustrator: {
    id: 'illustrator',
    label: 'Adobe Illustrator (SVG)',
    vendor: 'Adobe Systems',
    supportedKinds: ['svg'],
    defaultDpi: 300,
    summary:
      'يضيف ترويسة Generator: Adobe Illustrator 27.0.0، معرف Layer_1، xml:space="preserve"، و XMP نظيف عند التفعيل.',
  },
  affinity: {
    id: 'affinity',
    label: 'Affinity Designer (PNG)',
    vendor: 'Serif Europe',
    supportedKinds: ['png'],
    defaultDpi: 300,
    summary:
      'يحقن iCCP (sRGB) و pHYs (300 DPI) و iTXt تقني مع خيار إظهار أو إخفاء اسم Affinity Designer.',
  },
  inkscape: {
    id: 'inkscape',
    label: 'Inkscape (SVG)',
    vendor: 'Inkscape Project',
    supportedKinds: ['svg'],
    defaultDpi: 300,
    summary:
      'يضيف مساحات أسماء sodipodi و inkscape، إصدار 1.3.2، وبيانات RDF / Dublin Core منظمة.',
  },
  procreate: {
    id: 'procreate',
    label: 'Procreate (PNG)',
    vendor: 'Savage Interactive',
    supportedKinds: ['png'],
    defaultDpi: 300,
    summary:
      'يضبط pHYs بدقة 72 أو 300 DPI فقط مع الامتناع التام عن حقن أي حقل Software أو XMP.',
  },
};

export function generateUuidV4(): string {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function buildIsoTimestamp(offsetMinutes = 0): string {
  const d = new Date(Date.now() + offsetMinutes * 60_000);
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function buildPhotoshopXmpPacket(nowIso?: string): string {
  const createDate = nowIso ?? buildIsoTimestamp(-18);
  const modifyDate = buildIsoTimestamp(0);
  const docUuid = generateUuidV4();
  const instUuid = generateUuidV4();
  const origUuid = generateUuidV4();
  const evt1Uuid = generateUuidV4();
  const evt2Uuid = generateUuidV4();

  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Adobe XMP Core 9.1-c001 79.675d0f7, 2023/06/11-19:21:16">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about=""
      xmlns:xmp="http://ns.adobe.com/xap/1.0/"
      xmlns:dc="http://purl.org/dc/elements/1.1/"
      xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/"
      xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/"
      xmlns:stEvt="http://ns.adobe.com/xap/1.0/sType/ResourceEvent#">
      <xmp:CreatorTool>Adobe Photoshop 2024</xmp:CreatorTool>
      <xmp:CreateDate>${createDate}</xmp:CreateDate>
      <xmp:ModifyDate>${modifyDate}</xmp:ModifyDate>
      <xmp:MetadataDate>${modifyDate}</xmp:MetadataDate>
      <dc:format>image/png</dc:format>
      <photoshop:ColorMode>3</photoshop:ColorMode>
      <photoshop:ICCProfile>sRGB IEC61966-2.1</photoshop:ICCProfile>
      <xmpMM:DocumentID>adobe:docid:photoshop:${docUuid}</xmpMM:DocumentID>
      <xmpMM:InstanceID>xmp.iid:${instUuid}</xmpMM:InstanceID>
      <xmpMM:OriginalDocumentID>xmp.did:${origUuid}</xmpMM:OriginalDocumentID>
      <xmpMM:History>
        <rdf:Seq>
          <rdf:li rdf:parseType="Resource">
            <stEvt:action>created</stEvt:action>
            <stEvt:instanceID>xmp.iid:${evt1Uuid}</stEvt:instanceID>
            <stEvt:when>${createDate}</stEvt:when>
            <stEvt:softwareAgent>Adobe Photoshop 2024</stEvt:softwareAgent>
          </rdf:li>
          <rdf:li rdf:parseType="Resource">
            <stEvt:action>saved</stEvt:action>
            <stEvt:instanceID>xmp.iid:${evt2Uuid}</stEvt:instanceID>
            <stEvt:when>${modifyDate}</stEvt:when>
            <stEvt:softwareAgent>Adobe Photoshop 2024</stEvt:softwareAgent>
            <stEvt:changed>/</stEvt:changed>
          </rdf:li>
        </rdf:Seq>
      </xmpMM:History>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

export function buildAffinityXmpPacket(
  includeSoftware: boolean,
  softwareLabel = 'Affinity Designer 2.5',
  nowIso?: string
): string {
  const createDate = nowIso ?? buildIsoTimestamp(-12);
  const modifyDate = buildIsoTimestamp(0);
  const creatorNode = includeSoftware
    ? `\n      <xmp:CreatorTool>${escapeXml(softwareLabel)}</xmp:CreatorTool>`
    : '';

  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about=""
      xmlns:xmp="http://ns.adobe.com/xap/1.0/"
      xmlns:dc="http://purl.org/dc/elements/1.1/">${creatorNode}
      <xmp:CreateDate>${createDate}</xmp:CreateDate>
      <xmp:ModifyDate>${modifyDate}</xmp:ModifyDate>
      <dc:format>image/png</dc:format>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

export function buildIllustratorXmpPacket(nowIso?: string): string {
  const createDate = nowIso ?? buildIsoTimestamp(-10);
  const modifyDate = buildIsoTimestamp(0);
  const docUuid = generateUuidV4();
  const instUuid = generateUuidV4();

  return `<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Adobe XMP Core 9.0-c000 79.171c27f, 2022/08/16-18:02:43">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about=""
      xmlns:xmp="http://ns.adobe.com/xap/1.0/"
      xmlns:dc="http://purl.org/dc/elements/1.1/"
      xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/"
      xmlns:stEvt="http://ns.adobe.com/xap/1.0/sType/ResourceEvent#">
      <dc:format>image/svg+xml</dc:format>
      <xmp:CreatorTool>Adobe Illustrator 27.0.0</xmp:CreatorTool>
      <xmp:CreateDate>${createDate}</xmp:CreateDate>
      <xmp:ModifyDate>${modifyDate}</xmp:ModifyDate>
      <xmp:MetadataDate>${modifyDate}</xmp:MetadataDate>
      <xmpMM:DocumentID>xmp.did:${docUuid}</xmpMM:DocumentID>
      <xmpMM:InstanceID>xmp.iid:${instUuid}</xmpMM:InstanceID>
      <xmpMM:History>
        <rdf:Seq>
          <rdf:li rdf:parseType="Resource">
            <stEvt:action>created</stEvt:action>
            <stEvt:when>${createDate}</stEvt:when>
            <stEvt:softwareAgent>Adobe Illustrator 27.0.0</stEvt:softwareAgent>
          </rdf:li>
          <rdf:li rdf:parseType="Resource">
            <stEvt:action>saved</stEvt:action>
            <stEvt:when>${modifyDate}</stEvt:when>
            <stEvt:softwareAgent>Adobe Illustrator 27.0.0</stEvt:softwareAgent>
          </rdf:li>
        </rdf:Seq>
      </xmpMM:History>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>`;
}

export function buildInkscapeRdfMetadata(title: string, creator = 'Studio Designer'): string {
  return `<metadata id="metadata1">
    <rdf:RDF
       xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
       xmlns:cc="http://creativecommons.org/ns#"
       xmlns:dc="http://purl.org/dc/elements/1.1/">
      <cc:Work rdf:about="">
        <dc:format>image/svg+xml</dc:format>
        <dc:type rdf:resource="http://purl.org/dc/dcmitype/StillImage" />
        <dc:title>${escapeXml(title)}</dc:title>
        <dc:creator>
          <cc:Agent>
            <dc:title>${escapeXml(creator)}</dc:title>
          </cc:Agent>
        </dc:creator>
      </cc:Work>
    </rdf:RDF>
  </metadata>`;
}

export function escapeXml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}
