import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';

import {
  InteractiveKind,
  LessonContentType,
  VideoSourceKind,
} from '@/common/constants.common';
import type {
  InteractivePayload,
  LessonPayload,
  VideoPayload,
} from '@/database/models/lessons.models';
import {
  INTERACTIVE_PAYLOAD_DTOS,
  VIDEO_SOURCE_DTOS,
  VideoPayloadDto,
} from './dto/lesson-payload.dto';

const VALIDATOR_OPTIONS = { whitelist: true, forbidNonWhitelisted: true };

/** A file a payload points at, and the kind of file it has to be. */
export interface PayloadFileRef {
  path: string;
  fileId: string;
  mimePrefix: string;
}

function flatten(errors: ValidationError[], prefix: string): string[] {
  return errors.flatMap((error) => {
    const path = `${prefix}.${error.property}`;
    const own = Object.values(error.constraints ?? {}).map((message) =>
      // class-validator messages start with the bare property name.
      message.startsWith(error.property)
        ? `${prefix}.${message}`
        : `${path}: ${message}`,
    );
    return [...own, ...flatten(error.children ?? [], path)];
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function check(
  cls: new () => object,
  value: Record<string, unknown>,
  prefix: string,
): Promise<string[]> {
  return flatten(
    await validate(plainToInstance(cls, value), VALIDATOR_OPTIONS),
    prefix,
  );
}

/**
 * Picks the DTO for `value.kind` from `dtos` and validates against it. An
 * unknown kind is reported against the allowed kinds.
 */
async function checkByKind(
  dtos: Record<string, new () => object>,
  value: Record<string, unknown>,
  prefix: string,
): Promise<string[]> {
  const dto =
    typeof value.kind === 'string' && Object.hasOwn(dtos, value.kind)
      ? dtos[value.kind]
      : undefined;
  if (!dto) {
    return [
      `${prefix}.kind must be one of the following values: ${Object.keys(dtos).join(', ')}`,
    ];
  }
  return check(dto, value, prefix);
}

async function videoErrors(payload: Record<string, unknown>) {
  const errors = await check(VideoPayloadDto, payload, 'payload');
  if (isPlainObject(payload.source)) {
    errors.push(
      ...(await checkByKind(
        VIDEO_SOURCE_DTOS,
        payload.source,
        'payload.source',
      )),
    );
  }
  return errors;
}

/**
 * Checks that `payload` has the shape `contentType` requires: none for
 * markdown, a `VideoPayload` for video, an `InteractivePayload` for
 * interactive. Returns the payload to store, or throws a 400 listing every
 * problem found.
 */
export async function parseLessonPayload(
  contentType: LessonContentType,
  payload: unknown,
): Promise<LessonPayload | null> {
  if (contentType === LessonContentType.MARKDOWN) {
    if (payload === null || payload === undefined) return null;
    throw new BadRequestException([
      'payload must be null for markdown lessons',
    ]);
  }

  if (!isPlainObject(payload)) {
    throw new BadRequestException([
      `payload must be an object for ${contentType} lessons`,
    ]);
  }

  const errors =
    contentType === LessonContentType.VIDEO
      ? await videoErrors(payload)
      : await checkByKind(INTERACTIVE_PAYLOAD_DTOS, payload, 'payload');

  if (errors.length) throw new BadRequestException(errors);

  return payload as unknown as LessonPayload;
}

/** Every file a payload references, with the mime type each must have. */
export function payloadFileRefs(
  contentType: LessonContentType,
  payload: LessonPayload | null,
): PayloadFileRef[] {
  if (contentType !== LessonContentType.VIDEO || !payload) return [];
  const video = payload as VideoPayload;
  const refs: PayloadFileRef[] = [];

  if (video.source.kind === VideoSourceKind.FILE) {
    refs.push({
      path: 'payload.source.fileId',
      fileId: video.source.fileId,
      mimePrefix: 'video/',
    });
  }
  if (video.posterFileId) {
    refs.push({
      path: 'payload.posterFileId',
      fileId: video.posterFileId,
      mimePrefix: 'image/',
    });
  }
  for (const [index, caption] of (video.captions ?? []).entries()) {
    refs.push({
      path: `payload.captions.${index}.fileId`,
      fileId: caption.fileId,
      mimePrefix: 'text/vtt',
    });
  }
  return refs;
}

/** The exercise an interactive payload links to, if any. */
export function payloadExerciseId(
  contentType: LessonContentType,
  payload: LessonPayload | null,
): string | null {
  if (contentType !== LessonContentType.INTERACTIVE || !payload) return null;
  const interactive = payload as InteractivePayload;
  return interactive.kind === InteractiveKind.EXERCISE
    ? interactive.exerciseId
    : null;
}
