import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';

import { FileStatus, LessonContentType } from '@/common/constants.common';
import type { ExerciseEntity } from '@/database/models/exercises.models';
import type { LessonEntity } from '@/database/models/lessons.models';
import type { AuthUser } from '@/types/auth';
import type { FilesService } from '../files/files.service';
import type { CreateLessonDto } from './dto/create-lesson.dto';
import { LessonsService } from './lessons.service';

const MODULE_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_MODULE_ID = '22222222-2222-4222-8222-222222222222';
const LESSON_ID = '33333333-3333-4333-8333-333333333333';
const VIDEO_FILE = '44444444-4444-4444-8444-444444444444';
const POSTER_FILE = '55555555-5555-4555-8555-555555555555';
const NEW_VIDEO_FILE = '66666666-6666-4666-8666-666666666666';
const EXERCISE_ID = '77777777-7777-4777-8777-777777777777';

const requester = { id: 'author' } as AuthUser;
const media = {
  resourceName: 'LESSON',
  entityType: 'MEDIA',
  entityId: LESSON_ID,
};

const FILES: Record<string, { status: FileStatus; mimeType: string }> = {
  [VIDEO_FILE]: { status: FileStatus.ACTIVE, mimeType: 'video/mp4' },
  [NEW_VIDEO_FILE]: { status: FileStatus.ACTIVE, mimeType: 'video/webm' },
  [POSTER_FILE]: { status: FileStatus.ACTIVE, mimeType: 'image/png' },
};

function videoPayload(fileId: string, posterFileId?: string) {
  return {
    source: { kind: 'file', fileId },
    ...(posterFileId ? { posterFileId } : {}),
  };
}

async function messages(promise: Promise<unknown>): Promise<string[]> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  return ((error as BadRequestException).getResponse() as { message: string[] })
    .message;
}

describe('LessonsService', () => {
  let stored: LessonEntity | null;
  let attach: jest.Mock;
  let detach: jest.Mock;
  let service: LessonsService;

  beforeEach(() => {
    stored = null;
    attach = jest.fn().mockResolvedValue({});
    detach = jest.fn().mockResolvedValue(undefined);

    const lessonRepo = {
      create: (value: object) => ({ ...value }),
      merge: (target: object, ...sources: object[]) =>
        Object.assign(target, ...sources),
      save: (value: LessonEntity) => {
        stored = { ...value, id: LESSON_ID };
        return Promise.resolve(stored);
      },
      remove: () => Promise.resolve(),
      findOne: () => Promise.resolve(stored ? { ...stored } : null),
    } as unknown as Repository<LessonEntity>;

    const exerciseRepo = {
      findOne: ({ where }: { where: { id: string } }) =>
        Promise.resolve(
          where.id === EXERCISE_ID
            ? { id: EXERCISE_ID, moduleId: MODULE_ID }
            : null,
        ),
    } as unknown as Repository<ExerciseEntity>;

    const filesService = {
      findOne: (id: string) =>
        FILES[id]
          ? Promise.resolve({ id, ...FILES[id] })
          : Promise.reject(new NotFoundException('File not found')),
      attach,
      detach,
    } as unknown as FilesService;

    service = new LessonsService(lessonRepo, exerciseRepo, filesService);
  });

  const create = (dto: Partial<CreateLessonDto>) =>
    service.create({ moduleId: MODULE_ID, title: 'Lesson', ...dto }, requester);

  describe('create', () => {
    it('stores a markdown lesson without a payload', async () => {
      const lesson = await create({ content: '# Hello' });

      expect(lesson).toMatchObject({
        contentType: LessonContentType.MARKDOWN,
        payload: null,
      });
      expect(attach).not.toHaveBeenCalled();
    });

    it('rejects a video lesson without a payload', async () => {
      expect(
        await messages(
          create({
            contentType: LessonContentType.VIDEO,
            content: 'https://youtu.be/x',
          }),
        ),
      ).toEqual(['payload must be an object for video lessons']);
      expect(stored).toBeNull();
    });

    it('attaches the files an uploaded video uses', async () => {
      await create({
        contentType: LessonContentType.VIDEO,
        payload: videoPayload(VIDEO_FILE, POSTER_FILE),
      });

      expect(attach).toHaveBeenCalledWith(VIDEO_FILE, media, requester);
      expect(attach).toHaveBeenCalledWith(POSTER_FILE, media, requester);
    });

    it('rejects missing files and files of the wrong type', async () => {
      const unknown = '88888888-8888-4888-8888-888888888888';

      expect(
        await messages(
          create({
            contentType: LessonContentType.VIDEO,
            payload: videoPayload(POSTER_FILE, unknown),
          }),
        ),
      ).toEqual([
        `payload.source.fileId: file ${POSTER_FILE} is image/png, expected video/`,
        `payload.posterFileId: file ${unknown} not found`,
      ]);
      expect(stored).toBeNull();
    });

    it('links an exercise from the same module only', async () => {
      const payload = { kind: 'exercise', exerciseId: EXERCISE_ID };

      await expect(
        create({ contentType: LessonContentType.INTERACTIVE, payload }),
      ).resolves.toMatchObject({ payload });

      expect(
        await messages(
          create({
            moduleId: OTHER_MODULE_ID,
            contentType: LessonContentType.INTERACTIVE,
            payload,
          }),
        ),
      ).toEqual([
        `payload.exerciseId: exercise ${EXERCISE_ID} belongs to another module`,
      ]);
    });
  });

  describe('update', () => {
    beforeEach(async () => {
      await create({
        contentType: LessonContentType.VIDEO,
        payload: videoPayload(VIDEO_FILE, POSTER_FILE),
      });
      attach.mockClear();
    });

    it('leaves the payload alone when only other fields change', async () => {
      const lesson = await service.update(
        LESSON_ID,
        { title: 'Renamed' },
        requester,
      );

      expect(lesson.payload).toEqual(videoPayload(VIDEO_FILE, POSTER_FILE));
      expect(attach).not.toHaveBeenCalled();
      expect(detach).not.toHaveBeenCalled();
    });

    it('requires a new payload when the content type changes', async () => {
      expect(
        await messages(
          service.update(
            LESSON_ID,
            { contentType: LessonContentType.INTERACTIVE },
            requester,
          ),
        ),
      ).toEqual([
        'payload.kind must be one of the following values: exercise, embed',
      ]);

      expect(
        await messages(
          service.update(
            LESSON_ID,
            { contentType: LessonContentType.MARKDOWN },
            requester,
          ),
        ),
      ).toEqual(['payload must be null for markdown lessons']);
    });

    it('replaces the payload instead of merging it', async () => {
      const lesson = await service.update(
        LESSON_ID,
        { payload: videoPayload(NEW_VIDEO_FILE) },
        requester,
      );

      expect(lesson.payload).toEqual(videoPayload(NEW_VIDEO_FILE));
      expect(attach).toHaveBeenCalledTimes(1);
      expect(attach).toHaveBeenCalledWith(NEW_VIDEO_FILE, media, requester);
      expect(detach).toHaveBeenCalledWith(VIDEO_FILE, media, requester);
      expect(detach).toHaveBeenCalledWith(POSTER_FILE, media, requester);
    });

    it('switches to markdown and lets go of the files', async () => {
      const lesson = await service.update(
        LESSON_ID,
        { contentType: LessonContentType.MARKDOWN, payload: null },
        requester,
      );

      expect(lesson).toMatchObject({
        contentType: LessonContentType.MARKDOWN,
        payload: null,
      });
      expect(detach).toHaveBeenCalledTimes(2);
    });
  });

  it('detaches the files of a removed lesson', async () => {
    await create({
      contentType: LessonContentType.VIDEO,
      payload: videoPayload(VIDEO_FILE),
    });

    await service.remove(LESSON_ID, requester);

    expect(detach).toHaveBeenCalledWith(VIDEO_FILE, media, requester);
  });
});
