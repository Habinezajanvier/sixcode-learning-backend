import { randomUUID } from 'crypto';
import { createWriteStream } from 'fs';
import { rm } from 'fs/promises';
import { join } from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';

export interface UploadedTempFile {
  path: string;
  originalname: string;
  mimetype: string;
  size: number;
}

type HandleFileCallback = (
  error: Error | null,
  info?: { path: string; size: number },
) => void;

export class TempUploadStorage {
  constructor(private readonly directory: string) {}

  _handleFile(
    _req: unknown,
    file: { stream: Readable },
    callback: HandleFileCallback,
  ): void {
    const path = join(this.directory, randomUUID());
    let size = 0;

    const meter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        done(null, chunk);
      },
    });

    pipeline(
      file.stream,
      meter,
      createWriteStream(path, { flags: 'wx', mode: 0o600 }),
    ).then(
      () => callback(null, { path, size }),
      (error: Error) => {
        void rm(path, { force: true }).finally(() => callback(error));
      },
    );
  }

  _removeFile(
    _req: unknown,
    file: { path?: string },
    callback: (error: Error | null) => void,
  ): void {
    if (!file.path) return callback(null);
    rm(file.path, { force: true }).then(
      () => callback(null),
      (error: Error) => callback(error),
    );
  }
}
