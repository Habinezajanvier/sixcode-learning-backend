import { Readable } from 'stream';

import type { ByteRange } from '@/helpers/byte-range.helper';

export interface StoredObject {
  size: number;
  checksum: string;
}

export interface StorageObjectStat {
  size: number;
  lastModified: Date | null;
  contentType: string | null;
}

export interface PutObjectOptions {
  contentType: string;
}

export interface StorageProvider {
  readonly name: string;
  readonly bucket: string | null;
  put(
    key: string,
    body: Readable,
    options: PutObjectOptions,
  ): Promise<StoredObject>;
  /** The object's content, or only `range` of it when given. */
  get(key: string, range?: ByteRange): Promise<Readable>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  stat(key: string): Promise<StorageObjectStat | null>;
}

export class StorageObjectNotFoundError extends Error {
  constructor(key: string) {
    super(`Storage object "${key}" does not exist`);
    this.name = StorageObjectNotFoundError.name;
  }
}

export class InvalidStorageKeyError extends Error {
  constructor(key: string) {
    super(`Storage key "${key}" is not allowed`);
    this.name = InvalidStorageKeyError.name;
  }
}

export class StorageProviderNotConfiguredError extends Error {
  constructor(name: string) {
    super(`Storage provider "${name}" is not configured`);
    this.name = StorageProviderNotConfiguredError.name;
  }
}
