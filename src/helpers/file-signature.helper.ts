export interface DetectedFileType {
  mimeType: string;
  extensions: string[];
}

interface FileSignature extends DetectedFileType {
  matches: (head: Buffer) => boolean;
}

export const FILE_SIGNATURE_BYTES = 16;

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
];

export function detectFileType(head: Buffer): DetectedFileType | null {
  const signature = FILE_SIGNATURES.find((candidate) =>
    candidate.matches(head),
  );

  return signature
    ? { mimeType: signature.mimeType, extensions: signature.extensions }
    : null;
}
