import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { LessonEntity } from '@/database/models/lessons.models';
import { paginate } from '@/helpers/pagination.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
import { CreateLessonDto } from './dto/create-lesson.dto';
import { GetLessonsDto } from './dto/get-lessons.dto';
import { UpdateLessonDto } from './dto/update-lesson.dto';

@Injectable()
export class LessonsService {
  constructor(
    @InjectRepository(LessonEntity)
    private readonly lessonRepo: Repository<LessonEntity>,
  ) {}

  create(dto: CreateLessonDto) {
    return this.lessonRepo.save(this.lessonRepo.create(dto));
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

  async update(id: string, dto: UpdateLessonDto) {
    const lesson = await this.findById(id);

    return this.lessonRepo.save(this.lessonRepo.merge(lesson, dto));
  }

  async remove(id: string) {
    const lesson = await this.findById(id);

    await this.lessonRepo.remove(lesson);
  }

  findById(id: string) {
    return findOneOrFail(this.lessonRepo, { where: { id } }, 'Lesson');
  }
}
