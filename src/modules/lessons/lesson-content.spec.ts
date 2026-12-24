import { BadRequestException } from '@nestjs/common';

import { LessonContentType } from '@/common/constants.common';
import type { LessonPayload } from '@/database/models/lessons.models';
import {
  parseLessonPayload,
  payloadExerciseId,
  payloadFileRefs,
} from './lesson-content';

const FILE_ID = '6f1c2a4e-1b8d-4c39-9a6e-2f0b7d3c5e81';
const OTHER_FILE_ID = '0b9e4f62-7a3c-4d15-8e2b-c61d9a0f4b37';
const EXERCISE_ID = 'a3d5e7f9-2b4c-4e6a-8c0d-1f3b5d7e9a2c';

async function errorsFor(
  contentType: LessonContentType,
  payload: unknown,
): Promise<string[]> {
  try {
    await parseLessonPayload(contentType, payload);
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    const { message } = (error as BadRequestException).getResponse() as {
      message: string[];
    };
    return message;
  }
  throw new Error('expected the payload to be rejected');
}

describe('parseLessonPayload', () => {
  describe('markdown', () => {
    it('accepts no payload', async () => {
      await expect(
        parseLessonPayload(LessonContentType.MARKDOWN, undefined),
      ).resolves.toBeNull();
      await expect(
        parseLessonPayload(LessonContentType.MARKDOWN, null),
      ).resolves.toBeNull();
    });

    it('rejects a payload', async () => {
      expect(
        await errorsFor(LessonContentType.MARKDOWN, { kind: 'embed' }),
      ).toEqual(['payload must be null for markdown lessons']);
    });
  });

  describe('video', () => {
    it('accepts a YouTube video', async () => {
      const payload = {
        source: {
          kind: 'external',
          provider: 'youtube',
          url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        },
        durationSeconds: 212,
      };

      await expect(
        parseLessonPayload(LessonContentType.VIDEO, payload),
      ).resolves.toEqual(payload);
    });

    it('accepts an uploaded video with a poster and captions', async () => {
      const payload = {
        source: { kind: 'file', fileId: FILE_ID },
        posterFileId: OTHER_FILE_ID,
        captions: [{ language: 'pt-BR', fileId: OTHER_FILE_ID }],
      };

      await expect(
        parseLessonPayload(LessonContentType.VIDEO, payload),
      ).resolves.toEqual(payload);
    });

    it('requires a payload', async () => {
      expect(await errorsFor(LessonContentType.VIDEO, undefined)).toEqual([
        'payload must be an object for video lessons',
      ]);
      expect(await errorsFor(LessonContentType.VIDEO, 'https://x.y')).toEqual([
        'payload must be an object for video lessons',
      ]);
    });

    it('rejects free text where the source should be', async () => {
      const errors = await errorsFor(LessonContentType.VIDEO, {
        source: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      });

      expect(errors).toEqual([
        expect.stringMatching(/^payload\.source must be an object/),
      ]);
    });

    it('rejects a URL that is not on the provider', async () => {
      const errors = await errorsFor(LessonContentType.VIDEO, {
        source: {
          kind: 'external',
          provider: 'vimeo',
          url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        },
      });

      expect(errors).toEqual([
        "payload.source.url must be an https URL on vimeo's domain",
      ]);
    });

    it('rejects a look-alike host and plain http', async () => {
      for (const url of [
        'https://youtube.com.evil.example/watch?v=1',
        'http://www.youtube.com/watch?v=1',
      ]) {
        const errors = await errorsFor(LessonContentType.VIDEO, {
          source: { kind: 'external', provider: 'youtube', url },
        });
        expect(errors.join()).toMatch(/payload\.source\.url/);
      }
    });

    it('rejects an unknown source kind', async () => {
      expect(
        await errorsFor(LessonContentType.VIDEO, {
          source: { kind: 'hls', url: 'https://cdn.example/x.m3u8' },
        }),
      ).toEqual([
        'payload.source.kind must be one of the following values: external, file',
      ]);
    });

    it('rejects fields that do not belong to the source kind', async () => {
      const errors = await errorsFor(LessonContentType.VIDEO, {
        source: {
          kind: 'file',
          fileId: FILE_ID,
          url: 'https://www.youtube.com/watch?v=1',
        },
      });

      expect(errors).toEqual([
        'payload.source.url: property url should not exist',
      ]);
    });

    it('reports nested caption and unknown top-level fields', async () => {
      const errors = await errorsFor(LessonContentType.VIDEO, {
        source: { kind: 'file', fileId: FILE_ID },
        captions: [{ language: 'english!', fileId: 'nope' }],
        autoplay: true,
      });

      expect(errors).toEqual(
        expect.arrayContaining([
          'payload.autoplay: property autoplay should not exist',
          'payload.captions.0.language must be a BCP 47 tag',
          'payload.captions.0.fileId must be a UUID',
        ]),
      );
    });
  });

  describe('interactive', () => {
    it('accepts a linked exercise', async () => {
      const payload = { kind: 'exercise', exerciseId: EXERCISE_ID };

      await expect(
        parseLessonPayload(LessonContentType.INTERACTIVE, payload),
      ).resolves.toEqual(payload);
    });

    it('accepts an embed', async () => {
      const payload = {
        kind: 'embed',
        provider: 'stackblitz',
        url: 'https://stackblitz.com/edit/vitejs-vite?embed=1',
        height: 600,
      };

      await expect(
        parseLessonPayload(LessonContentType.INTERACTIVE, payload),
      ).resolves.toEqual(payload);
    });

    it('rejects an embed from another site', async () => {
      const errors = await errorsFor(LessonContentType.INTERACTIVE, {
        kind: 'embed',
        provider: 'codepen',
        url: 'https://evil.example/pen',
      });

      expect(errors).toEqual([
        "payload.url must be an https URL on codepen's domain",
      ]);
    });

    it('rejects a missing or unknown kind', async () => {
      expect(
        await errorsFor(LessonContentType.INTERACTIVE, { exerciseId: 'x' }),
      ).toEqual([
        'payload.kind must be one of the following values: exercise, embed',
      ]);
    });

    it('rejects a video payload', async () => {
      expect(
        await errorsFor(LessonContentType.INTERACTIVE, {
          source: { kind: 'file', fileId: FILE_ID },
        }),
      ).toEqual([
        'payload.kind must be one of the following values: exercise, embed',
      ]);
    });
  });
});

describe('payload references', () => {
  const video = {
    source: { kind: 'file', fileId: FILE_ID },
    posterFileId: OTHER_FILE_ID,
    captions: [{ language: 'en', fileId: OTHER_FILE_ID }],
  } as LessonPayload;

  it('lists the files a video uses with their expected types', () => {
    expect(payloadFileRefs(LessonContentType.VIDEO, video)).toEqual([
      { path: 'payload.source.fileId', fileId: FILE_ID, mimePrefix: 'video/' },
      {
        path: 'payload.posterFileId',
        fileId: OTHER_FILE_ID,
        mimePrefix: 'image/',
      },
      {
        path: 'payload.captions.0.fileId',
        fileId: OTHER_FILE_ID,
        mimePrefix: 'text/vtt',
      },
    ]);
  });

  it('finds the exercise of an interactive lesson', () => {
    const payload = { kind: 'exercise', exerciseId: EXERCISE_ID };

    expect(
      payloadExerciseId(
        LessonContentType.INTERACTIVE,
        payload as LessonPayload,
      ),
    ).toBe(EXERCISE_ID);
    expect(payloadExerciseId(LessonContentType.VIDEO, video)).toBeNull();
    expect(payloadFileRefs(LessonContentType.MARKDOWN, null)).toEqual([]);
  });
});
