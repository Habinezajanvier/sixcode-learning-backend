import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { FileStatus, LessonContentType } from '@/common/constants.common';
import { ExerciseEntity } from '@/database/models/exercises.models';
import {
  LessonEntity,
  type LessonPayload,
} from '@/database/models/lessons.models';
import { paginate } from '@/helpers/pagination.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
import type { AuthUser } from '@/types/auth';
import type { FileAttachmentTarget } from '../files/file-attachment';
import { FilesService } from '../files/files.service';
import { CreateLessonDto } from './dto/create-lesson.dto';
import { GetLessonsDto } from './dto/get-lessons.dto';
import { UpdateLessonDto } from './dto/update-lesson.dto';
import {
  parseLessonPayload,
  payloadExerciseId,
  payloadFileRefs,
} from './lesson-content';

interface LessonContent {
  moduleId: string;
  contentType: LessonContentType;
  payload: LessonPayload | null;
}

function mediaTarget(lessonId: string): FileAttachmentTarget {
  return { resourceName: 'LESSON', entityType: 'MEDIA', entityId: lessonId };
}

function fileIdsOf(lesson: LessonContent): Set<string> {
  return new Set(
    payloadFileRefs(lesson.contentType, lesson.payload).map(
      (ref) => ref.fileId,
    ),
  );
}

@Injectable()
export class LessonsService {
  constructor(
    @InjectRepository(LessonEntity)
    private readonly lessonRepo: Repository<LessonEntity>,
    @InjectRepository(ExerciseEntity)
    private readonly exerciseRepo: Repository<ExerciseEntity>,
    private readonly filesService: FilesService,
  ) {}

  async create(dto: CreateLessonDto, requester: AuthUser) {
    const contentType = dto.contentType ?? LessonContentType.MARKDOWN;
    const payload = await parseLessonPayload(contentType, dto.payload);
    const content = { moduleId: dto.moduleId, contentType, payload };
    await this.checkReferences(content);

    const lesson = await this.lessonRepo.save(
      this.lessonRepo.create({ ...dto, contentType, payload }),
    );
    await this.syncMedia(lesson.id, new Set(), fileIdsOf(lesson), requester);

    return lesson;
  }

  findAll(query: GetLessonsDto) {
    const qb = this.lessonRepo
      .createQueryBuilder('lesson')
      .select([
        'lesson.id',
        'lesson.moduleId',
        'lesson.title',
        'lesson.contentType',
        'lesson.position',
        'lesson.estimatedDuration',
        'lesson.createdAt',
        'lesson.updatedAt',
      ]);

    if (query.moduleId) {
      qb.andWhere('lesson.moduleId = :moduleId', { moduleId: query.moduleId });
    }
    if (query.contentType) {
      qb.andWhere('lesson.contentType = :contentType', {
        contentType: query.contentType,
      });
    }
    if (query.search) {
      qb.andWhere('lesson.title ILIKE :search', {
        search: `%${query.search}%`,
      });
    }

    return paginate(qb, query);
  }

  async update(id: string, dto: UpdateLessonDto, requester: AuthUser) {
    const lesson = await this.findById(id);
    const before = fileIdsOf(lesson);

    const touchesContent =
      dto.contentType !== undefined ||
      dto.payload !== undefined ||
      dto.moduleId !== undefined;
    if (!touchesContent) {
      return this.lessonRepo.save(this.lessonRepo.merge(lesson, dto));
    }

    // Validate what the lesson will look like after the update, not the
    // request on its own: a new contentType needs a payload to match.
    const contentType = dto.contentType ?? lesson.contentType;
    const payload = await parseLessonPayload(
      contentType,
      dto.payload === undefined ? lesson.payload : dto.payload,
    );
    const content = {
      moduleId: dto.moduleId ?? lesson.moduleId,
      contentType,
      payload,
    };
    await this.checkReferences(content);

    // merge() deep-merges objects, which would mix old and new payloads.
    const fields = { ...dto };
    delete fields.payload;
    const saved = await this.lessonRepo.save(
      Object.assign(this.lessonRepo.merge(lesson, fields), { payload }),
    );
    await this.syncMedia(saved.id, before, fileIdsOf(saved), requester);

    return saved;
  }

  async remove(id: string, requester: AuthUser) {
    const lesson = await this.findById(id);
    const files = fileIdsOf(lesson);

    await this.lessonRepo.remove(lesson);
    await this.syncMedia(id, files, new Set(), requester);
  }

  findById(id: string) {
    return findOneOrFail(this.lessonRepo, { where: { id } }, 'Lesson');
  }

  /** Files must be active uploads of the right type; exercises in the lesson's module. */
  private async checkReferences(lesson: LessonContent) {
    const errors: string[] = [];

    for (const ref of payloadFileRefs(lesson.contentType, lesson.payload)) {
      const file = await this.filesService
        .findOne(ref.fileId)
        .catch((error: unknown) => {
          if (error instanceof NotFoundException) return null;
          throw error;
        });
      if (!file) {
        errors.push(`${ref.path}: file ${ref.fileId} not found`);
      } else if (file.status !== FileStatus.ACTIVE) {
        errors.push(`${ref.path}: file ${ref.fileId} is ${file.status}`);
      } else if (!file.mimeType.startsWith(ref.mimePrefix)) {
        errors.push(
          `${ref.path}: file ${ref.fileId} is ${file.mimeType}, expected ${ref.mimePrefix}`,
        );
      }
    }

    const exerciseId = payloadExerciseId(lesson.contentType, lesson.payload);
    if (exerciseId) {
      const exercise = await this.exerciseRepo.findOne({
        where: { id: exerciseId },
        select: { id: true, moduleId: true },
      });
      if (!exercise) {
        errors.push(`payload.exerciseId: exercise ${exerciseId} not found`);
      } else if (exercise.moduleId !== lesson.moduleId) {
        errors.push(
          `payload.exerciseId: exercise ${exerciseId} belongs to another module`,
        );
      }
    }

    if (errors.length) throw new BadRequestException(errors);
  }

  /** Links the lesson to the files its payload uses, and unlinks the rest. */
  private async syncMedia(
    lessonId: string,
    before: Set<string>,
    after: Set<string>,
    requester: AuthUser,
  ) {
    const target = mediaTarget(lessonId);

    for (const fileId of after) {
      if (!before.has(fileId)) {
        await this.filesService.attach(fileId, target, requester);
      }
    }
    for (const fileId of before) {
      if (!after.has(fileId)) {
        await this.filesService
          .detach(fileId, target, requester)
          .catch((error: unknown) => {
            // Already unlinked: nothing left to do.
            if (!(error instanceof NotFoundException)) throw error;
          });
      }
    }
  }
}
