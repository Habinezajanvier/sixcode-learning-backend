import { createHash, randomUUID } from 'crypto';
import { createWriteStream } from 'fs';
import { mkdir, open, rename, rm, stat } from 'fs/promises';
import { dirname, resolve, sep } from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';

import type { ByteRange } from '@/helpers/byte-range.helper';
import {
  InvalidStorageKeyError,
  PutObjectOptions,
  StorageObjectNotFoundError,
  StorageObjectStat,
  StorageProvider,
  StoredObject,
} from './storage-provider';
import { assertSafeStorageKey } from './storage-key';

function isMissing(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ENOENT'
  );
}

export class LocalStorageProvider implements StorageProvider {
  readonly bucket = null;
  private readonly root: string;

  constructor(
    readonly name: string,
    root: string,
  ) {
    this.root = resolve(root);
  }

  async put(
    key: string,
    body: Readable,
    _options?: PutObjectOptions,
  ): Promise<StoredObject> {
    const target = this.resolve(key);
    const partial = `${target}.${randomUUID()}.part`;
    const hash = createHash('sha256');
    let size = 0;

    const meter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        hash.update(chunk);
        size += chunk.length;
        callback(null, chunk);
      },
    });

    await mkdir(dirname(target), { recursive: true, mode: 0o700 });

    try {
      await pipeline(
        body,
        meter,
        createWriteStream(partial, { flags: 'wx', mode: 0o600 }),
      );
      await rename(partial, target);
    } catch (error) {
      await rm(partial, { force: true });
      throw error;
    }

    return { size, checksum: hash.digest('hex') };
  }

  async get(key: string, range?: ByteRange): Promise<Readable> {
    const target = this.resolve(key);

    try {
      const handle = await open(target, 'r');
      return handle.createReadStream(
        range ? { start: range.start, end: range.end } : undefined,
      );
    } catch (error) {
      if (isMissing(error)) throw new StorageObjectNotFoundError(key);
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.resolve(key), { force: true });
  }

  async exists(key: string): Promise<boolean> {
    return (await this.stat(key)) !== null;
  }

  async stat(key: string): Promise<StorageObjectStat | null> {
    try {
      const info = await stat(this.resolve(key));
      if (!info.isFile()) return null;
      return { size: info.size, lastModified: info.mtime, contentType: null };
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  private resolve(key: string): string {
    assertSafeStorageKey(key);
    const target = resolve(this.root, key);

    if (!target.startsWith(this.root + sep)) {
      throw new InvalidStorageKeyError(key);
    }

    return target;
  }
}
