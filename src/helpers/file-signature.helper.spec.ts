import { detectFileType, isUtf8Text } from './file-signature.helper';

function ftyp(brand: string): Buffer {
  return Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x20]),
    Buffer.from(`ftyp${brand}`, 'latin1'),
    Buffer.alloc(8),
  ]);
}

function ebml(docType: string): Buffer {
  return Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0xa3]),
    Buffer.from([0x42, 0x86, 0x81, 0x01]), // EBMLVersion 1
    Buffer.from([0x42, 0x82, 0x80 | docType.length]),
    Buffer.from(docType, 'latin1'),
  ]);
}

describe('detectFileType', () => {
  it.each(['isom', 'mp42', 'avc1', 'M4V '])(
    'detects an MP4 with brand %p',
    (brand) => {
      expect(detectFileType(ftyp(brand))).toEqual({
        mimeType: 'video/mp4',
        extensions: ['mp4', 'm4v'],
      });
    },
  );

  it.each(['avif', 'heic', 'M4A ', 'qt  '])(
    'refuses other ISO media brands such as %p',
    (brand) => {
      expect(detectFileType(ftyp(brand))).toBeNull();
    },
  );

  it('detects WebM but not other Matroska files', () => {
    expect(detectFileType(ebml('webm'))?.mimeType).toBe('video/webm');
    expect(detectFileType(ebml('matroska'))).toBeNull();
  });

  it.each([
    'WEBVTT',
    'WEBVTT\n\n00:00.000 --> 00:01.000\nHi',
    'WEBVTT - English\r\n',
    '\ufeffWEBVTT\n',
  ])('detects WebVTT %p', (text) => {
    expect(detectFileType(Buffer.from(text))?.mimeType).toBe('text/vtt');
  });

  it.each(['WEBVTTX', 'webvtt\n', 'NOTE\nWEBVTT\n'])(
    'refuses %p as WebVTT',
    (text) => {
      expect(detectFileType(Buffer.from(text))).toBeNull();
    },
  );
});

describe('isUtf8Text', () => {
  it('accepts UTF-8 text and refuses binary content', () => {
    expect(isUtf8Text(Buffer.from('WEBVTT\n\nOlá, mundo — 字幕'))).toBe(true);
    expect(isUtf8Text(Buffer.from([0x57, 0x45, 0x00, 0x42]))).toBe(false);
    expect(isUtf8Text(Buffer.from([0x57, 0xc3, 0x28]))).toBe(false);
  });
});
