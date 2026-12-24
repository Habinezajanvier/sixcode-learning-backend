import { createHash } from 'crypto';
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { Readable } from 'stream';

import { LocalStorageProvider } from './local-storage.provider';
import {
  InvalidStorageKeyError,
  StorageObjectNotFoundError,
} from './storage-provider';
import { generateStorageKey, isSafeStorageKey } from './storage-key';

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

describe('LocalStorageProvider', () => {
  let root: string;
  let provider: LocalStorageProvider;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'sixcode-learning-storage-'));
    provider = new LocalStorageProvider('local', root);
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  it('stores, streams back, measures and deletes an object', async () => {
    const body = Buffer.from('course syllabus');
    const key = 'course/syllabus/abc.pdf';

    const stored = await provider.put(key, Readable.from(body), {
      contentType: 'application/pdf',
    });

    expect(stored).toEqual({
      size: body.length,
      checksum: createHash('sha256').update(body).digest('hex'),
    });
    expect(await readFile(join(root, key))).toEqual(body);
    expect(await readAll(await provider.get(key))).toEqual(body);
    expect(await provider.exists(key)).toBe(true);
    expect((await provider.stat(key))?.size).toBe(body.length);

    await provider.delete(key);

    expect(await provider.exists(key)).toBe(false);
    expect(await provider.stat(key)).toBeNull();
    await expect(provider.delete(key)).resolves.toBeUndefined();
  });

  it('streams back only the requested byte range', async () => {
    const key = 'lesson/media/clip.mp4';
    await provider.put(key, Readable.from(Buffer.from('0123456789')), {
      contentType: 'video/mp4',
    });

    expect(
      (await readAll(await provider.get(key, { start: 2, end: 5 }))).toString(),
    ).toBe('2345');
    expect(
      (await readAll(await provider.get(key, { start: 9, end: 9 }))).toString(),
    ).toBe('9');
  });

  it('reports a missing object as not found', async () => {
    await expect(provider.get('platform/missing.pdf')).rejects.toBeInstanceOf(
      StorageObjectNotFoundError,
    );
  });

  it('leaves no partial object when the source stream fails', async () => {
    const key = 'platform/broken.pdf';
    const failing = new Readable({
      read() {
        this.destroy(new Error('connection reset'));
      },
    });

    await expect(
      provider.put(key, failing, { contentType: 'application/pdf' }),
    ).rejects.toThrow('connection reset');
    expect(await provider.exists(key)).toBe(false);
  });

  it.each([
    '../outside.pdf',
    'platform/../../outside.pdf',
    '/etc/passwd',
    'platform/./x.pdf',
    'Platform/UPPER.pdf',
    'platform//double.pdf',
    'platform\\windows.pdf',
    '',
  ])('rejects the unsafe key %p', async (key) => {
    await writeFile(join(root, '..', 'outside.pdf'), 'x').catch(
      () => undefined,
    );

    await expect(provider.get(key)).rejects.toBeInstanceOf(
      InvalidStorageKeyError,
    );
    await expect(provider.delete(key)).rejects.toBeInstanceOf(
      InvalidStorageKeyError,
    );
  });

  it('generates keys grouped by resource name and entity type', () => {
    const { key, name } = generateStorageKey('pdf', {
      resourceName: 'LESSON',
      entityType: 'RESOURCE',
    });

    expect(key).toMatch(/^lesson\/resource\/[0-9a-f-]{36}\.pdf$/);
    expect(key.endsWith(name)).toBe(true);
    expect(isSafeStorageKey(key)).toBe(true);
    expect(generateStorageKey('png').key).toMatch(
      /^unattached\/[0-9a-f-]{36}\.png$/,
    );
  });
});
