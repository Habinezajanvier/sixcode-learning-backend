import { HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { Readable } from 'stream';

import type { ByteRange } from '@/helpers/byte-range.helper';
import { FilesController } from './files.controller';
import {
  type FilesService,
  type FileView,
  RangeNotSatisfiableError,
} from './files.service';

const ID = '9b2c4e6a-8d0f-4a1b-9c3d-5e7f9a1b3c5d';
const file = {
  id: ID,
  originalName: 'intro.mp4',
  mimeType: 'video/mp4',
  size: 1000,
} as FileView;

function response() {
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 200,
    setHeader: (name: string, value: string) => {
      headers[name] = value;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
  };
  return { res, headers };
}

function controllerOpening(range: ByteRange | null | Error) {
  const openDownload = jest.fn((_id: string, _range?: string) =>
    range instanceof Error
      ? Promise.reject(range)
      : Promise.resolve({ file, stream: Readable.from([]), range }),
  );
  const controller = new FilesController({
    openDownload,
    openSignedDownload: (
      _id: string,
      _expires: number,
      _signature: string,
      header?: string,
    ) => openDownload(_id, header),
  } as unknown as FilesService);
  return { controller, openDownload };
}

describe('FilesController download', () => {
  it('sends the whole file with Accept-Ranges', async () => {
    const { controller } = controllerOpening(null);
    const { res, headers } = response();

    const body = await controller.download(
      ID,
      {},
      undefined,
      res as unknown as Response,
    );

    expect(res.statusCode).toBe(200);
    expect(headers['Accept-Ranges']).toBe('bytes');
    expect(headers['Content-Range']).toBeUndefined();
    expect(body.getHeaders().length).toBe(1000);
  });

  it('sends a range as 206 Partial Content', async () => {
    const { controller, openDownload } = controllerOpening({
      start: 100,
      end: 199,
    });
    const { res, headers } = response();

    const body = await controller.download(
      ID,
      { inline: true },
      'bytes=100-199',
      res as unknown as Response,
    );

    expect(openDownload).toHaveBeenCalledWith(ID, 'bytes=100-199');
    expect(res.statusCode).toBe(HttpStatus.PARTIAL_CONTENT);
    expect(headers['Content-Range']).toBe('bytes 100-199/1000');
    expect(body.getHeaders().length).toBe(100);
  });

  it('answers a range past the end with 416 and the size', async () => {
    const { controller } = controllerOpening(
      new RangeNotSatisfiableError(1000),
    );
    const { res, headers } = response();

    const error = await controller
      .download(ID, {}, 'bytes=5000-', res as unknown as Response)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(
      HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE,
    );
    expect(headers['Content-Range']).toBe('bytes */1000');
  });

  it('serves signed content inline, without a referrer', async () => {
    const { controller } = controllerOpening({ start: 0, end: 9 });
    const { res, headers } = response();

    const body = await controller.signedContent(
      ID,
      { expires: '9999999999', signature: 'x'.repeat(43) },
      'bytes=0-9',
      res as unknown as Response,
    );

    expect(res.statusCode).toBe(HttpStatus.PARTIAL_CONTENT);
    expect(headers['Referrer-Policy']).toBe('no-referrer');
    expect(body.getHeaders().disposition).toMatch(/^inline;/);
  });
});
