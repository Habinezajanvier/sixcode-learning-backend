export interface DetectedFileType {
  mimeType: string;
  extensions: string[];
}

interface FileSignature extends DetectedFileType {
  matches: (head: Buffer) => boolean;
}

/** Enough to reach a WebM DocType or an MP4 major brand. */
export const FILE_SIGNATURE_BYTES = 64;

/**
 * ISO base media major brands that mean an MP4 video. Others share the
 * container (AVIF and HEIC images, M4A audio, QuickTime), so they are refused.
 */
const MP4_BRANDS = new Set([
  'isom',
  'iso2',
  'iso4',
  'iso5',
  'iso6',
  'mp41',
  'mp42',
  'avc1',
  'dash',
  'mmp4',
  'M4V ',
  'M4VH',
  'M4VP',
]);

const EBML_MAGIC = [0x1a, 0x45, 0xdf, 0xa3];
const EBML_DOCTYPE_ID = Buffer.from([0x42, 0x82]);
const UTF8_BOM = [0xef, 0xbb, 0xbf];

function isMp4(head: Buffer): boolean {
  return (
    head.length >= 12 &&
    head.subarray(4, 8).toString('latin1') === 'ftyp' &&
    MP4_BRANDS.has(head.subarray(8, 12).toString('latin1'))
  );
}

/** An EBML file whose DocType is `webm` (Matroska files say `matroska`). */
function isWebm(head: Buffer): boolean {
  if (!startsWith(head, EBML_MAGIC)) return false;
  const at = head.indexOf(EBML_DOCTYPE_ID, EBML_MAGIC.length);
  if (at < 0 || at + 3 > head.length) return false;
  const sizeByte = head[at + 2];
  // A one-byte EBML size has its top bit set; "webm" always fits in one.
  if (!(sizeByte & 0x80)) return false;
  const length = sizeByte & 0x7f;
  return head.subarray(at + 3, at + 3 + length).toString('latin1') === 'webm';
}

/** `WEBVTT`, after an optional BOM, then the end or whitespace. */
function isWebVtt(head: Buffer): boolean {
  const body = startsWith(head, UTF8_BOM)
    ? head.subarray(UTF8_BOM.length)
    : head;
  if (!startsWith(body, 'WEBVTT')) return false;
  const next = body[6];
  return next === undefined || [0x20, 0x09, 0x0a, 0x0d].includes(next);
}

function startsWith(head: Buffer, bytes: number[] | string): boolean {
  const expected =
    typeof bytes === 'string'
      ? Buffer.from(bytes, 'latin1')
      : Buffer.from(bytes);
  return (
    head.length >= expected.length &&
    head.subarray(0, expected.length).equals(expected)
  );
}

const FILE_SIGNATURES: FileSignature[] = [
  {
    mimeType: 'application/pdf',
    extensions: ['pdf'],
    matches: (head) => startsWith(head, '%PDF-'),
  },
  {
    mimeType: 'image/png',
    extensions: ['png'],
    matches: (head) =>
      startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
  {
    mimeType: 'image/jpeg',
    extensions: ['jpg', 'jpeg'],
    matches: (head) => startsWith(head, [0xff, 0xd8, 0xff]),
  },
  {
    mimeType: 'image/gif',
    extensions: ['gif'],
    matches: (head) => startsWith(head, 'GIF87a') || startsWith(head, 'GIF89a'),
  },
  {
    mimeType: 'image/webp',
    extensions: ['webp'],
    matches: (head) =>
      head.length >= 12 &&
      head.subarray(0, 4).toString('latin1') === 'RIFF' &&
      head.subarray(8, 12).toString('latin1') === 'WEBP',
  },
  {
    mimeType: 'application/zip',
    extensions: ['zip'],
    matches: (head) =>
      startsWith(head, [0x50, 0x4b, 0x03, 0x04]) ||
      startsWith(head, [0x50, 0x4b, 0x05, 0x06]),
  },
  {
    mimeType: 'video/mp4',
    extensions: ['mp4', 'm4v'],
    matches: isMp4,
  },
  {
    mimeType: 'video/webm',
    extensions: ['webm'],
    matches: isWebm,
  },
  {
    mimeType: 'text/vtt',
    extensions: ['vtt'],
    matches: isWebVtt,
  },
];

export function isVideoType(mimeType: string): boolean {
  return mimeType.startsWith('video/');
}

/**
 * A text upload must be UTF-8 throughout, with no NUL bytes: a valid header
 * followed by binary content is refused.
 */
export function isUtf8Text(content: Buffer): boolean {
  if (content.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(content);
    return true;
  } catch {
    return false;
  }
}

export function detectFileType(head: Buffer): DetectedFileType | null {
  const signature = FILE_SIGNATURES.find((candidate) =>
    candidate.matches(head),
  );

  return signature
    ? { mimeType: signature.mimeType, extensions: signature.extensions }
    : null;
}
